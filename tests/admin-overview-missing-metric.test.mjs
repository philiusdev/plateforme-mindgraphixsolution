import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { mesuresEtatPlateformeDisponibles } from "../components/admin/etat-mesures.ts";

const complet = {
  unreachable_sites: 0,
  open_leads: 0,
  open_tickets: 0,
};

test("l’accueil ne déclare pas la plateforme stable si une mesure support manque", () => {
  assert.equal(
    mesuresEtatPlateformeDisponibles({ ...complet, open_leads: null }, false, true),
    false,
  );
  assert.equal(
    mesuresEtatPlateformeDisponibles({ ...complet, open_tickets: null }, false, true),
    false,
  );
});

test("les mesures invisibles selon le rôle ne rendent pas l’état indéterminé", () => {
  assert.equal(
    mesuresEtatPlateformeDisponibles({ ...complet, open_leads: null }, true, false),
    true,
  );
  assert.equal(mesuresEtatPlateformeDisponibles(null, false, false), false);
});

test("l’accueil ne présente pas une indisponibilité de facturation comme une configuration absente", async () => {
  const accueil = await readFile(new URL("../components/admin/accueil.tsx", import.meta.url), "utf8");

  assert.match(accueil, /Données de facturation indisponibles\./);
  assert.match(accueil, /Aucune priorité détectée dans les sections accessibles\./);
  assert.doesNotMatch(accueil, /Facturation non configurée dans la base|facturation non configurée/);
});
