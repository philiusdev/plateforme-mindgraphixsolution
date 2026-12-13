import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/* Preuve automatisée du contraste AA des deux paires critiques sur les
   surfaces de la console, dans les deux thèmes.

   Les valeurs de `--surface` et `--muted` sont EXTRAITES DE LA SOURCE
   (app/globals.css) au lieu d'être recopiées : le test mesure ce que le
   fichier applique réellement, pas ce que le doc prétend. */

const globals = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf8",
);

/** Extrait le corps du bloc du `selecteur` de premier niveau (non imbrique). */
function extraireBloc(css, selecteur) {
  const debut = css.indexOf(selecteur);
  assert.notEqual(debut, -1, `le bloc ${selecteur} doit exister dans globals.css`);
  const ouverture = css.indexOf("{", debut);
  const fin = css.indexOf("\n}", ouverture);
  assert.notEqual(fin, -1, `le bloc ${selecteur} doit se fermer`);
  return css.slice(ouverture, fin);
}

function extraireHex(bloc, propriete) {
  const m = bloc.match(new RegExp(`${propriete}:\\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})`));
  assert.ok(m, `${propriete} doit etre une couleur hexadecimale dans le bloc`);
  return m[1].toLowerCase();
}

function canaux(hex) {
  const h = hex.replace("#", "");
  const complet = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = Number.parseInt(complet, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex) {
  const [r, g, b] = canaux(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(premier, second) {
  const a = luminance(premier);
  const b = luminance(second);
  const [clair, sombre] = a >= b ? [a, b] : [b, a];
  return (clair + 0.05) / (sombre + 0.05);
}

const blocClair = extraireBloc(globals, ":root");
const blocObscur = extraireBloc(globals, '[data-theme="sombre"]');

/* --console-doux clair est un rgba de l'encre : sa couleur effective sur la
   surface est le melange alpha par-dessus la surface, c'est elle que le
   lecteur voit. En sombre, --console-doux est un hex plein. */
function mutedEffectif(bloc, surfaceHex) {
  const brut = bloc.match(/--console-doux:\s*([^;]+);/)[1].trim();
  if (brut.startsWith("#")) return brut.toLowerCase();
  const rgba = brut.match(/rgb\((\d+) (\d+) (\d+)\/([\d.]+)\)/);
  assert.ok(rgba, `--console-doux non reconnu : ${brut}`);
  const fond = canaux(surfaceHex);
  const canauxMelanges = [1, 2, 3].map((i) => {
    const dessus = Number(rgba[i]);
    const alpha = Number(rgba[4]);
    return Math.round(alpha * dessus + (1 - alpha) * fond[i - 1]);
  });
  return `#${canauxMelanges.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

const surfaceObscure = extraireHex(blocObscur, "--console-surface");
const mutedObscure = mutedEffectif(blocObscur, surfaceObscure);
const surfaceClaire = extraireHex(blocClair, "--console-surface");
const mutedClaire = mutedEffectif(blocClair, surfaceClaire);

test("thème sombre : muted sur surface atteint AA (>= 4.5)", () => {
  const ratio = contraste(mutedObscure, surfaceObscure);
  assert.ok(
    ratio >= 4.5,
    `muted (${mutedObscure}) sur surface (${surfaceObscure}) : ${ratio.toFixed(2)} < 4.5`,
  );
});

test("thème clair : muted sur surface atteint AA (>= 4.5)", () => {
  const ratio = contraste(mutedClaire, surfaceClaire);
  assert.ok(
    ratio >= 4.5,
    `muted (${mutedClaire}) sur surface (${surfaceClaire}) : ${ratio.toFixed(2)} < 4.5`,
  );
});

test("les deux thèmes déclarent la même cible de contraste pour le texte secondaire", () => {
  for (const [nom, surface, muted] of [
    ["sombre", surfaceObscure, mutedObscure],
    ["clair", surfaceClaire, mutedClaire],
  ]) {
    assert.match(surface, /^#[0-9a-f]{6}$/);
    assert.match(muted, /^#[0-9a-f]{6}$/);
    assert.ok(contraste(muted, surface) >= 4.5, nom);
  }
});

test("encre principale sur surface : AA dans les deux thèmes", () => {
  const inkObscur = extraireHex(blocObscur, "--console-encre");
  const inkClair = extraireHex(blocClair, "--console-encre");
  assert.ok(contraste(inkObscur, surfaceObscure) >= 4.5, "ink sombre");
  assert.ok(contraste(inkClair, surfaceClaire) >= 4.5, "ink clair");
});
