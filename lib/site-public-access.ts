export const TYPES_PROTECTION_VERCEL = [
  "all",
  "preview",
  "prod_deployment_urls_and_all_previews",
  "all_except_custom_domains",
] as const;

export type ProtectionVercel = { deploymentType: (typeof TYPES_PROTECTION_VERCEL)[number] };

function estTypeProtectionVercel(valeur: string): valeur is ProtectionVercel["deploymentType"] {
  return TYPES_PROTECTION_VERCEL.some((type) => type === valeur);
}

export function lireProtectionVercel(valeur: unknown):
  | { valide: true; protection: ProtectionVercel | null }
  | { valide: false } {
  if (valeur === null || valeur === undefined) return { valide: true, protection: null };
  if (!valeur || typeof valeur !== "object" || Array.isArray(valeur)) return { valide: false };
  if (!("deploymentType" in valeur)) return { valide: false };

  const deploymentType = valeur.deploymentType;
  if (typeof deploymentType !== "string" || !estTypeProtectionVercel(deploymentType)) {
    return { valide: false };
  }
  return { valide: true, protection: { deploymentType } };
}

export function protectionVercelIdentique(
  gauche: ProtectionVercel | null,
  droite: ProtectionVercel | null,
): boolean {
  return gauche?.deploymentType === droite?.deploymentType;
}

export function lireCodeErreurVercel(valeur: unknown): string | null {
  if (!valeur || typeof valeur !== "object" || Array.isArray(valeur) || !("error" in valeur)) return null;
  const erreur = valeur.error;
  if (!erreur || typeof erreur !== "object" || Array.isArray(erreur) || !("code" in erreur)) return null;
  const code = erreur.code;
  return typeof code === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(code) ? code : null;
}

export const PROTECTION_VERCEL_TOUT: ProtectionVercel = { deploymentType: "all" };
