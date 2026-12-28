import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const contrat = lire("../components/admin/contrat.ts");
const clavier = lire("../components/admin/clavier.ts");
const navigation = lire("../components/admin/navigation-onglets.tsx");
const tableauDeBord = lire("../components/admin-dashboard.tsx");
const route = lire("../app/api/admin/clients/route.ts");
const panneau = lire("../components/admin/panneau-clients.tsx");

test("l’onglet Clients est visible pres de Sites, garde par clients.view, sans section /api/admin", () => {
  assert.match(contrat, /\| "home" \| "sites" \| "realisations" \| "clients" \|/);
  assert.match(contrat, /\{ id: "clients", label: "Clients", group: "Clients" \}/);
  const positionSites = contrat.indexOf('{ id: "sites"');
  const positionClients = contrat.indexOf('{ id: "clients"');
  const positionDeveloppement = contrat.indexOf('{ id: "development"');
  assert.ok(positionClients > positionSites, "Clients apres Sites dans la navigation");
  assert.ok(positionClients < positionDeveloppement, "Clients avant Developpement");
  // Meme pattern que les autres onglets : pas le droit, pas d'onglet.
  assert.match(contrat, /clients: "clients\.view",/);
  assert.match(contrat, /clients: \[\],/);
  assert.match(clavier, /clients: "clients",/);
  assert.match(navigation, /case "clients":/);
});

test("le tableau de bord monte le panneau Clients dans son PanneauOnglet", () => {
  assert.match(
    tableauDeBord,
    /const PanneauClients = dynamic\(\s*\(\) => import\("\.\/admin\/panneau-clients"\)\.then\(\(module\) => module\.PanneauClients\)/,
  );
  assert.match(
    tableauDeBord,
    /\{onglet === "clients" && \(\s*<PanneauOnglet id="clients" occupe=\{false\}>\s*<PanneauClients clientCible=\{clientCible\} onOuvrirDossier=\{ouvrirDossier\} relecture=\{relecturePanneau\} \/>\s*<\/PanneauOnglet>\s*\)\}/,
  );
});

test("la route relais exige clients.view puis relaie /v1/admin/clients avec la query", () => {
  assert.match(route, /requirePlatformPermission\(request, "clients\.view"\)/);
  assert.match(route, /if \("response" in authorization\) return authorization\.response;/);
  assert.match(route, /chemin: "\/v1\/admin\/clients",/);
  assert.match(route, /search: new URL\(request\.url\)\.search,/);
  assert.match(route, /proxyAdmin\(request,/);
  // La route relaie comme les membres : aucune lecture directe en base.
  assert.doesNotMatch(route, /getAdminClient|supabase|\.from\(|pseudo|SERVICE_ROLE/);
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/);
});

test("le panneau lit le contrat plat clients/total/page/pages, recherche et pagination relaye es", () => {
  assert.match(panneau, /fetch\(`\/api\/admin\/clients\?\$\{parametres\.toString\(\)\}`/);
  assert.match(panneau, /parametres\.set\("recherche", recherche\)/);
  assert.match(panneau, /page: String\(page\),\s*taille: String\(taille\),/);
  assert.match(panneau, /Array\.isArray\(racine\.clients\)/);
  assert.match(panneau, /typeof total !== "number"/);
  assert.match(panneau, /typeof page !== "number"/);
  assert.match(panneau, /typeof pages !== "number"/);
  assert.match(panneau, /Réponse invalide lors du chargement des clients\./);
  assert.match(panneau, /libelle="clients"/);
  assert.match(panneau, /onPage=\{setPage\}/);
  assert.match(panneau, /Taille/);
});

test("le panneau affiche nom, e-mail, espaces et roles, sites lies, achats, TOTP et anciennete", () => {
  // Annuaire (lot 6) : plus de colonnes de tableau, une ligne cliquable par
  // client portant les memes champs, avatar d'initiales compris.
  assert.match(panneau, /className=\{styles\.ligneClient\}/);
  assert.match(panneau, /className=\{styles\.avatarInitiales\}/);
  assert.match(panneau, /initialesClient\(nom\)/);
  assert.match(panneau, /Membre depuis : \{dateOuNonRenseignee\(client\.cree_le\)\}/);
  assert.match(panneau, /compter\(totalSites, "site lié", "sites liés"\)/);
  // Nom affiche : prenom + nom, repli sur l'e-mail.
  assert.match(panneau, /\[client\.prenom, client\.nom\]/);
  assert.match(panneau, /assemble \|\| client\.email\?\.trim\(\) \|\| NON_RENSEIGNE/);
  // Roles d'espace via la seule map partagee (`espaces-libelles`) : memes
  // libelles qu'en liste espaces et fiche client, « Membre » pour le role.
  assert.match(panneau, /libelleRoleEspace\(role\)/);
  assert.match(panneau, /partage === "Propriétaire" \? "vert" : partage === "Administrateur" \? "bleu" : "neutre"/);
  // Sites lies : somme des sites des espaces renvoyes, jamais la page seule.
  assert.match(panneau, /lignesOuVides\(client\.espaces\)\.reduce/);
  assert.match(panneau, /lignesOuVides\(espace\.sites\)\.length/);
  // Achats et TOTP : etats nommes, aucun zero invente.
  assert.match(panneau, /"Aucun achat"/);
  assert.match(panneau, /Dernier achat le \{dernierTexte\}/);
  assert.match(panneau, /client\.totp_active === true \? <Badge ton="vert">Code de vérification actif<\/Badge>/);
  // « Sans code de vérification » ne vient que de badgesClient, calcule sur totp_active === false.
  assert.match(panneau, /badges\.map\(\(badge\) =>/);
  assert.match(panneau, /const NON_RENSEIGNE = "Non renseigné";/);
});

test("aucun compte n’est filtre aux admins de plateforme : un membre d’espace apparait", () => {
  // Le panneau affiche ce que le serveur renvoie ; il ne retire aucune ligne
  // selon role_plateforme ni selon le role dans l'espace.
  assert.doesNotMatch(panneau, /\.filter\([\s\S]{0,120}role_plateforme/);
  assert.doesNotMatch(panneau, /role_plateforme\s*!==|role_plateforme\s*===/);
  assert.match(panneau, /\.filter\(\s*\(element\): element is ClientListe =>/);
});

test("clic sur un client : la fiche 360 existante est reutilisee avec son user_id", () => {
  assert.match(panneau, /import \{ FicheClient \} from "\.\/fiche-client";/);
  assert.match(panneau, /setFicheClient\(\{ userId: client\.id, libelle: nomAffiche\(client\) \}\)/);
  assert.match(panneau, /<FicheClient client=\{ficheClient\} onClose=\{\(\) => setFicheClient\(null\)\} onOuvrirDossier=\{onOuvrirDossier\} \/>/);
  assert.match(panneau, /Voir la fiche/);
  assert.doesNotMatch(panneau, /\/api\/admin\/clients\/\$\{/);
});

test("etats du panneau : squelette, erreur avec reessai, vides explicites", () => {
  assert.match(panneau, /<Squelette lignes=\{6\} colonnes=\{2\} titre="Chargement des clients" \/>/);
  assert.match(panneau, /La liste des clients est momentanément indisponible\./);
  assert.match(panneau, /className="notice error" role="alert">\{messageErreur\}<\/p>/);
  assert.match(panneau, /Réessayer/);
  assert.match(panneau, /setActualisation\(\(valeur\) => valeur \+ 1\)/);
  assert.match(panneau, /"Aucun client"/);
  assert.match(panneau, /"Aucun résultat pour cette recherche"/);
});
