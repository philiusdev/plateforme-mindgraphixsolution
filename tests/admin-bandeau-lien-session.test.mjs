import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MESSAGE_SESSION_EXPIREE, lienSiSessionExpiree } from "../components/admin/step-up.ts";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

// Primitif : le lien est un champ optionnel du message, rendu apres le texte
// seulement quand il est present. Aucun appelant existant n'a a changer :
// sans `lien`, le bandeau rend exactement ce qu'il rendait avant.
test("bandeau : champ lien optionnel (libelle + href) rendu apres le texte quand present", () => {
  const source = lire("components/ui/bandeau.tsx");
  assert.match(source, /export type LienBandeau = \{ libelle: string; href: string \}/);
  assert.match(source, /export type MessageBandeau = \{ id: number; ton: Ton; texte: string; lien\?: LienBandeau \}/);
  assert.match(source, /message\.lien \?/);
  assert.match(source, /href=\{message\.lien\.href\}/);
  assert.match(source, /\{message\.lien\.libelle\}/);
  assert.match(source, /className="ui-bandeau-lien"/);
});

// Centre de la session : le lien n'existe que pour la phrase centrale exacte.
// Un texte prefixe ou une autre erreur ne recoivent rien — le branchement
// par comparaison stricte evite un lien sur un refus ordinaire.
test("step-up : lienSiSessionExpiree ne repond que pour la phrase centrale exacte", () => {
  assert.deepEqual(lienSiSessionExpiree(MESSAGE_SESSION_EXPIREE), {
    libelle: "Se reconnecter",
    href: "/connexion",
  });
  assert.equal(lienSiSessionExpiree("L'opération n'a pas abouti."), undefined);
  assert.equal(lienSiSessionExpiree(`Échec — ${MESSAGE_SESSION_EXPIREE}`), undefined);
  assert.equal(lienSiSessionExpiree(""), undefined);
});

// Ecran branche (vitrine, enregistrement de la maintenance) : l'erreur du
// relais passe en bandeau rouge persistant via useFileMessages, qui relaie
// le lien quand la phrase est celle du centre.
test("vitrine : le bandeau rouge de la maintenance porte le lien via le centre", () => {
  const source = lire("components/admin-vitrine.tsx");
  assert.match(source, /lienSiSessionExpiree/);
  assert.match(source, /ajouter\(\s*"rouge",\s*texteAlerte,\s*lienSiSessionExpiree\(texteAlerte\)/);
  const etats = lire("components/admin/etats.ts");
  assert.match(etats, /lien\?: LienBandeau/);
  assert.match(etats, /ajouter = useCallback\(\(ton: Ton, texte: string, lien\?: LienBandeau\)/);
});

// Autres canaux bandeau persistants branches : devis (ajouter rouge),
// facturation (avertir rouge) et annonces (toast rouge structure). Meme
// comparaison stricte, aucun appelant sans session expiree ne change.
for (const [chemin, motif] of [
  ["components/admin-agency-devis.tsx", /lienSiSessionExpiree\(/],
  ["components/admin-billing.tsx", /lienSiSessionExpiree\(motif\)/],
  ["components/admin/panneau-annonces.tsx", /lienSiSessionExpiree\(texteErreur\)/],
]) {
  test(`${chemin} : canal bandeau/toast rouge branche sur lienSiSessionExpiree`, () => {
    assert.match(lire(chemin), motif);
  });
}

test("toast-provider : le toast relaie le lien optionnel sans casser les appelants actuels", () => {
  const source = lire("components/ui/toast-provider.tsx");
  assert.match(source, /toast: \(texte: string, ton\?: Ton, lien\?: LienBandeau\) => void/);
  assert.match(source, /\{ id, ton, texte, lien \}/);
});
