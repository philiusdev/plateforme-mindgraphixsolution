import { masquerSecrets } from "./masquer-secrets.mjs";

export { masquerSecrets };

const NOMS_INTERDITS = new Set([
  ".npmrc",
  ".netrc",
  ".pypirc",
  ".git-credentials",
  ".dockercfg",
  "credentials",
  "secrets",
  "id_rsa",
  "id_ed25519",
  "terraform.tfstate",
]);
const DOSSIERS_INTERDITS = new Set([".ssh", ".aws", ".azure", ".kube", "certificates"]);
const EXTENSIONS_INTERDITES = /\.(?:pem|key|p12|pfx|keystore|jks|mobileprovision|tfstate)$/i;
const CLES_PUBLIQUES_CHIFFREES = new Set(["NEXT_PUBLIC_SUPABASE_ANON_KEY"]);
const CLES_SECRETS_PLATEFORME = new Set([
  "MGS_SITE_KEY",
  "MGS_SITE_SECRET",
  "MGS_SITE_ADMIN_EMAILS",
  "SUPABASE_SERVICE_ROLE_KEY",
]);

export function cheminValide(path: string): boolean {
  if (path.includes("\\") || path.startsWith("/") || path.endsWith("/") || /[\u0000-\u001f\u007f]/.test(path)) {
    return false;
  }
  const segments = path ? path.split("/") : [];
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}

export function cheminSensible(path: string): boolean {
  return path.split("/").some((segment) => {
    const nom = segment.toLowerCase();
    return nom.startsWith(".env") ||
      NOMS_INTERDITS.has(nom) ||
      /^(?:.*[._-])?(?:secrets?|credentials?)(?:[._-].*)?$/i.test(nom) ||
      DOSSIERS_INTERDITS.has(nom) ||
      EXTENSIONS_INTERDITES.test(nom);
  });
}

export function brancheDeveloppementValide(siteId: string, branch: string): boolean {
  const prefix = `mgs/development/${siteId}/`;
  return branch.startsWith(prefix) &&
    /^[A-Za-z0-9._/-]+$/.test(branch) &&
    !branch.includes("..") &&
    !branch.endsWith("/") &&
    !branch.includes("//");
}

export function verifierVariablesPreview(envs: unknown): "safe" | "unsafe" | "unknown" {
  if (!Array.isArray(envs) || envs.length >= 100) return "unknown";
  for (const value of envs) {
    if (!value || typeof value !== "object") return "unknown";
    const variable = value as { key?: unknown; type?: unknown; target?: unknown };
    if (
      typeof variable.key !== "string" ||
      !Array.isArray(variable.target) ||
      variable.target.length === 0 ||
      !variable.target.every((target) =>
        target === "production" || target === "preview" || target === "development",
      )
    ) return "unknown";
    const ciblePreview = variable.target.includes("preview") || variable.target.includes("development");
    if (!ciblePreview) continue;

    if (
      CLES_SECRETS_PLATEFORME.has(variable.key) ||
      /(?:secret|token|password|credential|private[_-]?key|database[_-]?url|connection[_-]?string)/i.test(variable.key)
    ) return "unsafe";

    if (variable.type === "plain" || variable.type === "system") continue;
    if (variable.type === "encrypted" && CLES_PUBLIQUES_CHIFFREES.has(variable.key)) continue;
    return "unsafe";
  }
  return "safe";
}
