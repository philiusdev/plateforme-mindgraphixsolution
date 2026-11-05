import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panneau = readFileSync(
  new URL("../components/admin-billing.tsx", import.meta.url),
  "utf8",
);
const routeAgence = readFileSync(
  new URL("../app/api/admin/agency/config/route.ts", import.meta.url),
  "utf8",
);

test("les formulaires d’abonnement et de facture partagent la recherche paginée", () => {
  assert.equal((panneau.match(/<SelecteurEspace/g) ?? []).length, 2);
  assert.match(panneau, /parametres\.set\("espaces_page", String\(page\)\)/);
  assert.match(panneau, /parametres\.set\("espaces_taille", String\(taille\)\)/);
  assert.match(panneau, /parametres\.set\("espaces_q", recherche\)/);
  assert.match(panneau, /<Pagination[\s\S]{0,180}libelle="espaces"/);
  assert.match(panneau, /nom ou identifiant/);
});

test("les espaces sans abonnement ne sont pas répétés en liste sous les abonnements", () => {
  assert.doesNotMatch(panneau, /Espaces sans abonnement/);
  assert.doesNotMatch(panneau, /sansAbonnement\.map/);
  assert.match(panneau, /Recherche sur tous les espaces par nom ou identifiant/);
});

test("les espaces des sélecteurs ne s’affichent qu’après une recherche", () => {
  assert.match(panneau, /if \(!recherche\) \{\s+sequence\.current \+= 1;\s+return;/);
  assert.match(panneau, /\{filtrage && chargement \?/);
  assert.match(panneau, /\{filtrage && !chargement && espaces\.pages > 1 \?/);
  assert.match(panneau, /Saisissez un nom ou un identifiant pour rechercher et sélectionner un espace/);
});

test("les abonnements sont masqués tant qu’aucun espace n’est recherché", () => {
  const debut = panneau.indexOf("<h2>\n              {rechercheEspace && nomEspaceAbonnement");
  const fin = panneau.indexOf("</article>", debut);
  assert.ok(debut >= 0 && fin > debut);
  const bloc = panneau.slice(debut, fin);

  assert.match(bloc, /Abonnements · \$\{nomEspaceAbonnement\}/);
  assert.match(bloc, /\{!rechercheEspace \?/);
  assert.match(bloc, /Recherchez un espace pour afficher son abonnement/);
  assert.match(bloc, /abonnements\.length === 0/);
  assert.match(bloc, /pour la recherche « \$\{rechercheEspace\} »/);
});

test("la recherche du sélecteur est filtrée et bornée en base par page", () => {
  const debut = routeAgence.indexOf("async function lireEspaces(");
  const fin = routeAgence.indexOf("\n}", debut) + 2;
  assert.ok(debut >= 0 && fin > debut);
  const lecture = routeAgence.slice(debut, fin);

  assert.match(lecture, /\.or\(`name\.ilike\.\$\{motif\},slug\.ilike\.\$\{motif\}`\)/);
  assert.match(lecture, /\.range\(debut, debut \+ filtres\.taille - 1\)/);
  assert.match(routeAgence, /max\(TAILLE_ESPACES_MAX/);
});
