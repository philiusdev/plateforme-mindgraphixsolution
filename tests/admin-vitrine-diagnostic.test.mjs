import assert from "node:assert/strict";
import test from "node:test";

import { diagnostiquerContenuVitrine } from "../lib/vitrine-diagnostic.ts";

/**
 * Contenu minimal valide : une agence joignable, un service chiffre, un lien de
 * navigation et un titre de hero. Les autres listes restent vides, ce qui ne
 * declenche aucun diagnostic structurel.
 */
function contenuValide() {
  return {
    agency: {
      name: "Mind Graphix Solution",
      short: "MGS",
      city: "Bobo-Dioulasso",
      country: "Burkina Faso",
      email: "contact@example.com",
      phone: "+226 01 51 11 46",
      address: "Secteur 17, Bobo-Dioulasso",
      hours: "Lun–Ven 8h–18h",
      domain: "example.com",
      social: {
        facebook: "https://www.facebook.com/example",
        instagram: "#",
        linkedin: "#",
        x: "#",
      },
    },
    services: [
      {
        id: "site-web",
        title: "Site vitrine",
        tagline: "Une presence claire",
        description: "Un site rapide et lisible.",
        features: ["Design"],
        fromPrice: 250000,
      },
    ],
    processSteps: [],
    etapesProjet: [],
    offresCartes: [],
    creations: [],
    statistiques: [],
    avantages: [],
    conseils: [],
    projects: [],
    team: [],
    timeline: [],
    faqs: [],
    navigation: [{ label: "Accueil", href: "#accueil" }],
    textes: {
      heroTitle: [{ texte: "Nous dessinons votre presence", accent: false }],
    },
    seo: {
      title: "Mind Graphix Solution — sites et identites visuelles",
      description: "Agence de design et de developpement a Bobo-Dioulasso.",
      ogTitle: "",
      ogDescription: "",
      ogImage: "/og-image.jpg",
      keywords: ["design", "developpement"],
      noindex: false,
    },
  };
}

function codes(rapport) {
  return rapport.diagnostics.map((diagnostic) => diagnostic.code);
}

test("un contenu valide ne produit ni erreur ni avertissement", () => {
  const rapport = diagnostiquerContenuVitrine(contenuValide());

  assert.equal(rapport.compteurs.erreurs, 0);
  assert.equal(rapport.compteurs.avertissements, 0);
  // Seul le rappel sur les textes non renseignes reste : il ne bloque rien.
  assert.equal(rapport.compteurs.conseils, 1);
  assert.deepEqual(codes(rapport), ["textes-vides"]);
});

test("un hero sans texte est une erreur qui bloque la publication", () => {
  const contenu = contenuValide();
  contenu.textes.heroTitle = [{ texte: "   ", accent: false }];

  const rapport = diagnostiquerContenuVitrine(contenu);
  const diagnostic = rapport.diagnostics.find((element) => element.code === "hero-titre-vide");

  assert.ok(diagnostic);
  assert.equal(diagnostic.niveau, "erreur");
  assert.equal(diagnostic.onglet, "hero");
  assert.ok(rapport.compteurs.erreurs >= 1);
});

test("deux projets qui partagent un slug sont une erreur", () => {
  const contenu = contenuValide();
  contenu.projects = [
    { slug: "meme-slug", title: "Premier", category: "Site", description: "Un", tags: [], link: "" },
    { slug: "meme-slug", title: "Second", category: "Site", description: "Deux", tags: [], link: "" },
  ];

  const rapport = diagnostiquerContenuVitrine(contenu);
  const diagnostic = rapport.diagnostics.find(
    (element) => element.code === "projet-slug-duplique",
  );

  assert.ok(diagnostic);
  assert.equal(diagnostic.niveau, "erreur");
  assert.match(diagnostic.message, /1 et 2/);
});

test("une creation sans texte alternatif est un avertissement", () => {
  const contenu = contenuValide();
  contenu.creations = [
    {
      titre: "Affiche",
      legende: "Une affiche",
      image: "https://example.com/affiche.jpg",
      alt: "",
    },
  ];

  const rapport = diagnostiquerContenuVitrine(contenu);
  const diagnostic = rapport.diagnostics.find((element) => element.code === "creation-alt-vide");

  assert.ok(diagnostic);
  assert.equal(diagnostic.niveau, "avertissement");
});

test("une destination de navigation non http est un avertissement", () => {
  const contenu = contenuValide();
  contenu.navigation = [{ label: "Piège", href: "javascript:alert(1)" }];

  const rapport = diagnostiquerContenuVitrine(contenu);
  const diagnostic = rapport.diagnostics.find(
    (element) => element.code === "navigation-destination-invalide",
  );

  assert.ok(diagnostic);
  assert.equal(diagnostic.niveau, "avertissement");
});

test("un titre SEO trop long est un avertissement", () => {
  const contenu = contenuValide();
  contenu.seo.title = "x".repeat(61);

  const rapport = diagnostiquerContenuVitrine(contenu);

  assert.ok(rapport.diagnostics.some((element) => element.code === "seo-titre-long"));
});

test("un document non objet ne fait pas echouer le diagnostic", () => {
  const rapport = diagnostiquerContenuVitrine(null);

  assert.ok(rapport.diagnostics.length > 0);
  assert.ok(rapport.diagnostics.some((element) => element.code === "hero-titre-vide"));
  assert.ok(rapport.compteurs.erreurs >= 1);
});

test("les messages ne reprennent pas les coordonnees saisies", () => {
  const contenu = contenuValide();
  contenu.agency.email = "pas-une-adresse-secrete@interne";
  contenu.agency.phone = "000000";
  contenu.agency.social.facebook = "pas-une-url-secrete";

  const rapport = diagnostiquerContenuVitrine(contenu);
  const texte = rapport.diagnostics.map((element) => element.message).join(" ");

  assert.doesNotMatch(texte, /pas-une-adresse-secrete/);
  assert.doesNotMatch(texte, /pas-une-url-secrete/);
  assert.doesNotMatch(texte, /000000/);
});
