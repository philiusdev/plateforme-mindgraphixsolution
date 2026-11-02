import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panneau = readFileSync(
  new URL("../components/admin/panneau-demandes.tsx", import.meta.url),
  "utf8",
);
const routeAdmin = readFileSync(
  new URL("../app/api/admin/route.ts", import.meta.url),
  "utf8",
);

test("le transfert d’un devis recherche les espaces actifs sur toute la base par pages", () => {
  assert.match(panneau, /sections: "tenants"/);
  assert.match(panneau, /tenants_page: String\(pageEspaces\)/);
  assert.match(panneau, /tenants_taille: "20"/);
  assert.match(panneau, /tenants_statut: "active"/);
  assert.match(panneau, /parametres\.set\("tenants_q", rechercheEspaces\)/);
  assert.match(panneau, /Espace destinataire : nom ou identifiant/);
  assert.match(panneau, /onPage=\{setPageEspaces\}/);
});

test("la recherche du destinataire garde le nom choisi et transmet son identifiant", () => {
  assert.match(panneau, /espacesParDemande\[devis\.id\]\?\.id/);
  assert.match(panneau, /suivant\[devis\.id\] = espace/);
  assert.match(panneau, /onConvertir\(devis, tenantId\)/);
  assert.match(routeAdmin, /q: parametre\(url, "tenants_q"\)/);
  assert.match(routeAdmin, /statut: parametre\(url, "tenants_statut"\)/);
  assert.match(routeAdmin, /range\(debut, debut \+ filtres\.taille - 1\)/);
});
