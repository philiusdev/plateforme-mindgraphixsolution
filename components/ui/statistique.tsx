"use client";

import type { ReactElement, ReactNode } from "react";

import type { Ton } from "./tableau";

/**
 * Tuile de statistique.
 *
 * Les onglets du tableau de bord avaient chacun leurs quatre `.metric`, donc
 * seize fois le meme libelle, la meme valeur et la meme precision — et seize
 * fois l'occasion d'en oublier une. Ici la tuile tient les trois, dans le meme
 * ordre de lecture que `.metric`, mais seule et reutilisable n'importe ou dans
 * la console.
 *
 * `precision` porte la reserve — « estimation », « sur les 30 derniers jours » —
 * dans la couleur secondaire : c'est elle qui empeche un chiffre arrondi de se
 * lire comme un compte exact.
 */
export function Statistique({
  libelle,
  valeur,
  precision,
  ton = "neutre",
  action,
  tendance,
}: {
  libelle: string;
  valeur: ReactNode;
  precision?: string;
  ton?: Ton;
  action?: { libelle: string; declencher: () => void };
  tendance?: number[];
}): ReactElement {
  const points = tendance && tendance.length > 1 ? tendance : null;
  let chemin = "";
  let couleur = "var(--muted)";
  if (points) {
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 1;
    const largeur = 100;
    const hauteur = 24;
    const coords = points.map((v, i) => {
      const x = (i / (points.length - 1)) * largeur;
      const y = hauteur - ((v - min) / span) * hauteur;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    chemin = `M ${coords.join(" L ")}`;
    const premier = points[0];
    const dernier = points[points.length - 1];
    couleur = dernier > premier ? "var(--success)" : dernier < premier ? "var(--danger)" : "var(--muted)";
  }
  return (
    <div className="ui-stat" data-ton={ton}>
      <p className="ui-stat-libelle">{libelle}</p>
      <p className="ui-stat-valeur">{valeur}</p>
      {chemin ? (
        <svg
          viewBox="0 0 100 24"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ width: "100%", height: 24, display: "block" }}>
          <path d={chemin} fill="none" stroke={couleur} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
      {precision ? <p className="ui-stat-precision">{precision}</p> : null}
      {action ? (
        <button className="ui-stat-action" type="button" onClick={action.declencher}>
          {action.libelle}
        </button>
      ) : null}
    </div>
  );
}