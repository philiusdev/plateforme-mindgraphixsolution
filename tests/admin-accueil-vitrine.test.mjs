import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const css = lire("../components/admin/accueil.module.css");
const globals = lire("../app/globals.css");

test("accueil : le hero suit le display de l'accueil public, les cartes sont fond-2 filetees", () => {
  // Meme echelle que .display du modele de la vitrine, graisse 800 serree.
  assert.match(css, /\.heroTitre h2\s*\{[^}]*font-size:\s*clamp\(2\.2rem, 5vw, 4\.25rem\)/s);
  assert.match(css, /\.heroTitre h2\s*\{[^}]*font-weight:\s*800/s);
  assert.match(css, /\.heroTitre h2\s*\{[^}]*letter-spacing:\s*-0\.03em/s);
  // Cartes et tuiles : fond-2 des jetons console, jamais de teinte ad hoc.
  assert.match(css, /\.priorite\s*\{[^}]*background:\s*var\(--console-surface-2\)/s);
  assert.match(css, /\.raccourci\s*\{[^}]*background:\s*var\(--console-surface-2\)/s);
  assert.match(css, /\.priorite\s*\{[^}]*border:\s*1px solid var\(--console-bord\)/s);
});

test("accueil : la priorite n°1 est la pilule orange de la vitrine, encre toujours sombre dessus", () => {
  assert.match(css, /\.actionPrincipale\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.actionPrincipale\s*\{[^}]*color:\s*var\(--console-sur-accent\)/s);
  assert.match(css, /\.actionPrincipale:hover:not\(:disabled\)\s*\{[^}]*background:\s*var\(--console-encre\)/s);
  assert.match(css, /\.actionPrincipale:hover:not\(:disabled\)\s*\{[^}]*color:\s*var\(--console-fond\)/s);
  // Les autres gestes restent des fantomes pilules, sans fond ni cadre.
  assert.match(css, /\.boutonLigne\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.boutonLigne\s*\{[^}]*background:\s*transparent/s);
});

/* Contrastes des paires posees par cette feuille, lus dans les jetons
   --console-* de app/globals.css : aucun seuil sous 4,5:1. Le doux clair
   est un rgba de l'encre : sa teinte effective sur le fond-2 est recalculee
   par melange alpha avant le ratio. */
function jeton(bloc, nom) {
  const ligne = bloc.match(new RegExp(`${nom}:\\s*([^;]+);`));
  assert.ok(ligne, `${nom} introuvable`);
  return ligne[1].trim();
}

function rgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

function luminance([r, g, b]) {
  const f = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(fg, bg) {
  const a = luminance(rgb(fg));
  const b = luminance(rgb(bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const marqueurSombre = globals.indexOf('html[data-theme="sombre"]');
const clair = globals.slice(0, marqueurSombre);
const sombre = globals.slice(marqueurSombre, marqueurSombre + 4000);

test("accueil vitrine : chaque paire encre/fond posee reste au-dessus de 4,5:1 dans les deux themes", () => {
  for (const [theme, bloc] of [["clair", clair], ["sombre", sombre]]) {
    const accent = jeton(bloc, "--console-accent");
    const surAccent = jeton(bloc, "--console-sur-accent");
    const accentTexte = jeton(bloc, "--console-accent-texte");
    const fond = jeton(bloc, "--console-fond");
    const surface2 = jeton(bloc, "--console-surface-2");
    const encre = jeton(bloc, "--console-encre");
    assert.ok(ratio(surAccent, accent) >= 4.5, `${theme} : encre sur orange >= 4,5:1`);
    assert.ok(ratio(accentTexte, fond) >= 4.5, `${theme} : accent-texte sur fond >= 4,5:1`);
    assert.ok(ratio(accentTexte, surface2) >= 4.5, `${theme} : accent-texte sur fond-2 >= 4,5:1`);
    assert.ok(ratio(encre, surface2) >= 4.5, `${theme} : encre sur fond-2 >= 4,5:1`);
    assert.ok(ratio(fond, encre) >= 4.5, `${theme} : fond sur encre (survol pilule) >= 4,5:1`);
  }
  // Doux clair : rgb(21 22 27/.62) melange sur le fond-2, ton effectif.
  assert.equal(jeton(clair, "--console-doux"), "rgb(21 22 27/.62)");
  const encreClair = rgb(jeton(clair, "--console-encre"));
  const fond2Clair = rgb(jeton(clair, "--console-surface-2"));
  const douxEffectif = encreClair.map((v, i) => 0.62 * v + 0.38 * fond2Clair[i]);
  const ratioDoux =
    (Math.max(luminance(douxEffectif), luminance(fond2Clair)) + 0.05) /
    (Math.min(luminance(douxEffectif), luminance(fond2Clair)) + 0.05);
  assert.ok(ratioDoux >= 4.5, `clair : doux effectif sur fond-2 >= 4,5:1 (mesure ${ratioDoux.toFixed(2)})`);
  assert.ok(ratio(jeton(sombre, "--console-doux"), jeton(sombre, "--console-surface-2")) >= 4.5, "sombre : doux sur fond-2 >= 4,5:1");
});
