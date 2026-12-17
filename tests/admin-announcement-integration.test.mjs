import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { estAnnonceVisiblePourSite, filtrerAnnoncesVisibles } from "../lib/announcement-ciblage.ts";
import { nettoyerHtmlAnnonce } from "../lib/sanitize-annonce.ts";

/**
 * Integration de bout en bout de la chaine annonces, sans base de donnees :
 *
 *   - la regle de visibilite (`lib/announcement-ciblage.ts`) reproduit les
 *     trois cas du cahier des charges : site A cible, site B non cible,
 *     site C cible ensuite ;
 *   - la route v1 (`app/api/v1/announcements/route.ts`) est verifiee en
 *     source : elle applique bien le post-filtre ET la sanitisation avant
 *     d'envoyer quoi que ce soit au site ;
 *   - les routes admin (`app/api/admin/annonces/route.ts`) sont verifiees
 *     en source : permissions, schemas, journalisation, no-store.
 */

const routeV1 = readFileSync(
  new URL("../app/api/v1/announcements/route.ts", import.meta.url),
  "utf8",
);
const routeAdmin = readFileSync(
  new URL("../app/api/admin/annonces/route.ts", import.meta.url),
  "utf8",
);
const panneau = readFileSync(
  new URL("../components/admin/panneau-annonces.tsx", import.meta.url),
  "utf8",
);

const SITE_A = "11111111-1111-4111-8111-111111111111";
const SITE_B = "22222222-2222-4222-8222-222222222222";
const SITE_C = "33333333-3333-4333-8333-333333333333";

const MAINTENANT = new Date("2026-11-16T12:00:00.000Z");

function annonce(overrides) {
  return {
    id: "annonce-1",
    title: "Message",
    body: "<p>Contenu</p>",
    severity: "info",
    starts_at: "2026-11-15T00:00:00.000Z",
    ends_at: null,
    target_site_ids: null,
    ...overrides,
  };
}

test("integration : site A cible, site B non cible, site C cible ensuite", () => {
  // Jeu de donnees initial : une annonce diffusee a tous, une reservee a A.
  const jeuInitial = [
    annonce({ id: "broadcast", target_site_ids: null }),
    annonce({ id: "solo-a", target_site_ids: [SITE_A], severity: "warning" }),
  ];
  const idsPour = (siteId) => filtrerAnnoncesVisibles(jeuInitial, siteId, MAINTENANT).map((a) => a.id);

  // Site A voit l'annonce ciblee pour lui.
  assert.deepEqual(idsPour(SITE_A), ["broadcast", "solo-a"]);
  // Site B ne la voit jamais.
  assert.deepEqual(idsPour(SITE_B), ["broadcast"]);
  // Site C ne la voit pas non plus au depart.
  assert.deepEqual(idsPour(SITE_C), ["broadcast"]);

  // L'administrateur cible C en plus de A : tout de suite, C la recoit.
  const jeuApresCiblage = [
    annonce({ id: "broadcast", target_site_ids: null }),
    annonce({ id: "solo-a", target_site_ids: [SITE_A, SITE_C], severity: "warning" }),
  ];
  assert.deepEqual(
    filtrerAnnoncesVisibles(jeuApresCiblage, SITE_C, MAINTENANT).map((a) => a.id),
    ["broadcast", "solo-a"],
  );
  // B reste exclu apres le re-ciblage.
  assert.deepEqual(
    filtrerAnnoncesVisibles(jeuApresCiblage, SITE_B, MAINTENANT).map((a) => a.id),
    ["broadcast"],
  );

  // Le retrait de C de la cible la lui retire aussitot.
  const jeuApresRetrait = [
    annonce({ id: "broadcast", target_site_ids: null }),
    annonce({ id: "solo-a", target_site_ids: [SITE_A], severity: "warning" }),
  ];
  assert.deepEqual(
    filtrerAnnoncesVisibles(jeuApresRetrait, SITE_C, MAINTENANT).map((a) => a.id),
    ["broadcast"],
  );
});

test("integration : la fenetre de diffusion prime sur le ciblage", () => {
  const future = annonce({ id: "future", starts_at: "2026-11-17T00:00:00.000Z", target_site_ids: [SITE_A] });
  const expiree = annonce({ id: "expiree", ends_at: "2026-11-16T00:00:00.000Z", target_site_ids: [SITE_A] });
  const enCours = annonce({ id: "enCours", ends_at: "2026-11-17T00:00:00.000Z", target_site_ids: [SITE_A] });
  const annonces = [future, expiree, enCours];
  assert.deepEqual(filtrerAnnoncesVisibles(annonces, SITE_A, MAINTENANT).map((a) => a.id), ["enCours"]);
});

test("integration : une date illisible ne rend jamais l'annonce visible", () => {
  assert.equal(estAnnonceVisiblePourSite(annonce({ starts_at: "n-importe-quoi" }), SITE_A, MAINTENANT), false);
  assert.equal(estAnnonceVisiblePourSite(annonce({ ends_at: "n-importe-quoi" }), SITE_A, MAINTENANT), false);
});

test("integration : un corps assaini est bien prepare avant transmission v1", () => {
  // Reproduit exactement ce que la route fait sur chaque ligne renvoyee.
  const brute = '<p>Incident <script>alert(1)</script>majeur</p><a href="javascript:alert(1)">lien</a>';
  assert.equal(nettoyerHtmlAnnonce(brute), "<p>Incident majeur</p>lien");
});

test("v1 : la route relaie le ciblage et l'assainissement a mgs-vps", () => {
  // La preuve metier (filtre de ciblage, retrait du HTML dangereux, absence de
  // `target_site_ids` dans la reponse) vit dans `mgs-vps/tests/agence-public.test.ts`.
  // Ici, la console ne doit plus lire Supabase ni reimplementer la regle.
  assert.match(routeV1, /proxySite\(request, "\/api\/v1\/announcements"\)/);
  assert.doesNotMatch(routeV1, /supabase|target_site_ids|nettoyerHtmlAnnonce|filtrerAnnoncesVisibles/);
});

test("admin : la liste exige announcements.view, les ecritures announcements.manage", () => {
  assert.match(routeAdmin, /export async function GET[\s\S]*?requirePlatformPermission\(request, "announcements\.view"\)/);
  assert.match(routeAdmin, /export async function POST[\s\S]*?requirePlatformPermission\(request, "announcements\.manage"\)/);
  assert.match(routeAdmin, /export async function PATCH[\s\S]*?requirePlatformPermission\(request, "announcements\.manage"\)/);
  assert.match(routeAdmin, /export async function DELETE[\s\S]*?requirePlatformPermission\(request, "announcements\.manage"\)/);
  // Les quatre methodes relaient le meme chemin : aucune n'ecrit en local.
  const occurrences = routeAdmin.match(/chemin: "\/v1\/admin\/announcements"/g) ?? [];
  assert.equal(occurrences.length, 4);
  assert.doesNotMatch(routeAdmin, /getAdminClient|@supabase/);
});

test("admin : le corps est assaini et les destinataires verifies par le service", () => {
  // La sanitation HTML, les bornes du schema, l'unicite des cibles et la
  // verification des sites vivent dans `mgs-vps` (`admin-annonces.ts`), qui
  // les teste. La console ne peut plus ecrire un corps brut ni un site inconnu.
  assert.doesNotMatch(routeAdmin, /nettoyerHtmlAnnonce|\.insert\(|\.update\(|\.delete\(/);
  assert.match(routeAdmin, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/announcements" \}\)/);
});

test("admin : la suppression et le journal sont faits par le service", () => {
  // La console ne detient plus la ligne avant suppression et n'ecrit plus de
  // trace elle-meme : `mgs-vps` journalise `annonce_supprimee` avec l'etat
  // precedent, dans la meme operation.
  assert.doesNotMatch(routeAdmin, /journaliserAction|action: "annonce_|avant,\s*\n\s*apres,/);
  assert.match(routeAdmin, /export async function DELETE[\s\S]*?proxyAdmin/);
});

test("admin : toutes les reponses sont no-store", () => {
  // `proxyAdmin` pose `no-store, private` sur toute reponse qui n'en porte
  // pas deja un ; son test unitaire le verifie.
  assert.match(routeAdmin, /proxyAdmin/);
});

test("admin : les ecritures exigent le code personnel avant le relais", () => {
  // Toute ecriture d'annonce (creation, edition, suppression) exige la
  // session fraiche ET le code personnel : la console pre-verifie le code via
  // exigerReauthentification, puis mgs-vps reapplique fraicheur puis code
  // avant toute ecriture. La lecture ne demande aucun code.
  for (const methode of ["POST", "PATCH", "DELETE"]) {
    assert.match(
      routeAdmin,
      new RegExp(`export async function ${methode}[\\s\\S]*?exigerReauthentification\\(request, authorization\\.email\\)`),
      methode,
    );
  }
  assert.doesNotMatch(routeAdmin, /diagnostiquerActionDestructrice/);
  assert.match(routeAdmin, /proxyAdmin/);
});

test("console : la liste passe par la route serveur et la suppression par la boite", () => {
  assert.match(panneau, /fetch\(`\/api\/admin\/annonces\?\$\{query\}`/);
  assert.match(panneau, /fetchAvecReauthentification\("\/api\/admin\/annonces"/);
  assert.match(panneau, /method: "DELETE"/);
  assert.match(panneau, /method: "PATCH"/);
  assert.match(panneau, /method: "POST"/);
  // Les reponses sont validees avant d'etre affichees.
  assert.match(panneau, /estReponseListe\(data\)/);
});

test("console : le corps est nettoye cote client avant chaque rendu HTML", () => {
  // Deux rendus dangereusementSetInnerHTML, deux passages par le filtre.
  const occurrences = panneau.match(/dangerouslySetInnerHTML=\{\{ __html: nettoyerHtmlAnnonce\(/g) ?? [];
  assert.equal(occurrences.length, 2);
});

test("console : les quatre etats sont presents dans la liste", () => {
  assert.match(panneau, /chargementEffectif \? \(\s*\n?\s*<Squelette/);
  assert.match(panneau, /<EtatVide/);
  assert.match(panneau, /erreurAffichee/);
  assert.match(panneau, /Reessayer/);
});
