/**
 * Verifie, sans afficher aucune valeur, si les prestataires de paiement
 * sont prets pour la production.
 *
 * Usage :
 *   node --experimental-strip-types scripts/verifier-prestataires-paiement.mjs
 *
 * Pour chaque fournisseur (Wave, Orange Money), le script imprime :
 *   - COMPLET  : toutes les variables requises sont presentes et bien
 *                formees (la logique d'encaissement refuse toute notification
 *                non signee, ce qui rend la dette des factures verifiee) ;
 *   - INCOMPLET : la liste des variables manquantes (jamais leurs valeurs).
 *
 * Aucune valeur de secret n'est affichee ; ce script n'appelle aucun
 * fournisseur et ne modifie rien.
 */
import process from "node:process";

import { variablesManquantesWave } from "../lib/billing/wave.ts";
import { variablesManquantesOrangeMoney } from "../lib/billing/orange-money.ts";

const sections = [
  {
    nom: "Wave Business (Checkout API)",
    fournisseur: "wave",
    manquantes: variablesManquantesWave(),
  },
  {
    nom: "Orange Money (Web Payment)",
    fournisseur: "orange_money",
    manquantes: variablesManquantesOrangeMoney(),
  },
];

const choixActif =
  (process.env.MGS_BILLING_PROVIDER ?? "aucun").trim().toLowerCase() || "aucun";

console.log("Prestataire actif dans l'environnement : " + choixActif);
console.log("Celui-ci est celui que le code servira pour les paiements en ligne.");
console.log("");

for (const section of sections) {
  console.log("=== " + section.nom + " ===");
  if (section.manquantes.length === 0) {
    console.log("COMPLET : pret pour les paiements en ligne.");
  } else {
    console.log(
      "INCOMPLET : il manque " + section.manquantes.length + " variable(s) :",
    );
    for (const variable of section.manquantes) {
      console.log("  - " + variable);
    }
  }
  console.log("");
}

console.log(
  "Nota : aucun paiement n'est declare reussi sans notification signee. Les factures de la",
);
console.log(
  "plateforme restent reglees manuellement tant que MGS_BILLING_PROVIDER=aucun.",
);
process.exit(0);
