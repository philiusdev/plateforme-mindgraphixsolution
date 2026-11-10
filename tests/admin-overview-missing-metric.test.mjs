import assert from "node:assert/strict";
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
