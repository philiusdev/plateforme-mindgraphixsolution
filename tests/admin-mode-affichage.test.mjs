import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const cheminControle = new URL("../components/ui/mode-affichage.tsx", import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("le sélecteur expose deux choix accessibles et contrôlés", () => {
  assert.ok(existsSync(cheminControle), "le sélecteur partagé doit exister");
  const controle = readFileSync(cheminControle, "utf8");
  assert.match(controle, /role="group"/);
  assert.match(controle, /aria-label="Mode d’affichage"/);
  assert.match(controle, /Liste/);
  assert.match(controle, /Grille/);
  assert.match(controle, /aria-pressed=\{value === "liste"\}/);
  assert.match(controle, /aria-pressed=\{value === "grille"\}/);
  assert.match(controle, /onChange\("liste"\)/);
  assert.match(controle, /onChange\("grille"\)/);
});

test("TableauDonnees accepte un mode facultatif sans abandonner ses variantes historiques", () => {
  const tableau = lire("../components/ui/tableau.tsx");
  assert.ok(/modeAffichage\?: ModeAffichage/.test(tableau), "modeAffichage doit rester facultatif");
  assert.ok(/modeAffichage === "liste"/.test(tableau), "le mode Liste doit sélectionner le tableau");
  assert.ok(/modeAffichage === "grille"/.test(tableau), "le mode Grille doit sélectionner les cartes");
  assert.ok(/carteMobile/.test(tableau), "le fallback responsive doit rester disponible");
  assert.ok(/cartesToujours/.test(tableau), "le comportement historique doit rester disponible");
});

test("Sites, Clients et Propositions conservent leurs rendus propres dans les deux modes", () => {
  const sites = lire("../components/admin/tableau-sites.tsx");
  assert.match(sites, /SelecteurModeAffichage/);
  assert.match(sites, /styles\.grilleCartes : styles\.listeCompacte/);
  assert.match(sites, /useState<ModeAffichage>\("grille"\)/);

  const clients = lire("../components/admin/panneau-clients.tsx");
  assert.match(clients, /SelecteurModeAffichage/);
  assert.match(clients, /styles\.grilleClients/);
  assert.match(clients, /useState<ModeAffichage>\("liste"\)/);

  const propositions = lire("../components/admin/panneau-propositions.tsx");
  assert.match(propositions, /SelecteurModeAffichage/);
  assert.match(propositions, /data-mode=\{modeAffichage\}/);
  assert.match(propositions, /useState<ModeAffichage>\("grille"\)/);
});
