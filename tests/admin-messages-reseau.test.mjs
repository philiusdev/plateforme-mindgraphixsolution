import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MESSAGE_RESEAU_FR, raisonDepuisErreur } from "../components/admin/raison-erreur.ts";

const FICHIERS = [
  "components/admin-dashboard.tsx",
  "components/admin/panneau-clients.tsx",
  "components/admin-journal.tsx",
  "components/admin-activite-clients.tsx",
  "components/admin/panneau-annonces.tsx",
  "components/admin-registre.tsx",
  "components/admin/fiche-client.tsx",
  "components/admin/panneau-site-analytics.tsx",
  "components/admin-agency-requests.tsx",
  "components/admin-agency-devis.tsx",
  "app/connexion/termine/page.tsx",
];

test("l'echec fetch du navigateur devient la phrase reseau FR generique", () => {
  assert.equal(MESSAGE_RESEAU_FR, "Connexion impossible. Vérifiez votre internet et réessayez.");
  for (const message of [
    "Failed to fetch",
    "Load failed",
    "NetworkError when attempting to fetch resource.",
    "fetch failed",
  ]) {
    assert.equal(raisonDepuisErreur(new TypeError(message), "defaut"), MESSAGE_RESEAU_FR, message);
  }
});

test("les erreurs metier serveur restent affichees verbatim", () => {
  const metier = "Ce devis est momentanément indisponible.";
  assert.equal(raisonDepuisErreur(new Error(metier), "defaut"), metier);
  assert.equal(
    raisonDepuisErreur(new Error("Session expirée. Reconnectez-vous, puis réessayez."), "defaut"),
    "Session expirée. Reconnectez-vous, puis réessayez.",
  );
});

test("sans Error exploitable, le defaut de l'ecran reste affiche", () => {
  assert.equal(raisonDepuisErreur(undefined, "Chargement impossible."), "Chargement impossible.");
  assert.equal(raisonDepuisErreur(new Error(""), "Chargement impossible."), "Chargement impossible.");
  assert.equal(raisonDepuisErreur("Failed to fetch", "Chargement impossible."), "Chargement impossible.");
});

test("chaque ecran vise passe par le helper central et ne garde aucun message brut affiche", () => {
  for (const fichier of FICHIERS) {
    // Les `console.error` ne sont pas affiches a l'operateur : seuls les
    // messages destines a l'ecran sont controles ici.
    const source = readFileSync(fichier, "utf8")
      .split("\n")
      .filter((ligne) => !ligne.includes("console.error"))
      .join("\n");
    assert.match(source, /raisonDepuisErreur/, `${fichier} doit utiliser raisonDepuisErreur`);
    assert.doesNotMatch(
      source,
      /(erreur|error|cause|raison) instanceof Error \? (?:erreur|error|cause|raison)\.message/,
      `${fichier} affiche encore un message d'erreur brut`,
    );
    assert.doesNotMatch(
      source,
      /(erreur|error|cause|raison) instanceof Error && (?:erreur|error|cause|raison)\.message\s*\n\s*\? (?:erreur|error|cause|raison)\.message/,
      `${fichier} affiche encore un message d'erreur brut (forme multiligne)`,
    );
  }
});

test("les raisonDe locaux restants deleguent au helper au lieu de recopier la regle", () => {
  for (const fichier of ["components/admin-journal.tsx", "components/admin-registre.tsx", "components/admin-agency-requests.tsx"]) {
    const source = readFileSync(fichier, "utf8");
    const corps = /function raisonDe\(erreur: unknown\)[^}]*\{([^}]*)\}/.exec(source)?.[1] ?? "";
    assert.match(corps, /raisonDepuisErreur\(erreur/, `${fichier}: raisonDe doit deleguer`);
  }
});
