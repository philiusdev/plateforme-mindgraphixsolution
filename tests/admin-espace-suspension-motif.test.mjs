import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const liste = readFileSync(new URL("../components/admin/liste-espaces.tsx", import.meta.url), "utf8");
const tableauSites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");

test("suspendre un espace exige un motif ferme, comme archiver un site", () => {
  const blocSuspendre = liste.slice(liste.indexOf("function suspendre("), liste.indexOf("function reactiver("));
  assert.match(blocSuspendre, /selectMotif:/);
  assert.match(blocSuspendre, /MOTIFS_SUSPENSION/);
  assert.match(blocSuspendre, /LIBELLE_MOTIF_SUSPENSION/);
  // Le motif et le commentaire choisis rejoignent l'appel de changement de statut.
  assert.match(blocSuspendre, /onStatut\(espace, "suspended", motif, commentaire\)/);
});

test("le motif traverse le panneau des sites jusqu'au tableau de bord", () => {
  assert.match(
    tableauSites,
    /onStatutEspace: \(espace: Tenant, statut: string, motif\?: string, commentaire\?: string\) => void/,
  );
  assert.match(dashboard, /onStatutEspace=\{async \(espace, statut, motif, commentaire\) =>/);
  assert.match(dashboard, /\{ kind: "tenant", id: espace\.id, status: statut, \.\.\.\(motif \? \{ raison: motif \} : \{\}\), \.\.\.\(commentaire \? \{ commentaire \} : \{\}\) \}/);
});

test("un echec partiel de suspension rafraichit la liste : l'etat affiche suit le serveur", () => {
  // Le backend peut avoir change le statut malgre le 503 partiel : sans
  // relecture, la console continue d'afficher « Actif » et le bouton Suspendre.
  assert.match(
    dashboard,
    /onStatutEspace=\{async \(espace, statut, motif, commentaire\) => \{[\s\S]*?const ok = await ecrireSimple\(/,
  );
  assert.match(dashboard, /if \(!ok\) void lire\(sectionsDe\(\{ kind: "tenant" \}\)\);/);
});

test("un espace suspendu ne propose que Securiser les liens et Reactiver", () => {
  const blocAction = liste.slice(
    liste.indexOf('cle: "action"'),
    liste.indexOf("return (", liste.indexOf('cle: "action"')),
  );
  // Actif : seul Suspendre. Suspendu : jamais Suspendre, seulement les deux
  // gestes qui respectent l'etat persiste.
  assert.match(
    blocAction,
    /espaceEstActif\(espace\.status\) \? \([\s\S]*?confirmer\(suspendre\(espace, onStatut\)\)[\s\S]*?\) : \(\s*<>[\s\S]*?confirmer\(securiserLiensPublics\(espace, onStatut\)\)[\s\S]*?confirmer\(reactiver\(espace, onStatut\)\)/,
  );
});

test("confirmer une suspension reste impossible sans motif choisi", () => {
  const confirmation = readFileSync(new URL("../components/ui/confirmation.tsx", import.meta.url), "utf8");
  assert.match(confirmation, /selectMotif !== undefined && motif === ""/);
});
