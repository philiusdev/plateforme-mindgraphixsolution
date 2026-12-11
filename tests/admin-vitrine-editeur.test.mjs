import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const editeur = await readFile(
  new URL("../components/admin-vitrine.tsx", import.meta.url),
  "utf8",
);
const configurationAgence = await readFile(
  new URL("../components/admin-agency-config.tsx", import.meta.url),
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
const publication = await readFile(
  new URL("../lib/vitrine-publication.ts", import.meta.url),
  "utf8",
);
const routeConfig = await readFile(
  new URL("../app/api/admin/agency/config/route.ts", import.meta.url),
  "utf8",
);
const routeAgenceClient = await readFile(
  new URL("../app/api/v1/agency/route.ts", import.meta.url),
  "utf8",
);
const serviceAgence = await readFile(
  new URL("../lib/agency-service-couche.ts", import.meta.url),
  "utf8",
);
const contratAgence = await readFile(
  new URL("../lib/agency-shared-contract.ts", import.meta.url),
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
  const blocPublication = editeur.slice(editeur.indexOf('chargement={actionEnCours === "publication"}'));
  assert.match(
    blocPublication,
    /disabled=\{[\s\S]*?rapport\.compteurs\.erreurs > 0/,
  );
  assert.match(editeur, /La publication est bloquée par/);
});

test("un brouillon non publie est protege a la fermeture et au rechargement", () => {
  assert.match(editeur, /window\.addEventListener\("beforeunload", avantFermeture\)/);
  assert.match(editeur, /event\.returnValue = ""/);
  assert.match(
    editeur,
    /confirmer\(\{\s*titre: "Recharger le contenu \?",\s*description: "Les modifications locales non enregistrées seront perdues\./s,
  );
  assert.match(editeur, /libelleConfirmer: "Recharger"/);
  assert.match(editeur, /action: \(\) => charger\(true\)/);
  // L'abandon explicite passe par DELETE puis rechargement de la version publiee.
  assert.match(editeur, /method: "DELETE"/);
  assert.match(editeur, /Abandonner les changements/);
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

test("la validation de publication accepte un bloc seo optionnel", () => {
  assert.match(publication, /seo: z\.object\(\{/);
  assert.match(publication, /keywords: z\.array\(chaine\)\.max\(20\)/);
  assert.match(publication, /noindex: z\.boolean\(\)/);
  assert.match(publication, /\}\)\.passthrough\(\)\.optional\(\)/);
});

test("le lien public de la vitrine partage la valeur Site web de Mon agence", () => {
  assert.match(editeur, /const URL_CONFIG_AGENCE = "\/api\/admin\/agency\/config\?espaces_taille=1"/);
  assert.match(editeur, /configuration\.website/);
  assert.match(editeur, /urlHttpExterne\(siteWeb\)/);
  assert.match(editeur, /href=\{urlPublique\}/);
  assert.match(editeur, /modifiez-la dans Mon agence/);
  assert.doesNotMatch(editeur, /const URL_PUBLIQUE =/);
  assert.match(routeConfig, /requirePlatformPermission\(request, "agency\.view"\)/);
});

test("Site web traverse l'écriture agence et le contrat lu par les sites clients", () => {
  // L'écriture de `agency_settings` vit dans mgs-vps ; la console relaie.
  assert.match(routeConfig, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/agency\/config" \}\)/);
  assert.doesNotMatch(routeConfig, /website: videCommeNull|\.from\("agency_settings"\)/);
  // La lecture publique de l'agence garde son contrat : le site client reçoit
  // toujours `site_web` depuis la même source.
  // La couche de lecture locale est retiree : refus explicite NON_PORTEE,
  // la lecture publique passe par le relais proxySite ci-dessous.
  assert.doesNotMatch(serviceAgence, /\.from\("agency_settings"\)|COLONNES_AGENCE/);
  assert.match(serviceAgence, /NON_PORTEE/);
  assert.match(serviceAgence, /export async function lireAgence/);
  assert.match(contratAgence, /site_web: siteWeb/);
  assert.match(routeAgenceClient, /proxySite\(request, "\/api\/v1\/agency"\)/);
  // Preuve métier de la lecture : `mgs-vps/tests/agence-public.test.ts`. La
  // console ne fait plus que relayer la requête et l'ETag. Preuve métier de
  // l'écriture : `mgs-vps/tests/admin-agence-config.test.ts`.
});

test("l'enregistrement de l'identité ne promet pas une propagation immédiate aux sites", () => {
  assert.match(
    configurationAgence,
    /Identité enregistrée\. Les sites connectés afficheront la nouvelle valeur après l’actualisation de leur cache/,
  );
  assert.doesNotMatch(configurationAgence, /s’applique immédiatement à tous les sites/);
});

test("réessayer la lecture force la source et précise son indisponibilité", () => {
  // La console relaie `?actualiser=1` ; c'est mgs-vps qui ignore son cache et
  // décrit l'échec avec le statut HTTP de la source.
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(route, /chargerValeursInitiales|cacheValeursInitiales|MGS_AGENCY_SHOWCASE_URL/);
  assert.match(editeur, /actualiser \? `\$\{URL_VITRINE\}\?actualiser=1` : URL_VITRINE/);
  assert.match(editeur, /action: \(\) => charger\(true\)/);
  assert.match(editeur, /distincte du lien « Site web » de Mon agence/);
});
