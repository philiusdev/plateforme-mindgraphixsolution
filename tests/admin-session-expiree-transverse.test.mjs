import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const stepUp = lire("components/admin/step-up.ts");
const reauth = lire("components/admin/reauthentification.tsx");

// Phrase unique (celle de Sécurité) + traduction centrale des 401 dans
// fetchAvecReauthentification : les appelants directs hors ecrire() recoivent
// la phrase FR au lieu du corps serveur brut.
test("step-up : phrase session expiree unique, traduite au centre pour les appelants directs", () => {
  assert.match(stepUp, /MESSAGE_SESSION_EXPIREE = "Votre session doit être reconfirmée\. Reconnectez-vous puis réessayez\."/);
  assert.doesNotMatch(stepUp, /Votre session a expiré/);
  assert.match(stepUp, /reponse\.status === 401/);
  assert.match(stepUp, /MESSAGE_SESSION_EXPIREE/);
  assert.match(stepUp, /code: "SESSION_NON_FRAICHE"/);
  assert.match(reauth, /MESSAGE_SESSION_EXPIREE/);
});

// Chaque ecran liste : le fetch direct traduit le 401 (branche statut dans son
// helper local existant) et la notice d'erreur propose « Se reconnecter ».
const ecransAvecLien = [
  "components/admin/panneau-clients.tsx",
  "components/admin/fiche-client.tsx",
  "components/admin-agency-messages.tsx",
  "components/admin/panneau-demandes.tsx",
  "components/admin-agency-requests.tsx",
  "components/admin-vitrine.tsx",
  "components/admin/panneau-annonces.tsx",
  "components/admin-journal.tsx",
  "components/admin-activite-clients.tsx",
  "components/admin-registre.tsx",
  "components/admin/tableau-sites.tsx",
];

for (const chemin of ecransAvecLien) {
  test(`${chemin} : 401 traduit et lien Se reconnecter`, () => {
    const source = lire(chemin);
    assert.match(source, /401/);
    assert.match(source, /MESSAGE_SESSION_EXPIREE|Session expirée\. Reconnectez-vous/);
    assert.match(source, /href="\/connexion"/);
    assert.match(source, /Se reconnecter/);
  });
}

// Fiche site : la traduction du 401 vit dans liaison-site.ts (test ci-dessous),
// la fiche ne fait que relier l'erreur des suggestions a la reconnexion.
test("components/admin/fiche-site.tsx : erreur des suggestions reliee a Se reconnecter", () => {
  const source = lire("components/admin/fiche-site.tsx");
  assert.match(source, /erreurSuggestionsFiche === MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /href="\/connexion"/);
  assert.match(source, /Se reconnecter/);
});

// Suggestions de site : module pur sans JSX, seule la traduction du 401 y vit.
test("components/admin/liaison-site.ts : le 401 des suggestions est traduit", () => {
  const source = lire("components/admin/liaison-site.ts");
  assert.match(source, /reponse\.status === 401/);
  assert.match(source, /MESSAGE_SESSION_EXPIREE/);
});
