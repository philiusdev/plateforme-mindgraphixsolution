/**
 * Parcours d'invitation a un espace client (phase 3.5) : ce qui est prouve,
 * ce qui est refuse, ce qui ne touche jamais l'administration de la plateforme.
 *
 * Le jeton n'est verifie qu'a travers la base : ici on couvre la mecanique
 * pure (lib/client-invitation.ts) et le contrat des routes par leur source.
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import test from "node:test";

import {
  ROLES_INVITABLES_CLIENT,
  DUREE_INVITATION_CLIENT_JOURS,
  estRoleInvitableClient,
  etatInvitationClient,
  expirationInvitation,
  genererJetonInvitation,
  hacherJetonInvitation,
  jetonInvitationBienForme,
  normaliserEmailInvitation,
} from "../lib/client-invitation.ts";
import { roleAutorisePermission } from "../lib/permissions-administration.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const inviter = lire("../app/api/admin/membres/inviter/route.ts");
const retirer = lire("../app/api/admin/membres/retirer/route.ts");
const acceptation = lire("../app/auth/invitation/[token]/route.ts");
const panneau = lire("../components/admin/registre-admins.tsx");
const tableauDeBord = lire("../components/admin-dashboard.tsx");
const migration = lire("../supabase/migrations/202611160005_invitations_clients.sql");
const sante = lire("../app/api/health/route.ts");
const siteCallback = lire("../app/auth/site-callback/route.ts");

test("le jeton est aleatoire, base64url et jamais conserve en clair", () => {
  const premier = genererJetonInvitation();
  const second = genererJetonInvitation();
  assert.notEqual(premier.jeton, second.jeton);
  assert.match(premier.jeton, /^[A-Za-z0-9_-]{32,128}$/);
  assert.match(premier.tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(premier.tokenHash, hacherJetonInvitation(premier.jeton));
  assert.notEqual(premier.jeton, premier.tokenHash);
});

test("un jeton mal forme est refuse avant toute lecture de base", () => {
  assert.equal(jetonInvitationBienForme(""), false);
  assert.equal(jetonInvitationBienForme("abc"), false);
  assert.equal(jetonInvitationBienForme("a b%€"), false);
  assert.equal(jetonInvitationBienForme("A".repeat(43)), true);
});

test("une invitation ne se consomme qu'une fois : le second usage est refuse", () => {
  const maintenant = new Date("2026-11-16T12:00:00Z");
  const expiration = new Date(maintenant.getTime() + 60_000).toISOString();
  const base = { utilise_le: null, expire_le: expiration };
  assert.equal(etatInvitationClient(base, maintenant), "valide");

  // Premiere consommation : la date est posee.
  const consommee = { ...base, utilise_le: maintenant.toISOString() };
  assert.equal(etatInvitationClient(consommee, maintenant), "utilisee");

  // Rejeu apres expiration : « utilisee » reste le refus informe.
  const tardif = new Date(maintenant.getTime() + 10 * 24 * 60 * 60 * 1000);
  assert.equal(etatInvitationClient(consommee, tardif), "utilisee");

  // La consommation atomique est dans le SQL de la route, pas dans une lecture.
  assert.match(acceptation, /\.is\("utilise_le", null\)/);
  assert.match(acceptation, /if \(!consomme \|\| consomme\.length === 0\)/);
});

test("une invitation expiree est refusee", () => {
  const maintenant = new Date("2026-11-16T12:00:00Z");
  const expiree = { utilise_le: null, expire_le: new Date(maintenant.getTime() - 1).toISOString() };
  assert.equal(etatInvitationClient(expiree, maintenant), "expiree");
  assert.equal(expirationInvitation(maintenant).getTime() - maintenant.getTime(), DUREE_INVITATION_CLIENT_JOURS * 24 * 60 * 60 * 1000);
  assert.match(acceptation, /« Lien expiré »|Lien expiré/);
});

test("la liste fermee des droits invitables ne contient que des droits d'espace", () => {
  assert.deepEqual([...ROLES_INVITABLES_CLIENT], ["admin", "customer"]);
  for (const role of ["owner", "administrator", "support", "developer", "accounting", "read_only", "platform_admin", ""]) {
    assert.equal(estRoleInvitableClient(role), false, `role refusé attendu : ${role}`);
  }
  assert.equal(estRoleInvitableClient("admin"), true);
  assert.equal(estRoleInvitableClient("customer"), true);
  // La base n'accepte que ces deux droits pour ce parcours.
  assert.match(migration, /check \(role in \('admin', 'customer'\)\)/);
});

test("la migration est idempotente, unique sur le hash, et documente son retour arriere", () => {
  assert.match(migration, /create table if not exists public\.client_invitations/);
  assert.match(migration, /token_hash text not null unique/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on public\.client_invitations from anon, authenticated/);
  assert.match(migration, /RETOUR ARRIERE/);
  assert.match(migration, /drop table if exists public\.client_invitations/);
  assert.match(migration, /DERNIERE_MIGRATION_ATTENDUE/);
  assert.equal(existsSync(new URL("../supabase/migrations/202611160005_invitations_clients.sql", import.meta.url)), true);
  assert.match(sante, /DERNIERE_MIGRATION_ATTENDUE = "202611160008"/);
});

test("les routes admin exigent clients.manage et refusent les roles de lecture", () => {
  assert.match(inviter, /requirePlatformPermission\(request, "clients\.manage"\)/);
  assert.match(retirer, /requirePlatformPermission\(request, "clients\.manage"\)/);
  assert.equal(roleAutorisePermission("read_only", "clients.manage"), false);
  // Aucun droit de console n'est accordable par ce parcours.
  for (const role of ROLES_INVITABLES_CLIENT) {
    assert.equal(estRoleInvitableClient(role), true);
  }
});

test("aucun parcours d'invitation n'ouvre l'administration de la plateforme", () => {
  for (const [nom, source] of Object.entries({ inviter, retirer, acceptation, panneau, fragmentTableauDeBord: tableauDeBord.match(/membres\/(inviter|retirer)[\s\S]{0,120}/g)?.join("\n") ?? "" })) {
    assert.doesNotMatch(source, /platform_admins/, `${nom} ne doit pas toucher platform_admins`);
    assert.doesNotMatch(source, /\/api\/admin\/securite/, `${nom} ne doit pas toucher la sécurité`);
    assert.doesNotMatch(source, /platform-admin-auth.*admin\b/);
  }
  // Le role pose n'ouvre rien hors de l'espace : c'est tenant_memberships, cible du parcours.
  assert.match(acceptation, /tenant_memberships/);
  assert.match(acceptation, /p_operation: "upsert"/);
});

test("sans cle Resend, l'invitation rend 503 et n'ecrit rien de mensonger", () => {
  assert.match(inviter, /process\.env\.RESEND_API_KEY/);
  const blocCleAbsente = inviter.match(/if \(!resendApiKey\)[\s\S]{0,400}/);
  assert.ok(blocCleAbsente, "branche sans cle Resend attendue");
  assert.match(blocCleAbsente[0], /503/);
  assert.match(blocCleAbsente[0], /Aucune invitation n’a été envoyée/);
  assert.doesNotMatch(blocCleAbsente[0], /envoye|envoyée avec succès/i);
  // La verification a lieu AVANT l'insertion.
  const positionCle = inviter.indexOf("if (!resendApiKey)");
  const positionInsertion = inviter.indexOf('from("client_invitations")\n    .insert');
  assert.ok(positionCle !== -1 && positionInsertion !== -1);
  assert.ok(positionCle < positionInsertion, "la cle est verifiee avant toute ecriture");
  // En cas d'echec d'envoi, la ligne est supprimee : rien ne reste en attente.
  assert.match(inviter, /\.from\("client_invitations"\)\s*\n\s*\.delete\(\)\s*\n\s*\.eq\("id", invitation\.id\)/);
});

test("le journal ne contient jamais le jeton ni son empreinte", () => {
  const appelsJournal = [...inviter.matchAll(/journaliserAction\([\s\S]*?\}\);/g)].map((m) => m[0]);
  const appelsAcceptation = [...acceptation.matchAll(/journaliserAction\([\s\S]*?\}\);/g)].map((m) => m[0]);
  assert.ok(appelsJournal.length >= 2, "la route documente succes et echec");
  assert.ok(appelsAcceptation.length >= 1);
  for (const appel of [...appelsJournal, ...appelsAcceptation]) {
    assert.doesNotMatch(appel, /token_hash/);
    assert.doesNotMatch(appel, /jeton/);
    assert.doesNotMatch(appel, /auth\/invitation\//);
    assert.doesNotMatch(appel, /https?:\/\//);
  }
});

test("l'acceptation reutilise la session cliente existante, jamais un second systeme", () => {
  assert.match(acceptation, /generateLink\(\{\s*\n\s*type: "magiclink"/);
  assert.match(acceptation, /\/auth\/site-callback/);
  assert.match(acceptation, /site_id/);
  assert.match(siteCallback, /token_hash/);
  assert.match(siteCallback, /typeOtpAutorise/);
  // Pas de mot de passe invente, pas de cookie pose a la main ici.
  assert.doesNotMatch(acceptation, /password/i);
  assert.doesNotMatch(acceptation, /cookies\(\)/);
});

test("le retrait supprime l'appartenance, jamais le compte, et exige la phrase", () => {
  assert.match(retirer, /exigerReauthentification/);
  assert.match(retirer, /p_operation: "delete"/);
  assert.doesNotMatch(retirer, /deleteUser/);
  assert.match(retirer, /journaliserAction/);
  assert.match(retirer, /last_admin/);
});

test("le panneau propose l'invitation et le tableau de bord cable les deux routes", () => {
  assert.match(panneau, /Inviter par lien à usage unique/);
  assert.match(panneau, /onInvite/);
  assert.match(tableauDeBord, /\/api\/admin\/membres\/inviter/);
  assert.match(tableauDeBord, /\/api\/admin\/membres\/retirer/);
});

test("les adresses e-mail sont normalisees avant stockage et envoi", () => {
  assert.equal(normaliserEmailInvitation("  Prenom.Nom@Exemple.FR "), "prenom.nom@exemple.fr");
  assert.match(inviter, /const email = normaliserEmailInvitation\(parsed\.data\.email\)/);
  assert.match(migration, /email = lower\(email\)/);
});
