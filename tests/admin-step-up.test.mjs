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

test("les decisions d'argent passent toutes par la confirmation recente", async () => {
  // La route generique porte deux ecritures possibles — creation et
  // modification — et la garde doit etre posee sur les deux : un abonnement
  // s'ouvre par POST et se resilie par PATCH.
  const tableauDeBord = await lire("../app/api/admin/route.ts");
  assert.equal(
    (tableauDeBord.match(/exigerReauthentification\(request, authorization\.email\)/g) ?? []).length,
    2,
  );
  assert.match(tableauDeBord, /permission === "billing\.manage"/);

  const attendus = new Map([
    ["../app/api/admin/agency/formules/route.ts", /exigerReauthentification\(request, autorisation\.email\)/],
    ["../app/api/admin/agency/contrats/[id]/facture/route.ts", /exigerReauthentification\(request, agent\.email\)/],
    ["../app/api/admin/agency/factures/[id]/route.ts", /exigerReauthentification\(request, agent\.email\)/],
  ]);

  for (const [chemin, motif] of attendus) {
    const code = await lire(chemin);
    assert.match(code, motif, chemin);
  }
});

test("les ecrans d'argent utilisent le rejeu", async () => {
  const devis = await lire("../components/admin-agency-devis.tsx");
  assert.match(devis, /fetchAvecReauthentification\(chemin/);

  const formules = await lire("../components/admin-billing-formules.tsx");
  assert.equal(
    (formules.match(/fetchAvecReauthentification\("\/api\/admin\/agency\/formules"/g) ?? []).length,
    2,
  );
});

test("les devis et les actions de demande qui engagent un montant sont couverts", async () => {
  const devis = await lire("../app/api/admin/agency/devis/route.ts");
  assert.match(devis, /exigerReauthentification\(request, agent\.email\)/);

  const devisUnitaire = await lire("../app/api/admin/agency/devis/[id]/route.ts");
  assert.equal(
    (devisUnitaire.match(/exigerReauthentification\(request, agent\.email\)/g) ?? []).length,
    2,
    "envoyer un devis et enregistrer une decision doivent tous deux confirmer",
  );

  for (const chemin of [
    "../app/api/admin/agency/requests/route.ts",
    "../app/api/admin/agency/requests/[id]/route.ts",
  ]) {
    const code = await lire(chemin);
    assert.match(code, /actionEngageUnMontant\(charge\.action\)/, chemin);
    assert.match(code, /exigerReauthentification\(request, agent\.email\)/, chemin);
  }

  // La liste est la seule definition : si une action d'argent est ajoutee
  // ailleurs, elle ne sera pas protegee par accident.
  const validation = await lire("../lib/agency-validation.ts");
  assert.match(
    validation,
    /ACTIONS_ENGAGEANT_UN_MONTANT = \["chiffrer", "accepter", "marquer_payee"\]/,
  );

  const demandes = await lire("../components/admin-agency-requests.tsx");
  assert.match(demandes, /fetchAvecReauthentification\(URL_DEMANDES/);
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
