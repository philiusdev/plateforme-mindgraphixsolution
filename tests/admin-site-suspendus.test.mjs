import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/internal/site-suspendus/route.ts", import.meta.url),
  "utf8",
);

const workflow = readFileSync(
  new URL("../.github/workflows/surveillance-suspendus.yml", import.meta.url),
  "utf8",
);

test("la route exige CRON_SECRET avant toute lecture", () => {
  assert.match(route, /import \{ autoriserCron \} from "@\/lib\/cron-auth"/);
  assert.match(route, /if \(!autoriserCron\(request\)\)/);
  assert.match(route, /status: 401/);
  // Le refus doit preceder toute lecture ou ecriture : le controle est la
  // premiere instruction du GET.
  const auth = route.indexOf("if (!autoriserCron(request))");
  const lecture = route.indexOf('.from("sites")');
  assert.notEqual(auth, -1);
  assert.notEqual(lecture, -1);
  assert.ok(auth < lecture, "le controle CRON_SECRET doit preceder la premiere requete");
});

test("la route ne touche jamais aux sites actifs", () => {
  // Toutes les lectures de `sites` filtrent les archives, jamais l'inverse.
  assert.match(route, /\.not\("archived_at", "is", null\)/);
  assert.doesNotMatch(route, /\.is\("archived_at", null\)/);
  assert.doesNotMatch(route, /\.eq\("archived_at",/);
  // Aucun retour arriere sur les protections : la suspension reste.
  assert.doesNotMatch(route, /archived_at:\s*null/);
});

test("la route sonde au plus 20 archives par appel et n'ecrit rien ailleurs que le journal", () => {
  assert.match(route, /const TAILLE_LOT = 20/);
  assert.match(route, /\.range\(decalage, decalage \+ TAILLE_LOT - 1\)/);
  // La seule ecriture consentie est le journal ; aucune colonne de `sites`
  // n'est mise a jour.
  assert.doesNotMatch(route, /\.update\(/);
  assert.doesNotMatch(route, /\.insert\(/);
  assert.doesNotMatch(route, /\.delete\(/);
});

test("un site archive redevenu joignable pose une ligne de journal, sans re-suspension", () => {
  assert.match(route, /import \{ journaliserAction \} from "@\/lib\/admin-journal"/);
  const boucle = route.indexOf("for (const resultat of redevenusJoignables)");
  const appel = route.indexOf("await journaliserAction(", boucle === -1 ? 0 : boucle);
  assert.notEqual(boucle, -1);
  assert.notEqual(appel, -1);
  assert.ok(appel > boucle, "journaliserAction est appele dans la branche des redevenus");
  assert.match(route, /action: "site_suspendus_alerte"/);
  assert.match(route, /cible: "sites"/);
  assert.match(route, /cron:surveillance-suspendus/);
  // Aucun appel Vercel de re-suspension : la decision reste humaine.
  assert.doesNotMatch(route, /poserSiteSuspended|supprimerSiteSuspended|vercel-suspension/);
});

test("le workflow planifie sur master n'expose aucun secret aux PR", () => {
  assert.match(workflow, /schedule:/);
  assert.match(workflow, /- cron: "\*\/30 \* \* \* \*"/);
  assert.match(workflow, /permissions:\s*\n\s+contents: read/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/master'/);
  assert.match(workflow, /\$\{\{ vars\.MGS_PLATFORM_URL \|\| 'https:\/\/plateforme-mindgraphixsolution\.vercel\.app' \}\}\/api\/internal\/site-suspendus/);
  assert.match(workflow, /Authorization: Bearer \$\{\{ secrets\.CRON_SECRET \}\}/);
  // La branche `if` empeche les PR de recevoir le secret : la condition doit
  // exister sur le job, pas seulement dans un commentaire.
  assert.match(workflow, /\r?\n\s+if: github\.ref/);
});
