import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const operations = lire("../components/admin/operations-site.tsx");
const baseDeDonnees = lire("../components/admin/base-de-donnees-production.tsx");
const fiche = lire("../components/admin/fiche-site.tsx");
const panneau = lire("../components/admin/panneau-developpement.tsx");

test("les variables d'environnement ne sont jamais affichées en clair dans l'UI", () => {
  // Pas de retour de valeur depuis l'API vers la vue.
  assert.doesNotMatch(operations, /variable\.value\b/);
  // La saisie des valeurs est toujours un champ mot de passe masqué.
  assert.match(operations, /type="password"/);
  // Jamais de dangerouslySetInnerHTML dans les nouveaux écrans.
  assert.doesNotMatch(operations, /dangerouslySetInnerHTML/);
});

test("créer, remplacer et supprimer une variable passent par la ré-authentification", () => {
  const mutations = operations.match(/fetchAvecReauthentification\(/g) ?? [];
  assert.ok(mutations.length >= 5, "les écritures doivent être ré-authentifiées");
  assert.match(operations, /\/api\/admin\/sites\/\$\{encodeURIComponent\(site\.id\)\}\/env/);
  // La suppression exige la saisie de la clé exacte.
  assert.match(operations, /saisieRequise:\s*\{[^]*?valeur:\s*variable\.key/);
  // La confirmation de redéploiement est obligatoire — pas seulement un clic.
  assert.match(operations, /libelleConfirmer:\s*"Redéployer en production"|libelleConfirmer:\s*"Redéployer/);
});

test("l'ajout et le retrait d'un domaine confirment avec la saisie du domaine exact", () => {
  const confirmations = operations.match(/saisieRequise:/g) ?? [];
  assert.ok(confirmations.length >= 2, "retrait de variable et de domaine exigent une saisie");
  assert.match(operations, /valeur: domaine\.name/);
  assert.match(operations, /supprimerVariable/);
  assert.match(operations, /domaines\/\$\{encodeURIComponent\(domaine\.name\)\}/);
  assert.match(operations, /challenge|verification/);
  // Aucun identifiant d'ecriture DNS ou de registrar n'apparait dans le code.
  assert.doesNotMatch(operations, /updateDnsRecord|update_dns|applyDns|setDnsRecord|apidns|registrar_api/i);
});

test("la carte base de données est en lecture seule : sauvegardes et migrations relues, aucun déclenchement", () => {
  assert.match(baseDeDonnees, /\/api\/admin\/sauvegardes/);
  assert.match(baseDeDonnees, /\/api\/admin\/systeme/);
  assert.doesNotMatch(baseDeDonnees, /appliquer_migrations|sauvegarde_complete|fetchAvecReauthentification|method: "POST"/);
});

test("le bouton Rétablir n'apparaît que sur les READY de production, sous rôle propriétaire", () => {
  assert.match(fiche, /permissions\?\.production_deploy === true/);
  assert.match(fiche, /deploiement\.target === "production" && deploiement\.status\.toUpperCase\(\) === "READY"/);
  // Annuler exige le droit vercel.deploy et un déploiement en cours.
  assert.match(fiche, /permissions\?\.vercel_deploy === true/);
  assert.match(fiche, /\["QUEUED", "INITIALIZING", "BUILDING"\]/);
  // Rafraîchissement automatique après opération (4 relances à 15 s).
  assert.match(fiche, /15_000/);
  assert.match(fiche, /armerRafraichissement/);
});

test("le bandeau fournisseur indisponible des opérations relie aux Connexions fournisseurs en un clic", () => {
  // Meme patron que la fiche (CauseFournisseur) : la cause Vercel connue
  // avant les écritures propose le lien, pas seulement un texte.
  assert.match(operations, /CauseFournisseur/);
  assert.match(operations, /onVoirConnexionsFournisseurs/);
  assert.match(fiche, /onVoirConnexionsFournisseurs=\{\(\) => onNavigate\("development"\)\}/);
});

test("les boutons git sont conditionnés au rôle et à la saisie exacte", () => {
  assert.match(panneau, /canEdit && !estDefault/);
  assert.match(panneau, /valeur:\s*demande\.branch/);
  assert.match(panneau, /valeur:\s*`#\$\{demande\.number\}`/);
});
