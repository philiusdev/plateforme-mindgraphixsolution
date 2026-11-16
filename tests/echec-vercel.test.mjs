/**
 * Tests d'echec : Vercel indisponible ou en erreur pendant la suspension.
 *
 * Deux niveaux de preuve :
 *
 *   1. comportemental, sur le gestionnaire POST de
 *      `app/api/admin/sites/archive/route.ts` : Vercel repond 500 a la
 *      PREMIERE etape de la suspension (la lecture du projet, avant tout
 *      blocage). La route doit repondre 503 « rien n'a ete modifie », et le
 *      faux client Supabase ne doit enregistrer AUCUNE ecriture (ni `update`
 *      sur `sites`, ni `insert` dans `site_operations`, ni RPC d'audit) :
 *      rien ne peut etre marque « suspendu » quand la dependance echoue avant
 *      la moindre modification.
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

const { creerFauxSupabase, SITE_TEST } = await import("./echec/faux-supabase.mjs");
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
  globalThis.__MGS_FAUX_SUPABASE__ = creerFauxSupabase({ site: SITE_TEST });
  try {
    await avecFetchSimule(
      (url) => {
        if (url.startsWith("https://api.vercel.com/")) {
          return Response.json(
            { error: { code: "internal_server_error", message: "boom" } },
            { status: 500 },
          );
        }
        throw new Error(`Appel reseau inattendu: ${url}`);
      },
      async (appels) => {
        const { POST } = await import("../app/api/admin/sites/archive/route.ts");
        const reponse = await POST(
          new Request("http://127.0.0.1/api/admin/sites/archive", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              site_id: SITE_TEST.id,
              action: "archiver",
              raison: "impaye",
            }),
          }),
        );

        assert.equal(reponse.status, 503);
        const corps = await reponse.json();
        assert.match(corps.error, /Rien n’a été modifié/);

        // Aucune ecriture nulle part : la fiche du site reste intacte, pas
        // d'operation journalisee, pas de trace d'audit.
        const faux = globalThis.__MGS_FAUX_SUPABASE__;
        assert.ok(
          !faux.appels.some((a) => a.table === "sites" && a.methode !== "select"),
          `ecriture inattendue sur sites : ${JSON.stringify(faux.appels)}`,
        );
        assert.ok(
          !faux.appels.some((a) => a.table === "site_operations" && a.methode === "insert"),
          "aucune operation ne doit etre creee quand la 1re etape echoue",
        );
        assert.ok(
          !faux.appels.some((a) => a.rpc === "journaliser_action"),
          "aucune trace d'audit ne doit etre posee avant le premier blocage",
        );

        // Vercel n'a recu qu'une lecture (le projet) : aucune couche appliquee.
        const versVercel = appels.filter((a) => a.url.startsWith("https://api.vercel.com/"));
        assert.equal(versVercel.length, 1);
        assert.equal(versVercel[0].method, "GET");
      },
    );
  } finally {
    delete globalThis.__MGS_FAUX_SUPABASE__;
  }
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
  assert.match(routeArchiveSource, /const DELAI_VERCEL_MS = 8_000;/);
  const timeoutsRoute = routeArchiveSource.match(/AbortSignal\.timeout\(DELAI_VERCEL_MS\)/g) ?? [];
  // Chaque fetch de la route passe par le meme delai borne : aucune requete
  // ne part sans AbortSignal.timeout.
  const fetchesRoute = routeArchiveSource.match(/await fetch\(/g) ?? [];
  assert.ok(fetchesRoute.length >= 3, "fetches attendus dans la route d'archivage");
  assert.equal(
    timeoutsRoute.length,
    fetchesRoute.length,
    "chaque fetch de la route doit porter le meme AbortSignal.timeout",
  );
});

test("l'archivage ne marque jamais « suspendu » apres une panne, sans blocage applique au prealable", () => {
  // La suspension partielle (blocages poses puis echec) est le seul cas ou la
  // base est marquee avant confirmation : elle est conditionnee a
  // `aApplique`, c'est-a-dire a au moins un blocage REELLEMENT pose.
  assert.match(routeArchiveSource, /const aApplique = pauseVercelModifiee \|\| protectionVercelModifiee \|\| coucheCPosee;/);
  assert.match(routeArchiveSource, /if \(aApplique\)/);
  assert.match(routeArchiveSource, /Rien n’a été modifié\./);
  assert.match(routeArchiveSource, /Rien n’a été appliqué\./);
});
