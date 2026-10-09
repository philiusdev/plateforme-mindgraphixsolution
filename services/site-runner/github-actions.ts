import { unzipSync } from "fflate";

export type GithubActionsRun = {
  id: number;
  name?: unknown;
  display_title?: unknown;
  status?: unknown;
  conclusion?: unknown;
  html_url?: unknown;
  created_at?: unknown;
};

export type ResultatRuntimeGitHub = {
  status: number;
  stdout: string;
  stderr: string;
  timed_out: boolean;
  output_truncated: boolean;
  files_loaded: number;
  network: "disabled";
  secrets_injected: false;
};

const API = "https://api.github.com";
const RESPONSE_MAX = 2 * 1024 * 1024;
const RESULT_MAX = 1_100_000;

function headers(token: string): HeadersInit {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

async function githubJson<T>(url: URL, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { ...headers(token), ...init.headers },
    cache: "no-store",
    signal: AbortSignal.any([init.signal ?? new AbortController().signal, AbortSignal.timeout(8_000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub Actions a repondu HTTP ${response.status}.`);
  }
  return await response.json() as T;
}

async function lireCorpsBorne(response: Response, maximum: number): Promise<Uint8Array> {
  const announcedSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(announcedSize) && announcedSize > maximum) {
    await response.body?.cancel();
    throw new Error("Le resultat du runner depasse la limite autorisee.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Le telechargement du resultat est vide.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximum) {
      await reader.cancel();
      throw new Error("Le resultat du runner depasse la limite autorisee.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

function validerArchiveResultat(archive: Uint8Array): void {
  const vue = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const minRecherche = Math.max(0, archive.byteLength - 22 - 65_535);
  let fin = -1;
  for (let offset = archive.byteLength - 22; offset >= minRecherche; offset -= 1) {
    if (vue.getUint32(offset, true) === 0x06054b50) {
      fin = offset;
      break;
    }
  }
  if (fin < 0 || fin + 22 > archive.byteLength) {
    throw new Error("L'archive de resultat du runner est invalide.");
  }
  const longueurCommentaire = vue.getUint16(fin + 20, true);
  const nombreEntrees = vue.getUint16(fin + 10, true);
  const tailleRepertoire = vue.getUint32(fin + 12, true);
  const debutRepertoire = vue.getUint32(fin + 16, true);
  if (
    fin + 22 + longueurCommentaire !== archive.byteLength ||
    vue.getUint16(fin + 4, true) !== 0 ||
    vue.getUint16(fin + 6, true) !== 0 ||
    vue.getUint16(fin + 8, true) !== nombreEntrees ||
    nombreEntrees !== 1 ||
    debutRepertoire + tailleRepertoire !== fin ||
    debutRepertoire + 46 > fin ||
    vue.getUint32(debutRepertoire, true) !== 0x02014b50
  ) throw new Error("L'archive de resultat du runner contient une structure non autorisee.");

  const flags = vue.getUint16(debutRepertoire + 8, true);
  const compression = vue.getUint16(debutRepertoire + 10, true);
  const compressedSize = vue.getUint32(debutRepertoire + 20, true);
  const uncompressedSize = vue.getUint32(debutRepertoire + 24, true);
  const filenameSize = vue.getUint16(debutRepertoire + 28, true);
  const extraSize = vue.getUint16(debutRepertoire + 30, true);
  const commentSize = vue.getUint16(debutRepertoire + 32, true);
  const localOffset = vue.getUint32(debutRepertoire + 42, true);
  const endEntry = debutRepertoire + 46 + filenameSize + extraSize + commentSize;
  if (
    endEntry !== fin ||
    (flags & 0x0001) !== 0 ||
    (compression !== 0 && compression !== 8) ||
    compressedSize > RESPONSE_MAX ||
    uncompressedSize > RESULT_MAX ||
    filenameSize !== Buffer.byteLength("mgs-site-runner-result.json") ||
    localOffset + 30 > debutRepertoire ||
    vue.getUint32(localOffset, true) !== 0x04034b50
  ) throw new Error("L'archive de resultat du runner depasse les limites autorisees.");

  const localFilenameSize = vue.getUint16(localOffset + 26, true);
  const localExtraSize = vue.getUint16(localOffset + 28, true);
  const dataOffset = localOffset + 30 + localFilenameSize + localExtraSize;
  const centralName = new TextDecoder("utf-8", { fatal: true }).decode(
    archive.subarray(debutRepertoire + 46, debutRepertoire + 46 + filenameSize),
  );
  const localName = new TextDecoder("utf-8", { fatal: true }).decode(
    archive.subarray(localOffset + 30, localOffset + 30 + localFilenameSize),
  );
  if (
    centralName !== "mgs-site-runner-result.json" ||
    localName !== centralName ||
    vue.getUint16(localOffset + 6, true) !== flags ||
    vue.getUint16(localOffset + 8, true) !== compression ||
    dataOffset + compressedSize > debutRepertoire
  ) throw new Error("L'archive de resultat du runner contient un fichier inattendu.");
}

function baseUrl(owner: string, repository: string): string {
  return `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
}

export async function declencherWorkflowSite({
  owner,
  repository,
  token,
  workflow,
  ref,
  inputs,
}: {
  owner: string;
  repository: string;
  token: string;
  workflow: string;
  ref: string;
  inputs: Record<string, string>;
}): Promise<void> {
  const response = await fetch(
    `${baseUrl(owner, repository)}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`,
    {
      method: "POST",
      headers: { ...headers(token), "Content-Type": "application/json" },
      body: JSON.stringify({ ref, inputs }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (response.status !== 204) {
    await response.body?.cancel();
    throw new Error(`Le declenchement GitHub Actions a echoue (HTTP ${response.status}).`);
  }
}

export async function trouverExecutionWorkflow({
  owner,
  repository,
  token,
  workflow,
  requestId,
  since,
}: {
  owner: string;
  repository: string;
  token: string;
  workflow: string;
  requestId: string;
  since: number;
}): Promise<GithubActionsRun | null> {
  const url = new URL(`${baseUrl(owner, repository)}/actions/workflows/${encodeURIComponent(workflow)}/runs`);
  url.searchParams.set("event", "workflow_dispatch");
  url.searchParams.set("per_page", "100");
  url.searchParams.set("created", `>=${new Date(since - 60_000).toISOString().slice(0, 10)}`);
  const response = await githubJson<{ workflow_runs?: unknown }>(url, token);
  if (!Array.isArray(response.workflow_runs)) throw new Error("La liste des executions GitHub est invalide.");
  const titre = `MGS Site Runner ${requestId}`;
  const run = (response.workflow_runs as GithubActionsRun[]).find((item) =>
    item.display_title === titre || item.name === titre,
  );
  return run ?? null;
}

export async function annulerExecutionWorkflow({
  owner,
  repository,
  token,
  runId,
}: {
  owner: string;
  repository: string;
  token: string;
  runId: number;
}): Promise<void> {
  const response = await fetch(`${baseUrl(owner, repository)}/actions/runs/${runId}/cancel`, {
    method: "POST",
    headers: headers(token),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok && response.status !== 409) {
    await response.body?.cancel();
    throw new Error(`L'annulation du runner GitHub a echoue (HTTP ${response.status}).`);
  }
}

function validerResultat(value: unknown): value is ResultatRuntimeGitHub {
  if (!value || typeof value !== "object") return false;
  const result = value as Partial<ResultatRuntimeGitHub>;
  return Number.isInteger(result.status) && typeof result.status === "number" &&
    result.status >= 0 && result.status <= 255 &&
    typeof result.stdout === "string" &&
    typeof result.stderr === "string" &&
    Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) <= RESULT_MAX &&
    typeof result.timed_out === "boolean" &&
    typeof result.output_truncated === "boolean" &&
    Number.isInteger(result.files_loaded) && typeof result.files_loaded === "number" &&
    result.files_loaded >= 0 && result.files_loaded <= 128 &&
    result.network === "disabled" &&
    result.secrets_injected === false;
}

export async function lireResultatWorkflow({
  owner,
  repository,
  token,
  runId,
  requestId,
}: {
  owner: string;
  repository: string;
  token: string;
  runId: number;
  requestId: string;
}): Promise<ResultatRuntimeGitHub | null> {
  const artifactsUrl = new URL(`${baseUrl(owner, repository)}/actions/runs/${runId}/artifacts`);
  artifactsUrl.searchParams.set("per_page", "100");
  const response = await githubJson<{ artifacts?: unknown }>(artifactsUrl, token);
  if (!Array.isArray(response.artifacts)) throw new Error("La liste des resultats GitHub est invalide.");
  const artifactName = `mgs-site-runner-${requestId}`;
  const artifact = response.artifacts.find((value) =>
    value && typeof value === "object" &&
    (value as { name?: unknown }).name === artifactName &&
    (value as { expired?: unknown }).expired === false &&
    typeof (value as { archive_download_url?: unknown }).archive_download_url === "string",
  ) as { archive_download_url: string } | undefined;
  if (!artifact) return null;

  let archiveUrl: URL;
  try {
    archiveUrl = new URL(artifact.archive_download_url);
  } catch {
    throw new Error("L'adresse de l'artefact GitHub est invalide.");
  }
  const expectedPrefix =
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/actions/artifacts/`;
  if (
    archiveUrl.origin !== API ||
    archiveUrl.search ||
    archiveUrl.hash ||
    !archiveUrl.pathname.startsWith(expectedPrefix) ||
    !/^\d+\/zip$/.test(archiveUrl.pathname.slice(expectedPrefix.length))
  ) throw new Error("L'adresse de l'artefact GitHub n'est pas autorisee.");

  const archiveResponse = await fetch(artifact.archive_download_url, {
    headers: headers(token),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!archiveResponse.ok) {
    await archiveResponse.body?.cancel();
    throw new Error(`Le telechargement du resultat GitHub a echoue (HTTP ${archiveResponse.status}).`);
  }
  const archive = await lireCorpsBorne(archiveResponse, RESPONSE_MAX);

  let files: Record<string, Uint8Array>;
  try {
    validerArchiveResultat(archive);
    files = unzipSync(archive);
  } catch {
    throw new Error("L'archive de resultat du runner est invalide.");
  }
  const resultBytes = files["mgs-site-runner-result.json"];
  if (!resultBytes || resultBytes.byteLength > RESULT_MAX) {
    throw new Error("Le fichier de resultat du runner est absent ou invalide.");
  }
  try {
    const result: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(resultBytes));
    return validerResultat(result) ? result : null;
  } catch {
    throw new Error("Le contenu de resultat du runner est illisible.");
  }
}
