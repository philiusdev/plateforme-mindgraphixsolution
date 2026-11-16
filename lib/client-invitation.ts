/**
 * Invitation a rejoindre un espace client (phase 3.5).
 *
 * ---------------------------------------------------------------------------
 * CE QUE CETTE INVITATION N'EST PAS
 * ---------------------------------------------------------------------------
 * Une entree au registre de la plateforme. Le role pose par ce parcours ne
 * vit que dans `public.tenant_memberships` : il ouvre l'espace nomme et rien
 * d'autre. `platform_admins` n'est jamais lu ni ecrit ici ; les roles
 * demandes ici sont un sous-ensemble volontairement etroit de ceux que la
 * base accepte, et aucun role de console n'est invitable.
 *
 * ---------------------------------------------------------------------------
 * UN SEUL JETON, JAMAIS DEUX FOIS
 * ---------------------------------------------------------------------------
 * Le jeton envoye par e-mail n'est jamais stocke : seule son empreinte
 * SHA-256 hexadecimale est conservee (`token_hash`). La consommation passe
 * par un `update ... where token_hash = ? and utilise_le is null` atomique :
 * deux demandes simultanees ne peuvent pas toutes les deux aboutir. Un lien
 * rejoue ou expire est refuse sans qu'aucune variante de secours ne le
 * remette debout.
 *
 * Le jeton est une chaine aleatoire en base64url ; il ne code rien et ne
 * se devine pas. Sa validite vient uniquement de la ligne d'invitation.
 *
 * Ce module est volontairement pure : aucun acces reseau, aucune lecture
 * d'environnement. La route `app/auth/invitation/[token]/route.ts` porte le
 * parcours ; les tests portent la mecanique.
 */
import { createHash, randomBytes } from "node:crypto";

/**
 * Les droits que ce parcours peut ceder, et rien d'autre.
 *
 * `owner` n'y figure pas : la console ne cede jamais la propriete d'un espace
 * par une invitation, comme pour la nomination existante (`DROITS` dans
 * `components/admin/registre-admins.tsx`). Les roles de la console
 * (`owner`, `administrator`, `support`, ...) vivent dans `platform_admins` ;
 * aucun n'ouvre ici.
 */
export const ROLES_INVITABLES_CLIENT = ["admin", "customer"] as const;
export type RoleInvitableClient = (typeof ROLES_INVITABLES_CLIENT)[number];

export const ROLE_INVITATION_CLIENT_PAR_DEFAUT: RoleInvitableClient = "customer";

/** Duree de vie d'une invitation : une semaine, pour un usage humain. */
export const DUREE_INVITATION_CLIENT_JOURS = 7;
export const DUREE_INVITATION_CLIENT_MS = DUREE_INVITATION_CLIENT_JOURS * 24 * 60 * 60 * 1000;

/** 32 octets d'alea ; la base64url tient sur 43 caracteres. */
export const LONGUEUR_TOKEN_INVITATION_OCTETS = 32;

/** Le jeton attendu dans l'URL : base64url, longueur bornee. */
export const FORMAT_JETON_INVITATION = /^[A-Za-z0-9_-]{32,128}$/;

export function estRoleInvitableClient(role: string): role is RoleInvitableClient {
  return (ROLES_INVITABLES_CLIENT as readonly string[]).includes(role);
}

/** Empreinte SHA-256 hexadecimale du jeton ; c'est la seule forme conservee. */
export function hacherJetonInvitation(jeton: string): string {
  return createHash("sha256").update(jeton, "utf8").digest("hex");
}

/**
 * Produit le couple jeton / empreinte. Le jeton n'est jamais redonne par une
 * route d'API : il n'existe que dans le message d'invite, puis dans l'URL que
 * la personne suit.
 */
export function genererJetonInvitation(): { jeton: string; tokenHash: string } {
  const jeton = randomBytes(LONGUEUR_TOKEN_INVITATION_OCTETS).toString("base64url");
  return { jeton, tokenHash: hacherJetonInvitation(jeton) };
}

export function jetonInvitationBienForme(jeton: string): boolean {
  return FORMAT_JETON_INVITATION.test(jeton);
}

export function expirationInvitation(maintenant: Date = new Date()): Date {
  return new Date(maintenant.getTime() + DUREE_INVITATION_CLIENT_MS);
}

export type EtatInvitationClient = "valide" | "utilisee" | "expiree";

/**
 * Etat d'une ligne d'invitation. L'ordre compte : une invitation consommee
 * puis expiree se lit « utilisee », ce qui est le refus qui informe le mieux.
 */
export function etatInvitationClient(
  invitation: { utilise_le: string | null; expire_le: string },
  maintenant: Date = new Date(),
): EtatInvitationClient {
  if (invitation.utilise_le) return "utilisee";
  const expire = new Date(invitation.expire_le).getTime();
  if (Number.isNaN(expire) || expire <= maintenant.getTime()) return "expiree";
  return "valide";
}

/**
 * Adresse e-mail normalisee pour la comparaison et le stockage. La base
 * impose `email = lower(email)` ; ici on applique la meme regle a la saisie.
 */
export function normaliserEmailInvitation(email: string): string {
  return email.trim().toLowerCase();
}
