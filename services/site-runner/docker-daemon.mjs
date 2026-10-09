import { spawn } from "node:child_process";

const SORTIE_MAX = 8 * 1024;
const DELAI_DAEMON_MS = 5_000;

export function optionsDockerRootlessValides(valeur) {
  let options;
  try {
    options = JSON.parse(valeur);
  } catch {
    return false;
  }
  return Array.isArray(options) &&
    options.some((option) => typeof option === "string" && /^name=rootless(?:,|$)/.test(option));
}

export function verifierDockerRootless() {
  return new Promise((resolve, reject) => {
    const processus = spawn("docker", ["info", "--format={{json .SecurityOptions}}"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let terminee = false;
    const minuterie = setTimeout(() => processus.kill("SIGTERM"), DELAI_DAEMON_MS);

    function terminer(erreur, resultat) {
      if (terminee) return;
      terminee = true;
      clearTimeout(minuterie);
      if (erreur) reject(erreur);
      else resolve(resultat);
    }

    processus.stdout.on("data", (morceau) => {
      stdout += morceau.toString("utf8");
      if (Buffer.byteLength(stdout) > SORTIE_MAX) {
        processus.kill("SIGTERM");
        terminer(new Error("La reponse du daemon Docker est trop volumineuse."));
      }
    });
    processus.stderr.on("data", (morceau) => {
      stderr += morceau.toString("utf8");
      if (Buffer.byteLength(stderr) > SORTIE_MAX) stderr = stderr.slice(-SORTIE_MAX);
    });
    processus.on("error", (cause) => {
      terminer(new Error(`Le daemon Docker rootless est inaccessible : ${cause.message}`));
    });
    processus.on("close", (code, signal) => {
      if (code !== 0) {
        terminer(new Error(`La verification du daemon Docker a echoue (${signal ?? code}) : ${stderr.trim()}`));
        return;
      }
      if (!optionsDockerRootlessValides(stdout.trim())) {
        terminer(new Error("Le daemon Docker n'est pas explicitement confirme rootless; le worker refuse de demarrer."));
        return;
      }
      terminer(null, true);
    });
  });
}
