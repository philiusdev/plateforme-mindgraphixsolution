import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { libelleSupabase, tonSupabase } from "../components/admin/integrations.ts";

const fiche = readFileSync(
  new URL("../components/admin/fiche-site.tsx", import.meta.url),
  "utf8",
);
const integrations = readFileSync(
  new URL("../components/admin/integrations.ts", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin/fiche-site.module.css", import.meta.url),
  "utf8",
);

test("la fiche site lit les integrations seulement dans la section developpement", () => {
  assert.match(fiche, /section !== "development"/);
  assert.match(fiche, /donnees\?\.permissions\.development/);
  assert.match(fiche, /\/api\/admin\/sites\/integrations\?site_id=/);
  assert.match(fiche, /setTentativeIntegrations\(\(valeur\) => valeur \+ 1\)/);
});

test("la fiche site resume GitHub, Vercel et Supabase pour le site ouvert", () => {
  assert.match(fiche, /<h4>GitHub<\/h4>/);
  assert.match(fiche, /<h4>Vercel<\/h4>/);
  assert.match(fiche, /<h4>Supabase<\/h4>/);
  assert.match(fiche, /depotGitHub\.branches\.length/);
  assert.match(fiche, /depotGitHub\.pull_requests\.length/);
  assert.match(fiche, /derniersDeploiements\.map/);
  assert.match(fiche, /supabase\.counts\?\.tickets/);
  assert.match(fiche, /supabase\.counts\?\.credentials/);
  assert.match(fiche, /supabase\.project\?\.ref/);
  assert.doesNotMatch(fiche, /href=["']https:\/\/(?:github\.com|vercel\.com|supabase\.com)/i);
});

test("les types et traducteurs d'integration sont partages avec l'onglet developpement", () => {
  assert.match(integrations, /export type Integrations/);
  assert.match(integrations, /export function statutLisible/);
  assert.match(integrations, /export function tonSupabase/);
  assert.match(integrations, /export function libelleSupabase/);
  assert.match(styles, /\.integrations\s*\{/);
  assert.match(styles, /grid-template-columns: repeat\(auto-fit, minmax\(220px, 1fr\)\)/);
});

test("une integration Supabase absente est distincte d'une integration partielle", () => {
  const nonConfigure = {
    configured: false,
    shared: false,
    project: null,
    latency_ms: null,
    error: "Le projet Supabase partagé n’est pas configuré côté serveur.",
    counts: null,
  };
  const partielle = { ...nonConfigure, configured: true };

  assert.equal(libelleSupabase(nonConfigure, null), "Non configuré");
  assert.equal(tonSupabase(nonConfigure, null), "neutre");
  assert.equal(libelleSupabase(partielle, null), "Partiel");
  assert.equal(tonSupabase(partielle, null), "orange");
});

test("la fiche site explique une adresse sans domaine et conserve le spinner d’actualisation", () => {
  assert.match(fiche, /L’adresse publique ne permet pas d’identifier un domaine/);
  assert.match(fiche, /Spinner taille=\{14\} libelle="Lecture des intégrations"/);
  assert.match(fiche, /supabase\?\.error && supabase\.configured/);
});

test("les échecs de lecture de la fiche et des intégrations utilisent l’état erreur", () => {
  assert.match(fiche, /<p className="notice error" role="alert">\{erreur\}<\/p>/);
  assert.match(fiche, /<div className="notice error" role="alert">[\s\S]*?\{erreurIntegrations\}/);
  assert.match(fiche, /Réessayer les intégrations/);
});

test("la fiche site distingue un espace suspendu d’un site actif ou archivé", () => {
  // Un seul badge de verdict (disponibilite, partage avec la liste) ; l'etat
  // de l'espace reste affiche a part, libelle comme tel, dans le detail.
  assert.match(fiche, /\{site \? etatSiteBadge\(site\) : null\}/);
  assert.doesNotMatch(fiche, /tonStatutVisuel/);
  assert.match(fiche, /libelleStatutEspace\(detail\.tenant\.status\) === "Suspendu"/);
  assert.match(fiche, /libelleStatutEspace\(detail\.tenant\?\.status\)/);
  assert.match(fiche, /<dt>État de l’espace<\/dt>/);
});

test("le CMS éditorial reste distinct de l’éditeur de code lié au flux de pull request", () => {
  assert.ok(/id: "cms", label: "CMS"/.test(fiche), "La fiche contient la section CMS.");
  assert.ok(/<AdminSiteCms/.test(fiche), "Le panneau CMS est distinct.");
  assert.ok(/editeurOuvert && site && \([\s\S]*?<EditeurCode/.test(fiche), "L’éditeur de code conserve son ouverture séparée.");
  assert.ok(/canEdit=\{permissions\?\.development_edit === true\}/.test(fiche), "La permission de modifier le code reste inchangée.");
  assert.ok(/canMerge=\{permissions\?\.production_deploy === true\}/.test(fiche), "La permission de fusionner le code reste inchangée.");
});
