import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  CODE_REAUTHENTIFICATION_REQUISE,
  MESSAGE_REAUTHENTIFICATION_REQUISE,
} from "../lib/admin-step-up-partage.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("le refus de confirmation est un contrat partage et non recopie", async () => {
  const route = await lire("../lib/admin-step-up-http.ts");
  assert.match(route, /status: 428/);
  assert.match(route, /CODE_REAUTHENTIFICATION_REQUISE/);
  assert.match(route, /MESSAGE_REAUTHENTIFICATION_REQUISE/);
  assert.match(route, /"cache-control": "no-store, private"/);
  assert.equal(CODE_REAUTHENTIFICATION_REQUISE, "AUTH_RECENTE_REQUISE");
  assert.match(MESSAGE_REAUTHENTIFICATION_REQUISE, /code reçu par e-mail/);
});

test("le navigateur reconnait le code, demande confirmation puis rejoue la requete", async () => {
  const client = await lire("../components/admin/reauthentification.tsx");
  assert.match(client, /CODE_REAUTHENTIFICATION_REQUISE/);
  assert.match(client, /reponse\.status !== 428/);
  assert.match(client, /demanderReauthentification\(\)/);
  assert.match(client, /return fetch\(entree, init\)/);
  assert.match(client, /\/api\/admin\/session/);
  assert.match(client, /token: valeur/);
});

test("les mutations sensibles passent toutes par la confirmation recente", async () => {
  const attendus = new Map([
    ["../app/api/admin/registre/route.ts", 3],
    ["../app/api/admin/sites/archive/route.ts", 1],
    ["../app/api/admin/sites/[siteId]/code/route.ts", 2],
    ["../app/api/admin/sites/credential/route.ts", 1],
    ["../app/api/admin/sites/deploy/route.ts", 1],
    ["../app/api/admin/sites/provision/route.ts", 1],
  ]);

  for (const [chemin, minimum] of attendus) {
    const code = await lire(chemin);
    assert.match(code, /exigerReauthentification\(request, authorization\.email\)/, chemin);
    assert.ok(
      (code.match(/exigerReauthentification\(request, authorization\.email\)/g) ?? []).length >= minimum,
      `${chemin} doit appeler la garde ${minimum} fois`,
    );
  }
});

test("les ecrans qui declenchent ces mutations utilisent le rejeu", async () => {
  const registre = await lire("../components/admin-registre.tsx");
  assert.equal((registre.match(/fetchAvecReauthentification\(URL_REGISTRE/g) ?? []).length, 3);

  const editeur = await lire("../components/admin/editeur-code.tsx");
  assert.equal((editeur.match(/fetchAvecReauthentification\(/g) ?? []).length, 3);

  const tableauDeBord = await lire("../components/admin-dashboard.tsx");
  assert.match(tableauDeBord, /fetchAvecReauthentification\(chemin/);
  assert.match(tableauDeBord, /<DialogueReauthentification email=\{dashboard\.admin_email\} \/>/);
});
