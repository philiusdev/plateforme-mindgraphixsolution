"use client";

import { useEffect, useState } from "react";

import { DUREE_INACTIVITE_MINUTES } from "@/lib/duree-inactivite";
import styles from "./bandeau-expiration.module.css";

/** La fenetre visible du bandeau : les dix dernieres minutes avant expiration. */
const FENETRE_ALERTE_MS = 10 * 60 * 1000;
/** Cadence du decompte affiche. */
const CADENCE_MS = 30_000;

/**
 * Bandeau « session expire bientot ».
 *
 * Le cookie d'activite est `httpOnly` : la page ne peut pas lire l'echeance
 * reelle, mais le serveur la repousse a CHAQUE appel autorise — donc le client
 * suit le temps ecoule depuis sa derniere lecture reussie, ce qui est une
 * approximation suffisante pour prevenir (on affiche « ~ » et le bouton
 * Rester connecte relit la plateforme, ce qui prolonge reellement la session).
 *
 * Pourquoi un bandeau et non un toast : un toast disparait, un message qui
 * definit ou vit la session doit rester visible jusqu'au geste.
 */
export function BandeauExpiration({
  derniereActiviteMs,
  onResterConnecte,
}: {
  /** Horodatage (Date.now()) de la derniere lecture autorisee reussie. */
  derniereActiviteMs: number | null;
  /** Relance une lecture autorisee, ce qui repousse l'echeance. */
  onResterConnecte: () => void;
}) {
  const [maintenant, setMaintenant] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setMaintenant(Date.now()), CADENCE_MS);
    return () => clearInterval(id);
  }, []);

  if (derniereActiviteMs === null) return null;

  const fenetreMs = DUREE_INACTIVITE_MINUTES * 60 * 1000;
  const restantesMs = fenetreMs - (maintenant - derniereActiviteMs);

  // Plus de fenetre ou deja expiree (la garde renverra 401 et l'ecran
  // d'expiration prend le relais) : rien a afficher.
  if (restantesMs > FENETRE_ALERTE_MS || restantesMs <= 0) return null;

  const minutes = Math.max(1, Math.ceil(restantesMs / 60_000));

  return (
    <div className={styles.bandeau} role="status" aria-live="polite">
      <span className={styles.message}>
        Session expire dans ~{minutes} min — elle se fermera seule sans appel de la plateforme.
      </span>
      <button type="button" className={styles.action} onClick={onResterConnecte}>
        Rester connecté
      </button>
    </div>
  );
}
