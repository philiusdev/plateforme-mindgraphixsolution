import { createHmac, timingSafeEqual } from "node:crypto";
import path from "node:path";

export const COMMANDES_AUTORISEES = new Set(["npm", "node"]);
export const TAILLE_CORPS_MAX = 6 * 1024 * 1024;
export const TAILLE_SNAPSHOT_MAX = 5 * 1024 * 1024;
export const FICHIERS_MAX = 500;

const NOMS_INTERDITS = new Set([
  ".env",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  "credentials",
  "secrets",
]);
const EXTENSIONS_INTERDITES = /\.(?:pem|key|p12|pfx|keystore|jks|tfstate)$/i;
const PATTERN_SECRET = /(?:secret|token|password|credential|private[_-]?key|database[_-]?url)/i;

export function cheminProjetValide(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.startsWith("/") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) return false;

  const segments = value.split("/");
  return segments.every((segment) =>
    segment && segment !== "." && segment !== ".." &&
    !NOMS_INTERDITS.has(segment.toLowerCase()) &&
    !PATTERN_SECRET.test(segment) &&
    !segment.toLowerCase().startsWith(".env") &&
    !EXTENSIONS_INTERDITES.test(segment),
  );
}

export function validerRequeteExecution(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Corps de requete invalide." };
  }
  const { site_id: siteId, tenant_id: tenantId, command, args, files } = value;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (typeof siteId !== "string" || !uuid.test(siteId) || typeof tenantId !== "string" || !uuid.test(tenantId)) {
    return { ok: false, error: "Identifiants de projet invalides." };
  }
  if (typeof command !== "string" || !COMMANDES_AUTORISEES.has(command)) {
    return { ok: false, error: "Commande non autorisee." };
  }
  if (
    !Array.isArray(args) ||
    args.length > 32 ||
    !args.every((arg) => typeof arg === "string" && arg.length <= 1_000 && !arg.includes("\0"))
  ) {
    return { ok: false, error: "Arguments de commande invalides." };
  }
  if (args.some((arg) => /(?:^|[=/])(?:\.env(?:[./]|$)|\/(?:etc|home|proc|root|srv|sys|var)(?:\/|$))/i.test(arg))) {
    return { ok: false, error: "Les fichiers de configuration sensible et chemins systeme sont interdits." };
  }
  if (!Array.isArray(files) || files.length > FICHIERS_MAX) {
    return { ok: false, error: "Snapshot de projet invalide ou trop volumineux." };
  }

  let tailleTotale = 0;
  const chemins = new Set();
  for (const file of files) {
    if (
      !file ||
      typeof file !== "object" ||
      !cheminProjetValide(file.path) ||
      typeof file.content !== "string" ||
      file.content.length > TAILLE_SNAPSHOT_MAX
    ) {
      return { ok: false, error: "Un fichier du snapshot est invalide ou sensible." };
    }
    if (PATTERN_SECRET.test(file.path)) {
      return { ok: false, error: "Un fichier susceptible de contenir un secret est refuse." };
    }
    if (chemins.has(file.path)) return { ok: false, error: "Le snapshot contient un chemin duplique." };
    chemins.add(file.path);
    tailleTotale += Buffer.byteLength(file.content, "utf8");
    if (tailleTotale > TAILLE_SNAPSHOT_MAX) {
      return { ok: false, error: "Le snapshot depasse la limite de 5 Mio." };
    }
    const destination = path.posix.resolve("/workspace/project", file.path);
    if (!destination.startsWith("/workspace/project/")) {
      return { ok: false, error: "Chemin du snapshot hors du projet." };
    }
  }

  return { ok: true, request: { site_id: siteId, tenant_id: tenantId, command, args, files } };
}

export function verifierSignature({ secret, timestamp, nonce, rawBody, signature, now = Date.now() }) {
  if (
    typeof secret !== "string" ||
    Buffer.byteLength(secret) < 32 ||
    !/^\d{10,13}$/.test(timestamp ?? "") ||
    !/^[0-9a-f-]{36}$/i.test(nonce ?? "") ||
    !/^[0-9a-f]{64}$/i.test(signature ?? "")
  ) return false;

  const timestampMs = timestamp.length === 10 ? Number(timestamp) * 1_000 : Number(timestamp);
  if (!Number.isSafeInteger(timestampMs) || Math.abs(now - timestampMs) > 60_000) return false;

  const attendu = createHmac("sha256", secret)
    .update(`${timestamp}.${nonce}.${rawBody}`)
    .digest();
  const recu = Buffer.from(signature, "hex");
  return recu.length === attendu.length && timingSafeEqual(attendu, recu);
}
