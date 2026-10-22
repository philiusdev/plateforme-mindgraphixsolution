/**
 * Les raccourcis de recherche et la sortie « Echap ».
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * A mille sites, trouver une boutique demande un clic dans le bon champ, sur le
 * bon onglet, a chaque fois. C'est le genre de cout invisible qui fait qu'une
 * console est « lente » alors qu'elle repond en trois cents millisecondes.
 *
 * Le raccourci est resolu par un attribut de donnee plutot que par une reference
 * : le champ de recherche appartient a une primitive d'interface qui genere ses
 * propres identifiants, et l'ecran ne peut donc pas savoir a l'avance quel
 * `id` poser dessus. Chaque panneau pose `data-champ-recherche`, et
 * `CHAMPS_RECHERCHE` fait le lien entre l'onglet ouvert et le champ a viser.
 * C'est un contrat entre deux modules de la meme annee, donc une propriete
 * declaree et documentee plutot qu'un `document.querySelector` diffus dans les
 * panneaux.
 */

import { useEffect } from "react";

import type { Tab } from "./contrat";

/**
 * Champ vise par « / » quand l'onglet ouvert n'a pas le sien.
 *
 * La recherche globale est posee dans l'entete de la console, donc presente sur tous
 * les onglets : c'est ce qui rend le repli possible sans re-rendre quoi que ce
 * soit.
 */
export const CHAMP_RECHERCHE_GLOBALE = "recherche-globale";

/**
 * Champ vise par « / », onglet par onglet.
 *
 * `null` signifie que l'onglet n'a pas de recherche a lancer : « Mon agence »
 * lit sa propre API et « Annonces » n'a rien a filtrer. Le raccourci n'y fait
 * alors rien, plutot que de deplacer le focus vers un champ qui n'existe pas.
 *
 * Les suffixes doivent rester uniques dans un onglet : l'onglet « Clients &
 * sites » affiche deux listes, celle des sites et celle des espaces, et chacune
 * a son champ.
 */
export const CHAMPS_RECHERCHE: Record<Tab, string | null> = {
  home: null,
  sites: "sites",
  agency: null,
  vitrine: null,
  commerce: "espaces-commerce",
  support: "demandes",
  announcements: null,
  billing: "espaces-facturation",
  admins: "espaces-admins",
  client_activity: null,
  // Le journal et le registre ont bien une recherche — `q`, `acteur`, `cible` —
  // mais elle vit DANS leur panneau, sur la ligne des filtres, et pas dans une
  // barre comme celle des sites. Les viser ici demanderait un second attribut
  // pour une seule position dans la page : la touche ramene alors a la
  // recherche globale, qui est le meme besoin a un cran plus large.
  journal: null,
  security: null,
  email_templates: null,
  registre: null,
};

/**
 * Vrai quand la frappe en cours doit rester dans son champ.
 *
 * Le cas le plus evident est le message d'une annonce : y ecrire « a/b » ne doit
 * pas faire sauter le focus dans la recherche. Les `contenteditable` y sont pour
 * la meme raison — la console en a pour les textes riches.
 */
function saisieEnCours(cible: EventTarget | null): boolean {
  if (!(cible instanceof HTMLElement)) return false;
  if (cible.isContentEditable) return true;
  return cible.tagName === "INPUT" || cible.tagName === "TEXTAREA" || cible.tagName === "SELECT";
}

/**
 * Ecouteur de clavier pose une fois par onglet, retire au demontage.
 *
 * L'ecouteur est sur `window` et non sur un champ : « / » doit fonctionner sans
 * avoir clique prealablement dans l'ecran. Il ne fait rien si l'onglet visible
 * n'a pas de champ, et « Echap » ne quitte le champ que si le focus y est deja
 * — sinon il reste disponible pour tout le reste de l'ecran, y compris la boite
 * de confirmation, qui s'en sert pour s'annuler.
 *
 * ---------------------------------------------------------------------------
 * LE REPLI SUR LA RECHERCHE GLOBALE
 * ---------------------------------------------------------------------------
 * Un onglet sans champ a `/` ne doit pas etre un onglet ou `/` ne fait rien :
 * « Mon agence » et « Annonces » se retrouveraient sans moyen de chercher, alors
 * que la console a une recherche qui couvre toute la plateforme. La touche
 * ramene donc au champ de l'onglet quand il existe, et a la recherche globale
 * sinon. Ctrl/Cmd+K vise toujours la recherche globale.
 *
 * C'est aussi ce qui evite deux gestionnaires de la meme touche : la recherche
 * globale ne pose SON raccourci que si le parent ne le fournit pas, et ici il le
 * fournit toujours, puisque ce crochet est pose dans tous les cas.
 */
export function useRaccourciRecherche(tab: Tab, rechercheGlobaleAutorisee = true) {
  useEffect(() => {
    function surTouche(evenement: KeyboardEvent) {
      const champOnglet = CHAMPS_RECHERCHE[tab];
      const raccourciGlobal = evenement.key.toLowerCase() === "k" &&
        (evenement.ctrlKey || evenement.metaKey) &&
        !evenement.altKey;

      if (raccourciGlobal && !rechercheGlobaleAutorisee) return;
      if (!champOnglet && !rechercheGlobaleAutorisee) return;
      const cle = raccourciGlobal
        ? CHAMP_RECHERCHE_GLOBALE
        : champOnglet ?? CHAMP_RECHERCHE_GLOBALE;
      const conteneur = document.querySelector<HTMLElement>(`[data-champ-recherche="${cle}"]`);
      const champ = conteneur?.querySelector<HTMLInputElement>("input[type='search']");
      if (!champ) return;

      if (evenement.key === "Escape") {
        // Le focus doit etre DANS le champ : sans cette garde, « Echap » dans le
        // message d'une annonce viderait la recherche d'un onglet qu'on ne
        // regarde pas.
        if (document.activeElement !== champ) return;
        evenement.preventDefault();
        champ.blur();
        return;
      }

      if (raccourciGlobal) {
        evenement.preventDefault();
        champ.focus();
        champ.select();
        return;
      }

      if (evenement.key !== "/") return;
      if (evenement.ctrlKey || evenement.metaKey || evenement.altKey) return;
      if (saisieEnCours(evenement.target)) return;
      // Un raccourci appele par une touche qu'un lecteur d'ecran simule doit
      // rester sans effet ici : c'est le champ qui recoit le focus, lui.
      evenement.preventDefault();
      champ.focus();
      champ.select();
    }

    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [tab, rechercheGlobaleAutorisee]);
}
