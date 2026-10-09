import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { arreterConteneurDocker } from "./docker-runtime.mjs";
import { construireArgumentsConteneur } from "./github-container.mjs";
import { signerDemandeSnapshot } from "./github-hmac.mjs";
import { cheminProjetValide, COMMANDES_AUTORISEES } from "./policy.mjs";
import { estMediaStatiqueBinaire } from "./public-binary-asset.mjs";
import { masquerSortieRunner } from "../../lib/masquer-secrets.mjs";

const SORTIE_MAX = 512 * 1024;
const DELAI_COMMANDE_MS = 45_000;
const DELAI_CONSTRUCTION_MS = 90_000;
const SNAPSHOT_RESPONSE_MAX = 5 * 1024 * 1024;

function lireEntrees() {
  const requestId = process.env.INPUT_REQUEST_ID ?? "";
  const command = process.env.INPUT_COMMAND ?? "";
  const secret = process.env.MGS_SITE_RUNNER_HMAC_SECRET ?? "";
  const baseUrl = process.env.MGS_SITE_RUNNER_BASE_URL ?? "";
  let args;
  try {
    args = JSON.parse(process.env.INPUT_ARGS_JSON ?? "null");
  } catch {
    throw new Error("Arguments de commande invalides.");
  }
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error("Identifiant d'execution invalide.");
  if (!COMMANDES_AUTORISEES.has(command)) throw new Error("Programme terminal non autorise.");
  if (!Array.isArray(args) || args.length > 32 ||
      !args.every((arg) => typeof arg === "string" && arg.length <= 1_000 && !arg.includes("\0"))) {
    throw new Error("Arguments de commande invalides.");
  }
  if (Buffer.byteLength(secret) < 32) throw new Error("Signature du runner non configuree.");

  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error("Adresse MGS invalide.");
  }
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) {
    throw new Error("Le snapshot doit etre telecharge depuis une adresse MGS HTTPS.");
  }
  return { requestId, command, args, secret, base };
}

async function telechargerSnapshot(base, secret, requestId) {
  const endpoint = new URL("/api/internal/site-runner/snapshot", base);
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const signature = signerDemandeSnapshot({ secret, requestId, timestamp, nonce });
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-MGS-Runner-Timestamp": timestamp,
      "X-MGS-Runner-Nonce": nonce,
      "X-MGS-Runner-Signature": signature,
    },
    body: JSON.stringify({ request_id: requestId }),
    cache: "no-store",
    signal: AbortSignal.timeout(40_000),
  });
  const announcedSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(announcedSize) && announcedSize > SNAPSHOT_RESPONSE_MAX) {
    await response.body?.cancel();
    throw new Error("Le snapshot depasse la taille maximale autorisee.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("MGS n'a pas fourni de snapshot valide.");
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > SNAPSHOT_RESPONSE_MAX) {
      await reader.cancel();
      throw new Error("Le snapshot depasse la taille maximale autorisee.");
    }
    chunks.push(value);
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("MGS n'a pas fourni un snapshot valide.");
  }
  if (!response.ok || !payload || payload.request_id !== requestId || !Array.isArray(payload.files)) {
    throw new Error("MGS n'a pas fourni un snapshot valide.");
  }
  return payload.files;
}

async function preparerFichiers(workspace, files) {
  if (files.length > 128) throw new Error("Le snapshot contient trop de fichiers.");
  let totalSize = 0;
  const chemins = new Set();
  for (const file of files) {
    if (!file || typeof file.path !== "string" || !cheminProjetValide(file.path) ||
        typeof file.content !== "string" || chemins.has(file.path) ||
        (file.encoding !== undefined && file.encoding !== "base64")) {
      throw new Error("Un fichier du snapshot est invalide.");
    }
    chemins.add(file.path);
    let content;
    if (file.encoding === "base64") {
      content = Buffer.from(file.content, "base64");
      if (content.toString("base64") !== file.content || !estMediaStatiqueBinaire(file.path, content)) {
        throw new Error("Un media binaire du snapshot n'est pas autorise.");
      }
    } else {
      content = Buffer.from(file.content, "utf8");
      if (content.includes(0)) throw new Error("Un fichier texte du snapshot contient des donnees binaires.");
    }
    if (content.byteLength > 2 * 1024 * 1024) throw new Error("Un fichier du snapshot depasse 2 Mio.");
    totalSize += content.byteLength;
    if (totalSize > 3 * 1024 * 1024) throw new Error("Le snapshot depasse 3 Mio.");

    const destination = path.join(workspace, ...file.path.split("/"));
    const parent = path.dirname(destination);
    await mkdir(parent, { recursive: true, mode: 0o700 });
    await writeFile(destination, content, { mode: 0o600, flag: "wx" });
  }
}

function executerCommandeDocker(request, workspace) {
  return new Promise((resolve) => {
    const container = `mgs-site-${request.requestId}`;
    const dockerArgs = construireArgumentsConteneur({
      requestId: request.requestId,
      workspace,
      command: request.command,
      args: request.args,
    });
    const process = spawn("docker", dockerArgs, { stdio: ["ignore", "pipe", "pipe"] });
    let processClosed = false;
    let finished = false;
    let timedOut = false;
    let outputTruncated = false;
    let stdout = "";
    let stderr = "";
    let cleanup;
    let killTimer;
    let forceKillTimer;

    const timer = setTimeout(() => {
      if (finished) return;
      timedOut = true;
      cleanup = arreterConteneurDocker(container, runDockerCommand, console.error, {
        tentatives: 20,
        pauseMs: 250,
        continuer: () => !processClosed,
      });
      killTimer = setTimeout(() => process.kill("SIGTERM"), 2_000);
      forceKillTimer = setTimeout(() => process.kill("SIGKILL"), 4_000);
    }, DELAI_COMMANDE_MS);

    const append = (type, chunk) => {
      const text = chunk.toString("utf8");
      const available = SORTIE_MAX - Buffer.byteLength(stdout) - Buffer.byteLength(stderr);
      if (available <= 0) {
        outputTruncated = true;
        return;
      }
      const value = Buffer.from(text).subarray(0, available).toString("utf8");
      if (type === "stdout") stdout += value;
      else stderr += value;
      if (Buffer.byteLength(text) > available) outputTruncated = true;
    };
    process.stdout.on("data", (chunk) => append("stdout", chunk));
    process.stderr.on("data", (chunk) => append("stderr", chunk));

    async function finish(code, signal, cause) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      const pendingCleanup = cleanup;
      if (pendingCleanup && !(await pendingCleanup)) {
        console.error("[mgs-gh-runner] Le nettoyage du conteneur n'a pas pu etre confirme.", container);
      }
      resolve({
        status: timedOut ? 124 : cause ? 127 : typeof code === "number" ? code : 128,
        stdout,
        stderr: timedOut ? stderr : cause ? "Le runtime Docker est indisponible." : signal ? `${stderr}\nProcessus arrete (${signal}).`.trim() : stderr,
        timed_out: timedOut,
        output_truncated: outputTruncated,
      });
    }
    process.on("error", (cause) => {
      processClosed = true;
      void finish(null, null, cause);
    });
    process.on("close", (code, signal) => {
      processClosed = true;
      void finish(code, signal, null);
    });
  });
}

function runDockerCommand(args) {
  return new Promise((resolve) => {
    let closed = false;
    const process = spawn("docker", args, { stdio: "ignore" });
    const timer = setTimeout(() => process.kill("SIGTERM"), 3_500);
    const forceTimer = setTimeout(() => process.kill("SIGKILL"), 5_000);
    const finish = (code) => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      clearTimeout(forceTimer);
      resolve(typeof code === "number" ? code : 128);
    };
    process.on("error", () => finish(127));
    process.on("close", finish);
  });
}

function construireImageRuntime() {
  return new Promise((resolve, reject) => {
    const projectImage = path.join(process.env.GITHUB_WORKSPACE ?? process.cwd(), "services/site-runner/project-image");
    const process = spawn("docker", [
      "build",
      "--quiet",
      "-t", "mgs-site-project-runner:22",
      "-f", path.join(projectImage, "Dockerfile"),
      projectImage,
    ], { stdio: "ignore" });
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      process.kill("SIGTERM");
      setTimeout(() => process.kill("SIGKILL"), 2_000).unref();
    }, DELAI_CONSTRUCTION_MS);
    const finish = (code, cause) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (cause || code !== 0) reject(new Error("La construction du runtime isole a echoue."));
      else resolve();
    };
    process.on("error", (cause) => finish(null, cause));
    process.on("close", (code) => finish(code, null));
  });
}

async function executer() {
  const request = lireEntrees();
  const files = await telechargerSnapshot(request.base, request.secret, request.requestId);
  const workspace = await mkdtemp(path.join(tmpdir(), `mgs-site-${request.requestId}-`));
  const resultPath = path.join(process.env.RUNNER_TEMP ?? tmpdir(), "mgs-site-runner-result.json");
  let result;
  try {
    await chmod(workspace, 0o700);
    await preparerFichiers(workspace, files);
    await construireImageRuntime();
    result = await executerCommandeDocker(request, workspace);
    const stdout = masquerSortieRunner(result.stdout).contenu;
    const stderr = masquerSortieRunner(result.stderr).contenu;
    result = { ...result, stdout, stderr };
    result = {
      ...result,
      files_loaded: files.length,
      network: "disabled",
      secrets_injected: false,
    };
  } finally {
    await rm(workspace, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
  await writeFile(resultPath, JSON.stringify(result), { encoding: "utf8", mode: 0o600 });
}

executer().catch(async (cause) => {
  console.error("[mgs-gh-runner] L'execution isolee a echoue.");
  const resultPath = path.join(process.env.RUNNER_TEMP ?? tmpdir(), "mgs-site-runner-result.json");
  try {
    await mkdir(path.dirname(resultPath), { recursive: true });
    const stderr = cause instanceof Error ? cause.message : "Execution isolee impossible.";
    await writeFile(resultPath, JSON.stringify({
      status: 127,
      stdout: "",
      stderr: masquerSortieRunner(stderr).contenu,
      timed_out: false,
      output_truncated: false,
      files_loaded: 0,
      network: "disabled",
      secrets_injected: false,
    }), { encoding: "utf8", mode: 0o600 });
  } catch (writeError) {
    console.error("[mgs-gh-runner] Impossible d'ecrire le resultat de commande.", writeError);
    process.exitCode = 1;
  }
});
