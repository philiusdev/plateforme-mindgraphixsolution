import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/resume-executif/route.ts", import.meta.url),
  "utf8",
);
const panneau = readFileSync(
  new URL("../components/admin/panneau-resume-executif.tsx", import.meta.url),
  "utf8",
);
const ficheSite = readFileSync(
  new URL("../components/admin/fiche-site.tsx", import.meta.url),
  "utf8",
);
const consoleAdmin = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);

test("relais : la garde dashboard.view precede la lecture du tenant et le relais", () => {
  const garde = route.indexOf('requirePlatformPermission(request, "dashboard.view")');
  const lectureTenant = route.indexOf('searchParams.get("tenant")');
  const relais = route.indexOf("proxyAdmin(request,");
  assert.notEqual(garde, -1);
  assert.ok(garde < lectureTenant, "le tenant n'est lu qu'apres la garde");
  assert.ok(lectureTenant < relais, "le relais vient apres la lecture bornee");
  assert.match(route, /if \("response" in authorization\) return authorization\.response;/);
});

test("relais : seul tenant est propage, trimme, borne a 100 caracteres et encode", () => {
  assert.match(route, /searchParams\.get\("tenant"\)\?\.trim\(\)/);
  assert.match(route, /tenant\.length <= 100/);
  assert.match(
    route,
    /search: tenant && tenant\.length <= 100 \? `\?tenant=\$\{encodeURIComponent\(tenant\)\}` : ""/,
  );
  assert.match(route, /chemin: "\/v1\/admin\/resume-executif"/);
  // Aucun autre parametre n'est lu, et la query entrante n'est jamais passee telle quelle.
  assert.equal((route.match(/searchParams\.get\(/g) ?? []).length, 1);
  assert.doesNotMatch(route, /search:\s*new URL\(request\.url\)\.search/);
  assert.doesNotMatch(route, /new URL\(request\.url\)\.search\s*[,}]/);
  assert.doesNotMatch(route, /\?tenant=[^`]*\$\{(?!encodeURIComponent)/);
});

test("relais : les statuts de mgs sont relayes par proxyAdmin, jamais fabriques ici", () => {
  assert.match(route, /return proxyAdmin\(request, \{/);
  assert.doesNotMatch(route, /status:\s*(400|403|503)/);
  assert.doesNotMatch(route, /catch\s*\{/);
});

test("panneau : prop presente, URL bornee au tenant, titre et note scopes", () => {
  assert.match(panneau, /\{ tenantSlug \}: \{ tenantSlug\?: string \| null \}/);
  assert.match(panneau, /const slugDemande = tenantSlug\?\.trim\(\) \?\? "";/);
  assert.match(
    panneau,
    /`\/api\/admin\/resume-executif\?tenant=\$\{encodeURIComponent\(slugDemande\)\}`/,
  );
  assert.match(panneau, /`Clients en ligne — \$\{slugDemande\}`/);
  assert.match(panneau, /Présence de cet espace uniquement/);
  // Le titre et la note scopes ne s'affichent que si le perimetre est applique.
  assert.match(panneau, /slugDemande && !perimetreNonApplique \? `Clients en ligne — \$\{slugDemande\}`/);
  // Les libelles sites restent ceux du perimetre retourne par le serveur.
  assert.match(panneau, /libelle="Sites joignables"/);
  assert.match(panneau, /sites_joignables \?\? 0\}\/\$\{donnees\?\.sites_total/);
});

test("panneau : prop absente, URL et titre inchanges, seul appelant fiche mis a jour", () => {
  assert.match(panneau, /: "\/api\/admin\/resume-executif";/);
  assert.match(panneau, /"Clients en ligne — maintenant"/);
  assert.match(consoleAdmin, /<PanneauResumeExecutif \/>/);
  assert.match(ficheSite, /<PanneauResumeExecutif tenantSlug=\{detail\.tenant\?\.slug\} \/>/);
  assert.doesNotMatch(panneau, /_boutique|boutique\?:/);
  assert.doesNotMatch(ficheSite, /PanneauResumeExecutif boutique=/);
});

test("panneau : reponse sans tenant_slug concordant, avis perimetre non applique avant les chiffres", () => {
  assert.match(panneau, /tenant_slug\?: string \| null;/);
  assert.match(
    panneau,
    /const perimetreNonApplique = Boolean\(slugDemande\) && donnees\?\.tenant_slug !== slugDemande;/,
  );
  assert.match(
    panneau,
    /Le serveur n’a pas appliqué le périmètre de cet espace : les chiffres ci-dessous concernent toute la plateforme\./,
  );
  assert.match(panneau, /className="notice warning" role="alert"/);
  const avis = panneau.indexOf("notice warning");
  const grille = panneau.indexOf("<GrilleKpi>");
  assert.ok(avis !== -1 && avis < grille, "l'avis precede la grille de chiffres");
});

test("panneau : erreur serveur affichee telle quelle, un seul fetch, jamais de repli plateforme", () => {
  assert.match(panneau, /if \(!reponse\.ok\) \{[\s\S]{0,260}throw new Error\(/);
  assert.match(panneau, /description=\{erreur\}/);
  assert.match(panneau, /\}, \[tentative, slugDemande\]\);/);
  // Une seule lecture, dont l'adresse depend de la prop : en echec, l'ecran
  // d'erreur est rendu avant toute grille, sans second appel non scope.
  assert.equal((panneau.match(/fetch\(adresse/g) ?? []).length, 1);
  const erreur = panneau.indexOf("if (erreur)");
  const grille = panneau.indexOf("<GrilleKpi>");
  assert.ok(erreur !== -1 && erreur < grille, "l'etat d'erreur precede les chiffres");
});
