import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../components/admin-agency-requests.tsx", import.meta.url),
  "utf8",
);

// E1 + A4 : le bouton accepter se rend sur un devis envoye ou des qu'un
// montant est chiffre ; le bouton refuser garde sa garde historique
// (sans devis formel, ou devis deja envoye).
test("garde E1/A4 : devis_statut lu par le normalisateur et conditions des boutons de decision", () => {
  assert.match(source, /devis_statut: texte\(ligne\.devis_statut, ""\) \|\| null/);
  assert.match(
    source,
    /demande\.status === "en_attente_client" && \(demande\.devis_statut === "envoye" \|\| \(demande\.devis_statut === null && demande\.quoted_price_cents !== null\)\)/,
  );
  assert.match(
    source,
    /demande\.devis_statut === null \|\| demande\.devis_statut === "envoye" \? \(\s*<Bouton variante="text" danger/,
  );
});

// A1 : mettre en cours sans devis ni formation incluse est une impasse
// (la creation de devis y est ensuite refusee) : avertissement sous le
// bouton, et la raison « deja en cours » aiguille vers le panneau des devis.
test("A1 : avertissement sans devis sous Mettre en cours et aiguillage en_cours", () => {
  assert.match(source, /demande\.quoted_price_cents === null && !demande\.formation_initiale_incluse/);
  assert.match(source, /sans devis, envoyez le devis depuis le panneau des devis/);
  assert.match(
    source,
    /Créer un devis est indisponible : la demande est déjà en cours\. Envoyez le devis depuis le panneau des devis\./,
  );
});

// A3 : un devis formel deja envoye ou encore brouillon ne propose pas un
// doublon muet : la raison explique ou le retrouver dans le panneau des devis.
test("A3 : devis envoye ou brouillon expliques par raisonCreationDevis, bouton masque", () => {
  assert.match(source, /demande\.devis_statut === "envoye"/);
  assert.match(source, /demande\.devis_statut === "brouillon"/);
  assert.match(source, /un devis est déjà envoyé/);
  assert.match(source, /un brouillon existe déjà/);
  assert.match(source, /panneau des devis/);
  assert.match(source, /raisonDevis === null/);
});

// A5 : Marquer payee suit la garde backend (montant chiffre non gratuit,
// pas encore regle, ouverte ou livree) via le verdict prix — une gratuite
// chiffree a un montant n'a rien a encaisser, un « inclus » a 0 reste a
// marquer avant livraison ; une demande livree impayee peut encore l'etre :
// le texte « plus aucune transition » ne s'affiche que sans cette issue.
test("A5 : Marquer payee garde backend sur verdict prix, texte de cloture conditionnel", () => {
  assert.match(
    source,
    /const peutMarquerPayee = payante && !demande\.is_paid && \(ouverte \|\| demande\.status === "livree"\);/,
  );
  assert.match(source, /return demande\.prix\.chiffre && !demande\.prix\.gratuite;/);
  assert.match(source, /\{peutMarquerPayee \? \(/);
  assert.match(source, /peutMarquerPayee \? "Demande livrée : seul l’enregistrement du paiement reste possible\."/);
  assert.match(source, /"Demande close : plus aucune transition possible\."/);
});

// A6 : pendant l'action de la carte elle-meme, ses boutons d'action sont
// desactives comme les autres cartes (enTraitement), plus seulement quand
// une autre carte est en cours.
test("A6 : les boutons d'action utilisent enTraitement, jamais autreActionEnCours", () => {
  assert.doesNotMatch(source, /autreActionEnCours/);
  assert.ok(
    (source.match(/disabled=\{enTraitement \|\| !peutGerer\}/g) ?? []).length >= 7,
    "au moins les 6 actions et Archiver en disabled={enTraitement || !peutGerer}",
  );
  assert.match(source, /disabled=\{enTraitement \|\| !peutGerer \|\| !livrable\}/);
});

// B1 : la fermeture d'un formulaire dit Fermer ; « Annuler » reste reserve
// a l'action d'annulation de la demande.
test("B1 : les fermetures de formulaire disent Fermer, jamais Annuler", () => {
  assert.equal((source.match(/onClick=\{onAnnuler\}>\s*Fermer/g) ?? []).length, 2);
  assert.doesNotMatch(source, /onClick=\{onAnnuler\}>\s*Annuler/);
});

// B2 : les libelles de cloture nomment leur objet selon le devis formel.
test("B2 : Refuser le devis / Refuser la demande selon devis_statut, Annuler la demande explicite", () => {
  assert.match(source, /demande\.devis_statut === "envoye" \? "Refuser le devis" : "Refuser la demande"/);
  assert.match(source, /onClick=\{\(\) => ouvrirFormulaire\(demande, "annuler"\)\}>\s*Annuler la demande/);
});

// C1/C2 : le submit reste actif quand la saisie est invalide ; la garde
// onSubmit existante refuse l'envoi et focus le premier champ invalide.
test("C1/C2 : submit jamais desactive, gardes onSubmit avec focus conservees", () => {
  assert.doesNotMatch(source, /<Bouton type="submit" disabled=\{bloque\}/);
  assert.match(source, /else document\.getElementById\(`note-\$\{demande\.id\}`\)\?\.focus\(\);/);
  assert.match(source, /document\.getElementById\(`devis-label-\$\{demande\.id\}-0`\)\?\.focus\(\);/);
});

// C3 : les formulaires ne se ferment qu'apres succes ; l'abandon du code
// personnel conserve la saisie et le dit, comme les messages de demande.
test("C3 : fermeture apres succes seulement, abandon step-up conserve la saisie avec message", () => {
  const appliquer = source.slice(source.indexOf("async function appliquer"), source.indexOf("async function creerDevis"));
  assert.ok(appliquer.indexOf("if (!(await envoyer(corps)))") < appliquer.indexOf("setFormulaire(null)"));
  assert.match(appliquer, /saisie est conservée/);
  const creer = source.slice(source.indexOf("async function creerDevis"), source.indexOf("function basculerSuivi"));
  assert.match(creer, /estAnnulationStepUp\(reponse\)\) \{[\s\S]{0,300}saisie est conservée/);
  assert.ok(creer.indexOf("devisCree = {") < creer.indexOf("setFormulaireDevis(null)"));
});

// F1 : le verdict prix du backend est relu par le normalisateur (repli
// derive sinon), et la garde Livrer le suit a l'identique : sans chiffrage
// le serveur refuse, un « inclus » non regle aussi. Le flag de cloture ne
// prime plus seul — il autorisait un inclus que `livrer` refuse.
test("F1 : verdict prix normalise et garde Livrer alignee sur le backend", () => {
  assert.match(source, /prix: lirePrix\(ligne, centimes\(ligne\.quoted_price_cents\), ligne\.formation_initiale_incluse === true\)/);
  assert.match(source, /brut\.chiffre === "boolean"|typeof brut\.chiffre === "boolean"/);
  assert.match(source, /if \(!demande\.prix\.chiffre\) \{/);
  assert.match(source, /if \(!demande\.prix\.gratuite && !demande\.is_paid\) \{/);
  assert.match(source, /Chiffrez-la avant de la livrer/);
  assert.doesNotMatch(source, /Tant qu’aucun devis n’est émis, la demande est traitée comme gratuite/);
});

// F2 : une decision sur un devis deja tranche est expliquee avant le clic
// (le bouton est masque, pas muet), et accepter sans aucun devis emis dit
// pourquoi il n'est pas propose.
test("F2 : devis tranche et absence de devis expliques dans les actions", () => {
  assert.match(source, /const devisTranche = demande\.devis_statut === "accepte" \|\| demande\.devis_statut === "refuse";/);
  assert.match(source, /Décision sur le devis indisponible : le devis de cette demande a déjà été tranché/);
  assert.match(source, /Accepter le devis est indisponible : aucun devis n’a été émis/);
});

// F3 : l'echeance de `chiffrer` part en AAAA-MM-JJ, seul format accepte par
// le schema backend ; la note enchainee apres une action rend son abandon
// du code personnel au lieu de se taire.
test("F3 : echeance AAAA-MM-JJ pour chiffrer, abandon step-up de la note signale", () => {
  assert.match(source, /\.\.\.\(saisie\.echeance \? \{ echeance: saisie\.echeance \} : \{\}\)/);
  assert.doesNotMatch(source, /T23:59:59/);
  assert.match(source, /if \(!\(await envoyer\(\{ ids, action: "note", texte: note \}\)\)\) \{\s*noteEchouee = "code personnel non saisi pour la note\.";/);
});

// F4 : le formulaire devis lie chaque erreur a son champ (remise et TVA de
// ligne, remise globale, delai, acompte) et focalise le premier champ
// fautif dans l'ordre du DOM ; le total au-dela du plafond `chiffrer` est
// bloque avant l'envoi plutot qu'apres la creation du brouillon.
test("F4 : erreurs devis par champ avec focus premier champ fautif", () => {
  assert.match(source, /aria-invalid=\{erreursLignes\[index\]\.remise\}/);
  assert.match(source, /aria-invalid=\{erreursLignes\[index\]\.tva\}/);
  assert.match(source, /aria-invalid=\{remiseGlobaleInvalide\}/);
  assert.match(source, /aria-invalid=\{acompteInvalide\}/);
  assert.match(source, /aria-invalid=\{delaiInvalide\}/);
  assert.match(source, /`devis-remise-\$\{demande\.id\}-\$\{index\}`/);
  assert.match(source, /`devis-tva-\$\{demande\.id\}-\$\{index\}`/);
  assert.match(source, /`devis-prix-\$\{demande\.id\}-\$\{index\}`/);
  assert.match(source, /`devis-quantite-\$\{demande\.id\}-\$\{index\}`/);
  assert.match(source, /document\.getElementById\(`devis-remise-globale-\$\{demande\.id\}`\)\?\.focus\(\)/);
  assert.match(source, /document\.getElementById\(`devis-delai-\$\{demande\.id\}`\)\?\.focus\(\)/);
  assert.match(source, /document\.getElementById\(`devis-acompte-\$\{demande\.id\}`\)\?\.focus\(\)/);
  assert.match(source, /analyse\.total_cents > 2_000_000_000/);
  assert.doesNotMatch(source, /aria-invalid=\{analyse\.erreur !== null\}/);
});

// D1 : une seule action primaire pleine largeur selon le statut, les
// autres restent secondaires ; les handlers ne changent pas.
test("D1 : action primaire pleine largeur derivee du statut", () => {
  assert.match(source, /demande\.status === "nouvelle" && raisonDevis === null\s*\?\s*"creer"/);
  assert.match(source, /demande\.devis_statut === "envoye"\s*\?\s*"accepter"/);
  assert.match(source, /peutMarquerPayee\s*\?\s*"marquer_payee"/);
  assert.match(source, /demande\.status === "en_cours"[\s\S]*?"livrer"/);
  assert.match(source, /styles\.actionPrimaire/);
});
