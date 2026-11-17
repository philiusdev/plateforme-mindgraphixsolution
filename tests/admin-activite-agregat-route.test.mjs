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
});

test("le filtre espace est verifie cote serveur AVANT toute lecture, refus journalise", () => {
  // Une requete ciblee (head + count) sur l'espace demande, avant les autres lectures.
  assert.match(route, /\.from\("tenants"\)\s*\n\s*\.select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(route, /\.eq\("id", filtres\.tenant_id\)/);
  assert.match(route, /\{ status: 404/);
  assert.match(route, /Filtre espace hors perimetre refuse/);
  // Le flux ne lit jamais un espace sans filtre serveur.
  assert.match(route, /if \(filtres\.tenant_id\) requete = requete\.eq\("tenant_id", filtres\.tenant_id\);/);
  assert.match(route, /p_tenant_id: filtres\.tenant_id \?\? null,\s*\n\s*p_periode_jours: filtres\.periode_jours,/);
});

test("la periode est bornee a 1..90 jours, 30 par defaut", () => {
  assert.match(route, /periode_jours: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(PERIODE_MAX_JOURS\)\.default\(PERIODE_PAR_DEFAUT_JOURS\)/);
  assert.match(route, /import \{[\s\S]*PERIODE_MAX_JOURS,[\s\S]*PERIODE_PAR_DEFAUT_JOURS,[\s\S]*\} from "@\/lib\/activite-clients";/);
  // Le flux d'activite et les achats portent bien la borne de periode.
  assert.match(route, /\.gte\("created_at", depuisFlux\)/);
  assert.match(route, /p_depuis: periodeDebut,/);
});

test("la pagination reste bornee et indexee (offset borne, max 100 par page)", () => {
  assert.match(route, /page: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(PAGE_MAX\)/);
  assert.match(route, /taille: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(TAILLE_PAGE_MAX\)/);
  assert.match(route, /\.range\(debut, debut \+ filtres\.taille - 1\)/);
});

test("l'activite agregee par espace est reservee au rang support+ et refuse explicitement un appel explicite", () => {
  assert.match(route, /roleAutoriseAgregat\(role\)/);
  assert.match(route, /if \(filtres\.agregat === "1" && !autoriseAgregat\)/);
  assert.match(route, /\{ status: 403/);
  assert.match(route, /Acces refuse a l'activite agregee par espace/);
  // Le refus est journalise sans secret : adresse, role, rang — jamais un jeton.
  assert.match(route, /console\.warn\([^)]*roleAutoriseAgregat|[\s\S]*?Acces refuse/);
  assert.doesNotMatch(route, /console\.warn\([^)]*(token|authorization|cookie)[^)]*\)/);
  // La permission `commerce.view` n'existe pas dans le registre : on reutilise `clients.view`.
  assert.doesNotMatch(route, /commerce\.view/);
});

test("la perte de la migration degrade proprement, sans jamais inventer une periode", () => {
  assert.match(route, /estFonctionAbsente\(/);
  assert.match(route, /periode\.appliquee = false|periodeAppliquee = false/);
  assert.match(route, /periode\.appliquee/);
  assert.match(route, /agregat_indisponible/);
});

test("les montants sont des entiers dans toute la chaine", () => {
  // Le flux achats arrondit a l'entree de la reponse ; la facade affiche en entier.
  assert.match(route, /montant: Math\.round\(ligne\.montant\)/);
  assert.match(composant, /maximumFractionDigits: 0/);
  assert.doesNotMatch(composant, /maximumFractionDigits: 2/);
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
  assert.match(route, /ligneAgregatDepuis/);
  assert.match(route, /formeInvalide/);
  // La section agregat est omise sans agregat_autorise ; jamais d'affichage partiel silencieux.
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
  // Montants toujours avec la devise.
  assert.match(composant, /FCFA/);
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

test("la sonde de sante attend la derniere migration livree (202611170001)", () => {
  assert.match(sonde, /DERNIERE_MIGRATION_ATTENDUE = "202611170001"/);
});
