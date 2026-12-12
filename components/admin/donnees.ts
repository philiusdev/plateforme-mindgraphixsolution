/**
 * La lecture de l'ecran : une URL, un abort, une fusion.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * `charger()` etait une fermeture de 40 lignes au milieu d'un composant de 900
 * lignes, qui faisait quatre choses distinctes : fabriquer l'URL, annuler la
 * relecture precedente, lire les sections et fusionner le resultat avec ce qui
 * etait deja a l'ecran. Ces quatre choses n'ont de sens qu'ensemble, mais
 * aucune ne depend du rendu : les sortir rend le composant lisible, et rend
 * testable la seule partie qui a vraiment une logique.
 *
 * La session vit dans un cookie `httpOnly` : le navigateur ne la lit pas et n'a
 * donc aucun jeton a envoyer. `/api/admin` lit le cookie et le navigateur le
 * joint automatiquement a la requete. C'est ce qui rend la session insensible au
 * vol par un script injecte dans la page.
 */

import type { Dashboard, FiltresDevis, FiltresEspaces, FiltresSites, FiltresTickets, Section } from "./contrat";

/** Les deux listes paginees de l'ecran, dans l'etat ou elles sont envoyees. */
export type FiltresEcran = {
  sites: FiltresSites;
  espaces: FiltresEspaces;
  leads: FiltresDevis;
  tickets: FiltresTickets;
};

/**
 * Les filtres dans l'URL de l'API, et rien d'autre.
 *
 * Le tri y entre avec le reste : il fait partie des filtres, il survit donc a
 * un changement d'onglet de la meme facon qu'une recherche, et il se relit avec
 * la page qu'il decrit. Une liste triee par « Dernier appel » puis revenue a son
 * ordre par defaut au changement d'onglet serait un bug d'etat, pas un detail
 * d'affichage. Les parametres des deux files — `q`, `statut`, `priorite`,
 * `attribution` — partent sur le meme principe : ils qualifient la lecture,
 * ils survivent a la relecture des mesures et disparaissent avec « Effacer ».
 */
export function construireParametres({ sites, espaces, leads, tickets }: FiltresEcran): URLSearchParams {
  const parametres = new URLSearchParams();
  parametres.set("sites_page", String(sites.page));
  parametres.set("sites_taille", String(sites.taille));
  parametres.set("sites_archive", sites.archive);
  if (sites.saisie) parametres.set("sites_q", sites.saisie);
  if (sites.etat) parametres.set("sites_statut", sites.etat);
  // Filtres Type et Liaison : le serveur filtre avant pagination. Le nom
  // prefixe (`sites_type`, `sites_liaison`) suit les autres parametres de la
  // section ; le nom court du contrat (`type`, `liaison`) est envoye aussi,
  // les deux lectures etant consommees defensivement cote API.
  if (sites.type) {
    parametres.set("sites_type", sites.type);
    parametres.set("type", sites.type);
  }
  if (sites.liaison) {
    parametres.set("sites_liaison", sites.liaison);
    parametres.set("liaison", sites.liaison);
  }
  parametres.set("sites_tri", sites.tri);
  parametres.set("sites_sens", sites.sens);
  parametres.set("tenants_page", String(espaces.page));
  parametres.set("tenants_taille", String(espaces.taille));
  if (espaces.saisie) parametres.set("tenants_q", espaces.saisie);
  if (espaces.etat) parametres.set("tenants_statut", espaces.etat);
  parametres.set("tenants_tri", espaces.tri);
  parametres.set("tenants_sens", espaces.sens);
  parametres.set("leads_page", String(leads.page));
  parametres.set("leads_taille", String(leads.taille));
  parametres.set("leads_archive", leads.archive);
  if (leads.q) parametres.set("leads_q", leads.q);
  if (leads.statut) parametres.set("leads_statut", leads.statut);
  parametres.set("tickets_page", String(tickets.page));
  parametres.set("tickets_taille", String(tickets.taille));
  parametres.set("tickets_archive", tickets.archive);
  if (tickets.q) parametres.set("tickets_q", tickets.q);
  if (tickets.statut) parametres.set("tickets_statut", tickets.statut);
  if (tickets.priorite) parametres.set("tickets_priorite", tickets.priorite);
  if (tickets.attribution) parametres.set("tickets_responsable", tickets.attribution);
  return parametres;
}

/**
 * Page dans les bornes du serveur.
 *
 * Une page superieure au nombre de pages n'est pas une erreur cote serveur :
 * elle est ignoree et la reponse revient vide, donc l'ecran afficherait un
 * tableau sans ligne et une pagination a la page 87 de 3. La page est ramenee
 * ici avant d'etre demandee.
 */
export function bornerPage(page: number, pages: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(1, Math.trunc(page)), Math.max(1, pages));
}

/**
 * Ce que la reponse dit de la session.
 *
 * Distinguees explicitement plutot que par un `status` a tester deux fois : un
 * 401 et une erreur de lecture n'ont pas les memes consequences sur l'ecran —
 * le premier vide le tableau de bord et affiche la page de reconnexion, le
 * second laisse la derniere liste affichee et ajoute un message.
 */
export type ReponseChargement =
  | { ok: true; corps: Partial<Dashboard> }
  | { ok: false; sessionExpiree: true }
  | { ok: false; sessionExpiree?: false; message: string };

/**
 * Lit des sections et rend le corps brut, sans rien interpreter.
 *
 * Ne leve rien pour une erreur de reponse : une reponse en erreur est un
 * resultat, pas une exception, et la decision — message a l'ecran, session
 * expiree, sections conservees — appartient a l'appelant. Seules les erreurs
 * reseau remontent, pour que l'appelant puisse les distinguer d'un refus du
 * serveur.
 */
export async function demanderSections(
  filtres: FiltresEcran,
  sections: Section[] | undefined,
  signal: AbortSignal,
  selection?: { famille: "devis" | "tickets"; id: string },
): Promise<ReponseChargement> {
  const parametres = construireParametres(filtres);
  if (selection?.famille === "devis") {
    // La fiche exacte demandee par la recherche globale ne doit pas etre
    // masquee par les filtres poses entre-temps sur la file.
    parametres.set("leads_page", "1");
    parametres.set("leads_taille", "1");
    parametres.set("leads_archive", "tous");
    parametres.set("leads_id", selection.id);
    parametres.delete("leads_q");
    parametres.delete("leads_statut");
  } else if (selection?.famille === "tickets") {
    parametres.set("tickets_page", "1");
    parametres.set("tickets_taille", "1");
    parametres.set("tickets_archive", "tous");
    parametres.set("tickets_id", selection.id);
    parametres.delete("tickets_q");
    parametres.delete("tickets_statut");
    parametres.delete("tickets_priorite");
    parametres.delete("tickets_responsable");
  }
  if (sections) parametres.set("sections", sections.join(","));

  const response = await fetch(`/api/admin?${parametres.toString()}`, { cache: "no-store", signal });
  const resultat = await response.json().catch(() => null);

  if (response.status === 401) return { ok: false, sessionExpiree: true };
  if (!response.ok) {
    const message = typeof resultat?.error === "string" ? resultat.error : "Impossible de charger le tableau de bord.";
    return { ok: false, message };
  }
  return { ok: true, corps: (resultat ?? {}) as Partial<Dashboard> };
}
