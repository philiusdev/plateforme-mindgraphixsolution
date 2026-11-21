import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("propositions : le proprietaire voit tout, les autres seulement les leurs", async () => {
  const route = await lire("../app/api/admin/propositions/route.ts");

  // La portee est decidee par le serveur, a partir de l'adresse de session.
  assert.match(route, /authorization\.email === ADMIN_PROPRIETAIRE_EMAIL/);
  assert.match(route, /\.eq\("author_email", authorization\.email\)/);
  assert.match(route, /total: global\.count \?\? 0/);
  assert.match(route, /est_proprietaire: false/);
  // Le compte non proprietaire ne recoit jamais le contenu des autres.
  assert.doesNotMatch(route, /propositions: \(data \?\? \[\]\)/);
});

test("propositions : le statut est force par le serveur, jamais recu du client", async () => {
  const route = await lire("../app/api/admin/propositions/route.ts");

  // Le schema n'accepte que categorie, titre et description.
  assert.doesNotMatch(route, /propositionSchema[\s\S]{0,400}statut/);
  assert.match(route, /statut: "ouverte"/);
  assert.match(route, /author_email: authorization\.email/);
});

test("propositions : seul le proprietaire tranche, et le journal ne copie pas le contenu", async () => {
  const route = await lire("../app/api/admin/propositions/[id]/route.ts");
  const panneau = await lire("../components/admin/panneau-propositions.tsx");

  assert.match(route, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(route, /statut: z\.enum\(\["traitee", "refusee"\]\)/);
  assert.match(route, /avant: \{ statut: \(existante as \{ statut\?: string \}\)\.statut \?\? null \}/);
  assert.doesNotMatch(route, /titre: proposition\.titre|description: proposition\.description/);

  // L'ecran n'affiche les decisions que pour le proprietaire et une ligne ouverte.
  assert.match(panneau, /estProprietaire && proposition\.statut === "ouverte"/);
});

test("propositions : reessayer apres une erreur sort du squelette", async () => {
  const panneau = await lire("../components/admin/panneau-propositions.tsx");
  const recharger = panneau.match(/const recharger = useCallback\(\(\) => \{[\s\S]*?\n  \}, \[\]\);/);

  assert.ok(recharger, "le rechargement silencieux doit rester isole");
  assert.match(recharger[0], /setDonnees\(lue\)/);
  assert.match(recharger[0], /finally \{[\s\S]{0,900}setChargement\(false\)/);
});

test("propositions : categories et longueurs sont identiques des deux cotes", async () => {
  const route = await lire("../app/api/admin/propositions/route.ts");
  const panneau = await lire("../components/admin/panneau-propositions.tsx");

  for (const categorie of ["défaut", "incohérence", "confusion", "manquante", "autre"]) {
    assertOk(categorie, route);
  }

  for (const [nom, valeur] of [["titreMin", 3], ["titreMax", 140], ["descriptionMin", 10], ["descriptionMax", 4000]]) {
    assert.match(route, new RegExp(`${valeur}[,)]`));
    assert.match(panneau, new RegExp(`${nom}: ${valeur}`));
  }
});

function assertOk(categorie, route) {
  assert.ok(route.includes(`"${categorie}"`), `categorie absente du serveur : ${categorie}`);
}
