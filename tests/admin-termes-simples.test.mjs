import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Termes simples dans les textes visibles de la console : les libelles cles
// sont epingles dans leur nouvelle forme, et les formulations jargonneuses
// ne doivent pas revenir dans les chaines affichees. Les identifiants de
// code (totp, jetonsASurveiller, endpoint...) restent inchanges.

function lire(chemin) {
  return readFileSync(new URL(chemin, import.meta.url), "utf8");
}

test("connexion : la mise en place du code de verification remplace l'enrolement", () => {
  const totp = lire("../components/admin-login-totp.tsx");
  assert.match(totp, /La mise en place du code de vérification a échoué\./);
  assert.match(totp, /Lien à ouvrir dans votre application/);
  assert.doesNotMatch(totp, /enrôlement/);

  const termine = lire("../app/connexion/termine/page.tsx");
  assert.match(termine, /Activez la vérification en deux étapes/);

  const formulaire = lire("../components/admin-login-form.tsx");
  assert.match(formulaire, /Le code de vérification doit encore être saisi/);
  assert.doesNotMatch(formulaire, /second facteur doit être validé/);
});

test("securite : verification en deux etapes, adresse appelee, secrets du serveur", () => {
  const securite = lire("../components/admin-securite.tsx");
  assert.match(securite, /titre="Vérification en deux étapes"/);
  // Cartes sobres a toutes les largeurs : les intitules sont des titres de
  // colonnes du patron partage, plus des `<th>` ni des `data-label`.
  assert.match(securite, /titre: "Adresse appelée"/);
  assert.match(securite, /titre: "Fin ou remplacement"/);
  assert.match(securite, /titre="Secrets du serveur"/);
  assert.doesNotMatch(securite, /Révocation \/ rotation|>Endpoint<|Accès API authentifiés|empreinte/);
});

test("registre : la reinitialisation nomme la verification en deux etapes, jamais 2FA", () => {
  const registre = lire("../components/admin-registre.tsx");
  assert.match(registre, /Réinitialiser la vérification en deux étapes/);
  assert.match(registre, /La raison est gardée dans l’historique/);
  assert.doesNotMatch(registre, /"2FA|ré-enrôler|journal d’audit/);
});

test("code personnel : preuve verificable conservee, aucun terminal anglais", () => {
  const reauth = lire("../components/admin/reauthentification.tsx");
  assert.match(reauth, /Seule une preuve vérifiable est conservée/);
  assert.doesNotMatch(reauth, /empreinte salée|AUTHORIZATION TERMINAL/);
});

test("accueil et comptes fournisseurs : des cles d'acces a remplacer, pas des jetons en rotation", () => {
  const accueil = lire("../components/admin/accueil.tsx");
  assert.match(accueil, /clé d’accès fournisseur expirée/);
  assert.match(accueil, /remplacement nécessaire/);
  assert.doesNotMatch(accueil, /jeton fournisseur|la rotation est requise/);

  const comptes = lire("../components/admin/comptes-fournisseurs.tsx");
  assert.match(comptes, /Clé d’accès de la console \(MGS_GITHUB_TOKEN\)/);
  assert.match(comptes, /Remplacer la clé d’accès/);
  assert.doesNotMatch(comptes, /Jeton de la plateforme|Remplacer le jeton|Aucun jeton enregistré/);

  const causes = lire("../components/admin/causes-sites.ts");
  assert.match(causes, /"Clé d’accès Vercel invalide ou expirée"/);
});

test("clients : groupe et code de verification remplacent segment et TOTP visible", () => {
  const contrat = lire("../components/admin/contrat.ts");
  assert.match(contrat, /libelle: "Sans code de vérification"/);
  assert.doesNotMatch(contrat, /"Sans TOTP"/);

  const panneau = lire("../components/admin/panneau-clients.tsx");
  assert.match(panneau, /Code de vérification actif/);
  assert.match(panneau, /Filtrer les clients par groupe/);
  assert.doesNotMatch(panneau, />TOTP actif</);

  const fiche = lire("../components/admin/fiche-client.tsx");
  assert.match(fiche, /<dt>Vérification en deux étapes<\/dt>/);
});

test("activite, annonces et developpement : formulations directes", () => {
  const activite = lire("../components/admin-activite-clients.tsx");
  assert.match(activite, /titre="Activité par espace client"/);
  assert.match(activite, /Nom ou adresse courte de l’espace/);
  assert.doesNotMatch(activite, /agrégée|ou slug/);

  const annonces = lire("../components/admin/panneau-annonces.tsx");
  assert.match(annonces, /les sites qui les reçoivent/);
  assert.doesNotMatch(annonces, /périmètre de diffusion/);

  const developpement = lire("../components/admin/panneau-developpement.tsx");
  assert.match(developpement, /· détails techniques/);
  assert.doesNotMatch(developpement, /vue technique complète/);
});

test("creation et suppression : Vercel confirme, l'historique est garde", () => {
  const provision = lire("../components/admin/provisionner-site.tsx");
  assert.match(provision, /attend la confirmation de Vercel/);
  assert.doesNotMatch(provision, /webhook|provisionnement a échoué/);

  const tableau = lire("../components/admin/tableau-sites.tsx");
  assert.match(tableau, /en attente de la confirmation de Vercel/);
  assert.match(tableau, /l’historique sont conservés/);
  assert.doesNotMatch(tableau, /webhook Vercel|journal d’audit/);

  const bandeau = lire("../components/admin/bandeau-expiration.tsx");
  assert.match(bandeau, /Votre connexion expire dans/);
  assert.doesNotMatch(bandeau, /sans appel de la plateforme/);
});

test("journal : code personnel et site cree, jamais phrase de securite ni provisionne", () => {
  const journal = lire("../components/admin-journal.tsx");
  assert.match(journal, /Code personnel configuré/);
  assert.match(journal, /Site client créé/);
  assert.doesNotMatch(journal, /Phrase de sécurité configurée|Site client provisionné/);
});
