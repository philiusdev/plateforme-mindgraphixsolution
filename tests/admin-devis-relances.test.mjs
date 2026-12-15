import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  messageRefusRelance,
  messageRelanceDetaillee,
} from "../components/admin/relance-facture.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const devis = lire("../components/admin-agency-devis.tsx");
const relaisFacture = lire("../app/api/admin/agency/factures/[id]/relance/route.ts");
const relaisDevis = lire("../app/api/admin/agency/devis/[id]/relance/route.ts");

function handlerRelancer() {
  const debut = devis.indexOf('async function relancer(chemin: string, clef: "relance-devis" | "relance-facture")');
  assert.ok(debut >= 0, "handler relancer introuvable");
  return devis.slice(debut, devis.indexOf("async function actualiserDetail()", debut));
}

test("le succes detaille rend le nombre de destinataires et la date envoyee_le", () => {
  const message = messageRelanceDetaillee({
    ok: true,
    facture_prestation_id: "f1",
    destinataires: ["a@exemple.fr", "b@exemple.fr"],
    envoyee_le: "2026-12-13T10:30:00.000Z",
  });
  assert.match(message, /^Relance envoyée à 2 destinataires le .*2026.*\.$/);
  assert.match(
    messageRelanceDetaillee({ ok: true, destinataires: 1, envoyee_le: "2026-12-13T10:30:00.000Z" }),
    /^Relance envoyée à 1 destinataire le /,
  );
  assert.equal(messageRelanceDetaillee({ ok: true }), "Relance envoyée.");
  // Aucun succes sans ok:true, jamais un message invente.
  assert.equal(messageRelanceDetaillee({ ok: false, destinataires: ["a@exemple.fr"] }), null);
  assert.equal(messageRelanceDetaillee(null), null);
  assert.equal(messageRelanceDetaillee({}), null);
});

test("les refus du backend (fenetre 24 h, adresse introuvable, mail absent) s'affichent tels quels", () => {
  assert.equal(
    messageRefusRelance(
      { error: "Relance déjà envoyée il y a moins de 24 heures, le 12/12/2026.", code: "RELANCE_DEJA_ENVOYEE" },
      409,
    ),
    "Relance déjà envoyée il y a moins de 24 heures, le 12/12/2026.",
  );
  assert.equal(
    messageRefusRelance({ error: { code: "ADRESSE_EMAIL_INTROUVABLE", message: "Aucune adresse e-mail." } }, 409),
    "Aucune adresse e-mail.",
  );
  const repli = messageRefusRelance(null, 503);
  assert.match(repli, /n’a pas été envoyée \(code 503\)/);
  assert.doesNotMatch(repli, /Relance envoyée/);
});

test("relais facture de prestation : billing.manage, step-up console, puis proxyAdmin vers mgs", () => {
  assert.match(relaisFacture, /export async function POST\(/);
  assert.doesNotMatch(relaisFacture, /export async function (GET|PATCH|PUT|DELETE)\(/);
  assert.match(relaisFacture, /requirePlatformPermission\(request, "billing\.manage"\)/);
  assert.match(relaisFacture, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(
    relaisFacture,
    /proxyAdmin\(request, \{\s+chemin: `\/v1\/admin\/agency\/factures\/\$\{encodeURIComponent\(id\)\}\/relance`,\s+\}\)/,
  );
  const garde = relaisFacture.indexOf('requirePlatformPermission(request, "billing.manage")');
  const stepUp = relaisFacture.indexOf("await exigerReauthentification(request, authorization.email)");
  const relais = relaisFacture.indexOf("proxyAdmin(request");
  assert.ok(garde >= 0 && stepUp > garde && relais > stepUp, "garde puis step-up puis relais");
  assert.doesNotMatch(relaisFacture, /getAdminClient|supabase|journaliserAction/);
});

test("relais devis : agency.manage, step-up console, puis proxyAdmin vers mgs", () => {
  assert.match(relaisDevis, /export async function POST\(/);
  assert.doesNotMatch(relaisDevis, /export async function (GET|PATCH|PUT|DELETE)\(/);
  assert.match(relaisDevis, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(relaisDevis, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(
    relaisDevis,
    /proxyAdmin\(request, \{\s+chemin: `\/v1\/admin\/agency\/devis\/\$\{encodeURIComponent\(id\)\}\/relance`,\s+\}\)/,
  );
  const garde = relaisDevis.indexOf('requirePlatformPermission(request, "agency.manage")');
  const stepUp = relaisDevis.indexOf("await exigerReauthentification(request, authorization.email)");
  const relais = relaisDevis.indexOf("proxyAdmin(request");
  assert.ok(garde >= 0 && stepUp > garde && relais > stepUp, "garde puis step-up puis relais");
  assert.doesNotMatch(relaisDevis, /getAdminClient|supabase|journaliserAction/);
});

test("bouton Relancer du devis : statut envoye seul (aucune garde de date), garde agency.manage", () => {
  assert.match(
    devis,
    /\{devis\.status === "envoye" \? \(\s*<Bouton[\s\S]*?setConfirmer\("relance-devis"\)/,
  );
  assert.match(
    devis,
    /disabled=\{occupe !== null \|\| lecturePerimee \|\| !peutGerer\}\s+title=\{titreLectureSeuleAgence\}\s+onClick=\{\(\) => setConfirmer\("relance-devis"\)\}/,
  );
  assert.match(devis, /titreLectureSeuleAgence = peutGerer \? undefined : "Lecture seule : le droit de gestion de l’agence est requis\."/);
  assert.match(devis, /occupe === "relance-devis" \? "Relance en cours…" : "Relancer le devis"/);
  // La date de validite ne masque pas le bouton : seul le statut le conditionne.
  assert.doesNotMatch(devis, /valid_until[\s\S]{0,200}relance-devis/);
});

test("bouton Relancer de la facture de prestation : statut emise seul, garde billing.manage", () => {
  assert.match(
    devis,
    /\{factureEmise && factureEmise\.status === "emise" \? \(\s*<Bouton[\s\S]*?setConfirmer\("relance-facture"\)/,
  );
  assert.match(
    devis,
    /disabled=\{occupe !== null \|\| lecturePerimee \|\| !peutFacturer\}\s+title=\{titreLectureSeuleFacturation\}\s+onClick=\{\(\) => setConfirmer\("relance-facture"\)\}/,
  );
  assert.match(devis, /titreLectureSeuleFacturation = peutFacturer \? undefined : "Lecture seule : le droit de facturation est requis\."/);
  assert.match(devis, /occupe === "relance-facture" \? "Relance en cours…" : "Relancer la facture"/);
});

test("les deux relances passent par Confirmation puis le rejeu step-up, jamais un fetch direct", () => {
  assert.match(
    devis,
    /<Confirmation\s+ouvert\s+titre=\{`Relancer le devis \$\{devis\.number\} \?`\}[\s\S]*?libelleConfirmer="Envoyer la relance"[\s\S]*?enCours=\{occupe === "relance-devis"\}[\s\S]*?relancer\(`\/api\/admin\/agency\/devis\/\$\{devisId\}\/relance`, "relance-devis"\)/,
  );
  assert.match(
    devis,
    /<Confirmation\s+ouvert\s+titre=\{`Relancer la facture de prestation \$\{factureEmise\.number\} \?`\}[\s\S]*?libelleConfirmer="Envoyer la relance"[\s\S]*?enCours=\{occupe === "relance-facture"\}[\s\S]*?relancer\(`\/api\/admin\/agency\/factures\/\$\{factureEmise\.id\}\/relance`, "relance-facture"\)/,
  );
  const handler = handlerRelancer();
  assert.match(handler, /fetchAvecReauthentification\(chemin, \{ method: "POST" \}\)/);
  assert.match(handler, /if \(estAnnulationStepUp\(reponse\)\) \{/);
  assert.equal((devis.match(/fetchAvecReauthentification\(chemin, \{ method: "POST" \}\)/g) ?? []).length, 1);
  // Les seuls appels de relance sont les deux confirmations, via le handler step-up.
  assert.equal((devis.match(/\/relance`/g) ?? []).length, 2);
  assert.doesNotMatch(devis, /fetch\([^\n]*relance/);
  assert.doesNotMatch(devis, /\/v1\/admin\/agency\/(devis|factures)/);
});

test("un refus ne produit jamais le message de succes, un succes relit le devis par le GET existant", () => {
  const handler = handlerRelancer();
  assert.match(handler, /if \(!reponse\.ok\) \{\s+const texteRefus = messageRefusRelance\(corps, reponse\.status\);\s+ajouter\("rouge", texteRefus, lienSiSessionExpiree\(texteRefus\)\);/);
  assert.match(handler, /const message = messageRelanceDetaillee\(corps\);/);
  assert.match(handler, /if \(!message\) \{\s+const texteRefus = messageRefusRelance\(corps, reponse\.status\);\s+ajouter\("rouge", texteRefus, lienSiSessionExpiree\(texteRefus\)\);/);
  const indiceRefus = handler.indexOf('ajouter("rouge", texteRefus,');
  const indiceSucces = handler.indexOf('ajouter("vert", message)');
  assert.ok(indiceRefus >= 0 && indiceSucces > indiceRefus, "le refus precede le succes");
  assert.match(handler, /ajouter\("vert", message\);\s+try \{\s+await relire\(\);\s+await onRappele\(\);/);
  // Aucun statut local invente dans le handler : la relecture GET fait foi.
  assert.doesNotMatch(handler, /setDetail|detail\.devis\.status|factureEmise\.status =/);
  // Gardes refusees en amont meme si le handler etait appele directement.
  assert.match(handler, /if \(clef === "relance-devis" && !peutGerer\) return;/);
  assert.match(handler, /if \(clef === "relance-facture" && !peutFacturer\) return;/);
});
