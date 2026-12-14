import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  mesuresEtatPlateformeDisponibles,
  mesuresPrioritesLisibles,
} from "../components/admin/etat-mesures.ts";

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

test("F7 : « Rien à traiter » exige des mesures pertinentes lisibles, sinon sections lues seulement", () => {
  const mesuresCompletes = {
    unreachable_sites: 0,
    failed_operations: 0,
    idle_sites: 0,
    open_leads: 0,
    open_tickets: 0,
    agency_waiting_replies: 0,
    agency_invoices_unpaid_overdue_count: 0,
    agency_invoices_unpaid_overdue_cents: 0,
  };
  assert.equal(mesuresPrioritesLisibles(mesuresCompletes, true, true, true, true), true);
  // Chaque mesure pertinente illisible bloque le verdict, une par une.
  for (const cle of [
    "unreachable_sites",
    "failed_operations",
    "idle_sites",
    "open_leads",
    "open_tickets",
    "agency_waiting_replies",
    "agency_invoices_unpaid_overdue_count",
    "agency_invoices_unpaid_overdue_cents",
  ]) {
    assert.equal(
      mesuresPrioritesLisibles({ ...mesuresCompletes, [cle]: null }, true, true, true, true),
      false,
      `${cle} null doit bloquer le verdict`,
    );
  }
  // Champ agregat absent (ancien backend) : lu defensivement comme null.
  const { agency_invoices_unpaid_overdue_count: _ignore, ...sansEchues } = mesuresCompletes;
  assert.equal(mesuresPrioritesLisibles(sansEchues, true, true, true, true), false);
  // Sans permission, la mesure n'est pas pertinente et ne bloque pas.
  assert.equal(mesuresPrioritesLisibles({ ...mesuresCompletes, failed_operations: null }, false, true, true, true), true);
  assert.equal(mesuresPrioritesLisibles({ ...mesuresCompletes, open_tickets: null }, true, false, true, true), true);
  assert.equal(mesuresPrioritesLisibles({ ...mesuresCompletes, agency_invoices_unpaid_overdue_count: null }, true, true, false, true), true);
  assert.equal(mesuresPrioritesLisibles({ ...mesuresCompletes, agency_waiting_replies: null }, true, true, true, false), true);
  assert.equal(mesuresPrioritesLisibles(null, false, false, false, false), false);
});

test("accueil F7/D1/F2/F4 : etat vide conditionne, tri par ton, details honnetes, filtres reinitialises", async () => {
  const accueil = await readFile(new URL("../components/admin/accueil.tsx", import.meta.url), "utf8");
  const dashboard = await readFile(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");
  // F7 : squelette seulement avant lecture, verdict seulement si lisible.
  assert.match(accueil, /mesuresPrioritesLisibles\(/);
  assert.match(accueil, /titre="Aucune priorité détectée dans les sections lues\."/);
  assert.match(accueil, /\) : mesures === null \? \(/);
  // D1 : rouge > orange > bleu > vert > neutre, tri stable avant rendu.
  assert.match(accueil, /const ORDRE_TON: Record<TonKpi, number> = \{ rouge: 0, orange: 1, bleu: 2, vert: 3, neutre: 4 \};/);
  assert.match(accueil, /lignesTraitement\.sort\(\(a, b\) => ORDRE_TON\[a\.ton\] - ORDRE_TON\[b\.ton\]\)/);
  // F2 : aucune vue filtree sur les operations echouees, dit tel quel.
  assert.match(accueil, /Aucune vue filtrée sur les opérations échouées/);
  // F4 (detail) : statut ouvert exact, plus de promesse de premiere reponse.
  assert.match(accueil, /Tickets au statut « ouvert », non archivés/);
  assert.doesNotMatch(accueil, /attend une première réponse|attendent une première réponse/);
  // F4 (handler) : la file visee repart de ses filtres par defaut.
  assert.match(dashboard, /patcherDemandes\(\s*vue === "tickets" \? "tickets" : "leads",\s*vue === "tickets" \? FILTRES_DEMANDES_DEFAUT\.tickets : FILTRES_DEMANDES_DEFAUT\.leads,\s*\)/);
  assert.match(dashboard, /onOuvrirSupport=\{\(vue\) => \{[\s\S]*?naviguerVersOnglet\("support", vue\);/);
});

test("l’accueil ne présente pas une indisponibilité de facturation comme une configuration absente", async () => {
  const accueil = await readFile(new URL("../components/admin/accueil.tsx", import.meta.url), "utf8");

  assert.match(accueil, /Données de facturation indisponibles\./);
  assert.match(accueil, /Aucune priorité détectée dans les sections accessibles\./);
  assert.doesNotMatch(accueil, /Facturation non configurée dans la base|facturation non configurée/);
});
