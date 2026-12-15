import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MESSAGE_SESSION_EXPIREE, lienSiSessionExpiree } from "../components/admin/step-up.ts";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const PHRASE_LOCALE = "Session expirée. Reconnectez-vous, puis réessayez.";

// Lot phrase centrale : abonnements, config agence, demandes agence et
// recherche globale gardaient une phrase 401 locale ou prefixee
// (« Échec — … »). La comparaison stricte du centre ne la reconnaissait
// donc jamais : ni le lien de la notice, ni celui du bandeau rouge.
// Meme patron que les ecrans deja convertis : l'emetteur 401 rend la
// constante, la notice compare a la constante, et le bandeau persistant
// recoit lienSiSessionExpiree sur le texte exact.
const ecrans = [
  "components/admin-agency-abonnements.tsx",
  "components/admin-agency-config.tsx",
  "components/admin-agency-requests.tsx",
  "components/admin-recherche.tsx",
];

for (const chemin of ecrans) {
  test(`${chemin} : le 401 rend la phrase centrale, sans phrase locale`, () => {
    const source = lire(chemin);
    assert.ok(!source.includes(PHRASE_LOCALE), "plus aucune phrase 401 locale");
    assert.match(source, /status === 401\) return .*MESSAGE_SESSION_EXPIREE/);
    assert.match(source, /MESSAGE_SESSION_EXPIREE/);
    assert.match(source, /lienSiSessionExpiree/);
  });
}

// Notices de panne persistantes : la comparaison se fait sur la constante,
// le lien « Se reconnecter » existant reste branche dessus.
for (const chemin of [
  "components/admin-agency-abonnements.tsx",
  "components/admin-agency-config.tsx",
  "components/admin-agency-requests.tsx",
]) {
  test(`${chemin} : notice de panne comparee a la constante centrale`, () => {
    const source = lire(chemin);
    assert.match(source, /panne === MESSAGE_SESSION_EXPIREE/);
    assert.match(source, /href="\/connexion"/);
    assert.match(source, /Se reconnecter/);
  });
}

// Bandeaux rouges persistants (FileMessages via ajouter) : le lien du
// centre est passe sur le texte exact. La session expiree n'est jamais
// prefixee « Échec — » : le prefixe ne reste que pour les autres erreurs.
for (const chemin of [
  "components/admin-agency-abonnements.tsx",
  "components/admin-agency-config.tsx",
  "components/admin-agency-requests.tsx",
]) {
  test(`${chemin} : bandeau rouge branche sur lienSiSessionExpiree`, () => {
    const source = lire(chemin);
    assert.match(source, /ajouter\([\s\S]{0,200}lienSiSessionExpiree\(/);
  });
}

// Config et demandes prefixaient l'erreur (« Échec — … ») : la session
// expiree seule garde le texte exact, les autres erreurs gardent le prefixe.
for (const chemin of [
  "components/admin-agency-config.tsx",
  "components/admin-agency-requests.tsx",
]) {
  test(`${chemin} : session expiree jamais prefixee « Échec — » dans le bandeau`, () => {
    const source = lire(chemin);
    assert.match(source, /MESSAGE_SESSION_EXPIREE \? [^:]+: `Échec — /);
  });
}

// Recherche globale : pas de notice, le message part en bandeau
// (FileMessages, MessageBandeau.lien repris par la primitive).
test("components/admin-recherche.tsx : le bandeau porte le lien du centre", () => {
  const source = lire("components/admin-recherche.tsx");
  assert.match(source, /lien: lienSiSessionExpiree\(/);
  assert.match(source, /FileMessages/);
});

// Garde-fou du centre : un texte prefixe ne recoit toujours aucun lien —
// c'est le branchement ci-dessus (texte exact quand session expiree) qui
// rend le lien possible, jamais un elargissement de la comparaison.
test("step-up : le texte prefixe « Échec — » ne recoit toujours aucun lien", () => {
  assert.equal(lienSiSessionExpiree(`Échec — ${MESSAGE_SESSION_EXPIREE}`), undefined);
  assert.deepEqual(lienSiSessionExpiree(MESSAGE_SESSION_EXPIREE), {
    libelle: "Se reconnecter",
    href: "/connexion",
  });
});
