import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

// Lot restant apres 45649f7 : Abonnements et Config agence avaient deja la
// phrase 401 dans leur notice, sans le lien « Se reconnecter ». Depuis le
// lot phrase centrale, la comparaison se fait sur la constante du centre
// (meme patron que les ecrans convertis) et le bandeau rouge porte le lien.
const ecransAvecLienRestant = [
  "components/admin-agency-abonnements.tsx",
  "components/admin-agency-config.tsx",
];

for (const chemin of ecransAvecLienRestant) {
  test(`${chemin} : notice de panne reliee a Se reconnecter sur la phrase centrale`, () => {
    const source = lire(chemin);
    assert.match(source, /401/);
    assert.match(source, /MESSAGE_SESSION_EXPIREE/);
    assert.match(source, /panne === MESSAGE_SESSION_EXPIREE/);
    assert.match(source, /href="\/connexion"/);
    assert.match(source, /Se reconnecter/);
  });
}

// Facturation : deux panneaux, deux pannes 401 sur la phrase centrale.
// La valeur stockee est la constante pure (comparaison centrale exacte) ;
// « rouvrez cet onglet » reste un suffixe d'aide affiche apres la phrase.
test("components/admin-billing.tsx : les deux pannes 401 sont centrales et reliees a Se reconnecter", () => {
  const source = lire("components/admin-billing.tsx");
  assert.match(source, /MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /panne: MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /setPanneFactures\(MESSAGE_SESSION_EXPIREE\)/);
  assert.match(source, /panneFactures === MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /panne === MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /Puis rouvrez cet onglet\./);
  assert.doesNotMatch(source, /"Session expirée\. Reconnectez-vous, puis rouvrez cet onglet\."/);
  assert.doesNotMatch(source, /"Session expirée\. Reconnectez-vous pour continuer à lire les factures\."/);
  assert.match(source, /href="\/connexion"/);
  assert.match(source, /Se reconnecter/);
});

// Centre de securite : le 401 renvoyait le litteral central recopie ;
// il vient maintenant de la constante, meme texte, plus de copie.
test("components/admin-securite.tsx : le 401 vient de la constante centrale", () => {
  const source = lire("components/admin-securite.tsx");
  assert.match(source, /MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /status === 401\) return MESSAGE_SESSION_EXPIREE/);
  assert.doesNotMatch(source, /"Votre session a expiré\. Reconnectez-vous puis réessayez\."/);
});

// Tableau de bord : l'ecriture en 401 levait une formulation locale sur
// le canal throw (reprise verbatim par le bandeau rouge) ; phrase centrale.
test("components/admin-dashboard.tsx : le throw 401 de ecrire() est central", () => {
  const source = lire("components/admin-dashboard.tsx");
  assert.match(source, /MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /if \(response\.status === 401\) \{\s*setExpiree\(true\);/);
  assert.match(source, /throw new Error\(MESSAGE_SESSION_EXPIREE\)/);
  assert.doesNotMatch(source, /throw new Error\("Session expirée\. Reconnectez-vous\."\)/);
});

// Recherche globale : aucun panneau de notice, l'erreur part en bandeau
// (FileMessages). Depuis le lot phrase centrale, la phrase est celle du
// centre et le bandeau porte le lien de reconnexion.
test("components/admin-recherche.tsx : phrase centrale 401 en bandeau, avec lien", () => {
  const source = lire("components/admin-recherche.tsx");
  assert.match(source, /401/);
  assert.match(source, /MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /lien: lienSiSessionExpiree\(/);
  assert.match(source, /FileMessages/);
});

// Sous-lecture residuelle de panneau-demandes : les e-mails du registre
// charges en arriere-plan. Un 401 y distinguait jusqu'ici une panne muette
// (« Liste des administrateurs indisponible ») ; la session expiree y affiche
// la phrase centrale et le lien, au meme endroit ou la panne est montree.
test("components/admin/panneau-demandes.tsx : le 401 du registre est distingue et relie", () => {
  const source = lire("components/admin/panneau-demandes.tsx");
  assert.match(source, /registreSessionExpiree/);
  assert.match(source, /response\.status === 401|reponse\.status === 401/);
  assert.match(source, /MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /Liste des administrateurs indisponible/);
  assert.match(source, /href="\/connexion"/);
  assert.match(source, /Se reconnecter/);
});
