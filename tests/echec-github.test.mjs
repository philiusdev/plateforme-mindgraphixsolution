/**
 * Tests d'echec : GitHub repond 403 sur une action de developpement.
 *
 * Le declenchement du workflow du site (`declencherWorkflowSite`,
 * services/site-runner/github-actions.ts) est l'action d'integration qui
 * part de la plateforme vers GitHub : issue d'un commit valide par un
 * operateur, jamais relance silencieusement. Quand GitHub refuse (403, jeton
 * revoque, permission retiree), l'erreur DOIT remonter telle quelle : un
 * declenchement annonce « partie » sans 204 serait un faux succes — l'operateur
 * attendrait un run qui n'existera jamais.
 *
 * Aucun appel reseau reel : `globalThis.fetch` est substitue dans chaque
 * test et restaure en `finally`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";

import {
  declencherWorkflowSite,
  trouverExecutionWorkflow,
  annulerExecutionWorkflow,
} from "../services/site-runner/github-actions.ts";
const gardeBoucle = setInterval(() => undefined, 30_000);
after(() => clearInterval(gardeBoucle));


const INPUTS_TEST = {
  request_id: "123e4567-e89b-42d3-a456-426614174001",
  command: "npm",
  args_json: JSON.stringify(["test"]),
};
const ACCES_TEST = {
  owner: "mgs",
  repository: "plateforme",
  token: "jeton-github-factice-non-secret",
  workflow: "site-runner.yml",
};

async function avecFetchSimule(reponse, callback) {
  const original = globalThis.fetch;
  const appels = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    appels.push({ url, method: init?.method ?? "GET" });
    return reponse(url, init);
  };
  try {
    return await callback(appels);
  } finally {
    globalThis.fetch = original;
  }
}

test("declenchement de workflow : GitHub 403 remonte en erreur, jamais une 204 fantome", async () => {
  await avecFetchSimule(
    () => Response.json({ message: "Resource not accessible by integration" }, { status: 403 }),
    async (appels) => {
      await assert.rejects(
        declencherWorkflowSite({ ...ACCES_TEST, ref: "master", inputs: INPUTS_TEST }),
        /Le declenchement GitHub Actions a echoue \(HTTP 403\)\./,
      );
      assert.equal(appels.length, 1);
      assert.equal(appels[0].method, "POST");
      assert.match(appels[0].url, /\/actions\/workflows\/site-runner\.yml\/dispatches$/);
    },
  );
});

test("suivi des executions : GitHub 403 remonte en erreur au lieu d'une liste vide", async () => {
  await avecFetchSimule(
    () => Response.json({ message: "Forbidden" }, { status: 403 }),
    async () => {
      await assert.rejects(
        trouverExecutionWorkflow({
          owner: ACCES_TEST.owner,
          repository: ACCES_TEST.repository,
          token: ACCES_TEST.token,
          workflow: ACCES_TEST.workflow,
          requestId: INPUTS_TEST.request_id,
          since: Date.now(),
        }),
        /HTTP 403/,
      );
    },
  );
});

test("annulation d'une execution : GitHub 403 remonte en erreur", async () => {
  await avecFetchSimule(
    () => Response.json({ message: "Forbidden" }, { status: 403 }),
    async () => {
      await assert.rejects(
        annulerExecutionWorkflow({
          owner: ACCES_TEST.owner,
          repository: ACCES_TEST.repository,
          token: ACCES_TEST.token,
          runId: 42,
        }),
        /HTTP 403/,
      );
    },
  );
});

test("la route de verification de depot ne traduit jamais un refus GitHub en succes", () => {
  const source = readFileSync(
    new URL("../app/api/admin/development/providers/github/repository/route.ts", import.meta.url),
    "utf8",
  );
  // Un depot refuse (403/401/500 autre que 404) repond 502 explicite : le
  // depot n'est pas presente comme « verifie » ni rendu comme un succes.
  assert.match(source, /if \(!repositoryResponse\.ok\) \{[\s\S]{0,400}status: 502/);
  // Les erreurs de lecture de listes sont propagees champ par champ, jamais
  // absorbees en « liste vide » silencieuse : l'ecran affiche l'erreur de la
  // liste concernee (branches / pull_requests / issues / commits).
  assert.match(source, /error: branches\.error/);
  assert.match(source, /error: pulls\.error/);
  // Un echec complet de la route refute proprement, jamais un 200 partiel.
  assert.match(source, /status: 503/);
});

test("les delais GitHub du site-runner restent bornes (pas de requete infinie)", () => {
  const source = readFileSync(
    new URL("../services/site-runner/github-actions.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /AbortSignal\.timeout\(8_000\)/);
});
