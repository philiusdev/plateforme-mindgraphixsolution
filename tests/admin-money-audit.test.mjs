import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

// La chaine comptable n'ecrit plus dans Supabase depuis la console : chaque
// route relaie vers `mgs-vps`, qui tient le journal, les statuts et les
// montants dans la meme transaction. Les preuves metier vivent dans
// `mgs-vps/tests/admin-agence-documents.test.ts`.
const ROUTES = new Map([
  ["../app/api/admin/agency/devis/route.ts", /\/v1\/admin\/agency\/devis/],
  ["../app/api/admin/agency/devis/[id]/route.ts", /\/v1\/admin\/agency\/devis\/\$\{encodeURIComponent\(id\)\}/],
  ["../app/api/admin/agency/contrats/[id]/facture/route.ts", /\/v1\/admin\/agency\/contrats\/\$\{encodeURIComponent\(id\)\}\/facture/],
  ["../app/api/admin/agency/contrats/[id]/signature/route.ts", /\/v1\/admin\/agency\/contrats\/\$\{encodeURIComponent\(id\)\}\/signature/],
  ["../app/api/admin/agency/factures/[id]/route.ts", /\/v1\/admin\/agency\/factures\/\$\{encodeURIComponent\(id\)\}/],
]);

test("la chaine devis, contrat et facture est relayée à mgs-vps", async () => {
  for (const [chemin, motif] of ROUTES) {
    const code = await lire(chemin);

    assert.match(code, /proxyAdmin/, chemin);
    assert.match(code, motif, chemin);
    assert.match(code, /requirePlatformPermission/, chemin);

    // Aucune lecture ni écriture métier ne reste dans la console.
    assert.doesNotMatch(code, /getAdminClient|supabase-admin/, chemin);
    assert.doesNotMatch(code, /from\("agency_(quotes|quote_items|invoices|contracts)"\)/, chemin);
    assert.doesNotMatch(code, /journaliserAction/, chemin);
    assert.doesNotMatch(code, /encaisserFacture|emettreFacture|creerDevis|deciderDevis/, chemin);
  }
});

test("la console ne peut plus fixer ni recalculer un montant de facture", async () => {
  const facture = await lire("../app/api/admin/agency/factures/[id]/route.ts");
  const contrat = await lire("../app/api/admin/agency/contrats/[id]/facture/route.ts");

  // Le corps de l'encaissement n'est pas lu ; l'émission ne reçoit que le
  // délai d'échéance et le montant vient du devis accepté côté API.
  assert.doesNotMatch(facture, /request\.json|total_cents|unit_price_cents|amount_cents/);
  assert.match(contrat, /proxyAdmin/);
  assert.doesNotMatch(contrat, /total_cents|montant_cents|unit_price_cents|amount_cents/);
});

test("le journal d'audit n'est plus écrit par la console", async () => {
  for (const chemin of ROUTES.keys()) {
    const code = await lire(chemin);
    assert.doesNotMatch(code, /admin_audit_log|journaliserAction/, chemin);
  }
});
