import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const route = lire("../app/api/admin/sites/[siteId]/github-repository/route.ts");
const editeur = lire("../components/admin/editeur-code.tsx");
const inventaire = lire("../app/api/admin/development/providers/route.ts");
const comptesRoute = lire("../app/api/admin/development/comptes/route.ts");

test("le rattachement exige les permissions, le code personnel et un compte GitHub visible", () => {
  assert.match(route, /requirePlatformPermission\(request, "development\.edit"\)/);
  assert.match(route, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
  assert.match(route, /exigerCodePersonnel\(request, authorization\.email\)/);
  // Resolution du jeton du compte choisi et limite fournisseur : mgs-vps.
  assert.doesNotMatch(route, /jetonCompte|provider_repository_write|getAdminClient|@supabase\/|supabase-admin/);
  assert.match(route, /proxyAdmin\(request, \{[\s\S]{0,160}github-repository/);
});

test("le depot est valide avec le compte choisi puis rattache sans ecraser une modification concurrente", () => {
  // Validation du depot (`full_name`), comparaison attendue
  // (`expected_repository` / `expected_compte_id`, `confirm_switch`) et
  // rattachement sans ecrasement : mgs-vps, qui journalise l'ecriture.
  assert.match(route, /proxyAdmin/);
  assert.doesNotMatch(route, /repoSchema|confirm_switch:|journaliserAction|\.from\("sites"\)\.update|update\.is\(|update\.eq\(/);
});

test("liaison depot : une session non fraiche (403 SESSION_NON_FRAICHE) affiche la reconnexion guidee", () => {
  const debut = editeur.indexOf("async function executerLiaisonDepot(");
  assert.ok(debut > 0);
  const bloc = editeur.slice(debut, editeur.indexOf("useEffect(() => {", debut));
  // Meme patron que l'ecriture de fichier et la carte OpenRouter : predicat
  // partage, phrase centrale, avant le refus generique du rattachement.
  assert.match(editeur, /import \{ CODE_SESSION_NON_FRAICHE, estSessionNonFraiche \} from "@\/lib\/admin-step-up-partage";/);
  assert.match(bloc, /estSessionNonFraiche\(response\.status, codeErreur\)/);
  assert.match(bloc, /setErreurChoixDepotGitHub\(MESSAGE_SESSION_EXPIREE\)/);
  // L'erreur du dialogue de liaison relie « Se reconnecter » comme les autres bannieres.
  assert.match(editeur, /erreurChoixDepotGitHub === MESSAGE_SESSION_EXPIREE/);
  assert.match(editeur, /href="\/connexion"/);
  assert.match(editeur, /Se reconnecter/);
});

test("chargements GET du dialogue depot : aucun 403 SESSION_NON_FRAICHE a reconnaitre, aucune branche morte", () => {
  // Preuve cote mgs-vps (master, routes relais de ces GET) : les handlers GET
  // de /v1/admin/development/comptes, /v1/admin/development/providers et
  // /v1/admin/sites/:siteId/github-repository n'appellent ni
  // exigerSessionFraiche ni exigerSessionFraicheEtCode (seuls les POST,
  // PATCH et DELETE des comptes le font) ; leurs seuls refus sont
  // NON_AUTHENTIFIE, INTERDIT, DOUBLE_AUTHENTIFICATION_REQUISE et la limite
  // fournisseur. Cote console, ces GET ne passent pas non plus par exigerCodePersonnel.
  // Si un garde fraicheur est ajoute un jour a l'un de ces GET, ce test
  // doit rougir : il faudra alors brancher estSessionNonFraiche sur le
  // chargement correspondant (ouvrirAjoutDepot ou inventaire ci-dessous).
  const blocGet = (source) => {
    const debut = source.indexOf("export async function GET");
    const fin = source.indexOf("export async function POST", debut);
    return source.slice(debut, fin === -1 ? undefined : fin);
  };
  for (const [nom, source] of [
    ["comptes", comptesRoute],
    ["liaison depot (GET)", route],
  ]) {
    const bloc = blocGet(source);
    assert.ok(bloc.length > 0, nom);
    assert.match(bloc, /requirePlatformPermission\(request, "development\.view"\)/, nom);
    assert.doesNotMatch(bloc, /exigerReauthentification|exigerCodePersonnel|SESSION_NON_FRAICHE/, nom);
    assert.match(bloc, /proxyAdmin/, nom);
  }
  const blocInventaire = blocGet(inventaire);
  assert.match(blocInventaire, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.doesNotMatch(blocInventaire, /exigerReauthentification|exigerCodePersonnel|SESSION_NON_FRAICHE/);
  assert.match(blocInventaire, /proxyAdmin/);

  // Les deux chargements GET du dialogue ne reconnaissent donc pas la
  // session non fraiche : seul le POST de rattachement
  // (executerLiaisonDepot, teste ci-dessus) la recoit. L'affichage sait deja
  // relier « Se reconnecter » si MESSAGE_SESSION_EXPIREE est jamais pose.
  const debutOuverture = editeur.indexOf("async function ouvrirAjoutDepot()");
  assert.ok(debutOuverture > 0);
  const blocOuverture = editeur.slice(debutOuverture, editeur.indexOf("function lierDepotSelectionne()", debutOuverture));
  assert.doesNotMatch(blocOuverture, /estSessionNonFraiche/);
  const debutInventaireEffet = editeur.indexOf("useEffect(() => {", editeur.indexOf("async function executerLiaisonDepot("));
  assert.ok(debutInventaireEffet > 0);
  const blocInventaireEffet = editeur.slice(
    debutInventaireEffet,
    editeur.indexOf("}, [compteGitHubSelectionne, dialogueDepotOuvert, pageDepotsGitHub]);", debutInventaireEffet),
  );
  assert.doesNotMatch(blocInventaireEffet, /estSessionNonFraiche/);
  assert.equal((editeur.match(/estSessionNonFraiche\(/g) ?? []).length, 1);
});

test("le choix masque les comptes desactives et n'affiche aucun depot avant inventaire", () => {
  assert.match(editeur, /compte\.provider === "github"[\s\S]{0,100}!compte\.desactive/);
  assert.match(editeur, /provider", "github"/);
  assert.match(editeur, /compte_id", compteGitHubSelectionne/);
  assert.match(editeur, /inclure_non_lies", "true"/);
  assert.match(editeur, /setDepotGitHubSelectionne\(""\)/);
  assert.match(editeur, /<option value="">Choisir un dépôt…<\/option>/);
  assert.match(editeur, /Aucun compte GitHub connecté ou partagé n’est accessible/);
  assert.match(editeur, /Aucun dépôt accessible n’a été détecté pour ce compte/);
  assert.match(editeur, /Ajouter un dépôt/);
  // L'inventaire est servi par mgs-vps, qui resout le jeton du compte choisi.
  assert.match(inventaire, /proxyAdmin\(request, \{[\s\S]{0,120}"\/v1\/admin\/development\/providers"/);
});
