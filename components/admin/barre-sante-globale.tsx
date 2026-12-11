"use client";

/**
 * Barre de sante permanente de l'entete.
 *
 * La sonde `/api/health` est lue avec la session de la console (forme complete
 * avec les compteurs de sites), toutes les 60 secondes — la cadence du cache
 * serveur de la sonde. Un seul intervalle est pose pour la vie du composant,
 * et il ne sonde pas quand l'onglet du navigateur est cache, comme le fait le
 * diagnostic de la vue d'ensemble. Le libelle ne change qu'avec le statut
 * derive : une lecture qui confirme le meme etat ne reactive pas la zone
 * `aria-live`, donc aucune annonce a chaque sondage.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import styles from "./barre-sante-globale.module.css";
import { deriverEtatBarreSante, type EtatBarreSante } from "./console-pro";

export const INTERVALLE_SANTE_GLOBALE_MS = 60_000;

const ETAT_INITIAL: EtatBarreSante = {
  ton: "neutre",
  libelle: "Vérification…",
  sitesInjoignables: null,
};

export function BarreSanteGlobale({ onOuvrirSante }: { onOuvrirSante: () => void }) {
  const [etat, setEtat] = useState<EtatBarreSante>(ETAT_INITIAL);
  const controleurRef = useRef<AbortController | null>(null);

  const sonder = useCallback(async () => {
    controleurRef.current?.abort();
    const controleur = new AbortController();
    controleurRef.current = controleur;
    try {
      const reponse = await fetch("/api/health", {
        cache: "no-store",
        credentials: "same-origin",
        signal: controleur.signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      // Un 503 « hs » porte un corps valide : il se derive comme les autres
      // statuts. Seul un corps illisible donne « Indisponible ».
      if (controleur.signal.aborted) return;
      setEtat(deriverEtatBarreSante(corps));
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      // mgs injoignable ou reponse illisible : rouge, jamais « operationnel ».
      setEtat(deriverEtatBarreSante(null));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const premier = window.setTimeout(() => {
      if (active) void sonder();
    }, 0);
    const intervalle = window.setInterval(() => {
      if (document.visibilityState === "visible") void sonder();
    }, INTERVALLE_SANTE_GLOBALE_MS);
    function surVisibilite() {
      if (document.visibilityState === "visible") void sonder();
    }
    document.addEventListener("visibilitychange", surVisibilite);
    return () => {
      active = false;
      window.clearTimeout(premier);
      window.clearInterval(intervalle);
      document.removeEventListener("visibilitychange", surVisibilite);
      controleurRef.current?.abort();
    };
  }, [sonder]);

  return (
    <button
      type="button"
      className={styles.barre}
      onClick={onOuvrirSante}
      title="Voir le diagnostic de santé de la plateforme"
      aria-label={`Santé de la plateforme : ${etat.libelle}. Ouvrir le diagnostic.`}>
      <span
        className={`${styles.pastille} ${styles["pastille_" + etat.ton]}`}
        aria-hidden="true"
      />
      <span className={styles.libelle} aria-live="polite" aria-atomic="true">
        {etat.libelle}
      </span>
    </button>
  );
}
