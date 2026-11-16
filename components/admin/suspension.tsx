"use client";

/**
 * Suspension de site : motif fermé, inventaire des URL concernées.
 *
 * Un site ne se suspend pas sur un simple « ok » : l'administrateur voit le
 * motif qu'il va graver dans le journal et la liste des URLs qui seront
 * bloquées puis vérifiées par requête HTTP réelle. L'inventaire est lu à
 * l'ouverture de la confirmation ; un échec de lecture n'empêche pas la
 * confirmation, il est annoncé honnêtement.
 */

export const MOTIFS_SUSPENSION = [
  { id: "impaye", libelle: "Impayé" },
  { id: "demande_client", libelle: "Demande du client" },
  { id: "abus", libelle: "Abus" },
  { id: "maintenance", libelle: "Maintenance" },
  { id: "autre", libelle: "Autre" },
] as const;

export const LIBELLE_MOTIF_SUSPENSION = "Motif de la suspension (obligatoire)";
export const LIBELLE_COMMENTAIRE_SUSPENSION = "Commentaire (facultatif)";
export const LIBELLE_APERCU_SUSPENSION = "URLs qui seront bloquées et vérifiées :";

export type InventaireSuspension = { lignes: string[]; enChargement?: boolean };

export async function inventaireSuspension(siteId: string): Promise<InventaireSuspension> {
  try {
    const response = await fetch(`/api/admin/sites/archive?site_id=${encodeURIComponent(siteId)}`, {
      headers: { accept: "application/json" },
    });
    const data = (await response.json().catch(() => null)) as { urls?: { url?: string }[] } | null;
    if (!response.ok || !Array.isArray(data?.urls)) {
      return { lignes: ["Inventaire indisponible — la suspension vérifiera chaque URL qu’elle connaît."] };
    }
    const urls = data.urls
      .map((entree) => (typeof entree?.url === "string" ? entree.url : null))
      .filter((url): url is string => url !== null);
    return { lignes: urls };
  } catch {
    return { lignes: ["Inventaire indisponible — la suspension vérifiera chaque URL qu’elle connaît."] };
  }
}
