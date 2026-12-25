import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

// Fenetre autour d'un marqueur de champ : les props d'un meme controle
// (id, aria-invalid, aria-describedby) tiennent dans quelques centaines de
// caracteres, mais l'ordre varie d'un formulaire a l'autre.
function fenetre(source, marqueur, apres = 800) {
  const position = source.indexOf(marqueur);
  assert.notEqual(position, -1, `marqueur introuvable : ${marqueur}`);
  return source.slice(Math.max(0, position - 200), position + apres);
}

function champLie(relative, marqueur) {
  const source = lire(relative);
  // Le marqueur peut aussi apparaitre dans le code de focus ajoute avant le
  // champ : on retient l'occurrence dont la fenetre porte les deux aria-*.
  let position = source.indexOf(marqueur);
  while (position !== -1) {
    const bloc = source.slice(Math.max(0, position - 200), position + 800);
    if (/aria-invalid/.test(bloc) && /aria-describedby/.test(bloc)) return;
    position = source.indexOf(marqueur, position + marqueur.length);
  }
  assert.fail(`${relative} — ${marqueur} jamais lie (aria-invalid + aria-describedby)`);
}

test("chaque formulaire corrige porte noValidate : plus de bulle native", () => {
  for (const relative of [
    "components/admin/provisionner-site.tsx",
    "components/admin-agency-requests.tsx",
    "components/admin-agency-devis.tsx",
    "components/admin-billing.tsx",
    "components/admin-preuves-paiement.tsx",
    "components/admin-billing-formules.tsx",
    "components/admin-agency-config.tsx",
    "components/admin-agency.tsx",
    "components/admin/panneau-annonces.tsx",
    "components/admin/panneau-propositions.tsx",
    "components/admin/operations-site.tsx",
    "components/admin/fiche-site.tsx",
    "components/admin-registre.tsx",
    "components/admin/registre-admins.tsx",
    "components/admin/comptes-fournisseurs.tsx",
    "components/admin/editeur-code.tsx",
    "components/admin/edition-sources.tsx",
    "components/admin/reauthentification.tsx",
    "components/admin/vue-taches-systeme.tsx",
    "components/admin/tableau-sites.tsx",
    "components/admin-journal.tsx",
    "components/ui/pagination.tsx",
  ]) {
    assert.match(lire(relative), /\bnoValidate\b/, `${relative} sans noValidate`);
  }
});

test("identite et prestations : describedby pointe aide et erreur, erreur en role alert, focus premier champ", () => {
  const source = lire("components/admin-agency-config.tsx");
  assert.match(source, /role="alert" id=\{`\$\{id\}-erreur`\}/);
  assert.match(source, /role="alert"/);
  assert.match(fenetre(source, 'id="agence-whatsapp"'), /aide-whatsapp/);
  assert.match(source, /agence-whatsapp-erreur/);
  assert.match(source, /getElementById\(cible\)/);
  assert.match(source, /element\?\.focus\(\)/);
  champLie("components/admin-agency-config.tsx", 'id="prestation-prix"');
  champLie("components/admin-agency-config.tsx", 'id="agence-email"');
  champLie("components/admin-agency-config.tsx", 'id="bouton-message"');
});

test("note de refus et lignes de devis : erreur separee de l'aide, liee au champ, focus", () => {
  const source = lire("components/admin-agency-requests.tsx");
  assert.match(source, /note-erreur-\$\{demande\.id\}/);
  champLie("components/admin-agency-requests.tsx", "devis-validite-");
  assert.match(source, /getElementById\(`devis-label-\$\{demande\.id\}-0`\)/);
  assert.match(source, /getElementById\(`note-\$\{demande\.id\}`\)/);
});

test("decision de devis : formulaire, erreur en role alert liee au champ, bouton d'attente", () => {
  const source = lire("components/admin-agency-devis.tsx");
  assert.match(source, /<form[\s\S]{0,200}?onSubmit=\{\(evenement\) => \{ evenement\.preventDefault\(\); void enregistrerDecision\(\); \}\}/);
  assert.match(source, /devis-faute-\$\{devisId\}/);
  assert.match(source, /"notice warning" role="alert"/);
  assert.match(source, /occupe === "decision" \? "Enregistrement…"/);
  champLie("components/admin-agency-devis.tsx", "devis-signataire-");
  assert.match(source, /getElementById\(`devis-signataire-\$\{devisId\}`\)\?\.focus\(\)/);
});

test("facturation abonnement et facture : erreurs locales liees, grace en numeric, boutons d'attente", () => {
  const source = lire("components/admin-billing.tsx");
  champLie("components/admin-billing.tsx", 'id="billing-plan"');
  champLie("components/admin-billing.tsx", 'id="invoice-fin"');
  assert.match(fenetre(source, 'id="billing-grace"'), /inputMode="numeric"/);
  assert.match(source, /"Création…"/);
  assert.match(source, /"Émission…"/);
  assert.match(source, /getElementById\("billing-plan"\)\?\.focus\(\)/);
  assert.match(source, /getElementById\("invoice-fin"\)\?\.focus\(\)/);
  // Le libelle Espace des deux formulaires trouve enfin un champ reel.
  assert.match(source, /id=\{`\$\{id\}-aide`\}/);
  assert.match(lire("components/ui/recherche.tsx"), /idProp/);
});

test("formules : prix et jours en numeric, erreur liee au premier champ fautif", () => {
  const source = lire("components/admin-billing-formules.tsx");
  champLie("components/admin-billing-formules.tsx", 'id="formule-prix"');
  assert.match(fenetre(source, 'id="formule-prix"'), /inputMode="numeric"/);
  assert.match(fenetre(source, 'id="formule-jours-essai"'), /inputMode="numeric"/);
  assert.match(source, /id="formules-erreur"/);
  assert.match(source, /getElementById\("formule-code"\)\?\.focus\(\)/);
});

test("comptoir : fichier et champs lies a l'erreur, focus du champ fautif", () => {
  const source = lire("components/admin-preuves-paiement.tsx");
  assert.match(source, /id="comptoir-erreur"/);
  champLie("components/admin-preuves-paiement.tsx", 'id="comptoir-fichier"');
  champLie("components/admin-preuves-paiement.tsx", 'id="comptoir-montant"');
  assert.match(source, /getElementById\("comptoir-fichier"\)\?\.focus\(\)/);
});

test("offres : creation et edition liees, prix en numeric, boutons d'attente", () => {
  const source = lire("components/admin-agency.tsx");
  champLie("components/admin-agency.tsx", 'id="offer-title"');
  assert.match(fenetre(source, 'id="offer-title"'), /aria-invalid/);
  assert.match(fenetre(source, "id={`offer-price-"), /inputMode="numeric"/);
  assert.match(source, /"Ajout…"/);
  assert.match(source, /"Enregistrement…"/);
  assert.match(source, /getElementById\("offer-title"\)\?\.focus/);
});

test("annonces : titre, corps et fin lies a l'erreur locale, bouton verification en attente", () => {
  const source = lire("components/admin/panneau-annonces.tsx");
  champLie("components/admin/panneau-annonces.tsx", 'id="annonce-titre"');
  champLie("components/admin/panneau-annonces.tsx", 'id="annonce-corps"');
  assert.match(source, /id="annonce-erreur"/);
  assert.match(source, /"Vérification…"/);
  assert.match(source, /getElementById\("annonce-titre"\)\?\.focus\(\)/);
});

test("propositions : erreur en role alert liee au titre et a la description", () => {
  const source = lire("components/admin/panneau-propositions.tsx");
  champLie("components/admin/panneau-propositions.tsx", 'id="proposition-titre"');
  champLie("components/admin/panneau-propositions.tsx", 'id="proposition-description"');
  assert.match(source, /messageFormulaire\.ton === "error" \? "alert" : "status"/);
  assert.match(source, /getElementById\("proposition-titre"\)\?\.focus\(\)/);
});

test("cles et domaines : env liee, domaine en type url, focus premier champ", () => {
  const source = lire("components/admin/operations-site.tsx");
  champLie("components/admin/operations-site.tsx", 'id="env-cle"');
  const domaine = fenetre(source, 'id="nouveau-domaine"');
  assert.match(domaine, /type="url"/);
  assert.match(domaine, /aria-invalid/);
  assert.match(source, /id="domaines-erreur"/);
  assert.match(source, /getElementById\("env-cle"\)\?\.focus\(\)/);
  assert.match(source, /getElementById\("nouveau-domaine"\)\?\.focus\(\)/);
});

test("liaison : adresse en inputMode url, chaque champ lie a son erreur et focus", () => {
  const source = lire("components/admin/fiche-site.tsx");
  const adresse = fenetre(source, 'id="liaison-adresse"');
  assert.match(adresse, /inputMode="url"/);
  assert.match(adresse, /aria-invalid/);
  assert.match(adresse, /aria-describedby/);
  assert.match(source, /id="liaison-erreur"/);
  assert.match(source, /getElementById\("liaison-adresse"\)\?\.focus\(\)/);
});

test("registre : e-mail d'inscription lie a l'erreur locale et focus", () => {
  const source = lire("components/admin-registre.tsx");
  assert.match(source, /aria-invalid=\{erreurAjout !== null\}/);
  assert.match(source, /ajout-erreur/);
  assert.match(source, /getElementById\(`\$\{idFormulaire\}-email`\)\?\.focus\(\)/);
});

test("nomination et nouveau client : erreurs locales liees et focus", () => {
  const source = lire("components/admin/registre-admins.tsx");
  champLie("components/admin/registre-admins.tsx", 'id="nouveau-client-nom"');
  assert.match(source, /aria-invalid=\{erreurNomination !== null\}/);
  assert.match(source, /getElementById\("nouveau-client-nom"\)\?\.focus\(\)/);
  assert.match(source, /getElementById\(`email-\$\{espaceActif\.id\}`\)\?\.focus\(\)/);
});

test("comptes fournisseurs : mode lie a l'erreur, branche validee en local avec erreur liee", () => {
  const source = lire("components/admin/comptes-fournisseurs.tsx");
  assert.match(source, /id="mode-erreur"/);
  assert.match(source, /id="branche-erreur"/);
  champLie("components/admin/comptes-fournisseurs.tsx", 'id="branche-collaboration"');
  assert.match(source, /getElementById\("branche-collaboration"\)\?\.focus\(\)/);
});

test("nouveau fichier editeur : chemin invalide affiche dans le dialogue et focus", () => {
  const source = lire("components/admin/editeur-code.tsx");
  champLie("components/admin/editeur-code.tsx", 'id="chemin-nouveau-fichier"');
  assert.match(source, /id="nouveau-fichier-erreur"/);
  assert.match(source, /nouveauFichierRef\.current\?\.focus\(\)/);
});

test("reauthentification : sans bulle, erreur identifiee, focus du champ fautif", () => {
  const source = lire("components/admin/reauthentification.tsx");
  assert.match(source, /id="reauth-erreur"/);
  assert.match(source, /champPrincipal\.current\?\.focus\(\)/);
  assert.match(source, /champCodeActuel\.current\?\.focus\(\)/);
});

test("openrouter : cle liee a l'erreur, bouton d'enregistrement en attente, focus", () => {
  const source = lire("components/admin/vue-taches-systeme.tsx");
  champLie("components/admin/vue-taches-systeme.tsx", 'id="openrouter-cle"');
  assert.match(source, /enCours \? "Enregistrement…" : "Enregistrer"/);
  assert.match(source, /getElementById\(methode === "PUT" \? "openrouter-cle" : "openrouter-modele"\)\?\.focus\(\)/);
});

test("creation de site : e-mail et identifiant lies a l'erreur commune, textarea cles avec vrai label", () => {
  const source = lire("components/admin/provisionner-site.tsx");
  champLie("components/admin/provisionner-site.tsx", 'id="provisionner-email"');
  champLie("components/admin/provisionner-site.tsx", 'id="provisionner-identifiant"');
  assert.match(source, /<label htmlFor="cles-api-site">/);
  assert.match(source, /id="cles-api-site"/);
  assert.match(source, /getElementById\("provisionner-email"\)\?\.focus\(\)/);
});

test("edition d'un champ de site : valeur liee a l'erreur du dialogue et focus", () => {
  const source = lire("components/admin/tableau-sites.tsx");
  champLie("components/admin/tableau-sites.tsx", 'id="edition-site-valeur"');
  assert.match(source, /role="alert" id="edition-site-erreur"/);
  assert.match(source, /getElementById\("edition-site-valeur"\)\?\.focus\(\)/);
});

test("vitrine : Champ recoit une erreur optionnelle liee, JSON lie, telephone en tel", () => {
  const source = lire("components/admin-vitrine.tsx");
  assert.match(source, /erreurId/);
  assert.match(source, /role="alert"/);
  const json = fenetre(source, 'id="vitrine-json"', 500);
  assert.match(json, /aria-invalid=\{erreur !== null\}/);
  assert.match(json, /aria-describedby/);
  assert.match(source, /libelle="Téléphone public" type="tel"/);
  assert.match(source, /getElementById\("vitrine-json"\)\?\.focus\(\)/);
});

test("confirmation : libelle d'attente pendant enCours et commentaire hors du label du select", () => {
  const source = lire("components/ui/confirmation.tsx");
  assert.match(source, /\{enCours \? `\$\{libelleConfirmer\}…` : libelleConfirmer\}/);
  assert.match(source, /<label className="ui-boite-description" htmlFor=\{idCommentaire\}/);
  assert.match(source, /const confirmationPrise = useRef\(false\)/);
  assert.match(source, /confirmationPrise\.current/);
});

test("journal : bouton Filtrer desactive pendant le chargement avec libelle d'attente", () => {
  const source = lire("components/admin-journal.tsx");
  assert.match(source, /disabled=\{chargement\}/);
  assert.match(source, /chargement \? "Filtrage…" : "Filtrer"/);
});
