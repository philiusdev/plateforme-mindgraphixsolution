/**
 * Tests d'echec : une panne d'infrastructure ne doit jamais fabriquer un succes.
 *
 * Les lectures portees (journal, activite clients, assistant personnel,
 * recherche, resume executif) ne touchent plus Supabase : elles passent par
 * `proxyAdmin`, dont le test unitaire verifie qu'une API injoignable rend 503.
 * Ce fichier conserve la garantie cote console pour le chemin d'ecriture qui
 * reste utilise par les routes non portees : un journal en panne ne fait pas
 * echouer l'ecriture metier.
 */
import assert from "node:assert/strict";
import test from "node:test";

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
