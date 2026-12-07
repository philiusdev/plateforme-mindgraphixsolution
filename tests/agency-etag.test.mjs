import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import { calculerEtagAgence } from "../lib/agency-etag.ts";

const route = await readFile(new URL("../app/api/v1/agency/route.ts", import.meta.url), "utf8");

test("the agency route relays the conditional request to mgs-vps", () => {
  // L'ETag est calcule par mgs-vps ; la console ne fait que relayer la requete
  // conditionnelle et la reponse, sans lire Supabase.
  assert.match(route, /proxySite\(request, "\/api\/v1\/agency"\)/);
  assert.doesNotMatch(route, /supabase|calculerEtagAgence/);
});

test("the ETag changes when any agency response data changes", () => {
  const representation = {
    agence: { identite: { nom: "Agence MGS" } },
    offres: [{ id: "offre-1", prix: 100 }],
    demandes: [
      { id: "demande-recente", status: "en_attente" },
      { id: "demande-ancienne", status: "en_attente" },
    ],
  };
  const etag = calculerEtagAgence(JSON.stringify(representation));

  assert.match(etag, /^[A-Za-z0-9_-]+$/);
  assert.equal(etag, calculerEtagAgence(JSON.stringify(representation)));
  assert.notEqual(
    etag,
    calculerEtagAgence(JSON.stringify({
      ...representation,
      offres: [{ id: "offre-1", prix: 200 }],
    })),
  );
  assert.notEqual(
    etag,
    calculerEtagAgence(JSON.stringify({
      ...representation,
      demandes: [representation.demandes[0], { id: "demande-ancienne", status: "terminee" }],
    })),
  );
});
