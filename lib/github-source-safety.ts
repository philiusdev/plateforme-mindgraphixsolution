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
/**
 * Cles qui n'appartiennent pas au site mais a la plateforme entiere.
 *
 * Un deploiement de preview construit depuis une branche de developpement
 * tourne avec les variables Preview du projet Vercel. Si l'une de ces cles y
 * figure, une branche non relue peut agir sur toute la plateforme (creer des
 * depots, publier, envoyer des courriels). C'est le seul cas qui bloque une
 * ecriture.
 *
 * Les cles propres au site (`MGS_SITE_KEY`, `MGS_SITE_SECRET`, les valeurs
 * `NEXT_PUBLIC_*`) sont attendues en Preview : un site client a besoin des
 * memes identifiants dans ses apercus, et la route de deploiement ne les
 * accorde qu'en production pour les identifiants sensibles. Les bloquer
 * rendrait l'editeur inutilisable sur tous les sites reels sans rien proteger
 * de plus. Le nom seul ne distingue pas la cle Supabase d'un site de celle de
 * la plateforme : la garantie tient au fait que la plateforme n'injecte jamais
 * ses propres cles dans un projet client.
 */
const CLES_PLATEFORME = /^(?:MGS_GITHUB_TOKEN|MGS_VERCEL_TOKEN|CRON_SECRET|RESEND_API_KEY|WAVE_[A-Z0-9_]+|ORANGE_MONEY_[A-Z0-9_]+)$/;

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
    const variable = value as { key?: unknown; target?: unknown };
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
    if (CLES_PLATEFORME.test(variable.key)) return "unsafe";
  }
  return "safe";
}
