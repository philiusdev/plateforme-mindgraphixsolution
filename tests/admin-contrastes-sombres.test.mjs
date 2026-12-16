import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/* Contrastes du theme sombre, lus dans les jetons --console-* de
   app/globals.css. Les paires visees sont celles effectivement posees :
   texte succes/danger sur le fond, la surface, la surface-2 et la
   surface-3 (survol), texte de statut sur sa propre teinte posee sur
   surface-2 (pastille de banniere succes a 18 %, survol de deconnexion
   et compteur d'onglet rouge a 14 %, icone d'erreur a 16 %), et le
   libelle sur aplat plein (sur-succes / sur-danger, fond sombre).
   A 52 / 48 % de couleur brute dans le melange, les teintes sur
   surface-2 plafonnaient a 4,14 / 4,30:1 en petit texte. */

const globals = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const marqueurSombre = globals.indexOf('html[data-theme="sombre"]');
const clair = globals.slice(0, marqueurSombre);
const sombre = globals.slice(marqueurSombre, marqueurSombre + 4000);

function jeton(bloc, nom) {
  const ligne = bloc.match(new RegExp(`${nom}:\\s*([^;]+);`));
  assert.ok(ligne, `${nom} introuvable`);
  return ligne[1].trim();
}

function rgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

/** Resout `color-mix(in srgb, #rrggbb P%, #rrggbb)` du bloc sombre : P % de la brute. */
function melangeSombre(nom, brute) {
  const m = jeton(sombre, nom).match(/color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, (#[0-9a-f]{6})\)/i);
  assert.ok(m, `${nom} : melange sombre illisible`);
  assert.equal(m[1].toLowerCase(), brute);
  const pct = Number(m[2]) / 100;
  const a = rgb(m[1]);
  const b = rgb(m[3]);
  return a.map((v, i) => Math.round(pct * v + (1 - pct) * b[i]));
}

/** Teinte posee sur un fond : P % de la couleur resolue sur le fond donne. */
function teinte(couleur, fond, pct) {
  return couleur.map((v, i) => Math.round((pct / 100) * v + (1 - pct / 100) * fond[i]));
}

function luminance([r, g, b]) {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const fond = rgb(jeton(sombre, "--console-fond"));
const surface = rgb(jeton(sombre, "--console-surface"));
const surface2 = rgb(jeton(sombre, "--console-surface-2"));
const encre = rgb(jeton(sombre, "--console-encre"));
const surface3 = teinte(surface2, encre, 90);
const succes = melangeSombre("--console-succes", "#177245");
const danger = melangeSombre("--console-danger", "#b3261e");

test("sombre : succes et danger resolus restent au-dessus de 4,5:1 sur chaque surface, teintes comprises", () => {
  for (const [nom, couleur] of [["succes", succes], ["danger", danger]]) {
    for (const [nomFond, bg] of [["fond", fond], ["surface", surface], ["surface-2", surface2], ["surface-3", surface3]]) {
      assert.ok(ratio(couleur, bg) >= 4.5, `${nom} sur ${nomFond} >= 4,5:1`);
    }
    // Le libelle en fond sombre sur l'aplat plein (sur-succes / sur-danger).
    assert.ok(ratio(fond, couleur) >= 4.5, `fond sur ${nom} plein >= 4,5:1`);
  }
  // Teintes de statut sur surface-2 : le couple le plus serre du theme.
  assert.ok(ratio(succes, teinte(succes, surface2, 18)) >= 4.5, "succes sur sa teinte 18 % / surface-2 >= 4,5:1");
  assert.ok(ratio(succes, teinte(succes, surface2, 12)) >= 4.5, "succes sur sa teinte 12 % / surface-2 >= 4,5:1");
  assert.ok(ratio(danger, teinte(danger, surface2, 14)) >= 4.5, "danger sur sa teinte 14 % / surface-2 >= 4,5:1");
  assert.ok(ratio(danger, teinte(danger, surface2, 16)) >= 4.5, "danger sur sa teinte 16 % / surface-2 >= 4,5:1");
  assert.ok(ratio(danger, teinte(danger, surface, 10)) >= 4.5, "danger sur sa teinte 10 % / surface >= 4,5:1");
});

test("sombre : les melanges succes et danger sont ceux de la correction (42 / 40 %)", () => {
  assert.equal(jeton(sombre, "--console-succes"), "color-mix(in srgb, #177245 42%, #ece4d6)");
  assert.equal(jeton(sombre, "--console-danger"), "color-mix(in srgb, #b3261e 40%, #ece4d6)");
});

test("sombre : texte principal, doux, accent-texte et focus restent au-dessus de 4,5:1", () => {
  const doux = rgb(jeton(sombre, "--console-doux"));
  const accentTexte = rgb(jeton(sombre, "--console-accent-texte"));
  const accent = rgb(jeton(sombre, "--console-accent"));
  const surAccent = rgb(jeton(sombre, "--console-sur-accent"));
  for (const [nom, couleur] of [["encre", encre], ["doux", doux], ["accent-texte", accentTexte]]) {
    for (const [nomFond, bg] of [["fond", fond], ["surface", surface], ["surface-2", surface2]]) {
      assert.ok(ratio(couleur, bg) >= 4.5, `${nom} sur ${nomFond} >= 4,5:1`);
    }
  }
  assert.ok(ratio(surAccent, accent) >= 4.5, "sur-accent sur accent >= 4,5:1");
});

test("clair inchange : succes et danger bruts de :root", () => {
  assert.equal(jeton(clair, "--console-succes"), "#177245");
  assert.equal(jeton(clair, "--console-danger"), "#b3261e");
});
