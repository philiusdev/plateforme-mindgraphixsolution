import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../components/admin-agency-requests.tsx", import.meta.url),
  "utf8",
);

// E1 : les boutons de decision (accepter/refuser) ne se rendent que sans
// devis formel (repli historique, devis_statut null) ou sur un devis
// deja envoye ; un brouillon jamais envoye les cache — le backend refuse
// la decision dans ce cas (409), l'ecran ne doit pas la proposer.
test("garde E1 : devis_statut lu par le normalisateur et condition des deux boutons", () => {
  assert.match(source, /devis_statut: texte\(ligne\.devis_statut, ""\) \|\| null/);
  assert.match(
    source,
    /demande\.quoted_price_cents !== null && \(demande\.devis_statut === null \|\| demande\.devis_statut === "envoye"\)/,
  );
  assert.match(
    source,
    /demande\.devis_statut === null \|\| demande\.devis_statut === "envoye" \? \(\s*<Bouton variante="text" danger/,
  );
});
