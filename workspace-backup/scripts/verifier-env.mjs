#!/usr/bin/env node
/**
 * verifier-env.mjs — Vérifie la présence des variables d'environnement requises
 * pour chaque dépôt. Ne lit JAMAIS les valeurs, n'affiche que présentes/absentes.
 *
 * Usage :
 *   node scripts/verifier-env.mjs
 *   node scripts/verifier-env.mjs --app plateforme
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = resolve(ICI, "..");

const PROFILS = {
  plateforme: {
    chemin: "plateforme-mindgraphixsolution/.env.local",
    requis: [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "CRON_SECRET",
    ],
    optionnels: ["MGS_AGENCY_SHOWCASE_URL", "MGS_BILLING_PROVIDER"],
  },
  connecteur: {
    chemin: "mgs-agency-connector/.env.local",
    requis: ["MGS_PLATFORM_URL", "MGS_SITE_KEY", "MGS_SITE_SECRET"],
    optionnels: ["MGS_CACHE_REVALIDATE_S"],
  },
  site: {
    chemin: "template-boutique-mgs/.env.local",
    requis: ["VITE_MGS_PLATFORM_URL", "VITE_MGS_SITE_KEY", "VITE_MGS_SITE_SECRET"],
    optionnels: [],
  },
};

function chargerEnv(chemin) {
  if (!existsSync(chemin)) return null;
  const vars = new Set();
  for (const ligne of readFileSync(chemin, "utf8").split(/\n/)) {
    const m = ligne.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m) vars.add(m[1]);
  }
  return vars;
}

const args = process.argv.slice(2);
const filtre = args.includes("--app") ? args[args.indexOf("--app") + 1] : null;

let erreurs = 0;
for (const [nom, profil] of Object.entries(PROFILS)) {
  if (filtre && filtre !== nom) continue;
  const chemin = resolve(RACINE, profil.chemin);
  const vars = chargerEnv(chemin);
  console.log(`\n[${nom}] ${profil.chemin}`);
  if (!vars) {
    console.log("  ⚠  fichier .env.local absent");
    erreurs += 1;
    continue;
  }
  for (const v of profil.requis) {
    if (vars.has(v)) console.log(`  ✅  ${v}`);
    else { console.log(`  ❌  ${v} manquant`); erreurs += 1; }
  }
  for (const v of profil.optionnels) {
    console.log(vars.has(v) ? `  ✅  ${v} (optionnel)` : `  ·   ${v} (optionnel, absent)`);
  }
}

console.log("");
if (erreurs === 0) {
  console.log("Toutes les variables requises sont présentes.");
  process.exit(0);
} else {
  console.log(`${erreurs} problème(s) détecté(s).`);
  process.exit(1);
}
