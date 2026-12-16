import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

/**
 * L'acces administrateur des boutiques vit dans `mgs-vps` depuis la bascule.
 * Le dossier `supabase/` qui portait les anciennes migrations a ete supprime :
 * ce fichier garde l'absence, pour qu'aucun retour du dossier ne passe
 * inapercu.
 */

test("le dossier supabase/ est absent du depot", () => {
  assert.equal(
    existsSync(new URL("../supabase", import.meta.url)),
    false,
    "le dossier supabase/ ne doit pas revenir dans le depot",
  );
});
