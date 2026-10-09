import { cheminSensible, cheminValide, masquerSecrets } from "../../lib/github-source-safety.ts";
import { estExtensionMediaStatique, estMediaStatiqueBinaire } from "./public-binary-asset.mjs";

type TreeEntry = { path?: unknown; type?: unknown; size?: unknown; sha?: unknown };
type FileSnapshot = { path: string; content: string; encoding?: "base64" };

const REQUEST_TIMEOUT_MS = 8_000;
const FILES_MAX = 128;
const FILE_SIZE_MAX = 2 * 1024 * 1024;
const SNAPSHOT_SIZE_MAX = 3 * 1024 * 1024;

export class GitHubSnapshotError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GitHubSnapshotError";
    this.status = status;
  }
}

async function githubJson<T>(url: URL, token: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new GitHubSnapshotError(`GitHub a refuse la lecture du snapshot (HTTP ${response.status}).`, 503);
  }
  return await response.json() as T;
}

export async function chargerSnapshotGitHub({
  owner,
  repository,
  branch,
  token,
  signal = AbortSignal.timeout(40_000),
}: {
  owner: string;
  repository: string;
  branch: string;
  token: string;
  signal?: AbortSignal;
}): Promise<FileSnapshot[]> {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
  const treeUrl = new URL(`${base}/git/trees/${encodeURIComponent(branch)}`);
  treeUrl.searchParams.set("recursive", "1");
  const tree = await githubJson<{ truncated?: unknown; tree?: unknown }>(treeUrl, token, signal);
  if (tree.truncated === true || !Array.isArray(tree.tree)) {
    throw new GitHubSnapshotError("Le snapshot GitHub est incomplet; aucune commande n’a ete executee.", 409);
  }

  const blobs = (tree.tree as TreeEntry[]).filter((entry) =>
    entry.type === "blob" &&
    !(typeof entry.path === "string" &&
      (entry.path === ".env.example" || entry.path.endsWith("/.env.example"))),
  );
  if (blobs.some((entry) =>
    typeof entry.path !== "string" ||
    typeof entry.sha !== "string" ||
    typeof entry.size !== "number" ||
    entry.size < 0 ||
    entry.size > FILE_SIZE_MAX ||
    !cheminValide(entry.path) ||
    cheminSensible(entry.path),
  )) {
    throw new GitHubSnapshotError(
      "Le depot contient un fichier non pris en charge ou sensible; execution refusee.",
      409,
    );
  }
  if (blobs.length > FILES_MAX) {
    throw new GitHubSnapshotError("Le projet contient trop de fichiers pour ce runner limite.", 413);
  }

  const files: FileSnapshot[] = new Array(blobs.length);
  let next = 0;
  let totalSize = 0;
  let secretFound = false;
  const readers = Array.from({ length: Math.min(8, blobs.length) }, async () => {
    while (next < blobs.length && !secretFound) {
      const index = next++;
      const entry = blobs[index] as TreeEntry & { path: string; sha: string };
      const blobUrl = new URL(`${base}/git/blobs/${encodeURIComponent(entry.sha)}`);
      const blob = await githubJson<{ encoding?: unknown; content?: unknown }>(blobUrl, token, signal);
      if (blob.encoding !== "base64" || typeof blob.content !== "string") {
        throw new GitHubSnapshotError("GitHub a renvoye un fichier non textuel.", 409);
      }
      const bytes = Buffer.from(blob.content, "base64");
      if (bytes.length > FILE_SIZE_MAX) {
        throw new GitHubSnapshotError("Le snapshot contient un fichier binaire ou trop volumineux.", 409);
      }
      if (estExtensionMediaStatique(entry.path)) {
        if (!estMediaStatiqueBinaire(entry.path, bytes)) {
          throw new GitHubSnapshotError("Un media du dossier public est invalide ou non pris en charge.", 409);
        }
        totalSize += bytes.length;
        if (totalSize > SNAPSHOT_SIZE_MAX) {
          throw new GitHubSnapshotError("Le snapshot du projet depasse 3 Mio.", 413);
        }
        files[index] = { path: entry.path, content: bytes.toString("base64"), encoding: "base64" };
        continue;
      }
      if (bytes.includes(0)) {
        throw new GitHubSnapshotError("Le snapshot contient un fichier binaire non pris en charge.", 409);
      }
      let content: string;
      try {
        content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new GitHubSnapshotError("Le snapshot contient un fichier qui n'est pas en UTF-8.", 409);
      }
      if (masquerSecrets(content).masquages > 0) {
        secretFound = true;
        return;
      }
      totalSize += Buffer.byteLength(content, "utf8");
      if (totalSize > SNAPSHOT_SIZE_MAX) {
        throw new GitHubSnapshotError("Le snapshot du projet depasse 3 Mio.", 413);
      }
      files[index] = { path: entry.path, content };
    }
  });
  await Promise.all(readers);
  if (secretFound) {
    throw new GitHubSnapshotError("Un secret probable a ete detecte dans le code source; execution refusee.", 409);
  }
  if (files.filter(Boolean).length !== blobs.length) {
    throw new GitHubSnapshotError("Le snapshot GitHub est incomplet; aucune commande n’a ete executee.", 409);
  }
  return files;
}
