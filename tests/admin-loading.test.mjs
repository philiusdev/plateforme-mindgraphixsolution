import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les vues de tableau ont un squelette aux bonnes dimensions", async () => {
  const squelette = await lire("../components/ui/squelette.tsx");
  const dashboard = await lire("../components/admin-dashboard.tsx");
  const sites = await lire("../components/admin/tableau-sites.tsx");
  const accueil = await lire("../components/admin/accueil.tsx");
  const chargementRoute = await lire("../app/loading.tsx");
  const chargementConsole = await lire("../components/ui/chargement-console.tsx");
  const spinner = await lire("../components/ui/spinner.tsx");
  const styles = await lire("../app/globals.css");

  assert.match(squelette, /aria-busy="true"/);
  assert.match(squelette, /className="ui-squelette-grille" aria-hidden="true"/);
  assert.match(squelette, /className="ui-squelette-cellule"/);
  assert.match(squelette, /role="status" aria-live="polite"/);
  assert.match(squelette, /gridTemplateColumns: `repeat\(\$\{colonnesVisibles\}/);
  // Le squelette vit dans les panneaux (sites, accueil) ; la console importe
  // l'etat vide pour l'onglet dont la premiere lecture a echoue.
  assert.match(dashboard, /import \{ ChargementConsole, Confirmation, EtatVide, useToast \} from "@\/components\/ui"/);
  assert.match(sites, /<Squelette lignes=\{6\} colonnes=\{6\} \/>/);
  assert.match(accueil, /<Squelette lignes=\{4\} colonnes=\{3\} \/>/);
  assert.match(dashboard, /<ChargementConsole/);
  assert.match(chargementRoute, /<ChargementConsole/);
  assert.match(chargementRoute, /variante="plein"/);
  assert.match(chargementRoute, /Préparation de votre espace/);
  assert.doesNotMatch(chargementConsole, /SecurityMatrix|ui-chargement-marque|ui-chargement-barre/);
  assert.match(chargementConsole, /className="ui-spinner ui-spinner--console" aria-hidden="true"/);
  assert.match(spinner, /className="ui-spinner"/);
  assert.match(spinner, /role="status"/);
  assert.match(styles, /\.ui-squelette\s*\{/);
  assert.match(styles, /\.ui-squelette-cellule\s*\{/);
  assert.match(styles, /\.ui-spinner\s*\{[^}]*animation:\s*ui-spinner-rotation/s);
  assert.match(styles, /@keyframes ui-spinner-rotation/);
  const cockpit = await lire("../app/cockpit-design.css");
  assert.match(cockpit, /\.ui-chargement\.ui-chargement--ligne\s*\{[^}]*background:\s*var\(--surface\)/s);
  assert.match(cockpit, /\.ui-chargement--mini \.ui-chargement-titre,[\s\S]*?color:\s*var\(--muted\)/);
});

test("le chargement après connexion garde un état lisible", async () => {
  const formulaire = await lire("../components/admin-login-form.tsx");
  const chargementRoute = await lire("../app/loading.tsx");
  const styles = await lire("../app/globals.css");

  assert.match(formulaire, /if \(ouvertureCentre\)[\s\S]*?<ChargementConsole[\s\S]*?Code vérifié/);
  assert.match(formulaire, /setOuvertureCentre\(true\);\s*router\.replace\("\/"\)/);
  assert.match(formulaire, /setOuvertureCentre\(true\);[\s\S]*?router\.refresh\(\)/);
  assert.match(chargementRoute, /<ChargementConsole/);
  assert.match(chargementRoute, /chargement-route/);
  assert.match(styles, /\.auth-transition\s*\{[\s\S]*?position:\s*fixed/);
});

test("les chargements des intégrations partagent le même indicateur", async () => {
  const comptes = await lire("../components/admin/comptes-fournisseurs.tsx");
  const inventaire = await lire("../components/admin/inventaire-fournisseurs.tsx");
  const developpement = await lire("../components/admin/panneau-developpement.tsx");

  assert.match(comptes, /ChargementConsole variante="ligne" titre="Chargement des connexions personnelles"/);
  assert.match(comptes, /ChargementConsole variante="ligne" titre="Chargement des paramètres de publication"/);
  assert.match(comptes, /titre=\{`Lecture du compte \$\{NOM_FOURNISSEUR\[compte\.provider\]\}`\}/);
  assert.match(inventaire, /ChargementConsole variante="ligne" titre="Chargement des logs du build"/);
  assert.match(developpement, /ChargementConsole\s+variante="ligne"[\s\S]*?titre="Chargement des dépôts et déploiements"/);
  assert.match(developpement, /ChargementConsole variante="ligne" titre="Chargement des journaux du build"/);
});

test("les nouvelles animations de chargement respectent les préférences de mouvement réduit", async () => {
  const cockpit = await lire("../app/cockpit-design.css");
  const styles = await lire("../app/globals.css");
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.ui-squelette-cellule,\s*\.ui-spinner,\s*\.ui-bouton-chargement,\s*\.ui-chargement\s*\{\s*animation:\s*none;/,
  );
  assert.match(cockpit, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.ui-squelette-cellule,\s*\.ui-spinner\s*\{\s*animation:\s*none !important;/);
});
