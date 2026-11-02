/**
 * Les etats transverses de l'ecran : messages, confirmations, filtres.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Ces trois machines d'etat etaient ecrites dans le corps de `admin-dashboard`,
 * entre le chargement et le rendu. Les panneaux, eux, en avaient besoin sans
 * jamais devoir connaitre le composant parent : une liste d'espaces doit pouvoir
 * demander « vraiment suspendre celui-ci ? » sans savoir qui affiche la boite.
 * Les sortir donne un contrat — `demander`, `ajouter`, `confirmer` — et supprime
 * la seule raison qui restait de garder la confirmation dans l'ecran.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Ton } from "@/components/ui";

import type { FiltresListe } from "./contrat";

/* ========================================================================= *
 * LES MESSAGES
 * ========================================================================= */

/**
 * Un message de la file. L'`id` est un entier croissant, jamais reutilise : la
 * primitive s'en sert de cle React et de cible d'effacement.
 */
export type Message = { id: number; ton: Ton; texte: string };

/**
 * File de messages, empiles au lieu de se remplacer.
 *
 * Le code d'avant avait un seul `notice` : deux actions successives — traiter un
 * ticket, puis voir echouer une nomination — s'ecrasaient, et l'echec disparaisait
 * derriere la reussite ou l'inverse. Une liste rend les deux, dans l'ordre.
 *
 * Deux regles :
 *
 *   - cinq messages au plus. Au-dela, on n'est plus dans une file de travail
 *     mais dans un journal : les plus anciens partent, les plus recents restent.
 *   - l'effacement reste une decision du parent, jamais une minuterie d'ici.
 *     La primitive sait deja que le ton critique ne disparait pas seul ; deux
 *     minuteries pour le meme message le feraient disparaitre malgre tout.
 */
export function useFileMessages() {
  const [messages, setMessages] = useState<Message[]>([]);
  const compteur = useRef(0);

  // Reference stable : la primitive recharge ses minuteries a chaque rendu
  // qu'elle recoit cette fonction, et une fonction recreee a chaque rendu
  // nettoierait et recreerait ces minuteries en boucle, sans fin.
  const retirer = useCallback((id: number) => {
    setMessages((liste) => liste.filter((message) => message.id !== id));
  }, []);

  const ajouter = useCallback((ton: Ton, texte: string) => {
    if (!texte) return;
    compteur.current += 1;
    setMessages((liste) => [...liste.slice(-4), { id: compteur.current, ton, texte }]);
  }, []);

  return { messages, ajouter, retirer };
}

/* ========================================================================= *
 * LES CONFIRMATIONS
 * ========================================================================= */

/**
 * Ce qu'une action destructive demande avant de s'executer.
 *
 * `action` est une fonction et non une description : la boite de confirmation
 * execute, l'ecran ne fait qu'arbitrer. Une action qui echoue ferme quand meme la
 * boite — le message d'erreur, lui, est dans la file, et disparaitra de lui-meme
 * si c'est une information.
 */
export type DemandeConfirmation = {
  titre: string;
  description?: string;
  libelleConfirmer?: string;
  ton?: Ton;
  saisieRequise?: { libelle: string; valeur: string };
  action: () => unknown;
};

/**
 * Une seule boite de confirmation pour tout l'ecran.
 *
 * Les trois actions qui coutent cher — suspendre un espace, supprimer une
 * annonce, retirer un administrateur — passent par la meme demande. Deux boites
 * ne peuvent donc pas etre ouvertes a la fois, ce qui evite de repondre a deux
 * questions sans savoir laquelle on regarde.
 *
 * `enCours` ferme les sorties de secours pendant l'ecriture : annuler au milieu
 * d'une suspension laisserait l'ecran dans un etat ou l'agent ne sait plus s'il
 * a ecrit. C'est aussi pour cela que `fermer` ne fait rien pendant l'ecriture.
 */
export function useConfirmation() {
  const [demande, setDemande] = useState<DemandeConfirmation | null>(null);
  const [enCours, setEnCours] = useState(false);

  const demander = useCallback((nouvelle: DemandeConfirmation) => setDemande(nouvelle), []);
  const fermer = useCallback(() => setDemande(null), []);

  const confirmer = useCallback(async () => {
    if (!demande || enCours) return;
    setEnCours(true);
    try {
      await demande.action();
    } catch {
      /*
       * Une action qui echoue signale deja son echec : les mutations de cet
       * ecran rendent `true` ou `false` et ajoutent le message au bon endroit.
       * Une exception ici serait donc un double message — une fois ici, une fois
       * dans le `catch` de l'action. La boite se ferme, le message reste.
       */
    } finally {
      setEnCours(false);
      setDemande(null);
    }
  }, [demande, enCours]);

  // Une confirmation encore ouverte quand l'ecran se ferme laisserait la boite
  // suspendue sur la page de reconnexion.
  useEffect(() => () => setDemande(null), []);

  return { demande, enCours, demander, fermer, confirmer };
}

/* ========================================================================= *
 * LES FILTRES
 * ========================================================================= */

/**
 * Un changement de filtre, c'est aussi un retour a la premiere page.
 *
 * Sans cela, un filtre pose sur la page 5 — et la page 5 est la derniere de la
 * liste filtree — affiche un tableau vide, que l'operateur lit comme une panne
 * alors que sa recherche n'a rien trouve. La page demandee est donc toujours
 * la premiere, sauf quand le changement porte lui-meme sur la page.
 */
export function patcherFiltres<T extends string, L extends FiltresListe<T>>(
  actuel: L,
  patch: Partial<L>,
): L {
  return { ...actuel, ...patch, page: patch.page ?? 1 };
}
