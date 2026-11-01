import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

// Une action journalisee est ecrite soit en dur (`action: "devis_cree"`),
// soit dans un ternaire quand une meme route trace deux decisions opposées
// (`action: accepte ? "devis_accepte" : "devis_refuse"`). Les deux formes
// laissent la meme trace : le test accepte donc le litteral des deux cotes du
// `?` et du `:`, sans exiger une ecriture particuliere.
const actionJournalisee = (action) => new RegExp(`(?:action: |\\? |: )"${action}"`);

const ROUTES = new Map([
  ["../app/api/admin/agency/devis/route.ts", ["devis_cree"]],
  ["../app/api/admin/agency/devis/[id]/route.ts", ["devis_envoye", "devis_accepte", "devis_refuse"]],
  ["../app/api/admin/agency/contrats/[id]/facture/route.ts", ["facture_emise"]],
  ["../app/api/admin/agency/factures/[id]/route.ts", ["facture_encaissee"]],
]);

test("la chaine devis, contrat et facture laisse une trace comptable", async () => {
  for (const [chemin, actions] of ROUTES) {
    const code = await lire(chemin);

    assert.match(code, /journaliserAction\(getAdminClient\(\), agent\.email,/, chemin);
    assert.match(code, /cible: "agency_(quotes|invoices)"/, chemin);
    assert.match(code, /cible_id:/, chemin);

    for (const action of actions) {
      assert.match(code, actionJournalisee(action), `${chemin} doit journaliser ${action}`);
    }
  }
});

test("une trace est ecrite apres la reussite, jamais avant l'ecriture metier", async () => {
  const code = await lire("../app/api/admin/agency/factures/[id]/route.ts");

  const appel = code.indexOf("await encaisserFacture(agent, id)");
  const echec = code.indexOf("if (!resultat.ok)", appel);
  const trace = code.indexOf("await journaliserAction(", echec);

  assert.ok(appel > 0, "l'encaissement doit etre appele");
  assert.ok(echec > appel, "l'echec doit etre traite avant la trace");
  assert.ok(trace > echec, "la trace ne doit pas precede l'encaissement");
});

test("le journal d'audit reste la seule porte d'ecriture", async () => {
  for (const chemin of ROUTES.keys()) {
    const code = await lire(chemin);
    assert.doesNotMatch(code, /from\("admin_audit_log"\)/, chemin);
  }
});
