import assert from "node:assert/strict";
import test from "node:test";

import { nettoyerHtmlAnnonce, hrefHttpAutorisee, normaliserUrlHttp } from "../lib/sanitize-annonce.ts";

/**
 * Fuzz XSS du corps des annonces.
 *
 * Deux familles d'assertions, jamais une seule :
 *   1. chaque balise emette par le sanitizer appartient a la liste blanche
 *      avec les seuls attributs autorises ( href http(s) pour <a> ) ;
 *   2. la sortie est un point fixe — re-assainir la sortie ne la transforme
 *      plus. Une entree qui reussirait a faire emettre un morceau de balise
 *      dangereuse au second passage casserait forcement cette propriete.
 */

const BALISES_AUTORISEES = new Set(["strong", "em", "b", "i", "br", "p", "ul", "ol", "li", "code", "a"]);
const PATTERN_BALISE = /<[a-zA-Z/][^>]*>/g;
const PATTERN_ATTRIBUTS = /([a-zA-Z][a-zA-Z0-9_:-]*)(\s*=\s*("[^"]*"|'[^']*'|[^\s>]*))?/g;

function balisesProblemes(sortie) {
  const problemes = [];
  for (const balise of sortie.match(PATTERN_BALISE) ?? []) {
    const fermante = balise.startsWith("</");
    const nom = (fermante ? balise.slice(2, -1) : balise.slice(1, -1).split(/[\s>]/, 1)[0]).trim().toLowerCase();
    if (!BALISES_AUTORISEES.has(nom)) {
      problemes.push(`balise hors liste blanche : ${balise}`);
      continue;
    }
    if (fermante) continue;
    if (nom === "a") {
      const href = /href\s*=\s*"([^"]*)"/.exec(balise)?.[1];
      if (href === undefined || !hrefHttpAutorisee(href.replace(/&amp;/g, "&"))) {
        problemes.push(`href non http(s) emise : ${balise}`);
      }
      if (/\son[a-z-]*\s*=/i.test(balise)) problemes.push(`attribut on* sur <a> : ${balise}`);
      if (!/rel="noopener noreferrer"/.test(balise)) problemes.push(`<a> sans rel borne : ${balise}`);
      continue;
    }
    if (/\s[a-zA-Z][a-zA-Z0-9_:-]*(\s*=)/.test(balise)) {
      problemes.push(`attribut emis hors <a> : ${balise}`);
    }
  }
  return problemes;
}

function assertSain(sortie, entree) {
  const problemes = balisesProblemes(sortie);
  assert.deepEqual(problemes, [], `sortie dangereuse pour ${JSON.stringify(entree)} : ${problemes.join(" | ")}`);
  assert.equal(
    nettoyerHtmlAnnonce(sortie),
    sortie,
    `la sortie n'est pas un point fixe : ${JSON.stringify(sortie)}`,
  );
}

const PAYLOADS = [
  '<p>Bonjour <strong>le monde</strong></p>',
  '<script>alert(1)</script>texte visible',
  '<SCRIPT>alert(1)</SCRIPT>texte',
  '<ScRiPt>alert(1)</ScRiPt>',
  '<img src=x onerror=alert(1)>fin',
  '<img src=x onerror="alert(1)">fin',
  '<a href="javascript:alert(1)">x</a>',
  '<a href="JaVaScRiPt:alert(1)">x</a>',
  '<a href="java&#x73;cript:alert(1)">entites</a>',
  '<a href="java&#115;cript:alert(1)">entites decimales</a>',
  '<a href="java\nscript:alert(1)">retour ligne</a>',
  '<a href="java\tscript:alert(1)">tabulation</a>',
  '<a href="  javascript:alert(1)  ">espaces</a>',
  '<a href="vbscript:msgbox(1)">vb</a>',
  '<a href="data:text/html,<script>alert(1)</script>">data</a>',
  '<a href="data:text/html;base64,PHNjcmlwdD4=">base64</a>',
  '<a href="//evil.example/x">protocole relatif</a>',
  '<a href="file:///etc/passwd">file</a>',
  '<iframe src="https://evil.example"></iframe>apres',
  '<object data="https://evil.example/x.swf"></object>apres',
  '<embed src="https://evil.example/x.swf">apres',
  '<svg onload=alert(1)></svg>apres',
  '<svg><script>alert(1)</script></svg>apres',
  '<math><mi>alert(1)</mi></math>apres',
  '<strong onclick="alert(1)">gras</strong>',
  '<a href="https://ok.example" onmouseover="alert(1)">ok</a>',
  '<a href="https://ok.example" target="_blank">ok</a>',
  '<a onclick="alert(1)">sans href</a>',
  '<a href="">vide</a>',
  '<a href="HTTPS://OK.EXAMPLE/Chemin?A=1&B=2">maj + query</a>',
  '<a href="https://ok.example/?a=1&amp;b=2">deja echappe</a>',
  '<<script>script>alert(1)<</script>/script>',
  '<a href="https://ok.example">ok</a> puis <a href="javascript:alert(1)">pas ok</a>',
  '&lt;script&gt;alert(1)&lt;/script&gt; reste du texte',
  '<style>body{background:url("https://evil.example")}</style>visible',
  '<template><script>alert(1)</script></template>visible',
  '<noscript><script>alert(1)</script></noscript>visible',
  '<p onmouseover = "alert(1)">espaces autour</p>',
  "<p title='onclick=alert(1)'>guillemets simples</p>",
  '<code><img src=x onerror=alert(1)></code>',
  '<ul><li onclick="x()">a</li><li>b</li></ul>',
  '<p>a</p><p>b</p>',
  'fin de texte <',
  '<p',
  '<a href="https://ok.example" href="javascript:alert(1)">double href</a>',
  '<textarea><script>alert(1)</script></textarea>apres',
  '<plaintext><script>alert(1)</script>',
  '<xmp><script>alert(1)</script></xmp>apres',
  '<title><script>alert(1)</script></title>apres',
  '</script>fermant orphelin',
  '<br/>fin',
  '<em>non ferme',
];

for (const payload of PAYLOADS) {
  test(`xss : ${JSON.stringify(payload.slice(0, 60))}${payload.length > 60 ? "…" : ""}`, () => {
    const sortie = nettoyerHtmlAnnonce(payload);
    assertSain(sortie, payload);
  });
}

test("xss : le texte utile est autorise, la balise dangereuse non", () => {
  const sortie = nettoyerHtmlAnnonce('<p>Maintenance <strong>ce soir</strong>. <a href="https://statut.mindgraphixsolution.com">Suivi</a>.</p>');
  assert.equal(sortie, '<p>Maintenance <strong>ce soir</strong>. <a href="https://statut.mindgraphixsolution.com" rel="noopener noreferrer">Suivi</a>.</p>');
});

test("xss : un script imbrique dans une emphase est entierement retire", () => {
  assert.equal(nettoyerHtmlAnnonce('<em>avant<script>alert(1)</script>apres</em>'), "<em>avantapres</em>");
});

test("xss : une URL entitee est VALIDE mais emette decodee et echappee", () => {
  // Sans ce verrou, la cible du lien devenait la chaine brute des entites
  // (relative, inutilisable — et non http) : la validation passait, la
  // sortie etait cassee. Validation et emission doivent porter sur la meme
  // valeur normalisee.
  assert.equal(
    nettoyerHtmlAnnonce('<a href="&#104;&#116;&#116;&#112;&#115;&#58;&#47;&#47;ok.example/">x</a>'),
    '<a href="https://ok.example/" rel="noopener noreferrer">x</a>',
  );
  assert.equal(
    nettoyerHtmlAnnonce('<a href="https://ok.example/?a=1&amp;b=2">x</a>'),
    '<a href="https://ok.example/?a=1&amp;b=2" rel="noopener noreferrer">x</a>',
  );
});

test("xss : les entites sans cible valide sont aplaties, pas executees", () => {
  assert.equal(nettoyerHtmlAnnonce('<a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;&#58;alert(1)">x</a>'), "x");
});

test("xss : hrefHttpAutorisee refuse les schemas dangereux sous toutes leurs formes", () => {
  for (const interdit of [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "  javascript:alert(1)",
    "java\nscript:alert(1)",
    "java\tscript:alert(1)",
    "java&#x73;cript:alert(1)",
    "vbscript:x",
    "data:text/html,x",
    "file:///etc/passwd",
    "//evil.example",
    "ftp://ok.example",
    "https",
    "https:",
    "//",
  ]) {
    assert.equal(hrefHttpAutorisee(interdit), false, `aurait du etre refuse : ${JSON.stringify(interdit)}`);
  }
  for (const autorise of [
    "https://ok.example",
    "http://ok.example",
    "https://ok.example/chemin?a=1&b=2#ancre",
    "HTTPS://OK.EXAMPLE",
    "https://ok.example:8443/x",
  ]) {
    assert.equal(hrefHttpAutorisee(autorise), true, `aurait du etre accepte : ${JSON.stringify(autorise)}`);
  }
});

test("xss : normaliserUrlHttp renvoie la valeur compacte emise", () => {
  assert.equal(normaliserUrlHttp("https://ok.example/?a=1&amp;b=2"), "https://ok.example/?a=1&b=2");
  assert.equal(normaliserUrlHttp("https://ok.example/?a=1&amp;b=2"), normaliserUrlHttp("https://ok.example/?a=1&b=2"));
  assert.equal(normaliserUrlHttp("javascript:alert(1)"), null);
});

test("xss : entree non textuelle ou vide renvoie une chaine vide", () => {
  assert.equal(nettoyerHtmlAnnonce(undefined), "");
  assert.equal(nettoyerHtmlAnnonce(null), "");
  assert.equal(nettoyerHtmlAnnonce(42), "");
  assert.equal(nettoyerHtmlAnnonce(""), "");
});

test("xss : fuzz deterministe — aucun payload ne produit de balise dangereuse", () => {
  // PRNG fige : le test est reproductible d'une machine a l'autre.
  let graine = 0x2f6e2b1;
  const aleatoire = () => {
    graine = (graine * 1664525 + 1013904223) >>> 0;
    return graine / 0x100000000;
  };
  const alphabet = ["<", ">", "/", "=", '"', "'", "&", ";", "s", "c", "r", "i", "p", "t", "a", "m", "g", "o", "n", "l", "j", "v", "x", " ", "\n", "alert", "1", "(", ")"];
  for (let iteration = 0; iteration < 1500; iteration += 1) {
    let entree = "";
    const longueur = 1 + Math.floor(aleatoire() * 60);
    for (let position = 0; position < longueur; position += 1) {
      entree += alphabet[Math.floor(aleatoire() * alphabet.length)];
    }
    const sortie = nettoyerHtmlAnnonce(entree);
    const problemes = balisesProblemes(sortie);
    assert.deepEqual(problemes, [], `fuzz #${iteration} : ${JSON.stringify(entree)} → ${JSON.stringify(sortie)} (${problemes.join(" | ")})`);
    assert.equal(nettoyerHtmlAnnonce(sortie), sortie, `point fixe rompu #${iteration}`);
  }
});
