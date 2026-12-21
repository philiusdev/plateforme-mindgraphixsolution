import type { EntitlementsCms, ModuleCms } from "./agency-shared-contract.ts";

const MODULES_CMS_VALIDES = new Set<ModuleCms>([
  "pages",
  "seo",
  "medias",
  "catalogue",
  "commandes",
  "reglages_boutique",
  "reglages_application",
]);

const LIMITES_CMS_VALIDES = new Set(["pages", "produits", "medias_mo"]);

export type ValidationEntitlementsCms =
  | { ok: true; valeur: EntitlementsCms }
  | { ok: false };

/** Validation runtime partagee par la console, sans valeur par defaut ni quota implicite. */
export function validerEntitlementsCms(brut: unknown): ValidationEntitlementsCms {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return { ok: false };
  const objet = brut as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(objet, "modules") ||
      !Object.prototype.hasOwnProperty.call(objet, "limits")) {
    return { ok: false };
  }
  if (Object.keys(objet).some((cle) => cle !== "modules" && cle !== "limits")) {
    return { ok: false };
  }
  if (!Array.isArray(objet.modules) || !objet.modules.every((module) =>
    typeof module === "string" && MODULES_CMS_VALIDES.has(module as ModuleCms))) {
    return { ok: false };
  }
  if (!objet.limits || typeof objet.limits !== "object" || Array.isArray(objet.limits)) {
    return { ok: false };
  }
  const limites = objet.limits as Record<string, unknown>;
  for (const cle of Object.keys(limites)) {
    if (!LIMITES_CMS_VALIDES.has(cle)) return { ok: false };
  }
  for (const limite of Object.values(limites)) {
    if (typeof limite !== "number" || !Number.isFinite(limite) || limite < 0) {
      return { ok: false };
    }
  }
  return {
    ok: true,
    valeur: {
      modules: [...objet.modules] as ModuleCms[],
      limits: { ...limites } as EntitlementsCms["limits"],
    },
  };
}

export function resumerLimitesCms(entitlements: EntitlementsCms | null | undefined): string[] {
  if (!entitlements || typeof entitlements !== "object") return [];
  const libelles: Record<keyof EntitlementsCms["limits"], string> = {
    pages: "Pages",
    produits: "Produits",
    medias_mo: "Medias (Mo)",
  };
  const resume: string[] = [];
  for (const cle of ["pages", "produits", "medias_mo"] as const) {
    const limite = entitlements.limits?.[cle];
    if (typeof limite === "number" && Number.isFinite(limite) && limite >= 0) {
      resume.push(`${libelles[cle]} : ${limite}`);
    }
  }
  return resume;
}
