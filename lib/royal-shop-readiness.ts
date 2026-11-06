import { z } from "zod";

const reponseSonde = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.literal("royal-shop"),
  database: z.enum(["ok", "unavailable", "not_configured"]),
  checks: z.object({
    catalog: z.enum(["ok", "empty"]),
    payments: z.enum(["ok", "missing"]),
    pickup: z.enum(["ok", "missing"]),
    intercityShipping: z.enum(["ok", "missing"]),
  }).optional(),
  counts: z.object({
    inStockProducts: z.number().int().nonnegative().optional(),
    activePaymentMethods: z.number().int().nonnegative().optional(),
    sellerCities: z.number().int().nonnegative().optional(),
    activeTransporters: z.number().int().nonnegative().optional(),
  }).optional(),
});

const controles = [
  { cle: "catalog", nom: "Catalogue" },
  { cle: "payments", nom: "Paiements" },
  { cle: "pickup", nom: "Retrait en boutique" },
  { cle: "intercityShipping", nom: "Transport interurbain" },
] as const;

export type DiagnosticRoyalShop = {
  status: "ok" | "degrade" | "indisponible";
  resume: string;
  duree_ms: number;
  controles: { nom: string; ok: boolean; detail: string }[];
};

const schemaDiagnostic = z.object({
  status: z.enum(["ok", "degrade", "indisponible"]),
  resume: z.string(),
  duree_ms: z.number().int().nonnegative(),
  controles: z.array(z.object({
    nom: z.string(),
    ok: z.boolean(),
    detail: z.string(),
  })),
});

export function lireReponseDiagnosticRoyalShop(valeur: unknown): DiagnosticRoyalShop | null {
  const resultat = schemaDiagnostic.safeParse(valeur);
  return resultat.success ? resultat.data : null;
}

export function lireDiagnosticRoyalShop(
  valeur: unknown,
  dureeMs: number,
): DiagnosticRoyalShop | null {
  const resultat = reponseSonde.safeParse(valeur);
  if (!resultat.success) return null;

  const sonde = resultat.data;
  if (sonde.database !== "ok" || !sonde.checks) {
    return {
      status: "indisponible",
      resume: sonde.database !== "ok"
        ? sonde.database === "not_configured"
          ? "La base de données de Royal Shop n’est pas configurée."
          : "La base de données de Royal Shop est inaccessible."
        : "Le diagnostic métier de Royal Shop est incomplet.",
      duree_ms: dureeMs,
      controles: [],
    };
  }

  const controlesLus = controles.map(({ cle, nom }) => {
    const operationnel = sonde.checks?.[cle] === "ok";
    const quantite = cle === "catalog"
      ? sonde.counts?.inStockProducts
      : cle === "payments"
        ? sonde.counts?.activePaymentMethods
        : cle === "pickup"
          ? sonde.counts?.sellerCities
          : sonde.counts?.activeTransporters;
    const detail = operationnel
      ? cle === "catalog"
        ? quantite === undefined
          ? "Des produits sont en stock."
          : `${quantite} produit${quantite > 1 ? "s" : ""} actif${quantite > 1 ? "s" : ""} en stock.`
        : cle === "payments"
          ? quantite === undefined
            ? "Un moyen de paiement est actif."
            : `${quantite} moyen${quantite > 1 ? "s" : ""} de paiement${quantite > 1 ? "s" : ""} actif${quantite > 1 ? "s" : ""}.`
          : cle === "pickup"
            ? "Une ville de retrait est configurée."
            : quantite === undefined
              ? "Un transporteur est actif."
              : `${quantite} transporteur${quantite > 1 ? "s" : ""} actif${quantite > 1 ? "s" : ""}.`
      : cle === "catalog"
        ? `Aucun produit actif en stock${quantite === undefined ? "." : ` (${quantite}).`}`
        : cle === "payments"
          ? `Aucun moyen de paiement actif${quantite === undefined ? "." : ` (${quantite}).`}`
          : cle === "pickup"
            ? quantite === undefined || quantite === 0
              ? "Aucune ville de retrait active."
              : `Configuration de retrait invalide : ${quantite} villes actives au lieu d’une.`
            : `Aucun transporteur actif${quantite === undefined ? "." : ` (${quantite}).`}`;
    return {
      nom,
      ok: operationnel,
      detail,
    };
  });
  const problemes = controlesLus.filter((controle) => !controle.ok);

  return {
    status: sonde.status === "ok" && problemes.length === 0 ? "ok" : "degrade",
    resume: problemes.length
      ? `Royal Shop dégradée : ${problemes.map((probleme) => probleme.detail).join(" ")}`
      : "Royal Shop opérationnelle.",
    duree_ms: dureeMs,
    controles: controlesLus,
  };
}

export function verifierPageConnexionRoyalShop(statusHttp: number, contenu: string) {
  const erreurServeurRsc = /(?:^|\n|\\n)\d+:E\{/.test(contenu);
  const ok = statusHttp >= 200 && statusHttp < 300 && !erreurServeurRsc;
  return {
    nom: "Page de connexion",
    ok,
    detail: ok
      ? "La page de connexion se rend sans erreur serveur."
      : erreurServeurRsc
        ? "La page renvoie une erreur de rendu serveur, même si HTTP répond 200."
        : `La page de connexion répond avec HTTP ${statusHttp}.`,
  };
}

export function verifierBoutonAgenceRoyalShop(statusHttp: number, contenu: string) {
  if (statusHttp < 200 || statusHttp >= 300) {
    return {
      nom: "Bouton Mon agence",
      ok: false,
      detail: `La page d’accueil répond avec HTTP ${statusHttp}.`,
    };
  }

  const present = /data-agency-floating-button=["']true["']/.test(contenu);
  return {
    nom: "Bouton Mon agence",
    ok: present,
    detail: present
      ? "Le bouton Mon agence est présent sur la page d’accueil."
      : "Le bouton Mon agence est absent de la page d’accueil.",
  };
}
