"use client";

import type { ReactElement, ReactNode } from "react";

import { analyserCauseFournisseur, type CauseStatutSite } from "./causes-sites";

/**
 * La cause fournisseur, affichee au meme endroit partout ou un etat degrade
 * reste sans sortie : fiche site (« Aucun etat recu »), badges du panneau
 * Developpement, connexions fournisseurs de la vue Systeme et configuration
 * de l'assistant IA de l'editeur.
 *
 * Une seule lecture de la cause (`analyserCauseFournisseur`) : la cause
 * courte s'affiche, le message complet part au survol (`title`), et le lien
 * vers les Connexions fournisseurs n'apparait que pour la cause deja
 * classee — jeton Vercel invalide — ou quand l'appelant designe lui-meme une
 * cause de configuration connue (`afficherLien`). Sans cause dans le
 * payload, rien ne s'affiche : aucune raison n'est inventee. Quand
 * `children` est fourni, il remplace la cause courte dans le titre (le
 * badge « Indisponible » du panneau Developpement).
 */
export function CauseFournisseur({
  cause,
  onVoirConnexions,
  libelleLien = "Voir Connexions fournisseurs",
  afficherLien = false,
  children,
}: {
  cause: CauseStatutSite | null | undefined;
  /** Ouvre l'ecran ou le jeton se remplace ; absent = aucun lien rendu. */
  onVoirConnexions?: () => void;
  libelleLien?: string;
  /** Force le lien pour une cause de configuration connue par l'appelant. */
  afficherLien?: boolean;
  children?: ReactNode;
}): ReactElement | null {
  const affichee = analyserCauseFournisseur(cause);
  if (!affichee) return children ? <>{children}</> : null;
  const lienVisible = Boolean(onVoirConnexions) && (affichee.jetonVercelInvalide || afficherLien);
  return (
    <span title={affichee.titreComplet ?? undefined}>
      {children ?? affichee.causeCourte}
      {lienVisible ? (
        <>
          {" · "}
          <button
            type="button"
            className="text-button"
            onClick={onVoirConnexions}>
            {libelleLien}
          </button>
        </>
      ) : null}
    </span>
  );
}
