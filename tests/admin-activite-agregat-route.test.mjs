import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/activite-clients/route.ts", import.meta.url),
  "utf8",
);
const composant = readFileSync(
  new URL("../components/admin-activite-clients.tsx", import.meta.url),
  "utf8",
);
const migration = readFileSync(
  new URL("../supabase/migrations/202611160006_activite_agregats_par_espace.sql", import.meta.url),
  "utf8",
);
const sonde = readFileSync(
  new URL("../app/api/health/route.ts", import.meta.url),
  "utf8",
);

test("la route conserve la garde analytics.view sur toute la ressource", () => {
  assert.match(route, /requirePlatformPermission\(request, "analytics\.view"\)/);
  assert.match(route, /chemin: "\/v1\/admin\/activite-clients"/);
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(route, /getAdminClient|@supabase/);
});

test("le filtre espace est verifie cote service avant toute lecture", () => {
  // `mgs-vps` verifie l'espace avant de lire et refuse un identifiant hors
  // perimetre. La console ne joint plus `tenants` et transmet le filtre tel
  // quel : elle ne peut ni l'elargir ni le contourner.
  assert.match(route, /proxyAdmin\(request, \{/);
  assert.doesNotMatch(route, /\.from\("tenants"\)|\.eq\("id", filtres\.tenant_id\)|p_tenant_id/);
});

test("la periode est bornee par le service, pas par le navigateur", () => {
  // Les bornes 1..90 jours et le defaut a 30 jours vivent dans `mgs-vps`.
  // La console ne redefinit pas la periode et ne fabrique pas de date.
  assert.doesNotMatch(route, /PERIODE_MAX_JOURS|periode_jours: z\.|depuisFlux/);
  assert.match(composant, /OPTIONS_PERIODE/);
});

test("la pagination reste bornee et indexee par le service", () => {
  assert.doesNotMatch(route, /PAGE_MAX|TAILLE_PAGE_MAX|\.range\(/);
  // Le composant continue d'envoyer page et taille, que le service valide.
  assert.match(composant, /boutiques_page:/);
  assert.match(composant, /boutiques_q:/);
});

test("l'activite agregee par espace est reservee au rang support+ par le service", () => {
  // Le controle de rang et le refus explicite sont dans `mgs-vps` ; la console
  // ne peut pas accorder l'agregat en oubliant la garde.
  assert.doesNotMatch(route, /roleAutoriseAgregat|autoriseAgregat|commerce\.view/);
  assert.match(composant, /agregatAutorise/);
});

test("une panne du service reste une erreur explicite, jamais une page inventee", () => {
  // `proxyAdmin` transforme un refus de `mgs-vps` en `{ error, code }` et une
  // API injoignable en 503. Le test unitaire du proxy couvre les deux cas.
  assert.match(route, /proxyAdmin\(request, \{/);
  assert.doesNotMatch(route, /status: 200[\s\S]{0,100}catch/);
});

test("les montants sont des entiers dans toute la chaine", () => {
  // Le service arrondit a l'entree de la reponse ; l'affichage passe par le
  // formateur du contrat partage (francs entiers ×100), plus de format local.
  assert.match(composant, /formaterMontant\(Math\.round\(valeur\) \* 100, "XOF"\)/);
  assert.doesNotMatch(composant, /maximumFractionDigits/);
  assert.match(composant, /Math\.round\(valeur\)/);
});

test("la migration est idempotente, reservee au service_role, et plafonne ses entrees", () => {
  assert.match(migration, /drop function if exists public\.statistiques_activite_clients_admin\(uuid\);/);
  assert.match(migration, /create or replace function public\.statistiques_activite_clients_admin/);
  assert.match(migration, /create or replace function public\.agreger_activite_par_espace_admin/);
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /p_periode_jours < 1 or p_periode_jours > 90/);
  assert.match(migration, /p_limite < 1 or p_limite > 500/);
  assert.match(migration, /'total_espaces', coalesce/);
  assert.match(migration, /revoke all on function public\.agreger_activite_par_espace_admin/);
  assert.match(migration, /grant execute on function public\.agreger_activite_par_espace_admin/);
  // L'agregat ne porte aucune ligne d'acheteur, de contact ou de preuve de
  // paiement (la fonction d'achats, historique, conserve son contrat).
  const debutAgregat = migration.indexOf("create or replace function public.agreger_activite_par_espace_admin");
  assert.notEqual(debutAgregat, -1);
  const blocAgregat = migration.slice(debutAgregat);
  assert.doesNotMatch(blocAgregat, /acheteur|contact|payment_proof/i);
  // Une seule requete agregee : group by, aucun parcours par espace.
  assert.match(migration, /group by activite\.tenant_id/);
  assert.match(migration, /count\(\*\) over \(\)/);
});

test("le bloc agrege est all-or-nothing : une ligne illisible invalide la section", () => {
  // Le service omet la section sans agregat autorise ; l'ecran ne l'affiche
  // jamais partiellement.
  assert.match(composant, /agregatAutorise/);
  assert.match(composant, /agregatIndisponible/);
  assert.match(composant, /resultat\.agregat \?/);
});

test("le composant affiche les quatre etats et la periode explicite", () => {
  // Chargement : squelette.
  assert.match(composant, /<Squelette/);
  assert.match(composant, /Chargement de l’activité/);
  // Vide : formulation exacte.
  assert.match(composant, /Aucune activité sur cette période\./);
  // Erreur : bouton Réessayer qui relance la lecture.
  assert.match(composant, /Réessayer/);
  assert.match(composant, /setRevision\(\(valeur\) => valeur \+ 1\)/);
  // Periode explicite : select 7/30/90 + libelle des dates.
  assert.match(composant, /OPTIONS_PERIODE/);
  assert.match(composant, /\{ valeur: 7, libelle: "7 derniers jours" \}/);
  assert.match(composant, /\{ valeur: 30, libelle: "30 derniers jours" \}/);
  assert.match(composant, /\{ valeur: 90, libelle: "90 derniers jours \(maximum\)" \}/);
  assert.match(composant, /datePeriodeLisible\(resultat\.periode\.debut\)/);
  // Montants toujours avec la devise, via le formateur du contrat partage.
  assert.match(composant, /formaterMontant\(Math\.round\(valeur\) \* 100, "XOF"\)/);
  assert.doesNotMatch(composant, /FCFA/);
});

test("la section « Activité agrégée par espace » est en lecture seule et reservee", () => {
  assert.match(composant, /Activité agrégée par espace/);
  assert.match(composant, /Lecture seule/);
  assert.match(composant, /réservée aux rôles support et supérieurs/);
  // Lecture seule : aucun bouton d'action dans la section agreegee
  // (les seuls boutons sont « Réessayer »).
  const debutSection = composant.indexOf('titre="Activité agrégée par espace"');
  assert.notEqual(debutSection, -1);
  const section = composant.slice(debutSection);
  assert.doesNotMatch(section, /Supprimer|Suspendre|Réactiver|Modifier/);
});

test("la sonde de sante ne lit plus les migrations Supabase (sonde mgs)", () => {
  assert.doesNotMatch(sonde, /DERNIERE_MIGRATION_ATTENDUE/);
  assert.match(sonde, /sonderMgs\(\)/);
});
