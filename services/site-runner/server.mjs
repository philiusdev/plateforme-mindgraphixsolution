import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { verifierDockerRootless } from "./docker-daemon.mjs";
import { arreterConteneurDocker } from "./docker-runtime.mjs";
import { enregistrerNonce, purgerNoncesExpires } from "./nonce-store.mjs";
import { TAILLE_CORPS_MAX, validerRequeteExecution, verifierSignature } from "./policy.mjs";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const SECRET = process.env.MGS_RUNNER_HMAC_SECRET ?? "";
const IMAGE = process.env.MGS_RUNNER_IMAGE ?? "mgs-site-project-runner:22";
const TEMP_ROOT = process.env.MGS_RUNNER_TEMP_DIR ?? path.join(tmpdir(), "mgs-site-runner");
const NONCE_DIR = process.env.MGS_RUNNER_NONCE_DIR ?? path.join(tmpdir(), "mgs-site-runner-nonces");
const TIMEOUT_MS = 45_000;
const SORTIE_MAX = 512 * 1024;
const CONCURRENCE_MAX = 2;
const NONCE_TTL_MS = 120_000;
const MAX_PAR_SITE_PAR_MINUTE = 5;
const executionsParSite = new Map();
const conteneursActifs = new Map();
const arretsEnCours = new Map();
let executionsActives = 0;
let arretDemande = false;
let dernierePurgeNonce = 0;
let purgeNoncesEnCours;

if (Buffer.byteLength(SECRET) < 32) {
  throw new Error("MGS_RUNNER_HMAC_SECRET doit contenir au moins 32 octets.");
}

function reponse(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

async function lireCorps(request) {
  const morceaux = [];
  let taille = 0;
  for await (const morceau of request) {
    taille += morceau.length;
    if (taille > TAILLE_CORPS_MAX) return null;
    morceaux.push(morceau);
  }
  return Buffer.concat(morceaux).toString("utf8");
}

async function autoriserRequete(request, rawBody) {
  const timestamp = request.headers["x-mgs-runner-timestamp"];
  const nonce = request.headers["x-mgs-runner-nonce"];
  const signature = request.headers["x-mgs-runner-signature"];
  if (typeof timestamp !== "string" || typeof nonce !== "string" || typeof signature !== "string") {
    return { ok: false };
  }
  if (!verifierSignature({ secret: SECRET, timestamp, nonce, rawBody, signature })) {
    return { ok: false };
  }

  const maintenant = Date.now();
  if (maintenant - dernierePurgeNonce >= 30_000) {
    purgeNoncesEnCours ??= purgerNoncesExpires(NONCE_DIR, maintenant - NONCE_TTL_MS)
      .then(() => { dernierePurgeNonce = Date.now(); })
      .finally(() => { purgeNoncesEnCours = undefined; });
    await purgeNoncesEnCours;
  }
  return { ok: await enregistrerNonce(NONCE_DIR, nonce) };
}

function autoriserCadence(siteId) {
  const maintenant = Date.now();
  const dates = (executionsParSite.get(siteId) ?? []).filter((date) => maintenant - date < 60_000);
  if (dates.length >= MAX_PAR_SITE_PAR_MINUTE) {
    executionsParSite.set(siteId, dates);
    return false;
  }
  dates.push(maintenant);
  executionsParSite.set(siteId, dates);
  return true;
}

async function preparerFichiers(workspace, files) {
  for (const file of files) {
    const destination = path.join(workspace, ...file.path.split("/"));
    const parent = path.dirname(destination);
    await mkdir(parent, { recursive: true, mode: 0o777 });
    await chmod(parent, 0o777);
    await writeFile(destination, file.content, { encoding: "utf8", mode: 0o666, flag: "wx" });
    await chmod(destination, 0o666);
  }
}

function executerDocker(request, workspace) {
  return new Promise((resolve) => {
    const container = `mgs-site-${randomUUID()}`;
    const argumentsDocker = [
      "run", "--rm",
      "--name", container,
      "--pull=never",
      "--network=none",
      "--memory=768m",
      "--memory-swap=768m",
      "--cpus=1",
      "--pids-limit=64",
      "--ulimit", "nofile=1024:1024",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--user=1000:1000",
      "--workdir=/workspace/project",
      "--mount", `type=bind,src=${workspace},dst=/workspace/project`,
      "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777",
      "--tmpfs=/home/node:rw,noexec,nosuid,nodev,size=64m,mode=0700,uid=1000,gid=1000",
      "--env=CI=1",
      "--env=HOME=/home/node",
      "--env=NPM_CONFIG_CACHE=/tmp/npm-cache",
      IMAGE,
      request.command,
      ...request.args,
    ];
    const processus = spawn("docker", argumentsDocker, { stdio: ["ignore", "pipe", "pipe"] });
    let processusTermine = false;
    function interrompreDockerRun() {
      if (!processusTermine) processus.kill("SIGTERM");
      return !processusTermine;
    }
    conteneursActifs.set(container, interrompreDockerRun);
    let stdout = "";
    let stderr = "";
    let depasseSortie = false;
    let terminee = false;
    let nettoyage;
    let gardeFouArret;
    let gardeFouArretForce;
    const minuterie = setTimeout(() => {
      if (terminee) return;
      depasseDelai = true;
      const debutArret = Date.now();
      nettoyage = demanderArretConteneur(
        container,
        () => interrompreDockerRun() || Date.now() - debutArret < 3_000,
      );
      gardeFouArret = setTimeout(() => processus.kill("SIGTERM"), 2_000);
      gardeFouArretForce = setTimeout(() => processus.kill("SIGKILL"), 4_000);
      gardeFouArretForce.unref();
    }, TIMEOUT_MS);
    let depasseDelai = false;

    async function terminer(code, signal, erreur) {
      if (terminee) return;
      terminee = true;
      clearTimeout(minuterie);
      if (gardeFouArret) clearTimeout(gardeFouArret);
      if (gardeFouArretForce) clearTimeout(gardeFouArretForce);
      const arret = nettoyage ?? arretsEnCours.get(container);
      if (arret && !(await arret)) {
        console.error("[site-runner] Impossible de confirmer l'arret du conteneur.", container);
      }
      conteneursActifs.delete(container);
      resolve({
        status: depasseDelai ? 124 : erreur ? 127 : typeof code === "number" ? code : 128,
        stdout,
        stderr: depasseDelai
          ? stderr
          : erreur
            ? erreur.message
            : signal
              ? `${stderr}\nProcessus arrete (${signal}).`.trim()
              : stderr,
        timed_out: depasseDelai,
        output_truncated: depasseSortie,
      });
    }

    function ajouterSortie(type, chunk) {
      const texte = chunk.toString("utf8");
      const restant = SORTIE_MAX - Buffer.byteLength(stdout) - Buffer.byteLength(stderr);
      if (restant <= 0) {
        depasseSortie = true;
        return;
      }
      const ajoute = Buffer.from(texte).subarray(0, restant).toString("utf8");
      if (type === "stdout") stdout += ajoute;
      else stderr += ajoute;
      if (Buffer.byteLength(texte) > restant) depasseSortie = true;
    }

    processus.stdout.on("data", (chunk) => ajouterSortie("stdout", chunk));
    processus.stderr.on("data", (chunk) => ajouterSortie("stderr", chunk));
    processus.on("error", (cause) => {
      processusTermine = true;
      void terminer(null, null, cause);
    });
    processus.on("close", (code, signal) => {
      processusTermine = true;
      void terminer(code, signal, null);
    });
  });
}

function demanderArretConteneur(container, continuer = () => false) {
  const arretExistant = arretsEnCours.get(container);
  if (arretExistant) return arretExistant;

  const arret = arreterConteneurDocker(container, executerCommandeDocker, console.error, {
    tentatives: 24,
    pauseMs: 250,
    continuer,
  })
    .finally(() => arretsEnCours.delete(container));
  arretsEnCours.set(container, arret);
  return arret;
}

function executerCommandeDocker(argumentsDocker) {
  return new Promise((resolve) => {
    let terminee = false;
    const processus = spawn("docker", argumentsDocker, {
      stdio: "ignore",
      env: { ...process.env, DOCKER_CLIENT_TIMEOUT: "3" },
    });
    const minuterie = setTimeout(() => processus.kill("SIGTERM"), 3_500);
    const minuterieForce = setTimeout(() => processus.kill("SIGKILL"), 5_000);

    function terminer(code) {
      if (terminee) return;
      terminee = true;
      clearTimeout(minuterie);
      clearTimeout(minuterieForce);
      resolve(typeof code === "number" ? code : 128);
    }

    processus.on("error", () => terminer(127));
    processus.on("close", (code) => terminer(code));
  });
}

const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    return reponse(response, 200, { status: "ok" });
  }
  if (request.method !== "POST" || request.url !== "/v1/execute") {
    return reponse(response, 404, { error: "Route inconnue." });
  }

  let rawBody;
  try {
    rawBody = await lireCorps(request);
  } catch (cause) {
    console.error("[site-runner] Lecture de la requete impossible.", cause);
    return reponse(response, 400, { error: "Requete illisible." });
  }
  if (rawBody === null) return reponse(response, 413, { error: "Requete trop volumineuse." });
  let autorisation;
  try {
    autorisation = await autoriserRequete(request, rawBody);
  } catch (cause) {
    console.error("[site-runner] Persistance du nonce indisponible.", cause);
    return reponse(response, 503, { error: "Le controle anti-rejeu est momentanement indisponible." });
  }
  if (!autorisation.ok) return reponse(response, 401, { error: "Signature absente, invalide, expiree ou rejouee." });

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return reponse(response, 400, { error: "JSON invalide." });
  }
  const validation = validerRequeteExecution(payload);
  if (!validation.ok) return reponse(response, 400, { error: validation.error });
  if (arretDemande) return reponse(response, 503, { error: "Le worker est en cours d'arret." });
  const execution = validation.request;
  if (!autoriserCadence(execution.site_id)) return reponse(response, 429, { error: "Quota de commandes du site atteint." });
  if (executionsActives >= CONCURRENCE_MAX) return reponse(response, 429, { error: "Capacite temporairement atteinte." });
  executionsActives += 1;

  let workspace;
  try {
    await mkdir(TEMP_ROOT, { recursive: true, mode: 0o700 });
    workspace = await mkdtemp(path.join(TEMP_ROOT, "site-"));
    await chmod(workspace, 0o777);
    await preparerFichiers(workspace, execution.files);
    if (arretDemande) return reponse(response, 503, { error: "Le worker est en cours d'arret." });
    const resultat = await executerDocker(execution, workspace);
    return reponse(response, 200, {
      site_id: execution.site_id,
      status: resultat.status,
      stdout: resultat.stdout,
      stderr: resultat.stderr,
      timed_out: resultat.timed_out,
      output_truncated: resultat.output_truncated,
    });
  } catch (cause) {
    console.error("[site-runner] Execution isolee impossible.", cause);
    return reponse(response, 503, { error: "Le worker isole ne peut pas executer cette commande." });
  } finally {
    executionsActives = Math.max(0, executionsActives - 1);
    if (workspace) {
      try {
        await rm(workspace, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      } catch (cause) {
        console.error("[site-runner] Nettoyage du workspace impossible.", cause);
      }
    }
  }
});

async function demarrer() {
  await verifierDockerRootless();
  server.listen(PORT, HOST, () => {
    console.log(`[site-runner] Ecoute sur ${HOST}:${PORT}; daemon rootless; runtime ${IMAGE}.`);
  });
}

demarrer().catch((cause) => {
  console.error("[site-runner] Demarrage refuse.", cause.message);
  process.exitCode = 1;
});

function arreter(signal) {
  if (arretDemande) return;
  arretDemande = true;
  console.log(`[site-runner] Arret demande (${signal}).`);
  for (const [container, interrompreDockerRun] of conteneursActifs) {
    const debutArret = Date.now();
    void demanderArretConteneur(
      container,
      () => interrompreDockerRun() || Date.now() - debutArret < 3_000,
    );
  }
  server.close((error) => {
    if (error) {
      console.error("[site-runner] Fermeture impossible.", error);
      process.exitCode = 1;
    }
  });
  setTimeout(() => process.exit(1), 20_000).unref();
}

process.on("SIGTERM", () => arreter("SIGTERM"));
process.on("SIGINT", () => arreter("SIGINT"));
