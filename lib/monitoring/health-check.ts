/**
 * Verification de sante globale de la plateforme, lue depuis mgs-vps.
 *
 * L'ancienne version lisait Supabase (table `sites`, RPC
 * `api_requete_admise`, file `jobs`) et declarait les prestataires de
 * notification absents d'apres les variables d'environnement de la
 * console. Depuis la bascule, la console ne connait ni la base ni les
 * prestataires : ils vivent chez mgs-vps. Cette verification sonde donc
 * `GET /health` de mgs (`lib/mgs-api/sante.ts`) et distingue, comme la
 * sonde `/api/health`, « mgs ne repond pas » de « mgs repond mais sa base
 * ne repond pas ».
 *
 * Seuls les composants reellement mesures sont listes. Un composant sans
 * source chez mgs (metriques Prometheus, alertes par site, file de jobs)
 * n'est pas invente ici : ses routes repondent 501 explicitement
 * (`lib/mgs-api/endpoint-absent.ts`).
 */

import { sonderMgs } from "@/lib/mgs-api/sante";

/** Statut de sante d'un composant. */
export type SanteComposant = {
  nom: string;
  statut: "ok" | "degrade" | "panne";
  message?: string;
  dernierCheck?: string;
};

/** Resultat global de sante. */
export type SanteGlobale = {
  statut: "ok" | "degrade" | "panne";
  timestamp: string;
  composants: SanteComposant[];
  resume: {
    totalComposants: number;
    composantsEnPanne: number;
    tauxReussiteGlobal: number;
  };
};

/**
 * Verifie la sante des composants mesures par mgs-vps : l'API elle-meme
 * et sa base. Les deux faits sont separes, pour qu'un appelant puisse
 * distinguer une API tombee d'une base tombee sous une API vivante.
 */
export async function verifierSanteGlobale(): Promise<SanteGlobale> {
  const maintenant = new Date().toISOString();
  const composants: SanteComposant[] = [];

  const sonde = await sonderMgs();

  composants.push({
    nom: "api_mgs",
    statut: sonde.disponible ? "ok" : "panne",
    message: sonde.disponible
      ? undefined
      : sonde.raison === "delai"
        ? "L'API mgs n'a pas répondu dans le délai imparti."
        : sonde.raison === "reponse_illisible"
          ? "La réponse de mgs est illisible."
          : "L'API mgs ne répond pas.",
    dernierCheck: maintenant,
  });

  composants.push({
    nom: "base_mgs",
    statut: sonde.base === "up" ? "ok" : sonde.base === "down" ? "panne" : "degrade",
    message:
      sonde.base === "up"
        ? undefined
        : sonde.base === "down"
          ? "La base de mgs ne répond pas."
          : "État de la base non communiqué par mgs.",
    dernierCheck: maintenant,
  });

  const enPanne = composants.filter((c) => c.statut === "panne").length;
  const enDegrade = composants.filter((c) => c.statut === "degrade").length;
  let statutGlobal: "ok" | "degrade" | "panne" = "ok";
  if (enPanne > 0) statutGlobal = "panne";
  else if (enDegrade > 0) statutGlobal = "degrade";

  const tauxReussiteGlobal =
    composants.length === 0
      ? 100
      : Math.round(((composants.length - enPanne) / composants.length) * 100);

  return {
    statut: statutGlobal,
    timestamp: maintenant,
    composants,
    resume: {
      totalComposants: composants.length,
      composantsEnPanne: enPanne,
      tauxReussiteGlobal,
    },
  };
}
