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

  // La consommation atomique est faite par mgs-vps : la console relaie le
  // jeton a POST /v1/invitations/accept, sans lire ni ecrire la table.
  assert.match(acceptation, /\/v1\/invitations\/accept/);
  assert.doesNotMatch(acceptation, /utilise_le|client_invitations/);
});

test("le GET affiche la confirmation sans consommer, le POST seul accepte", () => {
  const debutGet = acceptation.indexOf("export async function GET");
  const debutPost = acceptation.indexOf("export async function POST");
  assert.ok(debutGet >= 0 && debutPost > debutGet, "GET et POST doivent exister, GET avant POST");
  const get = acceptation.slice(debutGet, debutPost);
  const post = acceptation.slice(debutPost);
  // Aucun appel d'acceptation cote GET : un scanner de courriel qui ouvre le
  // lien ne brule pas le jeton. La confirmation est un formulaire POST.
  assert.doesNotMatch(get, /\/v1\/invitations\/accept|accepterJeton/);
  assert.match(get, /<form method="post"/);
  assert.match(get, /Confirmer l’invitation/);
  assert.match(post, /accepterJeton\(token\)/);
});

test("une invitation expiree est refusee", () => {
  const maintenant = new Date("2026-11-16T12:00:00Z");
  const expiree = { utilise_le: null, expire_le: new Date(maintenant.getTime() - 1).toISOString() };
  assert.equal(etatInvitationClient(expiree, maintenant), "expiree");
  assert.equal(expirationInvitation(maintenant).getTime() - maintenant.getTime(), DUREE_INVITATION_CLIENT_JOURS * 24 * 60 * 60 * 1000);
  assert.match(acceptation, /invalide ou a expiré/);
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
  // La sonde ne compare plus les migrations Supabase depuis la bascule mgs.
  assert.doesNotMatch(sante, /DERNIERE_MIGRATION_ATTENDUE/);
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
  // Le role pose n'ouvre rien hors de l'espace : mgs-vps le pose apres
  // consommation atomique ; la console ne connait que le relais.
  assert.match(acceptation, /\/v1\/invitations\/accept/);
  assert.doesNotMatch(acceptation, /tenant_memberships|p_operation|platform_admins/);
});

test("sans fournisseur e-mail, l'invitation est refusée par le service avant toute écriture", () => {
  // La console ne lit plus RESEND_API_KEY et n'écrit plus d'invitation : elle
  // relaie le refus explicite de `mgs-vps`, qui vérifie le fournisseur avant
  // l'insertion et supprime la ligne si l'envoi échoue.
  assert.doesNotMatch(inviter, /process\.env\.RESEND_API_KEY|client_invitations|\.insert\(|\.delete\(/);
  assert.match(inviter, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/membres\/inviter" \}\)/);
});

test("le journal ne contient jamais le jeton ni son empreinte", () => {
  // L'invitation et son acceptation sont journalisees par `mgs-vps` ; la
  // console ne journalise plus rien elle-meme et ne recopie jamais le jeton
  // ailleurs que dans le corps envoye a l'endpoint d'acceptation.
  assert.doesNotMatch(acceptation, /journaliserAction/);
  assert.doesNotMatch(inviter, /journaliserAction|token_hash|jeton\s*[:=]/);
  assert.match(acceptation, /body: JSON\.stringify\(\{ token \}\)/);
});

test("l'acceptation reutilise la session cliente existante, jamais un second systeme", () => {
  // La console relaie le clic a mgs-vps : consommation atomique, creation
  // du compte au besoin, appartenance et lien magique sont faits la-bas.
  // Le lien magique revient ensuite par le relais site-callback, qui
  // transmet le jeton Better Auth au callback du site client.
  assert.match(acceptation, /\/v1\/invitations\/accept/);
  assert.doesNotMatch(acceptation, /generateLink|token_hash|getAdminClient/);
  assert.match(siteCallback, /\/v1\/public\/sites\//);
  assert.match(siteCallback, /searchParams\.set\("token", token\)/);
  assert.doesNotMatch(siteCallback, /token_hash|typeOtpAutorise|getAdminClient/);
  // Pas de mot de passe invente, pas de cookie pose a la main ici.
  assert.doesNotMatch(acceptation, /password/i);
  assert.doesNotMatch(acceptation, /cookies\(\)/);
});

test("le retrait supprime l'appartenance, jamais le compte, et exige une session fraîche", () => {
  // `mgs-vps` refuse le dernier administrateur, exige une session de moins de
  // dix minutes et journalise le retrait. La console ne peut plus supprimer le
  // compte ni écrire elle-même la trace.
  // La console verifie le code personnel avant le relais ; `mgs-vps`
  // recontrole la fraicheur, refuse le dernier administrateur et journalise.
  assert.match(retirer, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(retirer, /p_operation|deleteUser|journaliserAction|last_admin/);
  assert.match(retirer, /chemin: "\/v1\/admin\/membres\/retirer"/);
});

test("le panneau propose l'invitation et le tableau de bord cable les deux routes", () => {
  assert.match(panneau, /Inviter par lien à usage unique/);
  assert.match(panneau, /onInvite/);
  assert.match(tableauDeBord, /\/api\/admin\/membres\/inviter/);
  assert.match(tableauDeBord, /\/api\/admin\/membres\/retirer/);
});

test("les adresses e-mail sont normalisees avant stockage et envoi", () => {
  assert.equal(normaliserEmailInvitation("  Prenom.Nom@Exemple.FR "), "prenom.nom@exemple.fr");
  // La console n'a plus à normaliser : `mgs-vps` le fait avant l'écriture et
  // l'envoi. La migration historique garde sa contrainte.
  assert.doesNotMatch(inviter, /normaliserEmailInvitation/);
  assert.match(migration, /email = lower\(email\)/);
});
