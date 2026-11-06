import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import { requeteWebhookIpEpinglee } from "../lib/webhooks/request.ts";
import { fetchWebhookSecurise } from "../lib/webhooks/url.ts";

const ecouter = (serveur) => new Promise((resolve, reject) => {
  serveur.once("error", reject);
  serveur.listen(0, "127.0.0.1", () => {
    serveur.removeListener("error", reject);
    resolve(serveur.address().port);
  });
});

const fermer = (serveur) => new Promise((resolve, reject) => {
  serveur.close((erreur) => erreur ? reject(erreur) : resolve());
});

test("une livraison webhook epingle le DNS et ne suit pas une redirection", async () => {
  let accesInterne = 0;
  const cibleInterne = createServer((_request, response) => {
    accesInterne += 1;
    response.end("secret interne");
  });
  const portInterne = await ecouter(cibleInterne);

  const ciblePublique = createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { Location: `http://127.0.0.1:${portInterne}/metadata` });
      response.end("redirection");
      return;
    }
    response.end("ok");
  });
  const portPublic = await ecouter(ciblePublique);

  try {
    const response = await requeteWebhookIpEpinglee(
      `http://webhook.test:${portPublic}/redirect`,
      { address: "127.0.0.1", family: 4 },
      { method: "POST", headers: {}, body: "{}" },
    );

    assert.equal(response.status, 302);
    assert.equal(response.ok, false);
    assert.equal(await response.text(), "redirection");
    assert.equal(accesInterne, 0);
  } finally {
    await Promise.all([fermer(ciblePublique), fermer(cibleInterne)]);
  }
});

test("la requete webhook securisee refuse une adresse privee avant toute connexion", async () => {
  await assert.rejects(
    fetchWebhookSecurise("http://127.0.0.1/hook", {
      method: "POST",
      headers: {},
      body: "{}",
    }),
    /adresse interne/i,
  );
});
