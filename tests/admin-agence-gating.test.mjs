import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { roleAutorisePermission } from "../lib/permissions-administration.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

/** Tranche d'une route console pour un export de methode donne. */
function trancheMethode(source, methode) {
  const debut = source.indexOf(`export async function ${methode}`);
  assert.notEqual(debut, -1, `export ${methode} introuvable`);
  const suivant = source.indexOf("export async function", debut + 1);
  return suivant === -1 ? source.slice(debut) : source.slice(debut, suivant);
}

test("matrice des routes agence : permission exigee par geste, relue dans les gardes console", () => {
  const requests = lire("../app/api/admin/agency/requests/route.ts");
  assert.match(trancheMethode(requests, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  const patchRequests = trancheMethode(requests, "PATCH");
  assert.match(patchRequests, /requirePlatformPermission\(request, "agency\.manage"\)/);
  // Step-up console pour les actions a montant et les gestes terminaux
  // (refuser, annuler, livrer, archiver) ; mettre_en_cours et note restent
  // en un clic, comme cote mgs-vps.
  assert.match(patchRequests, /actionExigeCodePersonnel\(action\)/);
  assert.match(patchRequests, /exigerReauthentification\(request, authorization\.email\)/);
  const validation = lire("../lib/agency-validation.ts");
  assert.match(validation, /ACTIONS_ENGAGEANT_UN_MONTANT = \["chiffrer", "accepter", "marquer_payee"\]/);
  assert.match(validation, /ACTIONS_EXIGEANT_CODE_PERSONNEL = \[\.\.\.ACTIONS_ENGAGEANT_UN_MONTANT, "refuser", "annuler", "livrer", "archiver"\]/);

  const requestParId = lire("../app/api/admin/agency/requests/[id]/route.ts");
  assert.match(trancheMethode(requestParId, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(trancheMethode(requestParId, "PATCH"), /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(trancheMethode(requestParId, "PATCH"), /actionExigeCodePersonnel\(action\)/);

  const messages = lire("../app/api/admin/agency/demandes/[id]/messages/route.ts");
  assert.match(trancheMethode(messages, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(trancheMethode(messages, "POST"), /requirePlatformPermission\(request, "agency\.manage"\)/);

  const devis = lire("../app/api/admin/agency/devis/route.ts");
  assert.match(trancheMethode(devis, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(trancheMethode(devis, "POST"), /requirePlatformPermission\(request, "agency\.manage"\)/);

  const devisParId = lire("../app/api/admin/agency/devis/[id]/route.ts");
  assert.match(trancheMethode(devisParId, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(trancheMethode(devisParId, "PATCH"), /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(trancheMethode(devisParId, "POST"), /requirePlatformPermission\(request, "agency\.manage"\)/);

  const config = lire("../app/api/admin/agency/config/route.ts");
  assert.match(trancheMethode(config, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  const patchConfig = trancheMethode(config, "PATCH");
  assert.match(patchConfig, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(patchConfig, /exigerReauthentification\(request, authorization\.email\)/);

  const suivi = lire("../app/api/admin/suivi/route.ts");
  assert.match(trancheMethode(suivi, "GET"), /requirePlatformPermission\(request, "dossier_tracking\.view"\)/);
  assert.match(trancheMethode(suivi, "PUT"), /requirePlatformPermission\(request, "dossier_tracking\.manage"\)/);
});

test("la lecture de signature de contrat exige agency.view, puis relaie un GET sans mutation", () => {
  const signature = lire("../app/api/admin/agency/contrats/[id]/signature/route.ts");
  const get = trancheMethode(signature, "GET");
  assert.match(get, /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(get, /proxyAdmin\(request, \{\s+chemin: `\/v1\/admin\/agency\/contrats\/\$\{encodeURIComponent\(id\)\}\/signature`,\s+\}\)/);
  assert.ok(get.indexOf('requirePlatformPermission(request, "agency.view")') < get.indexOf("await context.params"));
  assert.doesNotMatch(signature, /export async function (POST|PATCH|PUT|DELETE)\(/);
  assert.equal(roleAutorisePermission("read_only", "agency.view"), true);
  assert.equal(roleAutorisePermission("support", "agency.view"), false);
});

test("facturation agence : emission et encaissement exigent billing.manage, pas agency.manage", () => {
  const emission = lire("../app/api/admin/agency/contrats/[id]/facture/route.ts");
  assert.match(trancheMethode(emission, "POST"), /requirePlatformPermission\(request, "billing\.manage"\)/);

  const facture = lire("../app/api/admin/agency/factures/[id]/route.ts");
  assert.match(trancheMethode(facture, "GET"), /requirePlatformPermission\(request, "billing\.view"\)/);
  assert.match(trancheMethode(facture, "PATCH"), /requirePlatformPermission\(request, "billing\.manage"\)/);

  const abonnements = lire("../app/api/admin/agency/abonnements/route.ts");
  assert.match(trancheMethode(abonnements, "GET"), /requirePlatformPermission\(request, "billing\.view"\)/);
  assert.doesNotMatch(abonnements, /export async function (POST|PATCH|PUT|DELETE)/);
});

test("roles : accounting garde billing.manage sans agency.manage, read_only n'a aucun droit d'ecriture", () => {
  assert.equal(roleAutorisePermission("accounting", "billing.manage"), true);
  assert.equal(roleAutorisePermission("accounting", "agency.manage"), false);
  assert.equal(roleAutorisePermission("accounting", "dossier_tracking.manage"), false);
  assert.equal(roleAutorisePermission("read_only", "agency.view"), true);
  assert.equal(roleAutorisePermission("read_only", "agency.manage"), false);
  assert.equal(roleAutorisePermission("read_only", "billing.manage"), false);
  assert.equal(roleAutorisePermission("read_only", "dossier_tracking.manage"), false);
  assert.equal(roleAutorisePermission("support", "dossier_tracking.manage"), true);
  assert.equal(roleAutorisePermission("support", "agency.manage"), false);
  for (const permission of ["agency.manage", "billing.manage", "dossier_tracking.manage"]) {
    assert.equal(roleAutorisePermission("owner", permission), true, `owner ${permission}`);
    assert.equal(roleAutorisePermission("administrator", permission), true, `administrator ${permission}`);
  }
});

test("tableau de bord : les trois permissions sont calculees depuis admin_role et transmises au panneau agence et au canal agence de Messages", () => {
  const dashboard = lire("../components/admin-dashboard.tsx");
  const panneau = dashboard.slice(dashboard.indexOf("<AdminAgencyPanel"));
  const bloc = panneau.slice(0, panneau.indexOf("/>"));
  assert.match(bloc, /peutGerer=\{roleAutorisePermission\(dashboard\.admin_role, "agency\.manage"\)\}/);
  assert.match(bloc, /peutFacturer=\{roleAutorisePermission\(dashboard\.admin_role, "billing\.manage"\)\}/);
  assert.match(bloc, /peutGererSuivi=\{roleAutorisePermission\(dashboard\.admin_role, "dossier_tracking\.manage"\)\}/);

  const panneauAgence = lire("../components/admin-agency.tsx");
  // La file des demandes ne vit plus dans « Mon agence » : elle est le canal
  // « Demandes agence » de l'inbox Messages, garde par les memes permissions
  // calculees plus haut et transmises par le tableau de bord.
  assert.doesNotMatch(panneauAgence, /AdminAgencyRequests/);
  const inbox = lire("../components/admin/panneau-demandes.tsx");
  assert.match(inbox, /<AdminAgencyRequests[\s\S]*?peutGerer=\{peutGererAgenceEffectif\}[\s\S]*?peutGererSuivi=\{peutGererSuiviEffectif\}[\s\S]*?demandeRechercheId=\{demandeAgenceRechercheId\}/);
  assert.match(inbox, /const peutVoirAgence = roleAutorisePermission\(role, "agency\.view"\);/);
  assert.match(dashboard, /peutGererAgence=\{roleAutorisePermission\(dashboard\.admin_role, "agency\.manage"\)\}/);
  assert.match(dashboard, /peutGererSuivi=\{roleAutorisePermission\(dashboard\.admin_role, "dossier_tracking\.manage"\)\}/);
  assert.match(panneauAgence, /<AdminAgencyDevis peutGerer=\{peutGerer\} peutFacturer=\{peutFacturer\} peutGererSuivi=\{peutGererSuivi\} devisAOuvrir=\{devisCreeId\} \/>/);
  assert.match(panneauAgence, /<AdminAgencyConfig confirmer=\{confirmer\} peutGerer=\{peutGerer\} \/>/);
  assert.match(panneauAgence, /peutGerer=\{peutGerer\}\s*\n\s*peutGererSuivi=\{peutGererSuivi\}/);
});

test("demandes : transitions et archivage desactives avec raison sans agency.manage, lectures conservees", () => {
  const demandes = lire("../components/admin-agency-requests.tsx");
  assert.match(demandes, /Lecture seule : les transitions des demandes et leur archivage exigent le droit de gestion de l’agence\./);
  for (const action of ["accepter", "mettre_en_cours", "marquer_payee", "refuser", "annuler"]) {
    assert.match(
      demandes,
      new RegExp(`disabled=\\{enTraitement \\|\\| !peutGerer\\} title=\\{titreLectureSeule\\} onClick=\\{\\(\\) => ouvrirFormulaire\\(demande, "${action}"\\)\\}`),
      `bouton ${action}`,
    );
  }
  // Le chiffrage simple a disparu : la creation du devis en lignes prend sa
  // place, avec la meme garde agency.manage.
  assert.doesNotMatch(demandes, /ouvrirFormulaire\(demande, "chiffrer"\)/);
  assert.match(
    demandes,
    /disabled=\{enTraitement \|\| !peutGerer\} title=\{titreLectureSeule\} onClick=\{\(\) => ouvrirFormulaireDevis\(demande\)\}>\s*Créer un devis/,
  );
  assert.match(demandes, /disabled=\{enTraitement \|\| !peutGerer \|\| !livrable\}/);
  assert.match(demandes, /disabled=\{enTraitement \|\| !peutGerer\}\s*\n\s*title=\{titreLectureSeule\}/);
  // Refonte Messages : le fil est en ligne dans la colonne de droite, pas
  // dans un tiroir. La derivation `ouvertAuMontage` est inchangee ; `actif`
  // (conversation selectionnee) porte le chargement du fil en ligne.
  assert.match(demandes, /<MessagesDemandeAdmin demandeId=\{demande\.id\} reference=\{demande\.reference\} peutGerer=\{peutGerer\} ouvertAuMontage=\{demandeRechercheId === demande\.id \|\| \(demande\.client_attend_reponse === true && demande\.id === selectionIdEffective\)\} actif=\{demande\.id === selectionIdEffective\} onMessagesActualises=\{relancerApresMessages\} \/>/);
  assert.match(demandes, /lectureSeule=\{!peutGererSuivi\}/);
  // Lectures conservees pour les roles en lecture seule.
  assert.match(demandes, /aria-label=\{`Voir l’historique de la demande/);
  assert.match(demandes, /fetch\(`\$\{URL_DEMANDES\}\/\$\{id\}`/);
});

test("messages de demande : envoi desactive sans agency.manage, conversation toujours lisible", () => {
  const messages = lire("../components/admin-agency-messages.tsx");
  assert.match(messages, /disabled=\{!peutGerer\}/);
  assert.match(messages, /title=\{titreLectureSeule\}/);
  assert.match(messages, /disabled=\{envoi \|\| !peutGerer \|\| contenu\.trim\(\) === ""\}/);
  assert.match(messages, /Lecture seule : répondre au client exige le droit de gestion de l’agence\. La conversation reste consultable\./);
  // Le bouton « Messages avec le client » et son tiroir ont disparu avec la
  // refonte inline : le composer est toujours present dans le fil de la
  // conversation selectionnee, libelle « Répondre au client » inchange.
  assert.match(messages, /<label htmlFor=\{idChamp\}>Répondre au client<\/label>/);
  assert.doesNotMatch(messages, /<Drawer/);
});

test("devis : envoi et decision sous agency.manage, emission et encaissement de facture sous billing.manage", () => {
  const devis = lire("../components/admin-agency-devis.tsx");
  assert.match(devis, /disabled=\{lignes\.length === 0 \|\| occupe !== null \|\| lecturePerimee \|\| !peutGerer\}/);
  assert.match(devis, /disabled=\{occupe !== null \|\| lecturePerimee \|\| !peutGerer\} title=\{titreLectureSeuleAgence\}/);
  assert.match(devis, /disabled=\{occupe !== null \|\| !peutGerer\} title=\{titreLectureSeuleAgence\}/);
  // Les gestes de facturation dependent de peutFacturer, jamais de peutGerer :
  // un role accounting (billing.manage sans agency.manage) les garde actifs.
  // Emission, encaissement et relance de la facture de prestation.
  const facturations = [...devis.matchAll(/disabled=\{occupe !== null \|\| lecturePerimee \|\| !peutFacturer\}/g)];
  assert.equal(facturations.length, 3, "emission, encaissement et relance gates par billing.manage");
  assert.match(devis, /titreLectureSeuleFacturation/);
  assert.match(devis, /Émettre la facture/);
  assert.match(devis, /Enregistrer l’encaissement/);
  // Endpoints inchanges pour les roles autorises.
  assert.match(devis, /`\/api\/admin\/agency\/contrats\/\$\{contrat\.id\}\/facture`, "POST"/);
  assert.match(devis, /`\/api\/admin\/agency\/factures\/\$\{factureEmise\.id\}`, "PATCH"/);
  assert.match(devis, /`\/api\/admin\/agency\/devis\/\$\{devisId\}`, "PATCH"/);
  assert.match(devis, /`\/api\/admin\/agency\/devis\/\$\{devisId\}`, "POST"/);
  assert.equal([...devis.matchAll(/lectureSeule=\{!peutGererSuivi\}/g)].length, 3);
});

test("configuration : le fieldset couvre les ecritures, jamais les lectures (Actualiser, reessai)", () => {
  const config = lire("../components/admin-agency-config.tsx");
  assert.match(config, /<fieldset disabled=\{!peutGerer\}/);
  assert.match(config, /Lecture seule : les modifications de la configuration exigent le droit de gestion de l’agence\./);
  const ouvertureFieldset = config.indexOf("<fieldset disabled={!peutGerer}");
  const actualiser = config.indexOf("{chargement ? \"Lecture en cours…\" : \"Actualiser\"}");
  const fermetureFieldset = config.indexOf("</fieldset>", ouvertureFieldset);
  const fermeturePanneau = config.indexOf("</PanneauConsole>", fermetureFieldset);
  assert.ok(actualiser !== -1 && actualiser < ouvertureFieldset, "Actualiser est rendu avant le fieldset desactive");
  assert.ok(fermetureFieldset !== -1 && fermetureFieldset < fermeturePanneau, "le fieldset se ferme dans le panneau");
});

test("offres : creation et edition desactivees sans agency.manage, suivi sous dossier_tracking.manage", () => {
  const panneau = lire("../components/admin-agency.tsx");
  assert.match(panneau, /Lecture seule : les offres exigent le droit de gestion de l’agence\./);
  assert.match(panneau, /<button className="ui-bouton" disabled=\{busy \|\| !peutGerer\} title=\{titreLectureSeule\} type="submit">\{busy \? "Ajout…" : "Ajouter l’offre"\}<\/button>/);
  assert.match(panneau, /disabled=\{busy \|\| !peutGerer \|\| isFirst\}/);
  assert.match(panneau, /disabled=\{busy \|\| !peutGerer \|\| isLast\}/);
  assert.match(panneau, /disabled=\{busy \|\| !peutGerer\}\s*\n\s*title=\{titreLectureSeule\}/);
  assert.match(panneau, /lectureSeule=\{!peutGererSuivi\}/);
  // Le relais generique ne porte que dashboard.view cote console : la permission
  // du kind `offer` est appliquee par mgs-vps (`agency.manage`), le dashboard
  // transmet donc peutGerer au panneau (teste ci-dessus).
  const relais = lire("../app/api/admin/route.ts");
  assert.match(trancheMethode(relais, "POST"), /requirePlatformPermission\(request, "dashboard\.view"\)/);
  assert.match(panneau, /kind: "offer"/);
});

test("abonnements : panneau en lecture seule, aucun geste d'ecriture a gater", () => {
  const abonnements = lire("../components/admin-agency-abonnements.tsx");
  assert.doesNotMatch(abonnements, /fetchAvecReauthentification|method:\s*"(POST|PATCH|PUT|DELETE)"/);
  assert.match(abonnements, /fetch\(URL_ABONNEMENTS, \{ cache: "no-store" \}\)/);
  assert.match(abonnements, /"Actualiser"/);
});

test("panneau demandes (support) : gardes inchangees et coherentes avec les routes", () => {
  const panneau = lire("../components/admin/panneau-demandes.tsx");
  assert.match(panneau, /peutGererSupport = roleAutorisePermission\(role, "support\.manage"\)/);
  assert.match(panneau, /peutTransfererAgence = roleAutorisePermission\(role, "agency\.manage"\)/);
  assert.match(panneau, /lectureSeule=\{!peutGererSupport\}/);
  const convert = lire("../app/api/admin/leads/convert/route.ts");
  assert.match(trancheMethode(convert, "POST"), /requirePlatformPermission\(request, "agency\.manage"\)/);
});
