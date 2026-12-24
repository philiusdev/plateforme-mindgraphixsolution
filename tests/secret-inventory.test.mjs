import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { inventorierVariables } from "../lib/secret-inventory.ts";

test("l'inventaire ne renvoie jamais de valeur d'environnement", () => {
  const variables = inventorierVariables({
    CRON_SECRET: "ne-pas-renvoyer",
    MGS_API_URL: "https://example.invalid",
  });

  const secret = variables.find((variable) => variable.nom === "CRON_SECRET");
  assert.equal(secret?.configuree, true);
  assert.equal("valeur" in (secret ?? {}), false);
  assert.equal(variables.some((variable) => Object.values(variable).includes("ne-pas-renvoyer")), false);
});

test("l'inventaire ne declare plus les variables Supabase ni les anciens fournisseurs d'e-mail", () => {
  const noms = inventorierVariables({}).map((variable) => variable.nom);
  for (const nom of [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "RESEND_API_KEY",
    "MGS_EMAIL_FROM",
    "SENDGRID_API_KEY",
    "AUTH_EMAIL_PROVIDER",
  ]) {
    assert.equal(noms.includes(nom), false, nom);
  }
});

// Variables lues par la console (`process.env` dans `app/` et `lib/`) mais
// absentes de la declaration initiale : leur presence doit rester verrouillee.
const VARIABLES_CONSOLE_AJOUTEES = [
  ["MGS_CRON_SECRET", "secret"],
  ["MGS_ACTIVITE_SECRET", "secret"],
  ["MGS_API_URL", "configuration"],
  ["MGS_API_KEY_ROTATION_GRACE_HEURES", "configuration"],
  ["MGS_BILLING_SUCCESS_URL", "configuration"],
  ["MGS_BILLING_CANCEL_URL", "configuration"],
  ["MGS_VERCEL_DELAI_MS", "configuration"],
  ["ORANGE_MONEY_CHECKOUT_BASE_URL", "configuration"],
  ["ORANGE_MONEY_CHECKOUT_PATH", "configuration"],
  ["ORANGE_MONEY_DELAI_MS", "configuration"],
];

// Variables lues par l'API MGS pour les relais de la console, declarees sans
// etre jamais lues ici : `configuree` reste `null`, meme si le nom existe dans
// l'environnement de cette instance.
const VARIABLES_API_MGS_AJOUTEES = [
  ["STORAGE_BACKEND", "configuration"],
  ["STORAGE_LOCAL_DIR", "configuration"],
  ["STORAGE_LOCAL_SECRET", "secret"],
  ["STORAGE_LOCAL_API_BASE", "configuration"],
  ["STORAGE_PUBLIC_BASE_URL", "configuration"],
  ["MGS_GITHUB_DELAI_MS", "configuration"],
  ["ADMIN_OWNER_EMAIL", "configuration"],
];

// Signalees par l'audit du 11/12 comme omises de l'ecran affiche : elles sont
// deja declarees cote console et ne doivent pas en sortir.
const VARIABLES_AUDIT_DEJA_DECLAREES = [
  "CRON_SECRET",
  "MGS_COMPTES_FOURNISSEURS_CLE",
  "MGS_VERCEL_TOKEN",
  "MGS_GITHUB_TOKEN",
  "MGS_VERCEL_WEBHOOK_SECRET",
];

test("les variables console reellement lues sont declarees avec leur nature", () => {
  const environnement = Object.fromEntries(
    [...VARIABLES_CONSOLE_AJOUTEES, ...VARIABLES_API_MGS_AJOUTEES].map(([nom]) => [nom, "rempli"]),
  );
  const variables = inventorierVariables(environnement);

  for (const [nom, nature] of VARIABLES_CONSOLE_AJOUTEES) {
    const variable = variables.find((candidate) => candidate.nom === nom);
    assert.equal(variable?.nature, nature, nom);
    assert.equal(variable?.source, "plateforme", nom);
    assert.equal(variable?.configuree, true, nom);
  }

  assert.equal(variables.some((variable) => Object.values(variable).includes("rempli")), false);
});

test("les variables cote API MGS sont declarees sans etre lues ici", () => {
  const environnement = Object.fromEntries(
    VARIABLES_API_MGS_AJOUTEES.map(([nom]) => [nom, "rempli"]),
  );
  const variables = inventorierVariables(environnement);

  for (const [nom, nature] of VARIABLES_API_MGS_AJOUTEES) {
    const variable = variables.find((candidate) => candidate.nom === nom);
    assert.equal(variable?.nature, nature, nom);
    assert.equal(variable?.source, "api_mgs", nom);
    assert.equal(variable?.configuree, null, nom);
  }
});

test("aucun nom n'est declare deux fois et les signalees de l'audit restent declarees", () => {
  const variables = inventorierVariables({});
  const noms = variables.map((variable) => variable.nom);

  assert.equal(new Set(noms).size, noms.length);
  for (const nom of VARIABLES_AUDIT_DEJA_DECLAREES) {
    assert.equal(noms.includes(nom), true, nom);
  }
});

test("l'ecran du centre de securite accepte la source api_mgs sans valeur", async () => {
  const composant = await readFile(new URL("../components/admin-securite.tsx", import.meta.url), "utf8");

  assert.match(composant, /"api_mgs"/);
  assert.match(composant, /Côté MGS · non vérifiée ici/);
  assert.match(composant, /!\("valeur" in variable\)/);
});
