// Middleware d'authentification à deux facteurs (2FA).
//
// Vérifie qu'un utilisateur a configuré et validé son 2FA avant d'accéder
// aux routes sensibles de la plateforme.

import type { SupabaseClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { calculerCodeTOTP, genererSecretTOTP, genererURITOTP, verifierCodeTOTP } from "./totp";

/** Résultat d'une vérification 2FA. */
export type Verification2FA = {
  valide: boolean;
  code?: string;
  qrCodeUri?: string;
  secret?: string;
  erreur?: string;
};

/**
 * Vérifie si un utilisateur a le 2FA activé.
 */
export async function est2FAActive(
  supabase: SupabaseClient,
  utilisateurId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("users_2fa")
    .select("actif")
    .eq("utilisateur_id", utilisateurId)
    .maybeSingle();
  return data?.actif === true;
}

/**
 * Génère un nouveau secret TOTP pour un utilisateur.
 *
 * Ne l'active pas encore : l'utilisateur doit d'abord vérifier un code
 * avec `verifierEtActiver2FA`.
 */
export async function preparerActivation2FA(
  supabase: SupabaseClient,
  utilisateurId: string,
  email: string,
): Promise<{ secret: string; qrCodeUri: string; erreur?: string }> {
  const secret = genererSecretTOTP();
  const qrCodeUri = genererURITOTP(secret, email);

  const { error } = await supabase
    .from("users_2fa")
    .upsert({
      utilisateur_id: utilisateurId,
      secret,
      actif: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

  if (error) {
    return { secret, qrCodeUri, erreur: error.message };
  }

  return { secret, qrCodeUri };
}

/**
 * Vérifie un code TOTP et active le 2FA pour l'utilisateur.
 *
 * À appeler après que l'utilisateur a scanné le QR code et saisi le premier code.
 */
export async function verifierEtActiver2FA(
  supabase: SupabaseClient,
  utilisateurId: string,
  codeSaisi: string,
): Promise<Verification2FA> {
  const { data } = await supabase
    .from("users_2fa")
    .select("secret, actif")
    .eq("utilisateur_id", utilisateurId)
    .maybeSingle();

  if (!data || !data.secret) {
    return { valide: false, erreur: "Aucun secret TOTP configuré." };
  }

  const valide = verifierCodeTOTP(data.secret, codeSaisi);
  if (!valide) {
    return { valide: false, erreur: "Code invalide ou expiré." };
  }

  const { error } = await supabase
    .from("users_2fa")
    .update({ actif: true, updated_at: new Date().toISOString() })
    .eq("utilisateur_id", utilisateurId);

  if (error) {
    return { valide: false, erreur: error.message };
  }

  return { valide: true };
}

/**
 * Désactive le 2FA pour un utilisateur.
 */
export async function desactiver2FA(
  supabase: SupabaseClient,
  utilisateurId: string,
): Promise<{ ok: boolean; erreur?: string }> {
  const { error } = await supabase
    .from("users_2fa")
    .delete()
    .eq("utilisateur_id", utilisateurId);

  if (error) {
    return { ok: false, erreur: error.message };
  }
  return { ok: true };
}

/**
 * Vérifie un code TOTP lors d'une connexion (2FA au login).
 *
 * Retourne `true` si le code est valide, `false` sinon.
 */
export async function verifierCodeConnexion(
  supabase: SupabaseClient,
  utilisateurId: string,
  codeSaisi: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("users_2fa")
    .select("secret, actif")
    .eq("utilisateur_id", utilisateurId)
    .maybeSingle();

  if (!data || !data.actif || !data.secret) {
    return false;
  }

  return verifierCodeTOTP(data.secret, codeSaisi);
}

/**
 * Middleware pour protéger une route avec 2FA.
 *
 * À utiliser dans les routes API qui requièrent l'authentification 2FA.
 * Vérifie que l'utilisateur a le 2FA activé et que le code fourni est valide.
 */
export async function exiger2FA(
  supabase: SupabaseClient,
  utilisateurId: string,
  codeSaisi?: string,
): Promise<{ autorise: boolean; erreur?: string }> {
  const active = await est2FAActive(supabase, utilisateurId);
  if (!active) {
    return { autorise: false, erreur: "L'authentification à deux facteurs n'est pas activée." };
  }

  if (!codeSaisi) {
    return { autorise: false, erreur: "Un code 2FA est requis." };
  }

  const valide = await verifierCodeConnexion(supabase, utilisateurId, codeSaisi);
  if (!valide) {
    return { autorise: false, erreur: "Code 2FA invalide." };
  }

  return { autorise: true };
}

/** Génère un code de secours (backup code) à usage unique. */
export function genererCodeSecours(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}