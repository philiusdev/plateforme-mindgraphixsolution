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

import { useEffect, useRef } from "react";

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
  resume: null,
  sites: "sites",
  realisations: null,
  clients: "clients",
  development: null,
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
  registre: null,
  // Le panneau des propositions n'a pas de champ de recherche : la liste se lit
  // en entier, et « / » reste lie a la recherche globale.
  propositions: null,
  guide: null,
  espace_client: "espace-client-recherche",
};

/* ========================================================================= *
 * LES RACCOURCIS D'ONGLET
 * ========================================================================= */

/**
 * La position d'un onglet vise par « Alt + 1 » a « Alt + 9 ».
 *
 * La position est zero-basee : « Alt + 1 » vise le PREMIER onglet visible, pas
 * l'onglet qui l'annoncerait. Les onglets visibles sont la verite de la
 * navigation, pas ceux declares : un role restreint voit une liste plus
 * courte, et le raccourci doit suivre la liste qu'il affiche.
 *
 * La lettre porte par `code`, et non par `key` : la seule facon d'etre
 * independante de la disposition. Sur un clavier AZERTY, la touche du chiffre
 * 1 sans Maj produit `&`, et sur macOS Alt+1 produit `i` : ni l'un ni l'autre
 * ne dit « chiffre un ». `Digit1` le dit toujours, quel que soit le clavier.
 * `null` pour chaque code qui ne vise pas un onglet.
 */
export function positionRaccourciOnglet(code: string): number | null {
  const chiffre = /^Digit([1-9])$/.exec(code)?.[1];
  return chiffre === undefined ? null : Number(chiffre) - 1;
}

/** Le raccourci, tel qu'un titre de bouton le nomme. */
export function hintRaccourciOnglet(position: number): string | null {
  return position < 9 ? `Alt+${position + 1}` : null;
}

/**
 * Les raccourcis d'onglet, poses une fois pour la console.
 *
 * `visibles` est le jeu reellement affiche : le raccourci ne saute PAS au
 * dixieme onglet quand il n'en voit que sept. `preventDefault` evite qu'un
 * navigateur attribue « Alt + chiffre » a autre chose, et la garde
 * `saisieEnCours` evite qu'un trappeur de special caractere tape dans un champ
 * fasse bouger la console : sur macOS, Option+1 dans un champ ecrit un
 * caractere, et quitter le champ serait un vol de saisie.
 */
export function useRaccourcisOnglets<Onglet extends string>(
  visibles: readonly { id: Onglet }[],
  onChange: (onglet: Onglet) => void,
) {
  useEffect(() => {
    function surTouche(evenement: KeyboardEvent) {
      if (!evenement.altKey || evenement.ctrlKey || evenement.metaKey || evenement.shiftKey) return;
      // AltGr produit Ctrl+Alt sur Windows, deja exclu ci-dessus : le reste du
      // clavier tape ses caracteres normalement dans un champ.
      if (saisieEnCours(evenement.target) || dialogueModalOuvert()) return;
      const position = positionRaccourciOnglet(evenement.code);
      if (position === null) return;
      const cible = visibles[position];
      if (!cible) return;
      evenement.preventDefault();
      onChange(cible.id);
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [visibles, onChange]);
}

/* ========================================================================= *
 * L'AIDE DES RACCOURCIS
 * ========================================================================= */

/**
 * La touche qui demande l'aide.
 *
 * « ? » est le caractere produit par `Maj + /` sur un clavier QWERTY et par la
 * touche dediee sur un clavier AZERTY ; `key` porte le caractere final, donc
 * cette regle suit les deux dispositions sans connaitre leur geometrie.
 *
 * Les modificateurs de commande sont exclus : `Ctrl + ?` et `Cmd + ?` sont des
 * raccourcis de navigateur ou de systeme, pas une demande d'aide de la console.
 */
export function estToucheAide(touche: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): boolean {
  return touche.key === "?" && !touche.ctrlKey && !touche.metaKey && !touche.altKey;
}

/**
 * « ? » ouvre l'aide, sauf pendant une saisie.
 *
 * La garde de saisie est la meme que pour les raccourcis d'onglet : dans un
 * message d'annonce, « ? » est un point d'interrogation, pas une commande. Le
 * bouton de l'entete reste disponible pour les personnes qui ne connaissent pas
 * la touche, et c'est lui qui rend le raccourci decouvrable.
 */
export function useRaccourciAide(onAide: () => void) {
  useEffect(() => {
    function surTouche(evenement: KeyboardEvent) {
      if (!estToucheAide(evenement)) return;
      if (saisieEnCours(evenement.target)) return;
      evenement.preventDefault();
      onAide();
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [onAide]);
}

/** Vrai quand une boite modale capture deja le clavier. */
export function dialogueModalOuvert(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]'));
}

/* ========================================================================= *
 * LE RACCOURCI D'ACTUALISATION
 * ========================================================================= */

/**
 * « R » relit l'onglet ouvert.
 *
 * L'actualisation est le geste le plus repete de la console : le bouton est la,
 * mais revenir a la souris pour verifier un chiffre coupe une lecture en cours.
 * La touche porte sur `key` et non sur `code`, comme « ? » : elle suit la
 * disposition du clavier et se lit « r » sur AZERTY comme sur QWERTY.
 *
 * Maj est exclue : « Maj + R » est une lettre majuscule, pas une commande, et
 * les modificateurs de commande sont laisses au navigateur. La repetition de
 * touche est ignoree : une touche maintenue ne doit pas enchainer les lectures.
 */
export function estToucheActualiser(touche: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  return touche.key.toLowerCase() === "r"
    && !touche.ctrlKey
    && !touche.metaKey
    && !touche.altKey
    && !touche.shiftKey;
}

/**
 * Pose « R », et se met en pause pendant une saisie, une modale ou une lecture.
 *
 * `actif` vient du parent : une relecture deja en vol, une ecriture ou une
 * confirmation ouverte rendent la touche sans effet. Le rappel vit dans une
 * reference pour que l'ecouteur ne se reinstalle pas a chaque rendu.
 */
export function useRaccourciActualiser(onActualiser: () => void, actif = true) {
  const rappel = useRef(onActualiser);
  useEffect(() => {
    rappel.current = onActualiser;
  }, [onActualiser]);

  useEffect(() => {
    if (!actif) return;
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.repeat) return;
      if (!estToucheActualiser(evenement)) return;
      if (saisieEnCours(evenement.target)) return;
      if (dialogueModalOuvert()) return;
      evenement.preventDefault();
      rappel.current();
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [actif]);
}

/**
 * Vrai quand la frappe en cours doit rester dans son champ.
 *
 * Le cas le plus evident est le message d'une annonce : y ecrire « a/b » ne doit
 * pas faire sauter le focus dans la recherche. Les `contenteditable` y sont pour
 * la meme raison — la console en a pour les textes riches.
 */
export function saisieEnCours(cible: EventTarget | null): boolean {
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
      if (dialogueModalOuvert()) return;
      const champOnglet = CHAMPS_RECHERCHE[tab];
      const raccourciGlobal = evenement.key.toLowerCase() === "k" &&
        (evenement.ctrlKey || evenement.metaKey) &&
        !evenement.altKey &&
        !evenement.shiftKey;

      if (raccourciGlobal && !rechercheGlobaleAutorisee) return;
      if (!champOnglet && !rechercheGlobaleAutorisee) return;
      if (evenement.key !== "Escape" && saisieEnCours(evenement.target)) return;
      const cle = raccourciGlobal
        ? CHAMP_RECHERCHE_GLOBALE
        : champOnglet ?? CHAMP_RECHERCHE_GLOBALE;
      const chercherChamp = (cleVisee: string) =>
        document
          .querySelector<HTMLElement>(`[data-champ-recherche="${cleVisee}"]`)
          ?.querySelector<HTMLInputElement>("input[type='search']") ?? null;
      let champ = chercherChamp(cle);
      // Repli : un champ d'onglet declare mais absent du panneau affiche (vue
      // secondaire non rendue, panneau non monte) ne doit pas rendre la touche
      // muette alors que la recherche globale est presente dans l'entete.
      if (!champ && cle !== CHAMP_RECHERCHE_GLOBALE && rechercheGlobaleAutorisee) {
        champ = chercherChamp(CHAMP_RECHERCHE_GLOBALE);
      }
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

/**
 * La touche qui ouvre la palette de commandes.
 *
 * Ctrl/Cmd + Maj + K, sans Alt. Elle suit la meme logique que la recherche
 * globale (Ctrl/Cmd + K) mais ajoute Maj pour ne pas entrer en conflit avec
 * le champ de recherche globale : les deux cohabitent dans le meme ecran.
 *
 * La combinaison porte sur `key`, pas sur `code` : elle doit fonctionner sur
 * toutes les dispositions, et « k » est la lettre finale dans tous les cas.
 */
export function estTouchePalette(touche: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    touche.key.toLowerCase() === "k" &&
    (touche.ctrlKey || touche.metaKey) &&
    touche.shiftKey &&
    !touche.altKey
  );
}

/**
 * Touche pour activer/couper le son des alertes (M seul, sans modificateur).
 */
export function estToucheSon(touche: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    touche.key.toLowerCase() === "m" &&
    !touche.ctrlKey &&
    !touche.metaKey &&
    !touche.shiftKey &&
    !touche.altKey
  );
}

/**
 * Touche pour ouvrir le diagnostic de sante (H seul, sans modificateur).
 *
 * Meme pattern que « R », « F » et « M » : une lettre seule, sans modificateur
 * de commande, ignoree pendant une saisie ou sous une modale par l'ecouteur
 * du tableau de bord. La pastille de sante de l'entete reste le bouton
 * decouvrable correspondant.
 */
export function estToucheSante(touche: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    touche.key.toLowerCase() === "h" &&
    !touche.ctrlKey &&
    !touche.metaKey &&
    !touche.shiftKey &&
    !touche.altKey
  );
}

/**
 * Touche pour basculer le plein écran (F seul, sans modificateur).
 */
export function estTouchePleinEcran(touche: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    touche.key.toLowerCase() === "f" &&
    !touche.ctrlKey &&
    !touche.metaKey &&
    !touche.shiftKey &&
    !touche.altKey
  );
}
