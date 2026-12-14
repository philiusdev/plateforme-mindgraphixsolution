import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const devis = lire("../components/admin-agency-devis.tsx");

function segment(debutMarqueur, finMarqueur) {
  const debut = devis.indexOf(debutMarqueur);
  assert.ok(debut >= 0, `marqueur introuvable : ${debutMarqueur}`);
  const fin = devis.indexOf(finMarqueur, debut);
  assert.ok(fin > debut, `fin introuvable apres : ${debutMarqueur}`);
  return devis.slice(debut, fin);
}

test("decision : second radio refus, motif obligatoire quand refus, faute effacee a la saisie, maxLength alignes", () => {
  assert.match(devis, /Le client refuse/);
  assert.match(devis, /onChange=\{\(\) => setAccepte\(false\)\}/);
  assert.match(devis, /checked=\{!accepte\}/);

  const decision = segment("async function enregistrerDecision()", "// Colonnes enrichies");
  assert.match(decision, /if \(accepte && !signataire\.trim\(\)\) \{/);
  assert.match(decision, /if \(!accepte && !motif\.trim\(\)\) \{\s+setFauteDecision\("Indiquez le motif du refus\."\)/);
  assert.match(decision, /devis-motif-\$\{devisId\}`\)\?\.focus\(\)/);

  // fauteDecision effacee a la saisie des deux champs texte.
  assert.match(devis, /setSignataire\(e\.target\.value\);[\s\S]{0,80}setFauteDecision\(null\)/);
  assert.match(devis, /setMotif\(e\.target\.value\);?[\s\S]{0,80}setFauteDecision\(null\)/);

  assert.match(devis, /id=\{`devis-signataire-\$\{devisId\}`\}[\s\S]{0,400}maxLength=\{120\}/);
  assert.match(devis, /id=\{`devis-motif-\$\{devisId\}`\}[\s\S]{0,400}maxLength=\{1000\}/);
});

test("facture du devis : etats decision/encaisser distincts, facture du contrat (pas factures[0]), aiguillage sans facture", () => {
  assert.match(devis, /useState<"envoyer" \| "decision" \| "encaisser" \| "emettre-facture" \| "relance-devis" \| "relance-facture" \| null>/);
  assert.match(devis, /setConfirmer\("decision"\)/);
  assert.match(devis, /confirmer === "decision" && devis\.status === "envoye"/);
  assert.match(devis, /confirmer === "encaisser" && factureEmise/);
  assert.doesNotMatch(devis, /confirmer === "encaisser" && devis\.status === "envoye"/);
  assert.doesNotMatch(devis, /setConfirmer\("encaisser"\)[\s\S]{0,200}Enregistrer la décision du client/);

  const typeFacture = devis.slice(devis.indexOf("type Facture ="), devis.indexOf("};", devis.indexOf("type Facture =")));
  assert.match(typeFacture, /contract_id: string/);
  assert.match(typeFacture, /currency: string/);
  assert.match(typeFacture, /due_at: string \| null/);

  assert.match(devis, /factures\.find\(\(facture\) => facture\.contract_id === contrat\.id\)/);
  assert.doesNotMatch(devis, /factures\[0\]/);
  assert.match(devis, /Aucune facture pour ce contrat/);
});

test("duplication : le detail est remonte par key sur l'identifiant ouvert", () => {
  assert.match(devis, /<DevisDetail\s+key=\{ouvert\}/);
});

test("emission : Confirmation avec echeance 15 jours, due_at affichee (echue si passee), autres factures comptees", () => {
  assert.match(devis, /setConfirmer\("emettre-facture"\)/);
  assert.match(devis, /confirmer === "emettre-facture" && contrat/);
  assert.match(devis, /description="[^"]*échéance à 15 jours[^"]*"/);
  assert.match(devis, /appeler\(`\/api\/admin\/agency\/contrats\/\$\{contrat\.id\}\/facture`, "POST", \{ jours_echeance: 15 \}, "facture"\)/);
  assert.match(devis, /factureEmise\.due_at/);
  assert.match(devis, /échue/);
  assert.match(devis, /autres factures/);
  assert.match(devis, /factureEmise\.currency/);
});

test("annulation step-up : message orange explicite aux sites envoyer et relancer", () => {
  const appeler = segment("async function appeler(", "async function relancer(");
  assert.match(appeler, /if \(clef === "envoyer"\) ajouter\("orange", "Annulé : rien n’a été envoyé\."\)/);
  const relancer = segment(
    'async function relancer(chemin: string, clef: "relance-devis" | "relance-facture")',
    "async function actualiserDetail()",
  );
  assert.match(relancer, /if \(estAnnulationStepUp\(reponse\)\) \{\s+ajouter\("orange", "Annulé : rien n’a été envoyé\."\)/);
});

test("tiroir redesign : demandeur du devis en en-tete, zones libellees, une action pleine, relances desambiguisees, totaux en dl", () => {
  // Bloc demandeur : lu dans le devis (detail backend), replis defensifs,
  // chaque champ affiche seulement quand il est renvoye.
  assert.match(devis, /devis\.demande\?\.requester_name/);
  assert.match(devis, /devis\.demande\?\.requester_email/);
  assert.match(devis, /devis\.demande\?\.requester_phone/);
  assert.match(devis, /className=\{styles\.titreSection\}>Demandeur<\/h3>/);
  assert.match(devis, /<dt>E-mail<\/dt>/);

  // Une seule zone d'action pleine (bouton primaire par defaut), puis les
  // zones transmission et decision distinctes, libellees simplement.
  assert.match(devis, /className=\{styles\.actionPrincipale\}/);
  assert.match(devis, /<h3 className=\{styles\.zoneTitre\}>Partager et copier<\/h3>/);
  assert.match(devis, /<h3 className=\{styles\.zoneTitre\}>Décision et relances<\/h3>/);

  // Doublons « Relancer » desambiguises, aucun libelle bare ne subsiste.
  assert.match(devis, /"Relancer le devis"/);
  assert.match(devis, /"Relancer la facture"/);
  assert.doesNotMatch(devis, /: "Relancer"/);

  // Totaux et conditions en definition list, notes en zone separee.
  assert.match(devis, /<h3 className=\{styles\.titreSection\}>Totaux et conditions<\/h3>\s*<dl className=\{styles\.dl\}>/);
  assert.doesNotMatch(devis, /<p>Sous-total :/);
  assert.match(devis, /className=\{styles\.notes\}/);
  assert.match(devis, /<h3 className=\{styles\.titreSection\}>Notes<\/h3>/);

  // Contrat et facture en cartes sobres.
  assert.match(devis, /className=\{styles\.carteDocument\}/);
});

test("en-tete : Cree le si brouillon, Total TTC libelle sans double total, raison visible a 0 ligne, tiroir wide", () => {
  assert.match(devis, /status === "brouillon" \? `Créé le /);
  assert.match(devis, /Émis le /);
  assert.match(devis, /<p className=\{styles\.detailTotal\}>\s*Total TTC :/);
  assert.equal((devis.match(/Total TTC/g) ?? []).length, 1);
  assert.match(devis, /aucune ligne[\s\S]{0,200}Dupliquer et Envoyer au client sont indisponibles/);
  assert.match(devis, /<Drawer open size="wide"/);
});
