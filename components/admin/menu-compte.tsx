"use client";

import { useEffect, useRef, useState } from "react";

import styles from "./menu-compte.module.css";

/**
 * L'adresse et la sortie de session derriere un seul bouton.
 *
 * La deconnexion n'est pas une action frequente : un bouton encadre dans
 * l'en-tete la mettait au meme niveau que la navigation. Ici elle apparait au
 * clic sur l'adresse, qui est deja l'identite de la session.
 */
function initiales(email: string): string {
  const local = email.split("@")[0] ?? "";
  const morceaux = local.split(/[._-]+/).filter(Boolean);
  if (morceaux.length > 1) return `${morceaux[0][0]}${morceaux[1][0]}`.toUpperCase();
  return (local.slice(0, 2) || "?").toUpperCase();
}

export function MenuCompte({
  email,
  onDeconnexion,
  occupe,
}: {
  email: string;
  onDeconnexion: () => void | Promise<void>;
  occupe: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  // Meme fermeture que tout menu : clic a l'exterieur ou Echap, avec retour du
  // focus sur le bouton pour ne pas perdre le clavier.
  useEffect(() => {
    if (!ouvert) return;
    function surClic(evenement: MouseEvent) {
      if (zone.current && !zone.current.contains(evenement.target as Node)) setOuvert(false);
    }
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    }
    document.addEventListener("mousedown", surClic);
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("keydown", surTouche);
    };
  }, [ouvert]);

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        aria-label={`Compte de ${email}`}
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        title={email}
        onClick={() => setOuvert((valeur) => !valeur)}>
        <span className={styles.avatar} aria-hidden="true">{initiales(email)}</span>
      </button>

      {ouvert && (
        <div className={styles.panneau} role="dialog" aria-label="Compte">
          <p className={styles.identite}>
            <small>Connecté en tant que</small>
            <span>{email}</span>
          </p>
          <button
            className={styles.deconnexion}
            type="button"
            disabled={occupe}
            onClick={() => {
              setOuvert(false);
              void onDeconnexion();
            }}>
            {occupe ? "Déconnexion…" : "Se déconnecter"}
          </button>
        </div>
      )}
    </div>
  );
}
