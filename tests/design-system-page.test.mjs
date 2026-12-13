import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  COULEURS,
  DIMENSIONS_CARTES,
  ESPACEMENTS,
  OMBRES,
  RAYONS,
  TYPOGRAPHIE,
} from "../app/design-system/jetons.ts";

const globals = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf8",
);
const page = readFileSync(
  new URL("../app/design-system/page.tsx", import.meta.url),
  "utf8",
);
const demos = readFileSync(
  new URL("../app/design-system/demos.tsx", import.meta.url),
  "utf8",
);
const jetons = readFileSync(
  new URL("../app/design-system/jetons.ts", import.meta.url),
  "utf8",
);

/** Isole le bloc sombre `html[data-theme="sombre"] { ... }` de globals.css. */
function blocSombre(css) {
  const debut = css.indexOf('[data-theme="sombre"]');
  assert.notEqual(debut, -1, "bloc sombre introuvable dans globals.css");
  const fin = css.indexOf("\n}\n", debut);
  assert.notEqual(fin, -1, "fin du bloc sombre introuvable");
  return css.slice(debut, fin);
}

/** Isole le bloc clair par defaut `:root { ... }` de globals.css. */
function blocClair(css) {
  const debut = css.indexOf(":root {");
  assert.notEqual(debut, -1, "bloc :root introuvable dans globals.css");
  const fin = css.indexOf("\n}\n", debut);
  assert.notEqual(fin, -1, "fin du bloc :root introuvable");
  return css.slice(debut, fin);
}

/** Valeur d'un jeton dans un bloc CSS, ou null si absent (herite). */
function valeurDans(bloc, nom) {
  const motif = new RegExp(`--${nom}:\\s*([^;]+);`);
  const trouvee = bloc.match(motif);
  return trouvee ? trouvee[1].replace(/\s+/g, " ").trim() : null;
}

/** Resout les alias `var(--x)` (ex. --focus: var(--primary)) jusqu'au litteral. */
function valeurResolue(bloc, nom, profondeur = 0) {
  if (profondeur > 8) throw new Error(`alias circulaire sur --${nom}`);
  const brute = valeurDans(bloc, nom);
  if (brute === null) return null;
  const alias = brute.match(/^var\(--([a-z0-9-]+)\)$/);
  return alias ? valeurResolue(bloc, alias[1], profondeur + 1) : brute;
}

function normaliser(valeur) {
  return String(valeur).replace(/\s+/g, " ").trim();
}

const SOMBRE = blocSombre(globals);
const CLAIR = blocClair(globals);

test("chaque jeton recopie correspond aux deux themes de globals.css", () => {
  for (const jeton of COULEURS) {
    const sombre = valeurResolue(SOMBRE, jeton.nom);
    assert.notEqual(sombre, null, `--${jeton.nom} absent du bloc sombre`);
    assert.equal(normaliser(sombre), normaliser(jeton.sombre), `--${jeton.nom} (sombre) a diverge du bloc sombre`);

    const clair = valeurResolue(CLAIR, jeton.nom);
    if (jeton.clair === null) {
      assert.equal(clair, null, `--${jeton.nom} devrait heriter dans le theme clair (clair: null)`);
    } else {
      assert.notEqual(clair, null, `--${jeton.nom} absent de :root`);
      assert.equal(normaliser(clair), normaliser(jeton.clair), `--${jeton.nom} (clair) a diverge de :root`);
    }
  }
});

test("les jetons d'espacement et de rayons sont recopies a l'identique", () => {
  for (const jeton of [...ESPACEMENTS, ...RAYONS, ...DIMENSIONS_CARTES]) {
    if (jeton.nom.startsWith("ui-")) continue; // jetons ui, verifies par le bloc ci-dessous
    // Espacements et rayons vivent une seule fois, dans :root (clair par defaut).
    const valeur = valeurResolue(CLAIR, jeton.nom);
    assert.notEqual(valeur, null, `--${jeton.nom} absent de :root`);
    assert.equal(normaliser(valeur), normaliser(jeton.valeur), `--${jeton.nom} a diverge de :root`);
  }
});

test("les ombres sont recopiees a l'identique dans les deux themes", () => {
  for (const jeton of OMBRES) {
    // Les jetons ui-* vivent dans components/ui/tokens.css, pas dans globals.css.
    if (jeton.nom.startsWith("ui-")) continue;
    // Sans redeclaration dans le bloc sombre, le jeton herite de :root.
    const sombre = valeurResolue(SOMBRE, jeton.nom) ?? valeurResolue(CLAIR, jeton.nom);
    assert.notEqual(sombre, null, `--${jeton.nom} absent des blocs de theme`);
    assert.equal(normaliser(sombre), normaliser(jeton.sombre), `--${jeton.nom} (sombre) a diverge du bloc sombre`);
    const clair = valeurResolue(CLAIR, jeton.nom);
    if (jeton.clair === null) {
      assert.equal(clair, null, `--${jeton.nom} devrait heriter dans le theme clair`);
    } else {
      assert.notEqual(clair, null, `--${jeton.nom} absent de :root`);
      assert.equal(normaliser(clair), normaliser(jeton.clair), `--${jeton.nom} (clair) a diverge de :root`);
    }
  }
});

test("l'echelle typographique est celle de components/ui/tokens.css", () => {
  const tokensUi = readFileSync(
    new URL("../components/ui/tokens.css", import.meta.url),
    "utf8",
  );
  for (const jeton of TYPOGRAPHIE) {
    const motif = new RegExp(`--${jeton.nom}:\\s*${normaliser(jeton.taille)}\\s*;`);
    assert.match(tokensUi, motif, `--${jeton.nom} dans components/ui/tokens.css ne vaut pas ${jeton.taille}`);
  }
});

test("la page garde le meme protocole que la page d'accueil de la console", () => {
  // Meme porte que `app/(console)/page.tsx` : la session est verifiee aupres de
  // mgs-vps, qui est la seule autorite sur le role du registre.
  assert.match(page, /verifierSessionAdministrateur\(/);
  assert.match(page, /entetesDepuisCookies\(cookieStore\.getAll\(\)\)/);
  assert.doesNotMatch(page, /creerClientServeur|estAdministrateurPlateforme|roleAdministrationPlateforme/);
  assert.match(page, /activiteRecente\(/);
  assert.match(page, /redirect\("\/connexion"\)/);
  // L'escalade propre a cette page : la reserve au proprietaire.
  assert.match(page, /roleAutorisePermission\(session\.role, "platform_admins\.manage"\)/);
  assert.match(page, /platform_admins\.manage`? n'est accordee qu'au role `owner`/);
});

test("chaque composant de la liste est reellement montre", () => {
  const refs = [
    "components/ui/bouton.tsx",
    "components/ui/badge.tsx",
    "components/ui/carte.tsx",
    "components/ui/champ.tsx",
    "components/ui/liste-deroulante.tsx",
    "components/ui/interrupteur.tsx",
    "components/ui/tabs.tsx",
    "components/ui/pagination.tsx",
    "components/ui/etat-vide.tsx",
    "components/ui/squelette.tsx",
    "components/ui/bandeau.tsx",
    "components/ui/progression.tsx",
    "components/ui/timeline.tsx",
    "components/ui/alerte.tsx",
    "components/ui/puce.tsx",
    "components/ui/separateur.tsx",
    "components/ui/spinner.tsx",
  ];
  for (const ref of refs) {
    // La reference du fichier apparait soit dans la page, soit dans les demos.
    const source = `${page}\n${demos}`;
    assert.ok(source.includes(ref), `reference manquante : ${ref}`);
  }
});

test("les sections et le sommaire exposent les memes ancres", () => {
  const ids = [...page.matchAll(/id="([a-z-]+)"/g)].map((m) => m[1]);
  const ancres = [...page.matchAll(/href="#([a-z-]+)"/g)].map((m) => m[1]);
  for (const ancre of ancres) {
    assert.ok(ids.includes(ancre), `le sommaire pointe vers #${ancre} qui n'existe pas`);
  }
  for (const id of ["couleurs", "espacement", "typographie", "boutons", "badges", "cartes", "champs", "liste-deroulante", "interrupteur", "onglets", "pagination", "etats-vides", "squelettes", "toasts", "progression", "timeline", "divers"]) {
    assert.ok(ids.includes(id), `section manquante : #${id}`);
    assert.ok(ancres.includes(id), `sommaire sans entree : #${id}`);
  }
});

test("le test et la page n'ecrivent rien et n'atteignent aucun flux de paiement", () => {
  for (const [nom, source] of [
    ["page.tsx", page],
    ["demos.tsx", demos],
    ["jetons.ts", jetons],
  ]) {
    assert.doesNotMatch(source, /lib\/billing|api\/v1\/billing|admin-preuves-paiement|BILLING-WAVE-OM/, `${nom} mentionne un flux de paiement`);
    assert.doesNotMatch(source, /from "@\/lib\/supabase-admin"|getAdminClient\(/, `${nom} ecrit ou lit la base directement`);
    assert.doesNotMatch(source, /\.insert\(|\.update\(|\.delete\(|\.upsert\(/, `${nom} ecrit en base`);
  }
});

test("les tokens critiques sont recopies dans jetons.ts", () => {
  for (const critique of ["fond", "carte", "primary", "success", "warning", "danger", "info", "rayon", "ombre", "espace-4", "ui-text-body"]) {
    assert.ok(jetons.includes(`"${critique}"`), `token critique absent de jetons.ts : ${critique}`);
  }
});

test("la page consomme les jetons visuels partages, jamais des valeurs inventees", () => {
  const cssModule = readFileSync(
    new URL("../app/design-system/design-system.module.css", import.meta.url),
    "utf8",
  );
  const sourcesPage = `${page}\n${demos}\n${cssModule}`;
  for (const critique of ["var(--fond", "var(--carte", "var(--primary", "var(--danger", "var(--espace-4", "var(--ui-text-body", "var(--rayon"]) {
    assert.ok(sourcesPage.includes(critique), `token consomme absent : ${critique}`);
  }
});
