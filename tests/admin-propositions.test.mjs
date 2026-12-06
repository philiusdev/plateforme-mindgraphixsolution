import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("propositions : la portée par rôle est décidée par le service", async () => {
  const route = await lire("../app/api/admin/propositions/route.ts");

  // `mgs-vps` compare l'adresse de session au propriétaire, filtre les lignes
  // des autres et renvoie `est_proprietaire`. La console ne peut plus élargir
  // la portée en oubliant une comparaison.
  assert.doesNotMatch(route, /ADMIN_PROPRIETAIRE_EMAIL|author_email|est_proprietaire/);
  assert.match(route, /chemin: "\/v1\/admin\/propositions"/);
  assert.match(route, /requirePlatformPermission\(request, "dashboard\.view"\)/);
});

test("propositions : le statut est forcé par le service, jamais reçu du client", async () => {
  const route = await lire("../app/api/admin/propositions/route.ts");

  // La console relaie le corps tel quel ; `mgs-vps` ignore tout `statut`
  // fourni et écrit `ouverte`.
  assert.doesNotMatch(route, /statut: "ouverte"|propositionSchema|author_email/);
  assert.match(route, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/propositions" \}\)/);
});

test("propositions : seul le propriétaire tranche, et le journal ne copie pas le contenu", async () => {
  const route = await lire("../app/api/admin/propositions/[id]/route.ts");
  const panneau = await lire("../components/admin/panneau-propositions.tsx");

  assert.match(route, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(route, /chemin: `\/v1\/admin\/propositions\/\$\{encodeURIComponent\(id\)\}`/);
  // La validation du statut et l'état précédent sont lus par `mgs-vps`, qui
  // journalise sans recopier le titre ni la description.
  assert.doesNotMatch(route, /statut: z\.enum|avant:|titre: proposition|description: proposition/);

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

test("propositions : le panneau propose les cinq catégories et les bornes attendues", async () => {
  const panneau = await lire("../components/admin/panneau-propositions.tsx");

  for (const categorie of ["défaut", "incohérence", "confusion", "manquante", "autre"]) {
    assert.ok(panneau.includes(`"${categorie}"`), `categorie absente du panneau : ${categorie}`);
  }

  for (const [nom, valeur] of [["titreMin", 3], ["titreMax", 140], ["descriptionMin", 10], ["descriptionMax", 4000]]) {
    assert.match(panneau, new RegExp(`${nom}: ${valeur}`));
  }
});
