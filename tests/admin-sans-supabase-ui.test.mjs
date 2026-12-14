import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const panneau = lire("../components/admin/panneau-developpement.tsx");
const guide = lire("../components/admin/guide-centre-controle.tsx");
const base = lire("../components/admin/base-de-donnees-production.tsx");
const relaisSauvegardes = lire("../app/api/admin/sauvegardes/route.ts");
const relaisSysteme = lire("../app/api/admin/systeme/route.ts");

test("panneau developpement : plus aucun libelle visible ne nomme l'ancien fournisseur", () => {
  // Assertions ciblees sur les textes rendus (attributs entre quotes, contenu
  // JSX entre balises) : les identifiants internes et le champ du contrat
  // d'integration restent hors de cette liste, ils sont invisibles.
  const textesVisibles = [
    /"[^"\n]*Supabase[^"\n]*"/,
    />\s*Supabase\s*</,
    /données Supabase/,
    /volumes Supabase/,
    /compteurs Supabase/,
    /Projet partagé/,
    /projet Supabase/,
    /Projets Supabase/,
  ];
  for (const patron of textesVisibles) {
    assert.doesNotMatch(panneau, patron, String(patron));
  }
});

test("panneau developpement : les libelles visibles disent MGS, le champ interne du contrat est conserve", () => {
  assert.match(panneau, /déploiements Vercel et données de la plateforme/);
  assert.match(panneau, /libelle="Données MGS \(page\)"/);
  assert.match(panneau, /\["mgs", "Données MGS"\]/);
  assert.match(panneau, /vue === "mgs"/);
  assert.match(panneau, /<th scope="col">Données MGS<\/th>/);
  assert.match(panneau, /titre="Données MGS"/);
  assert.match(panneau, /id="donnees-mgs"/);
  assert.match(panneau, /<th scope="col">Base MGS partagée<\/th>/);
  assert.match(panneau, /Certains compteurs MGS sont indisponibles/);
  assert.match(panneau, /id="detail-mgs">Données MGS<\/h3>/);
  assert.match(panneau, /Base MGS partagée dans le Centre/);
  assert.match(panneau, /La base MGS partagée n’est pas configurée/);
  // Champ interne du contrat partage avec mgs-vps : invisible, jamais renomme.
  assert.match(panneau, /integration\?\.supabase\?\.counts/);
  assert.match(panneau, /integration\.supabase\.counts\?\.tickets/);
});

test("guide du centre de controle : le resume developpement ne nomme plus l'ancien fournisseur", () => {
  // Aucun champ interne dans ce fichier : l'absence du nom y est totale.
  assert.doesNotMatch(guide, /Supabase/);
  assert.match(guide, /GitHub, Vercel et les données MGS/);
  assert.match(guide, /affiche les sauvegardes quotidiennes du VPS et les migrations appliquées, en lecture seule/);
});

test("section base de donnees : cartes sauvegardes et migrations branchées en lecture, aucun declenchement", () => {
  assert.doesNotMatch(base, /Supabase/);
  assert.match(base, /"\/api\/admin\/sauvegardes"/);
  assert.match(base, /"\/api\/admin\/systeme"/);
  assert.match(base, /<h4>Sauvegardes<\/h4>/);
  assert.match(base, /Sauvegardes automatiques quotidiennes sur le VPS/);
  assert.match(base, /aucune sauvegarde ne se déclenche depuis la console/);
  assert.match(base, /<h4>Migrations<\/h4>/);
  assert.match(base, /appliquées automatiquement à chaque déploiement/);
  // Aucun bouton d'action invente, aucun appel aux anciens workflows.
  assert.doesNotMatch(base, /appliquer_migrations|sauvegarde_complete|development\/base-de-donnees|fetchAvecReauthentification/);
  assert.doesNotMatch(base, /method:\s*"POST"|confirmer/);
  assert.match(panneau, /<BaseDeDonneesProduction[\s\S]{0,160}canViewSauvegardes=\{canViewSauvegardes\}/);
});

test("carte sauvegardes : derniere sauvegarde, liste recente, SHA-256 et avertissements du serveur", () => {
  assert.match(base, /derniere\.nom/);
  assert.match(base, /Horodatage valeur=\{derniere\.date\}/);
  assert.match(base, /displayDate\(derniere\.date\)/);
  assert.match(base, /formaterTaille\(derniere\.taille_bytes\)/);
  assert.match(base, /sha256_present \? "présent" : "absent"/);
  assert.match(base, /sha256_present \? "présent" : "absent"/);
  assert.match(base, /sauvegardesTriees\.slice\(0, 5\)/);
  assert.match(base, /sauvegardes\.avertissements\.length > 0/);
  assert.match(base, /Avertissements du serveur/);
  assert.match(base, /formaterTaille\(sauvegarde\.taille_bytes\)/);
});

test("carte migrations : degradation honnete quand le champ systeme manque ou vaut null", () => {
  // Ancien backend sans le champ : « Non renseigné », jamais un zero invente.
  assert.match(base, /"migrations" in systeme \? systeme\.migrations \?\? null : null/);
  assert.match(base, /migrations\.nombre === null/);
  assert.match(base, /Migrations : Non renseigné/);
  assert.match(base, /migrations\.derniere_creation/);
  assert.match(base, /migration\{migrations\.nombre === 1 \? "" : "s"\} appliquée/);
});

test("cartes base de donnees : erreurs affichees telles quelles, independantes par carte", () => {
  assert.match(base, /erreurSauvegardes \? \(/);
  assert.match(base, /erreurSysteme \? \(/);
  assert.match(base, /Promise\.allSettled/);
  assert.match(base, /Les sauvegardes sont indisponibles\./);
});

test("relais sauvegardes : platform_admins.manage vers /v1/admin/sauvegardes, en lecture seule", () => {
  assert.match(relaisSauvegardes, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(relaisSauvegardes, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/sauvegardes" \}\)/);
  assert.doesNotMatch(relaisSauvegardes, /export async function (POST|PUT|PATCH|DELETE)/);
});

test("relais systeme : security.view vers /v1/admin/systeme, en lecture seule", () => {
  assert.match(relaisSysteme, /requirePlatformPermission\(request, "security\.view"\)/);
  assert.match(relaisSysteme, /proxyAdmin\(request, \{[\s\S]{0,80}chemin: "\/v1\/admin\/systeme"/);
  assert.doesNotMatch(relaisSysteme, /export async function (POST|PUT|PATCH|DELETE)/);
});
