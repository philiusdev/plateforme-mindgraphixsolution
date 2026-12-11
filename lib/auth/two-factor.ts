// Ancien middleware d'authentification a deux facteurs, cote console.
//
// Le second facteur est desormais porte par Better Auth (`/api/auth/*`) et
// verifie par `mgs-vps` a chaque session : aucun secret TOTP n'est plus lu,
// genere, active ni desactive ici. Les fonctions historiques refusent donc
// explicitement, jamais un faux « active » ni un code suppose valide. Seule
// la generation d'un code de secours local, pure, est conservee.

import { randomBytes } from "node:crypto";

/** Resultat d'une verification 2FA. */
export type Verification2FA = {
  valide: boolean;
  code?: string;
  qrCodeUri?: string;
  secret?: string;
  erreur?: string;
};

/** Message commun aux anciens acces au second facteur. */
const MESSAGE_NON_PORTE =
  "Le second facteur est géré par Better Auth et mgs-vps : aucun état TOTP n’a été lu ni modifié ici.";

/**
 * Verifie si un utilisateur a le 2FA active.
 *
 * Sans lecture des comptes, la console ne peut rien affirmer : `false`,
 * jamais un « active » suppose.
 */
export async function est2FAActive(
  _clientIgnore: unknown,
  _utilisateurId: string,
): Promise<boolean> {
  return false;
}

/**
 * Prepare l'activation du 2FA.
 *
 * Aucun secret n'est genere : l'enrolement passe par
 * `/api/auth/two-factor/enable` cote Better Auth.
 */
export async function preparerActivation2FA(
  _clientIgnore: unknown,
  _utilisateurId: string,
  _email: string,
): Promise<{ secret: string; qrCodeUri: string; erreur?: string }> {
  return { secret: "", qrCodeUri: "", erreur: MESSAGE_NON_PORTE };
}

/**
 * Verifie un code TOTP et active le 2FA.
 *
 * Aucun code n'est controle ici : `valide: false`, jamais une activation.
 */
export async function verifierEtActiver2FA(
  _clientIgnore: unknown,
  _utilisateurId: string,
  _codeSaisi: string,
): Promise<Verification2FA> {
  return { valide: false, erreur: MESSAGE_NON_PORTE };
}

/**
 * Desactive le 2FA pour un utilisateur.
 *
 * Aucune desactivation n'est faite ici : `ok: false`, jamais un faux succes.
 */
export async function desactiver2FA(
  _clientIgnore: unknown,
  _utilisateurId: string,
): Promise<{ ok: boolean; erreur?: string }> {
  return { ok: false, erreur: MESSAGE_NON_PORTE };
}

/**
 * Verifie un code TOTP lors d'une connexion.
 *
 * Aucun code n'est controle ici : `false`.
 */
export async function verifierCodeConnexion(
  _clientIgnore: unknown,
  _utilisateurId: string,
  _codeSaisi: string,
): Promise<boolean> {
  return false;
}

/**
 * Ancienne porte de route protegee par 2FA.
 *
 * La protection reelle est la marque TOTP de la session Better Auth, verifiee
 * par `mgs-vps` dans `requirePlatformAdmin` : rien n'est autorise ici.
 */
export async function exiger2FA(
  _clientIgnore: unknown,
  _utilisateurId: string,
  _codeSaisi?: string,
): Promise<{ autorise: boolean; erreur?: string }> {
  return { autorise: false, erreur: MESSAGE_NON_PORTE };
}

/** Genere un code de secours (backup code) a usage unique. */
export function genererCodeSecours(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}
