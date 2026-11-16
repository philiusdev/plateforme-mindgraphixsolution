import assert from "node:assert/strict";
import test from "node:test";

import {
  MESSAGE_PROPAGATION_VITRINE,
  detailsErreursZod,
  estErreurColonnesBrouillonAbsentes,
  estErreurTableVersionsAbsente,
  schemaEnveloppeVitrine,
  serialiserStable,
} from "../lib/vitrine-publication.ts";
import { fusionnerProfond } from "../lib/vitrine-content.ts";
import { sectionsModifiees } from "../lib/vitrine-historique.ts";

/**
 * Validation complete a la publication, erreur par champ lisible, et
 * comparaison stable du document publie avec la lecture publique.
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
        tagline: "Une présence claire",
        description: "Un site rapide et lisible.",
        features: ["Design"],
        fromPrice: 250000,
      },
    ],
    processSteps: [],
    projects: [],
    team: [],
    timeline: [],
    faqs: [],
    navigation: [{ label: "Accueil", href: "#accueil" }],
    textes: {
      heroTitle: [{ texte: "Nous dessinons votre présence", accent: true }],
    },
    seo: {
      title: "MGS — sites et identités visuelles",
      description: "Agence de design et de développement à Bobo-Dioulasso.",
      ogTitle: "",
      ogDescription: "",
      ogImage: "/og-image.jpg",
      keywords: ["design", "developpement"],
      noindex: false,
    },
  };
}

test("un document complet valide passe la validation", () => {
  const analyse = schemaEnveloppeVitrine.safeParse({ content: contenuValide() });

  assert.equal(analyse.success, true);
});

test("un document sans agence est refuse avec le chemin du champ", () => {
  const document = contenuValide();
  delete document.agency;
  const analyse = schemaEnveloppeVitrine.safeParse({ content: document });

  assert.equal(analyse.success, false);
  const details = detailsErreursZod(analyse.error);
  assert.ok(details.some((entree) => entree.chemin === "agency"));
  assert.ok(details.every((entree) => typeof entree.message === "string" && entree.message.length > 0));
});

test("un titre de hero vide est refuse et localise dans textes.heroTitle", () => {
  const document = contenuValide();
  document.textes.heroTitle = [];
  const analyse = schemaEnveloppeVitrine.safeParse({ content: document });

  assert.equal(analyse.success, false);
  const details = detailsErreursZod(analyse.error);
  assert.ok(details.some((entree) => entree.chemin === "textes.heroTitle"));
});

test("un prix negatif est refuse et localise dans le tableau des services", () => {
  const document = contenuValide();
  document.services[0].fromPrice = -5;
  const analyse = schemaEnveloppeVitrine.safeParse({ content: document });

  assert.equal(analyse.success, false);
  const details = detailsErreursZod(analyse.error);
  assert.ok(details.some((entree) => entree.chemin === "services[0].fromPrice"));
});

test("les erreurs renvoyees sont bornees a 20 et chaque entree porte chemin et message", () => {
  const document = contenuValide();
  document.agency = undefined;
  document.services = "pas un tableau";
  document.textes = null;
  document.seo = 42;
  const analyse = schemaEnveloppeVitrine.safeParse({ content: document });

  assert.equal(analyse.success, false);
  const details = detailsErreursZod(analyse.error);
  assert.ok(details.length <= 20);
  for (const entree of details) {
    assert.match(entree.chemin, /^\S/);
    assert.equal(typeof entree.message, "string");
  }
});

test("la serialisation stable ignore l'ordre des cles", () => {
  const a = serialiserStable({ b: { c: 2, d: [1, { f: 4, e: 3 }] }, a: 1 });
  const b = serialiserStable({ a: 1, b: { d: [1, { e: 3, f: 4 }], c: 2 } });

  assert.equal(a, b);
  assert.notEqual(serialiserStable({ x: 1 }), serialiserStable({ x: 2 }));
});

test("la fusion conserve les cles inconnues du site", () => {
  const base = { agency: { name: "MGS", sectionFuture: { valeur: 1 } } };
  const dessus = { agency: { name: "Nouveau nom" } };
  const fusion = fusionnerProfond(base, dessus);

  assert.equal(fusion.agency.name, "Nouveau nom");
  assert.deepEqual(fusion.agency.sectionFuture, { valeur: 1 });
});

test("les sections modifiees sont comparees en premier niveau, triees", () => {
  assert.deepEqual(sectionsModifiees({}, {}), []);
  assert.deepEqual(sectionsModifiees({ a: 1 }, { a: 1 }), []);
  assert.deepEqual(sectionsModifiees({ a: 1 }, { a: 2 }), ["a"]);
  assert.deepEqual(sectionsModifiees({ b: 2, a: 1 }, { a: 1 }), ["b"]);
  assert.deepEqual(sectionsModifiees({ a: 1, b: { x: 1 } }, { a: 1, b: { x: 2 }, c: 3 }), ["b", "c"]);
  assert.deepEqual(sectionsModifiees(undefined, { a: 1 }), []);
});

test("le message de propagation est celui exige par la vitrine publique", () => {
  assert.equal(
    MESSAGE_PROPAGATION_VITRINE,
    "La vitrine publique n’a pas encore reflété le changement (délai de propagation). Réessayez dans quelques minutes.",
  );
});

test("la detection de migration non appliquee reconnait les erreurs de colonnes et de table", () => {
  assert.equal(estErreurColonnesBrouillonAbsentes({ message: "Could not find the 'draft_content' column of 'agency_site_content' in the schema cache" }), true);
  assert.equal(estErreurColonnesBrouillonAbsentes({ message: "column draft_updated_at does not exist" }), true);
  assert.equal(estErreurColonnesBrouillonAbsentes({ message: "violates row-level security" }), false);
  assert.equal(estErreurTableVersionsAbsente({ message: "Could not find the table 'public.agency_site_content_versions' in the schema cache" }), true);
  assert.equal(estErreurTableVersionsAbsente({ message: "relation \"agency_site_content_versions\" does not exist" }), true);
  assert.equal(estErreurTableVersionsAbsente({ message: "autre erreur" }), false);
});
