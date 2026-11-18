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

test("v1 : la route applique le post-filtre de ciblage avant d'envoyer", () => {
  assert.match(routeV1, /filtrerAnnoncesVisibles\(data \?\? \[\], auth\.siteId/);
  // Le filtre SQL d'origine est toujours en place (premiere barriere).
  assert.match(routeV1, /target_site_ids\.cs\.\{\$\{auth\.siteId\}\}/);
  assert.match(routeV1, /target_site_ids\.is\.null/);
});

test("v1 : la route n'envoie ni corps brut ni identifiants des sites concernes", () => {
  assert.match(routeV1, /body: nettoyerHtmlAnnonce\(annonce\.body\)/);
  assert.doesNotMatch(routeV1, /target_site_ids: annonce\.target_site_ids/);
  assert.match(routeV1, /no-store/);
});

test("admin : la liste exige announcements.view, les ecritures announcements.manage", () => {
  assert.match(routeAdmin, /export async function GET[\s\S]*?requirePlatformPermission\(request, "announcements\.view"\)/);
  assert.match(routeAdmin, /export async function POST[\s\S]*?requirePlatformPermission\(request, "announcements\.manage"\)/);
  assert.match(routeAdmin, /export async function PATCH[\s\S]*?requirePlatformPermission\(request, "announcements\.manage"\)/);
  assert.match(routeAdmin, /export async function DELETE[\s\S]*?requirePlatformPermission\(request, "announcements\.manage"\)/);
});

test("admin : le corps est assaini AVANT stockage et refuse s'il ne reste rien", () => {
  assert.match(routeAdmin, /nettoyerHtmlAnnonce/);
  // Insertion : le corps assaini est ce qui est ecrit, pas l'entree brute.
  assert.match(routeAdmin, /\.insert\(\{ \.\.\.payload, body: bodyNettoye, ends_at \}\)/);
  // Mise a jour : idem, ecriture.body porte la version filtree.
  assert.match(routeAdmin, /ecriture\.body = bodyNettoye/);
  assert.match(routeAdmin, /Le message ne contient aucun contenu autorisé\./);
});

test("admin : titres bornes, importance enumeree, cibles uuid uniques et bornees", () => {
  assert.match(routeAdmin, /title: z\.string\(\)\.trim\(\)\.min\(3[^)]*\)\.max\(160/);
  assert.match(routeAdmin, /body: z\.string\(\)\.trim\(\)\.min\(3[^)]*\)\.max\(4000/);
  assert.match(routeAdmin, /severity: IMPORTANCE_ENUM/);
  assert.match(routeAdmin, /\.min\(1, "Choisissez au moins un site/);
  assert.match(routeAdmin, /\.max\(100/);
  assert.match(routeAdmin, /new Set\(ids\)\.size === ids\.length/);
  assert.match(routeAdmin, /target_site_ids: z\s*\n?\s*\.array\(z\.string\(\)\.uuid\(\)\)/);
});

test("admin : les destinataires sont verifies avant publication et avant edition", () => {
  // Deux blocs de verification : un dans POST, un dans PATCH.
  const occurrences = routeAdmin.match(/\.in\("id", (payload|modifications)\.target_site_ids\)/g) ?? [];
  assert.equal(occurrences.length, 2);
  assert.match(routeAdmin, /Un site sélectionné n’existe plus\./);
});

test("admin : la suppression est reelle, definitive et journalisee avant renvoi", () => {
  assert.match(routeAdmin, /\.delete\(\)\s*\n\s*\.eq\("id", id\)/);
  assert.match(routeAdmin, /action: "annonce_supprimee"/);
  assert.match(routeAdmin, /apres: null/);
  // Rupture assumee (objectif 2026-11) : la suppression d'une annonce est
  // un geste de moderation courant — un clic, sans code. Le geste critique
  // (creation/edition avec severite critical) garde la reauthentification.
  assert.doesNotMatch(routeAdmin, /export async function DELETE[\s\S]*?exig\w*CodePersonnel|export async function DELETE[\s\S]*?exig\w*Reauthentification/);
});

test("admin : la creation et la modification sont journalisees sans secret", () => {
  assert.match(routeAdmin, /action: "annonce_creee"/);
  assert.match(routeAdmin, /action: "annonce_modifiee"/);
  assert.match(routeAdmin, /avant,\s*\n\s*apres,/);
  assert.match(routeAdmin, /cible: "announcement"/);
  // Aucun secret dans les ecritures de journal : que des titres et cibles.
  assert.doesNotMatch(routeAdmin, /journaliserAction\([^)]*secret/s);
});

test("admin : toutes les reponses sont no-store", () => {
  const entetes = routeAdmin.match(/headers: EN_TETE_NO_STORE/g) ?? [];
  assert.ok(entetes.length >= 15, `attendu au moins 15 reponses no-store, vu ${entetes.length}`);
  assert.match(routeAdmin, /"cache-control": "no-store, private"/);
});

test("admin : edition d une annonce inexistante renvoie 404 et pas un succes vide", () => {
  assert.match(routeAdmin, /const \{ data: avant, error: erreurLecture \} = await supabase[\s\S]*?\.maybeSingle\(\)/);
  assert.match(routeAdmin, /\{ error: "Annonce introuvable\." \},\s*\n\s*\{ status: 404/);
});

test("admin : la criticite effective decide de la reauthentification en edition", () => {
  assert.match(routeAdmin, /const severiteEffective = modifications\.severity \?\? avant\.severity/);
});

test("admin : l importance critique exige la reauthentification complete a la creation", () => {
  // Rupture assumee (objectif 2026-11) : la creation et l'edition d'une
  // annonce non critique sont un geste de moderation courant — un clic,
  // sans code personnel. Seule l'importance critique passe par le
  // diagnostic partage et exige la confirmation.
  assert.match(routeAdmin, /diagnostiquerActionDestructrice\(\{ kind: "announcement", severity: payload\.severity \}\)/);
  assert.doesNotMatch(routeAdmin, /exig\w*CodePersonnel\(request, authorization\.email\)/);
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
