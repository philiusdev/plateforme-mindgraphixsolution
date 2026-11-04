import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panneau = readFileSync(
  new URL("../components/admin/registre-admins.tsx", import.meta.url),
  "utf8",
);
const api = readFileSync(
  new URL("../app/api/admin/route.ts", import.meta.url),
  "utf8",
);
const apiMembres = readFileSync(
  new URL("../app/api/admin/membres/route.ts", import.meta.url),
  "utf8",
);
const exportMembres = readFileSync(
  new URL("../app/api/admin/membres/export/route.ts", import.meta.url),
  "utf8",
);
const migrationMembres = readFileSync(
  new URL("../supabase/migrations/202611030002_recherche_membres_tenant_admin.sql", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin-dashboard.module.css", import.meta.url),
  "utf8",
);

test("le registre admin permet de rechercher un espace dans toute la liste paginee", () => {
  assert.match(panneau, /<BarreEspaces[\s\S]{0,180}suffixe="admins"/);
  assert.match(panneau, /Nom ou identifiant de l’espace/);
  assert.match(panneau, /if \(!espaceMemorise && espaceActif\) setEspaceMemorise\(espaceActif\);[\s\S]{0,80}onFiltres\(\{ \.\.\.patch, page: 1 \}\)/);
  assert.match(api, /const motif = `%\$\{echapperRecherche\(filtres\.q\)\}%`;\s*requete = requete\.or\(`name\.ilike\.\$\{motif\},slug\.ilike\.\$\{motif\}`\)/);
});

test("la recherche d’espace ne change pas le registre sélectionné sans action explicite", () => {
  assert.match(panneau, /const espaceActifId = espaceSelectionne \?\? espaceMemorise\?\.id \?\? espaces\[0\]\?\.id \?\? null/);
  assert.match(panneau, /espaceMemorise\?\.id === espaceActifId \? espaceMemorise : null/);
  assert.match(panneau, /function selectionnerEspace\(espace: Tenant\)/);
  assert.match(panneau, /{espace\.id === espaceActifId \? "Sélectionné" : "Gérer"}/);
});

test("la liste recherchable est l’unique sélecteur d’espace du registre admin", () => {
  assert.match(panneau, /<BarreEspaces/);
  assert.match(panneau, /onClick=\{\(\) => \{\s+selectionnerEspace\(espace\);/);
  assert.doesNotMatch(panneau, /<select[\s\S]{0,300}espaces\.map\(\(espace\) => \(\s*<option/);
});

test("la recherche des membres est globale, paginée côté serveur et sans changement d’espace implicite", () => {
  assert.match(panneau, /<h3 id=\{`titre-membres-\$\{espaceActif\.id\}`\}>Membres<\/h3>/);
  assert.match(panneau, /Rechercher dans tous les membres/);
  assert.match(panneau, /parametres\.set\("recherche", rechercheMembresServeur\)/);
  assert.match(apiMembres, /supabase\.rpc\("rechercher_membres_tenant_admin"/);
  assert.match(apiMembres, /if \(page !== pageDemandee\)[\s\S]*const resultatPageValide = await lirePage\(page\)/);
  assert.match(apiMembres, /headers: \{ "Cache-Control": "no-store" \}/);
  assert.match(migrationMembres, /strpos\([\s\S]*v_recherche[\s\S]*\) > 0/);
  assert.match(migrationMembres, /tenant_memberships_tenant_role_created_user_idx/);
  assert.match(panneau, /membre\.role === "owner"\) return "Propriétaire de l’espace"/);
  assert.match(migrationMembres, /revoke all on function public\.rechercher_membres_tenant_admin[\s\S]*from public, anon, authenticated/);
  assert.match(migrationMembres, /grant execute on function public\.rechercher_membres_tenant_admin[\s\S]*to service_role/);
  assert.match(panneau, /aria-live="polite"/);
  assert.match(panneau, /<div className=\{styles\.suiviMembre\}>/);
  assert.match(panneau, /Nommer une personne/);
  assert.match(panneau, /Aucun membre ne correspond à cette recherche/);
  assert.match(styles, /\.aideRechercheMembres\s*\{/);
  assert.match(styles, /\.champsNomination\s*\{/);
});

test("l’export complet respecte le filtre global et diffuse les membres par lots", () => {
  assert.match(panneau, /Exporter tout le CSV/);
  assert.match(panneau, /\/api\/admin\/membres\/export/);
  assert.match(exportMembres, /requirePlatformPermission\(request, "clients\.view"\)/);
  assert.match(exportMembres, /const TAILLE_EXPORT = 500/);
  assert.match(exportMembres, /new ReadableStream/);
  assert.match(exportMembres, /async pull\(controller\)/);
  assert.match(exportMembres, /pageCourante\.pagination\.page \+ 1/);
  assert.match(exportMembres, /"Cache-Control": "no-store"/);
  assert.match(exportMembres, /serialiserLigneCsv/);
  assert.match(exportMembres, /membre\.role === "owner"/);
});
