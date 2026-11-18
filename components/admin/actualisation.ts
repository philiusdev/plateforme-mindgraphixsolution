/**
 * L'actualisation automatique du centre de contrôle.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Le bandeau de mesures est vrai à la seconde où il est lu, et faux une minute
 * plus tard : une console ouverte en arrière-plan pendant que le courrier
 * arrive afficherait « 0 ticket ouvert » sur un litige récemment rentré, et
 * l'opérateur ne le saurait que par un rechargement manuel qu'il oublie.
 *
 * La solution est une bascule, PAS une minuterie permanente : une relecture
 * tourne des sondes de joignabilité sur la page des sites affichée, et une
 * console restée ouverte toute la nuit n'a pas à en payer douze cents. Le
 * choix appartient à l'opérateur, avec une échéance affichée pour qu'il voie
 * que la promesse est tenue.
 *
 * Trois gardes, dans cet ordre :
 *
 *   - la bascule est activée ;
 *   - l'onglet du navigateur est visible : relire ce que personne ne regarde
 *     c'est une requête pour rien, et le temps ne court donc pas ;
 *   - aucune écriture ni lecture n'est en cours : relire au milieu d'un
 *     changement de statut livrerait un écran mélangé, et une échéance flanquée
 *     pendant une écriture est reportée au cycle suivant, pas rattrapée.
 *
 * Le pas de minuterie est une fonction pure, testée (`actualisation.test`), et
 * la React n'en porte que l'horloge : un `setInterval` par seconde, une
 * référence stable pour le rappel, et un état d'affichage remis à zéro à
 * l'extinction de la bascule.
 */

import { useEffect, useRef, useState } from "react";

/** Cadence de la relecture automatique. Une minute, pas moins : la sonde de
 * joignabilité de chaque site affiché tourne à chaque lecture. */
export const INTERVALLE_AUTO_S = 60;
export const INTERVALLES_AUTO_DISPONIBLES = [15, 30, 60, 120] as const;
export type IntervalleAuto = (typeof INTERVALLES_AUTO_DISPONIBLES)[number];

export const CLE_AUTO_INTERVALLE = "mgs.centre-controle.auto-intervalle";

export function lireIntervalleAuto(): IntervalleAuto {
  if (typeof window === "undefined") return INTERVALLE_AUTO_S;
  try {
    const val = Number(window.localStorage.getItem(CLE_AUTO_INTERVALLE));
    if (INTERVALLES_AUTO_DISPONIBLES.includes(val as IntervalleAuto)) {
      return val as IntervalleAuto;
    }
  } catch {
    // ignore
    /* volontaire : best-effort */
    console.debug("[actualisation] Intervalle d’auto-lecture illisible ; intervalle par défaut appliqué.");
  }
  return INTERVALLE_AUTO_S;
}

export function ecrireIntervalleAuto(valeur: IntervalleAuto): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLE_AUTO_INTERVALLE, String(valeur));
  } catch {
    // ignore
    /* volontaire : best-effort */
    console.debug("[actualisation] Intervalle d’auto-lecture non enregistré ; stockage indisponible.");
  }
}

/**
 * La préférence d'actualisation automatique.
 *
 * Elle survit au rechargement : un opérateur qui a choisi de suivre son écran
 * pendant une astreinte ne doit pas rallumer la bascule à chaque retour. Le
 * stockage peut être interdit ou plein (navigation privée, quota) : dans ce
 * cas on garde le comportement par défaut, éteint, sans faire échouer l'écran.
 */
export const CLE_AUTO_RELECTURE = "mgs.centre-controle.auto-relecture";

export function lireAutoRelecture(): boolean {
  try {
    return window.localStorage.getItem(CLE_AUTO_RELECTURE) === "1";
  } catch {
    return false;
  }
}

export function ecrireAutoRelecture(active: boolean): void {
  try {
    window.localStorage.setItem(CLE_AUTO_RELECTURE, active ? "1" : "0");
  } catch {
    // Le choix vaut pour la session en cours ; il sera simplement oublie.
    /* volontaire : best-effort */
    console.debug("[actualisation] Bascule d’auto-lecture non enregistrée ; stockage indisponible.");
  }
}

/**
 * Une seconde du compte à rebours.
 *
 * Rend la seconde qui reste, et dit si l'échéance arrive. Une échéance qui
 * tombe PENDANT une écriture n'est pas perdue : le cycle repart entierement,
 * parce que rattraper immédiatement re-relirait au plus fort du trafic, et
 * écraser l'écran en train d'être écrit n'a aucun sens.
 */
export function pasCompteARebours(
  reste: number,
  occupe: boolean,
  intervalleS = INTERVALLE_AUTO_S,
): { reste: number; declencher: boolean } {
  if (reste > 1) return { reste: reste - 1, declencher: false };
  return { reste: intervalleS, declencher: !occupe };
}

/**
 * Le compte à rebours, tel que l'écran l'affiche.
 *
 * Rend les secondes qui restent avant la prochaine lecture automatique, ou
 * l'intervalle entier si la bascule est éteinte : un compte fige a l'écran.
 *
 * `declencher` et `occupe` vivent dans des références, pas dans les
 * dépendances de l'effet : une écriture qui commence à deux secondes de
 * l'échéance ne DOIT pas réarmer la minuterie, elle doit seulement reporter le
 * déclenchement au cycle suivant. Réinscrire l'intervalle à chaque changement
 * de `occupe` récrerait le compte, et une écriture longue verrait l'échéance
 * partir à l'infini.
 */
export function useActualisationAutomatique(
  active: boolean,
  declencher: () => void,
  occupe: boolean,
  intervalleS: number = INTERVALLE_AUTO_S,
): number {
  const [secondes, setSecondes] = useState(intervalleS);
  const declencherRef = useRef(declencher);
  const occupeRef = useRef(occupe);
  const resteRef = useRef(intervalleS);
  const intervalleRef = useRef(intervalleS);

  useEffect(() => {
    declencherRef.current = declencher;
  }, [declencher]);
  useEffect(() => {
    occupeRef.current = occupe;
  }, [occupe]);
  useEffect(() => {
    intervalleRef.current = intervalleS;
    resteRef.current = Math.min(resteRef.current, intervalleS);
    setSecondes(resteRef.current);
  }, [intervalleS]);

  useEffect(() => {
    if (!active) {
      resteRef.current = intervalleRef.current;
      return;
    }
    const minuterie = window.setInterval(() => {
      if (document.hidden) return; // Le temps ne court pas sur un écran invisible.
      const pas = pasCompteARebours(resteRef.current, occupeRef.current, intervalleRef.current);
      resteRef.current = pas.reste;
      setSecondes(pas.reste);
      if (pas.declencher) declencherRef.current();
    }, 1000);
    // Le premier affichage passe par une minuterie a zero : la valeur rendue au
    // moment de l'activation vient du cycle precedent, et la poser directement
    // dans le corps de l'effet serait un rendu cascade. Une seconde plus tard la
    // valeur est bonne, et l'ecran n'aura rien montre de faux.
    const premierAffichage = window.setTimeout(() => setSecondes(resteRef.current), 0);
    return () => {
      window.clearInterval(minuterie);
      window.clearTimeout(premierAffichage);
    };
  }, [active]);

  return secondes;
}
