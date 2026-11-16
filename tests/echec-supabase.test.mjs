/**
 * Tests d'echec : Supabase indisponible sur une route de LECTURE.
 *
 * Verifie la promesse de la console : quand la base ne repond pas, la lecture
 * refute avec une erreur propre (503) et rien n'annonce un succes. Le test
 * comportemental appelle reellement le gestionnaire GET de
 * `app/api/admin/journal/route.ts` ; le double de `@/lib/supabase-admin`
 * (tests/echec/stubs/) rend soit le vrai client — la requete part alors vers
 * une adresse injoignable — soit un faux client dont la base renvoie un
 * timeout, selon le cablage `globalThis.__MGS_FAUX_SUPABASE__`.
 *
 * Aucun appel ne sort de la machine : le faux client court-circuite le
 * reseau, le client reel vise 127.0.0.1:1.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ici = path.dirname(fileURLToPath(import.meta.url));
const { register } = await import("node:module");
register(pathToFileURL(path.resolve(ici, "echec", "loader.mjs")).href);
const gardeBoucle = setInterval(() => undefined, 30_000);
after(() => clearInterval(gardeBoucle));

const { creerFauxSupabase } = await import("./echec/faux-supabase.mjs");
const routeJournalSource = readFileSync(
  new URL("../app/api/admin/journal/route.ts", import.meta.url),
  "utf8",
);
const routeActiviteSource = readFileSync(
  new URL("../app/api/admin/activite-clients/route.ts", import.meta.url),
  "utf8",
);

test("journal : la base injoignable (127.0.0.1:1) rend 503, jamais une reponse de succes", async () => {
  delete globalThis.__MGS_FAUX_SUPABASE__;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:1";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-locale-non-secrete";

  const { GET } = await import("../app/api/admin/journal/route.ts");
  const reponse = await GET(new Request("http://127.0.0.1/api/admin/journal"));

  assert.equal(reponse.status, 503);
  const corps = await reponse.json();
  assert.deepEqual(corps, { error: "Le journal est momentanément indisponible." });
});

test("journal : un timeout Supabase rend 503 sans fuite de contenu", async () => {
  globalThis.__MGS_FAUX_SUPABASE__ = creerFauxSupabase({
    erreur: { message: "canceling statement due to statement timeout", code: "57014" },
  });
  try {
    const { GET } = await import("../app/api/admin/journal/route.ts");
    const reponse = await GET(new Request("http://127.0.0.1/api/admin/journal?page=1&taille=20"));

    assert.equal(reponse.status, 503);
    const corps = await reponse.json();
    assert.deepEqual(corps, { error: "Le journal est momentanément indisponible." });
    // Rien ne resemble a une page de resultat : aucune cle de lignes, aucune
    // metadonnee de pagination, aucun compte pretendu.
    assert.ok(!("lignes" in corps) && !("entrees" in corps) && !("data" in corps));
    assert.ok(!("total" in corps) && !("page" in corps));
  } finally {
    delete globalThis.__MGS_FAUX_SUPABASE__;
  }
});

test("journal : la branche d'erreur de la route ne contient aucun chemin de succes", () => {
  const branche = routeJournalSource.indexOf("if (error)");
  const finBranche = routeJournalSource.indexOf("const entreesBrutes", branche);
  assert.ok(branche > 0 && finBranche > branche, "branche d'erreur introuvable");
  const extrait = routeJournalSource.slice(branche, finBranche);
  assert.match(extrait, /status: 503/);
  assert.match(extrait, /Le journal est momentanément indisponible\./);
  assert.doesNotMatch(extrait, /status: 200/);
});

test("activite-clients : toutes les lectures en echec rendent 503, aucune page partielle ne passe pour un succes", () => {
  const occurrences = routeActiviteSource.match(/momentanément indisponible/g) ?? [];
  assert.ok(
    occurrences.length >= 5,
    `attendu au moins 5 refus explicites, vu ${occurrences.length}`,
  );
  assert.doesNotMatch(routeActiviteSource, /catch[\s\S]{0,200}status: 200/);
});

test("journaliserAction : un journal en panne ne fait pas echouer l'ecriture metier", async () => {
  const { journaliserAction } = await import("../lib/admin-journal.ts");
  const entree = { action: "site_archive", cible: "sites", cible_id: "123e4567-e89b-42d3-a456-426614174000" };

  // Le RPC leve (timeout brut) : l'appelant ne doit pas lever.
  await journaliserAction(
    { rpc: async () => { throw new Error("timeout simule"); } },
    "admin@echec.test",
    entree,
  );
  // Le RPC renvoie une erreur : idem, pas d'exception.
  await journaliserAction(
    { rpc: async () => ({ error: { message: "timeout simule" } }) },
    "admin@echec.test",
    entree,
  );
});
