// Génération de rapports analytics.
//
// Produit des synthèses d'activité (volumes, taux de conversion, revenus)
// à partir des événements trackés.

import type { SupabaseClient } from "@supabase/supabase-js";

import { serialiserLigneCsv } from "../admin-csv.ts";

/** Rapport d'activité synthétique. */
export type RapportActivite = {
  periode: { debut: string; fin: string };
  demandes: {
    total: number;
    parStatut: Record<string, number>;
  };
  devis: {
    envoyes: number;
    acceptes: number;
    refuses: number;
    tauxConversion: number;
  };
  paiements: {
    totalMontant: number;
    devise: string;
    count: number;
  };
  abonnements: {
    actifs: number;
    expires: number;
  };
};

/**
 * Génère un rapport d'activité pour une période donnée.
 */
export async function genererRapportActivite(
  supabase: SupabaseClient,
  dateDebut: string,
  dateFin: string,
  siteId?: string,
): Promise<{ rapport: RapportActivite; error: string | null }> {
  let requete = supabase
    .from("evenements_analytics")
    .select("type,donnees,created_at,site_id")
    .gte("created_at", dateDebut)
    .lte("created_at", dateFin)
    .order("created_at", { ascending: true });

  if (siteId) requete = requete.eq("site_id", siteId);

  const { data: evenements, error } = await requete;

  if (error) {
    return { rapport: null as unknown as RapportActivite, error: error.message };
  }

  const liste = evenements ?? [];

  const demandesCreees = liste.filter((e: any) => e.type === "demande_creee");
  const devisEnvoyes = liste.filter((e: any) => e.type === "devis_envoye");
  const devisAcceptes = liste.filter((e: any) => e.type === "demande_acceptee");
  const devisRefuses = liste.filter((e: any) => e.type === "demande_refusee");
  const paiements = liste.filter((e: any) => e.type === "paiement_effectue");
  const abonnementsActifs = liste.filter((e: any) => e.type === "abonnement_actif");
  const abonnementsExpires = liste.filter((e: any) => e.type === "abonnement_expire");

  const parStatut: Record<string, number> = {};
  for (const d of demandesCreees) {
    const statut = (d.donnees as unknown as { statut?: string })?.statut ?? "inconnu";
    parStatut[statut] = (parStatut[statut] ?? 0) + 1;
  }

  const totalMontant = paiements.reduce(
    (acc: number, p: any) => acc + Number((p.donnees as unknown as { montant?: number })?.montant ?? 0),
    0,
  );

  const tauxConversion =
    devisEnvoyes.length > 0
      ? Math.round((devisAcceptes.length / devisEnvoyes.length) * 100 * 100) / 100
      : 0;

  return {
    rapport: {
      periode: { debut: dateDebut, fin: dateFin },
      demandes: {
        total: demandesCreees.length,
        parStatut,
      },
      devis: {
        envoyes: devisEnvoyes.length,
        acceptes: devisAcceptes.length,
        refuses: devisRefuses.length,
        tauxConversion,
      },
      paiements: {
        totalMontant,
        devise: "XOF",
        count: paiements.length,
      },
      abonnements: {
        actifs: abonnementsActifs.length,
        expires: abonnementsExpires.length,
      },
    },
    error: null,
  };
}

/**
 * Exporte un rapport au format CSV.
 *
 * Chaque cellule passe par le neutraliseur commun : un statut ou une
 * etiquette commencant par `= + - @` ne devient pas une formule.
 */
export function exporterRapportCSV(rapport: RapportActivite): string {
  const lignes: string[] = [];
  lignes.push(serialiserLigneCsv(["Métrique", "Valeur"]));
  lignes.push(serialiserLigneCsv(["Période début", rapport.periode.debut]));
  lignes.push(serialiserLigneCsv(["Période fin", rapport.periode.fin]));
  lignes.push(serialiserLigneCsv(["Demandes totales", rapport.demandes.total]));
  for (const [statut, count] of Object.entries(rapport.demandes.parStatut)) {
    lignes.push(serialiserLigneCsv([`Demandes - ${statut}`, count]));
  }
  lignes.push(serialiserLigneCsv(["Devis envoyés", rapport.devis.envoyes]));
  lignes.push(serialiserLigneCsv(["Devis acceptés", rapport.devis.acceptes]));
  lignes.push(serialiserLigneCsv(["Devis refusés", rapport.devis.refuses]));
  lignes.push(serialiserLigneCsv(["Taux de conversion (%)", rapport.devis.tauxConversion]));
  lignes.push(serialiserLigneCsv(["Paiements totaux (XOF)", rapport.paiements.totalMontant]));
  lignes.push(serialiserLigneCsv(["Nombre de paiements", rapport.paiements.count]));
  lignes.push(serialiserLigneCsv(["Abonnements actifs", rapport.abonnements.actifs]));
  lignes.push(serialiserLigneCsv(["Abonnements expirés", rapport.abonnements.expires]));
  return "\uFEFF" + `${lignes.join("\r\n")}`;
}
