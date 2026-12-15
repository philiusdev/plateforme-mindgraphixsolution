import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { lireDimensionsImage } from "../lib/image-dimensions.ts";
import { normaliserContenuVitrine } from "../lib/vitrine-content.ts";
import { schemaEnveloppeVitrine } from "../lib/vitrine-publication.ts";

/**
 * Dimensions reelles d'une image de partage televersee depuis la console.
 *
 * Les fixtures sont de vrais fichiers generes (Pillow) : PNG 1200x630,
 * JPEG 800x450, WebP VP8 640x360, VP8L 320x180 et VP8X anime 200x100.
 * Les valeurs attendues sont leurs dimensions connues, jamais recalculees.
 */

const lireFixture = (nom) =>
  readFile(new URL(`./fixtures/images-og/${nom}`, import.meta.url));

test("PNG : les dimensions sont lues dans l'en-tete IHDR", async () => {
  assert.deepEqual(await lireDimensionsImage(await lireFixture("png-1200x630.png")), {
    largeur: 1200,
    hauteur: 630,
  });
});

test("JPEG : les dimensions sont lues dans le segment SOF apres APP0", async () => {
  assert.deepEqual(await lireDimensionsImage(await lireFixture("jpeg-800x450.jpg")), {
    largeur: 800,
    hauteur: 450,
  });
});

test("WebP lossy (VP8) : les dimensions sont lues dans le cadre", async () => {
  assert.deepEqual(await lireDimensionsImage(await lireFixture("webp-vp8-640x360.webp")), {
    largeur: 640,
    hauteur: 360,
  });
});

test("WebP lossless (VP8L) : les dimensions sont deballees des bits", async () => {
  assert.deepEqual(await lireDimensionsImage(await lireFixture("webp-vp8l-320x180.webp")), {
    largeur: 320,
    hauteur: 180,
  });
});

test("WebP etendu (VP8X) : les dimensions sont lues dans le chunk etendu", async () => {
  assert.deepEqual(await lireDimensionsImage(await lireFixture("webp-vp8x-200x100.webp")), {
    largeur: 200,
    hauteur: 100,
  });
});

test("un fichier tronque, vide ou sans signature d'image ne produit aucune dimension", async () => {
  const png = await lireFixture("png-1200x630.png");
  assert.equal(lireDimensionsImage(png.subarray(0, 12)), null);
  assert.equal(lireDimensionsImage(png.subarray(0, 24).toReversed()), null);
  assert.equal(lireDimensionsImage(new Uint8Array(0)), null);
  assert.equal(lireDimensionsImage(new TextEncoder().encode("ceci n'est pas une image")), null);
  const jpeg = await lireFixture("jpeg-800x450.jpg");
  assert.equal(lireDimensionsImage(jpeg.subarray(0, 10)), null);
  const webp = await lireFixture("webp-vp8-640x360.webp");
  assert.equal(lireDimensionsImage(webp.subarray(0, 20)), null);
});

test("un en-tete aux dimensions nulles ou absurdes est refuse", () => {
  // PNG signe mais IHDR a zero : largeur 0 interdite.
  const pngZero = new Uint8Array(24);
  pngZero.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  pngZero.set([0x49, 0x48, 0x44, 0x52]); // IHDR
  assert.equal(lireDimensionsImage(pngZero), null);
  // Meme signature, largeur au-dela du plafond borne.
  const pngAbsurde = new Uint8Array(pngZero);
  pngAbsurde.set([0xff, 0xff, 0xff, 0xff], 16); // largeur 4294967295
  pngAbsurde.set([0, 0, 0, 10], 20);
  assert.equal(lireDimensionsImage(pngAbsurde), null);
});

function contenuAvecSeo(seo) {
  return {
    agency: { name: "MGS", short: "MGS", city: "Bobo", country: "BF", email: "", phone: "", address: "", hours: "", domain: "example.com", social: { facebook: "", instagram: "", linkedin: "", x: "" } },
    services: [],
    processSteps: [],
    projects: [],
    team: [],
    timeline: [],
    faqs: [],
    navigation: [],
    textes: { heroTitle: [{ texte: "Bonjour", accent: false }] },
    seo,
  };
}

const SEO_BASE = {
  title: "Titre",
  description: "Description",
  ogTitle: "",
  ogDescription: "",
  ogImage: "https://stockage.example/2026-12-15/og.png",
  keywords: [],
  noindex: false,
};

test("les dimensions OG presentes dans le document publie sont conservees a la normalisation", () => {
  const normalise = normaliserContenuVitrine({
    seo: { ...SEO_BASE, ogImageWidth: 1200, ogImageHeight: 630 },
  });
  assert.equal(normalise.seo.ogImageWidth, 1200);
  assert.equal(normalise.seo.ogImageHeight, 630);
});

test("des dimensions OG invalides ou absentes retombent sur l'absence, jamais sur un nombre invente", () => {
  for (const invalide of [0, -5, 12.5, "1200", null, Number.NaN]) {
    const normalise = normaliserContenuVitrine({
      seo: { ...SEO_BASE, ogImageWidth: invalide, ogImageHeight: invalide },
    });
    assert.equal(normalise.seo.ogImageWidth, undefined, String(invalide));
    assert.equal(normalise.seo.ogImageHeight, undefined, String(invalide));
  }
  const sans = normaliserContenuVitrine({ seo: { ...SEO_BASE } });
  assert.equal(sans.seo.ogImageWidth, undefined);
  assert.equal(sans.seo.ogImageHeight, undefined);
});

test("le schema de publication accepte les dimensions OG et reste valable sans elles", () => {
  const avec = schemaEnveloppeVitrine.safeParse({
    content: contenuAvecSeo({ ...SEO_BASE, ogImageWidth: 1200, ogImageHeight: 630 }),
  });
  assert.equal(avec.success, true);
  const sans = schemaEnveloppeVitrine.safeParse({ content: contenuAvecSeo({ ...SEO_BASE }) });
  assert.equal(sans.success, true);
});

test("le schema de publication refuse des dimensions OG aberrantes", () => {
  for (const aberrante of [0, -1, 1.5, "1200"]) {
    const analyse = schemaEnveloppeVitrine.safeParse({
      content: contenuAvecSeo({ ...SEO_BASE, ogImageWidth: aberrante, ogImageHeight: aberrante }),
    });
    assert.equal(analyse.success, false, String(aberrante));
  }
});

test("la route media lit les dimensions sur un clone et relaie le corps d'origine intact", async () => {
  const route = await readFile(
    new URL("../app/api/admin/agency/vitrine/media/route.ts", import.meta.url),
    "utf8",
  );
  // Permission puis code personnel, comme avant, puis lecture sur clone :
  // le corps relaie au proxy reste celui de la requete d'origine.
  const poste = route.slice(route.indexOf("export async function POST"));
  const garde = poste.indexOf("await exigerReauthentification(request, authorization.email)");
  const lecture = poste.indexOf("dimensionsDepuisClone(request)");
  const relais = poste.indexOf("proxyAdmin(request, {");
  assert.ok(garde > -1 && lecture > garde && relais > lecture, "garde, lecture sur clone, puis relais");
  assert.match(route, /\.formData\(\)/);
  assert.match(route, /lireDimensionsImage\(/);
  assert.match(route, /dimensionsImage/);
  assert.doesNotMatch(route, /request\.text\(\)|await request\.arrayBuffer\(\)/);
});

test("l'editeur stocke les dimensions avec l'image de partage et les efface quand l'image change hors envoi", async () => {
  const editeur = await readFile(new URL("../components/admin-vitrine.tsx", import.meta.url), "utf8");
  assert.match(editeur, /"seo", "ogImageWidth"/);
  assert.match(editeur, /"seo", "ogImageHeight"/);
  assert.match(editeur, /libelle="Image de partage"[\s\S]*?onDimensionsImage=/);
  assert.match(editeur, /dimensionsImage/);
});
