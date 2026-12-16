/**
 * Tests de `scripts/audit-supabase.mjs`.
 *
 * Chaque cas construit un petit depot dans un dossier temporaire : le depot
 * reel n'est jamais modifie. On verifie le contrat qui compte pour
 * l'integration — un faux fichier Supabase est detecte, un fichier propre est
 * ignore, les dossiers exclus ne sont pas parcourus, et la dependance
 * indirecte par un helper local est signalee sans faire echouer le mode par
 * defaut.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const RACINE_TEST = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT = join(RACINE_TEST, "scripts", "audit-supabase.mjs");
const MARQUEUR_ENV = "valeur-qui-ne-doit-jamais-apparaitre-dans-l-audit";

async function creerDepot(t) {
  const racine = await mkdtemp(join(tmpdir(), "audit-supabase-"));
  t.after(async () => {
    await rm(racine, { recursive: true, force: true });
  });
  return racine;
}

async function ecrire(racine, chemin, contenu) {
  const absolu = join(racine, chemin);
  await mkdir(dirname(absolu), { recursive: true });
  await writeFile(absolu, contenu, "utf8");
}

function lancerAudit(racine, argumentsSupplementaires = []) {
  return spawnSync(
    process.execPath,
    [SCRIPT, "--json", "--root", racine, ...argumentsSupplementaires],
    { encoding: "utf8", timeout: 30_000 },
  );
}

function lireRapport(resultat) {
  assert.equal(resultat.error, undefined, resultat.error?.message);
  assert.ok(resultat.stdout.trim(), `sortie vide ; stderr = ${resultat.stderr}`);
  return JSON.parse(resultat.stdout);
}

test("detecte un faux fichier Supabase et le classe dans les sites", async (t) => {
  const racine = await creerDepot(t);

  await ecrire(
    racine,
    "lib/supabase-admin.ts",
    [
      'import { createClient } from "@supabase/supabase-js";',
      "export function getAdminClient() {",
      "  return createClient('http://localhost', 'cle-factice');",
      "}",
    ].join("\n"),
  );

  await ecrire(
    racine,
    "app/api/admin/sites/faux/route.ts",
    [
      'import { getAdminClient } from "@/lib/supabase-admin";',
      "export async function GET() {",
      '  return getAdminClient().from("sites").select("*");',
      "}",
    ].join("\n"),
  );

  const resultat = lancerAudit(racine);
  assert.equal(resultat.status, 1, resultat.stderr);

  const rapport = lireRapport(resultat);
  assert.equal(rapport.resume.fichiersCouples, 2);
  assert.equal(rapport.resume.routesDirectes, 1);

  const route = rapport.fichiersCouples.find(
    (fichier) => fichier.chemin === "app/api/admin/sites/faux/route.ts",
  );
  assert.ok(route, "la route fautive doit apparaitre");
  assert.equal(route.estRouteApi, true);
  assert.equal(route.fonctionnalite, "sites");
  assert.ok(route.from.includes("sites"));
  assert.ok(
    rapport.routesCouplees.some(
      (entree) => entree.chemin === route.chemin && entree.direct === true,
    ),
  );
});

test("ignore un fichier propre, les commentaires et les dossiers exclus", async (t) => {
  const racine = await creerDepot(t);

  await ecrire(
    racine,
    "app/api/propre/route.ts",
    [
      "// Cette route ne doit plus importer @supabase/supabase-js.",
      "// Le commentaire mentionne supabase.from(\"sites\") sans l'executer.",
      "export async function GET() {",
      "  return Response.json({ ok: true });",
      "}",
    ].join("\n"),
  );
  await ecrire(
    racine,
    "lib/propre.ts",
    'export const MESSAGE = "aucun client Supabase ici";',
  );

  // Ces emplacements ne doivent jamais etre parcourus.
  await ecrire(
    racine,
    "node_modules/faux/index.ts",
    'import { createClient } from "@supabase/supabase-js";',
  );
  await ecrire(
    racine,
    ".next/faux/index.ts",
    'import { createClient } from "@supabase/supabase-js";',
  );
  await ecrire(
    racine,
    ".worktrees/autre/app/api/faux/route.ts",
    'import { getAdminClient } from "@/lib/supabase-admin";',
  );
  await ecrire(
    racine,
    "app/api/propre/historique.test.ts",
    'import { createClient } from "@supabase/supabase-js";',
  );

  // Un secret local ne doit jamais etre lu, ni recopie dans la sortie.
  await ecrire(racine, ".env.local", `SUPABASE_SERVICE_ROLE_KEY=${MARQUEUR_ENV}\n`);

  const resultat = lancerAudit(racine);
  assert.equal(resultat.status, 0, resultat.stderr);

  const rapport = lireRapport(resultat);
  assert.equal(rapport.resume.fichiersCouples, 0);
  assert.equal(rapport.resume.routesDirectes, 0);
  assert.equal(rapport.resume.routesCouplees, 0);
  assert.ok(!resultat.stdout.includes(MARQUEUR_ENV));
  assert.ok(!resultat.stdout.includes("SUPABASE_SERVICE_ROLE_KEY"));
  assert.equal(rapport.resume.dossierSupabasePresent, false);
});

test("signale une route couplee indirectement par un helper local", async (t) => {
  const racine = await creerDepot(t);

  await ecrire(
    racine,
    "lib/supabase-admin.ts",
    'import { createClient } from "@supabase/supabase-js";\nexport const client = createClient;',
  );
  await ecrire(
    racine,
    "lib/helper.ts",
    'import { getAdminClient } from "@/lib/supabase-admin";\nexport const lire = () => getAdminClient().from("sites").select("*");',
  );
  await ecrire(
    racine,
    "app/api/admin/sites/indirect/route.ts",
    [
      'import { lire } from "@/lib/helper";',
      "export async function GET() {",
      "  return Response.json(await lire());",
      "}",
    ].join("\n"),
  );

  const parDefaut = lancerAudit(racine);
  assert.equal(parDefaut.status, 0, "le mode par defaut ne compte que les imports directs");
  const rapport = lireRapport(parDefaut);
  assert.equal(rapport.resume.routesDirectes, 0);
  assert.equal(rapport.resume.routesCoupleesIndirectement, 1);
  const route = rapport.routesCouplees.find(
    (entree) => entree.chemin === "app/api/admin/sites/indirect/route.ts",
  );
  assert.ok(route);
  assert.equal(route.direct, false);
  // La chaine s'arrete au premier module directement couple ; c'est lui qui
  // importe `supabase-admin`, et il figure dans `fichiersCouples`.
  assert.deepEqual(route.chaine, ["lib/helper.ts"]);
  assert.ok(
    rapport.fichiersCouples.some((fichier) => fichier.chemin === "lib/helper.ts"),
  );

  const strict = lancerAudit(racine, ["--strict"]);
  assert.equal(strict.status, 1, "le mode strict refuse une route couplee indirectement");
  assert.equal(lireRapport(strict).resume.codeSortie, 1);
});

test("distingue un import de type d'un client a l'execution", async (t) => {
  const racine = await creerDepot(t);

  await ecrire(
    racine,
    "lib/types-seulement.ts",
    'import type { SupabaseClient } from "@supabase/supabase-js";\nexport type Client = SupabaseClient;',
  );
  await ecrire(
    racine,
    "lib/execution.ts",
    'import { createClient } from "@supabase/supabase-js";\nexport const client = createClient;',
  );

  const rapport = lireRapport(lancerAudit(racine));
  const typeSeulement = rapport.fichiersCouples.find(
    (fichier) => fichier.chemin === "lib/types-seulement.ts",
  );
  const execution = rapport.fichiersCouples.find(
    (fichier) => fichier.chemin === "lib/execution.ts",
  );

  assert.ok(typeSeulement);
  assert.equal(typeSeulement.typeSeulement, true);
  assert.ok(execution);
  assert.equal(execution.typeSeulement, false);
});

test("detecte un module local supabase/server et un appel createServerClient nu", async (t) => {
  const racine = await creerDepot(t);

  await ecrire(
    racine,
    "app/api/admin/sites/par-module-local/route.ts",
    [
      'import { creerClientServeur } from "@/lib/supabase/server";',
      "export async function GET() {",
      '  const supabase = await creerClientServeur();',
      '  return supabase.from("sites").select("*");',
      "}",
    ].join("\n"),
  );
  await ecrire(
    racine,
    "app/api/admin/sites/par-create-server-client/route.ts",
    [
      "export async function GET() {",
      "  return createServerClient().from('sites').select('*');",
      "}",
    ].join("\n"),
  );

  const resultat = lancerAudit(racine);
  assert.equal(resultat.status, 1, resultat.stderr);

  const rapport = lireRapport(resultat);
  assert.equal(rapport.resume.routesDirectes, 2);
  const parModuleLocal = rapport.fichiersCouples.find(
    (fichier) => fichier.chemin === "app/api/admin/sites/par-module-local/route.ts",
  );
  const parCreateServerClient = rapport.fichiersCouples.find(
    (fichier) =>
      fichier.chemin === "app/api/admin/sites/par-create-server-client/route.ts",
  );
  assert.ok(parModuleLocal, "l'import de supabase/server doit etre detecte");
  assert.ok(parModuleLocal.from.includes("sites"));
  assert.ok(parCreateServerClient, "l'appel createServerClient nu doit etre detecte");
  assert.ok(parCreateServerClient.createServerClient >= 1);
  assert.ok(parCreateServerClient.from.includes("sites"));
});

test("signale un dossier supabase/ revenu a la racine du depot audite", async (t) => {
  const racine = await creerDepot(t);

  await ecrire(
    racine,
    "app/api/propre/route.ts",
    "export async function GET() { return Response.json({ ok: true }); }\n",
  );
  await ecrire(racine, "supabase/config.toml", 'project_id = "retour-interdit"\n');

  const resultat = lancerAudit(racine);
  assert.equal(resultat.status, 1, resultat.stderr);

  const rapport = lireRapport(resultat);
  assert.equal(rapport.resume.dossierSupabasePresent, true);
  assert.equal(rapport.resume.routesDirectes, 0);
});

test("le depot reel ne contient plus de dossier supabase/", () => {
  assert.equal(
    existsSync(join(RACINE_TEST, "supabase")),
    false,
    "le dossier supabase/ ne doit pas revenir dans le depot",
  );
});
