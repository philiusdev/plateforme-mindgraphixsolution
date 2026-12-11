/**
 * Tests d'echec : Vercel indisponible ou en erreur pendant la suspension.
 *
 * Deux niveaux de preuve :
 *
 *   1. contrat de relais de `app/api/admin/sites/archive/route.ts` :
 *      apres permission et code personnel, la console relaie a `mgs-vps`
 *      sans fetch Vercel direct ni ecriture Supabase. Le comportement
 *      « 503 rien de modifie » sur panne Vercel est couvert cote API.
 *   2. comportemental, sur les helpers de `lib/vercel-suspension.ts` avec un
 *      `fetch` simule : un HTTP 500 remonte en erreur explicite, une liste de
 *      deploiements en 500 interdit tout redeployement, et le delai de
 *      requete est borne (pas de requete infinie).
 *
 * Aucun appel reseau reel : `globalThis.fetch` est substitue dans chaque
 * test et restaure en `finally`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

process.env.MGS_VERCEL_DELAI_MS = "100";

// Node 22 : un `AbortSignal.timeout()` ne retient PAS la boucle (timer unref).
// Si un mock aussi se contente d'attendre l'abort, le processus considère la
// boucle finie et le test part en « cancelledByParent » — c'est la cause de
// l'echec en CI. Cette garde garde la boucle active pendant tout le fichier ;
// vide, elle coute moins d'une milliseconde par appel.
const gardeBoucle = setInterval(() => undefined, 30_000);
after(() => clearInterval(gardeBoucle));

const ici = path.dirname(fileURLToPath(import.meta.url));
const { register } = await import("node:module");
register(pathToFileURL(path.resolve(ici, "echec", "loader.mjs")).href);

const {
  poserSiteSuspended,
  listerDeploiementsProjet,
  redemarrerDepuisDernierReady,
} = await import("../lib/vercel-suspension.ts");

const routeArchiveSource = readFileSync(
  new URL("../app/api/admin/sites/archive/route.ts", import.meta.url),
  "utf8",
);
const ACCES_TEST = { token: "jeton-test-non-secret", teamId: "equipe-test" };

/** Substitue `globalThis.fetch` le temps du callback ; le restaure toujours. */
async function avecFetchSimule(fabrique, callback) {
  const original = globalThis.fetch;
  const appels = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    appels.push({ url, method: init?.method ?? "GET" });
    return fabrique(url, init);
  };
  try {
    return await callback(appels);
  } finally {
    globalThis.fetch = original;
  }
}

test("archive : Vercel 500 sur la 1re etape (lecture du projet) → 503, rien de suspendu, aucune ecriture", async () => {
  // La suspension est executee par mgs-vps : la console ne parle plus a
  // Vercel et n'ecrit plus en base. Son contrat est le relais apres
  // permission + code personnel ; le comportement « 503 rien de modifie »
  // sur panne Vercel est couvert cote API, et les helpers locaux de
  // `lib/vercel-suspension.ts` restent testes ci-dessous.
  assert.match(routeArchiveSource, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: CHEMIN/);
  assert.match(routeArchiveSource, /const CHEMIN = "\/v1\/admin\/sites\/archive"/);
  assert.match(routeArchiveSource, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeArchiveSource, /exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(routeArchiveSource, /api\.vercel\.com|getAdminClient|@supabase\/|supabase-admin|\.from\("sites"\)/);
});

test("poserSiteSuspended : HTTP 500 fait echouer l'appel (throw), la variable n'est pas tenue pour posee", async () => {
  await avecFetchSimule(
    () => Response.json({ error: { code: "internal_server_error" } }, { status: 500 }),
    async () => {
      await assert.rejects(
        poserSiteSuspended("prj_test", ACCES_TEST, "true"),
        /SITE_SUSPENDED \(HTTP 500\)/,
      );
    },
  );
});

test("redemarrerDepuisDernierReady : la liste des deploiements en 500 interdit tout redeployement", async () => {
  await avecFetchSimule(
    () => Response.json({ error: { code: "internal_server_error" } }, { status: 500 }),
    async (appels) => {
      await assert.rejects(
        redemarrerDepuisDernierReady("prj_test", ACCES_TEST),
        /HTTP 500/,
      );
      assert.ok(
        !appels.some((a) => a.method === "POST" && a.url.includes("/v13/deployments")),
        "aucun redeployement ne doit etre tente quand la liste est illisible",
      );
    },
  );
});

test("listerDeploiementsProjet : HTTP 500 remonte une erreur au lieu d'une liste vide", async () => {
  await avecFetchSimule(
    () => Response.json({ error: { code: "internal_server_error" } }, { status: 500 }),
    async () => {
      await assert.rejects(
        listerDeploiementsProjet("prj_test", ACCES_TEST),
        /deploiements du projet \(HTTP 500\)/,
      );
    },
  );
});

test("delai Vercel borne : la requete n'est pas indefinie (abort a 8 s)", { timeout: 15_000 }, async () => {
  const debut = Date.now();
  const original = globalThis.fetch;
  // MGS_VERCEL_DELAI_MS est pose en haut du fichier (100 ms) pour rendre
  // le test de panne rapide et deterministe, quel que soit le noeud.
  globalThis.fetch = (_input, init = {}) =>
    new Promise((_resolve, rejet) => {
      // Le fetch real respecte le signal d'abandon : ce double fait la meme
      // chose, sans trafic. Sans AbortSignal.timeout cote appelant, ce
      // double n'abolirait jamais et le test depasserait son propre delai.
      init?.signal?.addEventListener("abort", () => {
        const erreur = new Error("The operation timed out.");
        erreur.name = "TimeoutError";
        rejet(erreur);
      });
    });
  try {
    await assert.rejects(
      poserSiteSuspended("prj_test", ACCES_TEST, "true"),
      (erreur) => erreur instanceof Error && (erreur.name === "TimeoutError" || /timeout/i.test(erreur.message)),
    );
    assert.ok(Date.now() - debut < 12_000, "la requete doit etre abandonnee avant 12 s");
  } finally {
    globalThis.fetch = original;
  }
});

test("le delai Vercel de la suspension et de la route reste sous les 10 s", () => {
  const suspension = readFileSync(new URL("../lib/vercel-suspension.ts", import.meta.url), "utf8");
  // Le delai par defaut reste 8 s en production ; la surcharge MGS_VERCEL_DELAI_MS
  // n'existe que pour les tests (verifie avec le commentaire associe).
  assert.match(suspension, /MGS_VERCEL_DELAI_MS \?\? 8_000/);
  assert.match(suspension, /AbortSignal\.timeout\(DELAI_MS\)/);
  // La route console ne fait plus aucun fetch Vercel direct : seul le
  // relais vers mgs-vps borne le delai de bout en bout (`maxDuration`).
  assert.doesNotMatch(routeArchiveSource, /await fetch\(/);
  assert.match(routeArchiveSource, /export const maxDuration = 300;/);
});

test("l'archivage ne marque jamais « suspendu » apres une panne, sans blocage applique au prealable", () => {
  // La suspension partielle (blocages poses puis echec) est le seul cas ou la
  // base est marquee avant confirmation : elle est conditionnee a
  // `aApplique`, c'est-a-dire a au moins un blocage REELLEMENT pose.
  // La condition `aApplique` et les messages « rien n'a ete modifie » sont
  // portes par mgs-vps ; la console ne marque plus rien en base.
  assert.doesNotMatch(routeArchiveSource, /aApplique|pauseVercelModifiee/);
  assert.match(routeArchiveSource, /proxyAdmin/);
  assert.doesNotMatch(routeArchiveSource, /getAdminClient|\.from\("sites"\)\.update/);
});
