import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const panneau = lire("../components/admin/panneau-site-boutique.tsx");

test("preuve Faso : miniature signee et signal d'affichabilite lus du contrat", () => {
  assert.match(panneau, /paymentProofThumbnailUrl\?: string \| null/);
  assert.match(panneau, /paymentProofAffichableNavigateur\?: boolean/);
  // Les deux URLs externes passent le meme filtre que le lien d'origine.
  assert.match(panneau, /urlHttpExterne\(commande\.paymentProofThumbnailUrl\)/);
  assert.match(panneau, /urlHttpExterne\(commande\.paymentProofUrl\)/);
});

test("preuve Faso : miniature cliquable vers l'originale, prioritaire sur l'avertissement", () => {
  assert.match(panneau, /<img[\s\S]{0,300}alt="Miniature de la capture de paiement"/);
  const miniature = panneau.indexOf("Miniature de la capture de paiement");
  const avertissement = panneau.indexOf("Format non affichable ici");
  assert.ok(miniature >= 0 && avertissement > miniature, "la miniature doit etre rendue avant le repli non affichable");
});

test("preuve Faso sans miniature : format non affichable dit au lieu du lien muet", () => {
  assert.match(panneau, /paymentProofAffichableNavigateur === false/);
  assert.match(panneau, /Format non affichable ici —/);
  assert.match(panneau, /télécharger pour voir/);
});

test("preuve Faso : miniature en erreur (lien signe expire) bascule vers l'avertissement, sans rechargement", () => {
  // Etat local par preuve, pose par onError de la vignette : l'<img> cassee est masquee au rendu suivant.
  assert.match(panneau, /const \[miniaturesEnErreur, setMiniaturesEnErreur\] = useState<Record<string, boolean>>\(\{\}\)/);
  assert.match(panneau, /onError=\{\(\) => setMiniaturesEnErreur\(/);
  assert.match(panneau, /miniature && !miniatureEnErreur \?/);
  // Le repli retombe sur l'avertissement sobre existant, sans changer les gardes d'URL.
  assert.match(panneau, /paymentProofAffichableNavigateur === false \|\| miniatureEnErreur/);
  // Un rechargement retente la miniature une fois aux nouvelles URLs signees (l'erreur la remasque, pas de boucle).
  assert.match(panneau, /setMiniaturesEnErreur\(\{\}\)/);
});

test("preuve Faso affichable : comportement actuel conserve (lien Voir la capture)", () => {
  // Le lien historique reste pour les formats affichables (et Royal Shop).
  assert.match(panneau, /Voir la capture de paiement/);
  assert.match(panneau, /Capture non accessible \(lien signé absent\)\./);
});
