"use client";

import {
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  type NiveauAdministration,
} from "@/lib/niveaux-administration";

/**
 * Client-side version of platform admin auth types and utilities.
 * This file does NOT import next/headers or any server-only APIs.
 */

/**
 * Type utilisateur pour la console d'administration.
 * Basé sur la session retournée par mgs-vps.
 */
export interface UtilisateurPlateforme {
  email: string;
  nom: string;
  role: NiveauAdministration;
  avatarUrl?: string;
  deuxFAActive?: boolean;
}

/**
 * Niveau exige par une route qui n'en demande pas.
 *
 * C'est `administrator` et non `read_only` : toutes les routes qui appellent la garde
 * sans second argument espere deja au moins le droit d'agir, et le choix par
 * defaut doit etre le plus exigeant pour qu'une route oubliee ne passe pas en
 * lecture par accident.
 */
export const NIVEAU_ADMIN_PAR_DEFAUT: NiveauAdministration = "administrator";

/**
 * Re-export des niveaux d'administration pour usage cote client.
 */
export {
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  type NiveauAdministration,
};

/**
 * Verifie si un utilisateur de la console est administrateur plateforme.
 * Version synchrone pour usage cote client avec l'objet utilisateur.
 */
export function estAdministrateurPlateformeClient(
  utilisateur: UtilisateurPlateforme | null | undefined
): boolean {
  if (!utilisateur) return false;
  return utilisateur.role === "owner" || utilisateur.role === "administrator";
}