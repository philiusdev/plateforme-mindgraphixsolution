import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const editeur = await readFile(
  new URL("../components/admin-vitrine.tsx", import.meta.url),
  "utf8",
);
const styles = await readFile(
  new URL("../components/admin-vitrine.module.css", import.meta.url),
  "utf8",
);
const route = await readFile(
  new URL("../app/api/admin/agency/vitrine/route.ts", import.meta.url),
  "utf8",
);

test("l'editeur branche le referencement, les controles et l'historique", () => {
  assert.match(editeur, /id: "seo"/);
  assert.match(editeur, /id: "controles"/);
  assert.match(editeur, /id: "historique"/);
  assert.match(editeur, /<ControlesVitrine rapport=\{rapport\} onOuvrirOnglet=\{setOnglet\} \/>/);
  assert.match(editeur, /<HistoriqueVitrine[\s\S]*?onRestaurer=\{onRestaurerVersion\}/);
  assert.match(editeur, /diagnostiquerContenuVitrine\(contenu\)/);
});

test("les champs SEO couvrent toutes les metadonnees du contrat", () => {
  for (const champ of [
    '"seo", "title"',
    '"seo", "description"',
    '"seo", "ogTitle"',
    '"seo", "ogDescription"',
    '"seo", "ogImage"',
    '"seo", "keywords"',
    '"seo", "noindex"',
  ]) {
    assert.ok(editeur.includes(champ), champ);
  }
});

test("les images de creation, de couverture et de partage passent par ChampImage", () => {
  assert.match(editeur, /function ChampImage\(/);
  assert.match(editeur, /libelle="Couverture"[\s\S]*?onTeleverser=\{televerserImage\}/);
  assert.match(editeur, /libelle="Image"[\s\S]*?onTeleverser=\{televerserImage\}/);
  assert.match(editeur, /libelle="Image de partage"[\s\S]*?onOuvrirBibliotheque=\{ouvrirBibliotheque\}/);
  assert.match(editeur, /<BibliothequeMedias[\s\S]*?onChoisir=\{bibliotheque\}/);
});

test("une liste peut dupliquer une entree sans partager ses tableaux", () => {
  assert.match(editeur, /function dupliquer\(index: number\)/);
  assert.match(editeur, /JSON\.parse\(JSON\.stringify\(elements\[index\]\)\)/);
  assert.match(editeur, />\s*Dupliquer\s*</);
});

test("les erreurs de controle bloquent la publication", () => {
  assert.match(
    editeur,
    /disabled=\{enregistrement \|\| !modifie \|\| rapport\.compteurs\.erreurs > 0\}/,
  );
  assert.match(editeur, /La publication est bloquée par/);
});

test("un brouillon non publie est protege a la fermeture et au rechargement", () => {
  assert.match(editeur, /window\.addEventListener\("beforeunload", avantFermeture\)/);
  assert.match(editeur, /event\.returnValue = ""/);
  assert.match(editeur, /Des modifications ne sont pas publiées\. Les abandonner et recharger/);
});

test("les nouveaux ecrans ont leurs styles", () => {
  for (const classe of [
    ".champImage",
    ".boutonFichier",
    ".vignette",
    ".etiquettes",
    ".diagnostic",
    ".surcouche",
    ".fenetre",
    ".fenetreEntete",
    ".grilleMedias",
    ".media",
    ".mediaChoix",
  ]) {
    assert.ok(styles.includes(classe), classe);
  }
});

test("la route de publication accepte un bloc seo optionnel", () => {
  assert.match(route, /seo: z\.object\(\{/);
  assert.match(route, /keywords: z\.array\(chaine\)\.max\(20\)/);
  assert.match(route, /noindex: z\.boolean\(\)/);
  assert.match(route, /\}\)\.passthrough\(\)\.optional\(\)/);
});
