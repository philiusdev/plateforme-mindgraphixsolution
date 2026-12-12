/**
 * Parametres de la lecture des factures impayees, recherche comprise.
 *
 * Le serveur filtre les factures impayees par numero ou nom d'espace quand
 * `factures_q` est present, avant pagination : la page et le total renvoyes
 * sont donc ceux du resultat filtre. Sans le parametre, la lecture rend la
 * liste non filtree, comme avant cette recherche. La somme globale de la
 * dette ne passe pas ici : elle reste le total de toute la dette, jamais
 * celui du filtre.
 *
 * La borne de texte est celle des autres recherches de la console
 * (`bornerRecherche`, `RECHERCHE_MAX` dans `contrat.ts`) : une saisie plus
 * longue serait refusee par l'API au lieu d'etre coupee ici. `billing_taille`
 * est borne a 100, comme le serveur.
 */

import { bornerRecherche } from "./contrat.ts";

/** Taille maximale d'une page de factures, la borne relue cote serveur. */
export const TAILLE_FACTURES_MAX = 100;

/**
 * Recherche normalisee : espaces retires, puis bornee.
 *
 * Borner apres le trim garde les `RECHERCHE_MAX` caracteres utiles : une
 * saisie precedee d'espaces ne perd pas son debut de numero.
 */
export function normaliserRechercheFactures(valeur: string): string {
  return bornerRecherche(valeur.trim());
}

/**
 * Les parametres de `GET /api/admin?sections=billing`, et rien d'autre.
 *
 * `factures_q` n'est pose que si la recherche normalisee est non vide : un
 * parametre vide demanderait au serveur de filtrer sur rien, et une lecture
 * sans recherche doit rester identique a celle d'avant.
 */
export function construireParametresFactures({
  page,
  taille,
  recherche,
}: {
  page: number;
  taille: number;
  recherche: string;
}): URLSearchParams {
  const pageBornee = Math.max(1, Math.trunc(page) || 1);
  const tailleBornee = Math.min(TAILLE_FACTURES_MAX, Math.max(1, Math.trunc(taille) || 20));
  const parametres = new URLSearchParams();
  parametres.set("sections", "billing");
  parametres.set("billing_page", String(pageBornee));
  parametres.set("billing_taille", String(tailleBornee));
  const rechercheNormalisee = normaliserRechercheFactures(recherche);
  if (rechercheNormalisee) parametres.set("factures_q", rechercheNormalisee);
  return parametres;
}
