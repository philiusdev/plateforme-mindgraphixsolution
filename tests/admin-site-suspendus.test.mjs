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

test("la route exige CRON_SECRET avant tout arret explicite", () => {
  assert.match(route, /import \{ autoriserCron \} from "@\/lib\/cron-auth"/);
  assert.match(route, /if \(!autoriserCron\(request\)\)/);
  assert.match(route, /status: 401/);
  const auth = route.indexOf("if (!autoriserCron(request))");
  const arret = route.indexOf("arretConsole(ARRET_SITE_SUSPENDUS)");
  assert.notEqual(auth, -1);
  assert.notEqual(arret, -1);
  assert.ok(auth < arret, "le controle CRON_SECRET doit preceder le refus 503");
});

test("la surveillance est un 503 explicite sans aucune lecture de sites", () => {
  assert.match(route, /arretConsole\(ARRET_SITE_SUSPENDUS\)/);
  const payload = readFileSync(
    new URL("../lib/arrets-console-payload.ts", import.meta.url),
    "utf8",
  );
  assert.match(payload, /SURVEILLANCE_SITES_SUSPENDUS_INDISPONIBLE/);
  assert.match(payload, /ARRET_SITE_SUSPENDUS[\s\S]*?statut: 503/);
  // Aucune lecture, aucune sonde, aucune ecriture : le fichier ne contient
  // plus que la garde cron et le corps d'arret documente.
  assert.doesNotMatch(route, /supabase|getAdminClient|journaliserAction/);
  assert.doesNotMatch(route, /\.from\(|\.rpc\(/);
  assert.doesNotMatch(route, /sonderSiteHttp|archived_at/);
  assert.doesNotMatch(route, /archived_at:\s*null/);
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
