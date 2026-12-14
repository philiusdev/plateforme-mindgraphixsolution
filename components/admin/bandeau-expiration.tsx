"use client";

import { useEffect, useState } from "react";

import { tempsRestantMinimalMs } from "@/lib/duree-inactivite";
import { formaterUptime } from "./console-pro";
import styles from "./bandeau-expiration.module.css";

/** La fenetre visible du bandeau : les trente dernieres minutes avant l'echeance la plus proche. */
const FENETRE_ALERTE_MS = 30 * 60 * 1000;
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
 * Le debut de session, lu cote serveur dans la preuve d'activite verifiee, est
 * fourni en prop : l'estimation retient le minimum de l'inactivite restante et
 * du plafond absolu restant, donc elle previent aussi quand seule l'echeance
 * absolue approche malgre une activite recente.
 *
 * Pourquoi un bandeau et non un toast : un toast disparait, un message qui
 * definit ou vit la session doit rester visible jusqu'au geste.
 */
export function BandeauExpiration({
  derniereActiviteMs,
  debutSessionMs = null,
  onResterConnecte,
}: {
  /** Horodatage (Date.now()) de la derniere lecture autorisee reussie. */
  derniereActiviteMs: number | null;
  /**
   * Horodatage du debut de session, lu cote serveur dans la preuve
   * d'activite verifiee, ou `null` si inconnu : le plafond absolu est alors
   * ignore et seule l'inactivite borne l'estimation.
   */
  debutSessionMs?: number | null;
  /** Relance une lecture autorisee, ce qui repousse l'echeance. */
  onResterConnecte: () => void;
}) {
  const [maintenant, setMaintenant] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setMaintenant(Date.now()), CADENCE_MS);
    return () => clearInterval(id);
  }, []);

  const restantesMs = tempsRestantMinimalMs(maintenant, derniereActiviteMs, debutSessionMs);

  // Rien a estimer, plus de fenetre ou deja expiree (la garde renverra 401 et
  // l'ecran d'expiration prend le relais) : rien a afficher.
  if (restantesMs === null || restantesMs > FENETRE_ALERTE_MS || restantesMs <= 0) return null;

  const libelle = formaterUptime(Math.ceil(restantesMs / 1000));

  return (
    <div className={styles.bandeau} role="status" aria-live="polite">
      <span className={styles.message}>
        Votre connexion expire dans ~{libelle} — elle se fermera seule, au plus tard à la
        fin du temps imparti, sauf si vous continuez à l’utiliser.
      </span>
      <button type="button" className={styles.action} onClick={onResterConnecte}>
        Rester connecté
      </button>
    </div>
  );
}
