import assert from "node:assert/strict";
import test from "node:test";

import { assainirContenuVitrine } from "../lib/vitrine-sanitisation.ts";

/**
 * Assainissement XSS du contenu publie : chaque chaine du document est
 * neutralisee selon une liste blanche vide (aucune balise conservee, schemes
 * URL limites a http/https/mailto/tel). Ces tests listent les payloads
 * recurrents et les textes legitimes qu'il ne faut pas mutiler.
 */

test("les balises script sont neutralisees, contenu interne efface des balises", () => {
  const { document, assainissements } = assainirContenuVitrine({
    textes: { heroTitle: [{ texte: "<script>alert(1)</script>" }] },
  });

  assert.ok(!JSON.stringify(document).includes("<script"));
  assert.ok(!JSON.stringify(document).includes("</script"));
  assert.ok(JSON.stringify(document).includes("alert(1)"));
  assert.equal(assainissements, 1);
});

test("les balises img/svg/iframe/object/embed avec gestionnaires sont supprimees", () => {
  for (const payload of [
    '<img src=x onerror=alert(1)>',
    '<svg onload=alert(1)>',
    '<iframe src="https://evil.example"></iframe>',
    "<object data=x></object>",
    "<embed src=x>",
    "<link rel=stylesheet href=x>",
    '<body onload=alert(1)>',
    '<a href="https://x.example" onclick="alert(1)">x</a>',
    "<input onfocus=alert(1) autofocus>",
  ]) {
    const { document } = assainirContenuVitrine({ description: payload });
    const rendu = JSON.stringify(document);
    assert.ok(!/</.test(rendu), `balise residuelle pour ${payload}`);
    assert.ok(!/onerror|onload|onclick|onfocus/.test(rendu), `gestionnaire residuel pour ${payload}`);
  }
});

test("les payloads javascript:/data:/vbscript: sont remplaces par #", () => {
  for (const payload of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(document.cookie)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "blob:https://example.com/uuid",
  ]) {
    const { document } = assainirContenuVitrine({ lien: payload });
    assert.equal(document.lien, "#", `scheme non neutralise : ${payload}`);
  }
});

test("les payloads multi-niveaux imbriques sont neutralises en profondeur", () => {
  const { document, chemins } = assainirContenuVitrine({
    agency: { name: "<script>alert(1)</script>" },
    services: [
      { id: "a", title: "OK", tagline: "<img src=x onerror=alert(1)>", description: "texte", features: ["<svg onload=alert(2)>"], fromPrice: 1 },
    ],
    creations: [{ titre: "A", legende: "B", description: "<<script>script>alert(1)" }],
    textes: { heroTitle: [{ texte: "\"><script>alert(1)</script>", accent: false }] },
  });

  const rendu = JSON.stringify(document);
  assert.ok(!/<(?:script|img|svg)/i.test(rendu));
  assert.ok(chemins.includes("agency.name"));
  assert.ok(chemins.includes("services[0].tagline"));
  assert.ok(chemins.includes("services[0].features[0]"));
  assert.ok(chemins.includes("textes.heroTitle[0].texte"));
});

test("les commentaires HTML protegeant un script sont neutralises", () => {
  const { document } = assainirContenuVitrine({
    texte: "<!--<script>alert(1)</script>-->",
  });

  const rendu = JSON.stringify(document);
  assert.ok(!rendu.includes("<script"));
  assert.ok(!rendu.includes("<!--"));
});

test("les textes legitimes sont preserves", () => {
  const entree = {
    a: "3 < 5 et 2 > 1",
    b: "Les guillemets « et » restent",
    c: "a &amp; b : les entites restent telles quelles",
    d: "Note : importante",
    e: "objectif:efficacité sans espace apres deux-points",
    f: "https://exemple.com/page?query=1",
    g: "mailto:contact@example.com",
    h: "tel:+22600000000",
    i: "#ancre-locale",
    j: "/chemin/relatif",
    k: "./relatif",
    l: "« 2 < 3 » reste littéral",
  };
  const { document, assainissements } = assainirContenuVitrine(entree);

  // « objectif:efficacité » sans espace apres les deux-points est
  // volontairement pris pour une URL au scheme inconnu : documente.
  assert.equal(assainissements, 1);
  assert.equal(document.e, "#");
  assert.equal(document.a, entree.a);
  assert.equal(document.b, entree.b);
  assert.equal(document.c, entree.c);
  assert.equal(document.d, entree.d);
  assert.equal(document.f, entree.f);
  assert.equal(document.g, entree.g);
  assert.equal(document.h, entree.h);
  assert.equal(document.i, entree.i);
  assert.equal(document.j, entree.j);
  assert.equal(document.k, entree.k);
  assert.equal(document.l, entree.l);
});

test("la structure est preservee : cles inconnues, nombres, booleens, null", () => {
  const entree = {
    sectionFuture: { champInconnu: "<b>gras</b>", compteur: 42, actif: true, rien: null },
    liste: [1, true, null, "<i>x</i>"],
  };
  const { document } = assainirContenuVitrine(entree);

  assert.equal(document.sectionFuture.compteur, 42);
  assert.equal(document.sectionFuture.actif, true);
  assert.equal(document.sectionFuture.rien, null);
  assert.deepEqual(document.liste.slice(0, 3), [1, true, null]);
  assert.deepEqual(Object.keys(document), ["sectionFuture", "liste"]);
  assert.deepEqual(Object.keys(document.sectionFuture), ["champInconnu", "compteur", "actif", "rien"]);
  assert.equal(typeof document.sectionFuture.champInconnu, "string");
  assert.ok(!document.sectionFuture.champInconnu.includes("<"));
});

test("le document assaini ne contient plus aucun caractere de controle", () => {
  const { document } = assainirContenuVitrine({ texte: "bonjour\u0000\u0007 monde" });

  assert.equal(document.texte, "bonjour monde");
});

test("un document sans chaine a corriger est renvoye intact", () => {
  const { document, assainissements, chemins } = assainirContenuVitrine({
    agency: { name: "Mind Graphix Solution", compteur: 3 },
    services: [],
  });

  assert.deepEqual(document, {
    agency: { name: "Mind Graphix Solution", compteur: 3 },
    services: [],
  });
  assert.equal(assainissements, 0);
  assert.deepEqual(chemins, []);
});
