import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const aide = readFileSync(new URL("../components/admin/aide-raccourcis.tsx", import.meta.url), "utf8");
const accueil = readFileSync(new URL("../components/admin/accueil.tsx", import.meta.url), "utf8");

test("aide : chaque raccourci ecoute par la console est documente", () => {
  // Les touches que la console ecoute vraiment (voir components/admin/clavier.ts),
  // et rien d'autre : une aide qui promet une touche absente est pire que pas d'aide.
  for (const touche of ["/", "Ctrl", "K", "Maj", "Alt", "1…6", "R", "F", "M", "?", "Échap", "Origine", "Fin"]) {
    assert.ok(aide.includes(touche), `touche ${touche} absente de l'aide`);
  }
});

test("aide : le rappel dit que la saisie neutralise les raccourcis", () => {
  assert.match(aide, /ignorés pendant la saisie/);
});

test("aide : la note annonce Copier le lien et les vues locales", () => {
  assert.ok(aide.includes("Copier le lien"));
  assert.ok(aide.includes("Vues enregistrées"));
});

test("vues : Echap et clic exterieur ferment le panneau, focus rendu au bouton", () => {
  // Meme patron que menu-compte.tsx : listener document seulement si ouvert.
  const vues = readFileSync(new URL("../components/admin/vues.tsx", import.meta.url), "utf8");
  assert.match(vues, /if \(evenement\.key === "Escape"\) \{\s*setOuvert\(false\);\s*bouton\.current\?\.focus\(\);/s);
  assert.match(vues, /!zone\.current\.contains\(evenement\.target as Node\)/);
  assert.match(vues, /document\.addEventListener\("mousedown", surClic\)/);
  assert.match(vues, /document\.addEventListener\("keydown", surTouche\)/);
  assert.match(vues, /ref=\{bouton\}/);
});

test("aide : l'aide reste courte — au plus quatorze commandes documentees", () => {
  const entrees = aide.match(/description:/g) ?? [];
  assert.ok(entrees.length > 0 && entrees.length <= 14, `aide trop longue (${entrees.length} commandes)`);
});

test("accueil : l'indicateur des operations echouees est cable sur la mesure serveur", () => {
  assert.ok(accueil.includes("Opérations échouées"));
  assert.ok(accueil.includes("mesures?.failed_operations"));
  // La mesure manque : un tiret, jamais un zero fabrique.
  assert.ok(accueil.includes("operationsEchouees === null"));
});

test("accueil : le compte des jetons expirants est calcule et mene aux comptes fournisseurs", () => {
  assert.ok(accueil.includes("/api/admin/development/comptes"));
  assert.ok(accueil.includes("jetonsASurveiller"));
  // Le lien du bandeau ouvre l'onglet developpement ou vivent les comptes.
  assert.ok(accueil.includes('onNaviguer("development")'));
  // Une date de verification manquante est dite, pas ignoree.
  assert.ok(accueil.includes("jetonsInconnus"));
});
