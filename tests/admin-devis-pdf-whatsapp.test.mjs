import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.MGS_API_URL = "https://api.test";

const { proxyAdmin } = await import("../lib/mgs-api/admin-proxy.ts");
const { construireLienWhatsAppDevis, messageErreurPdf, messageNotificationEnvoiDevis, nomFichierPdfDevis } = await import(
  "../components/admin/devis-transmission.ts"
);

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const devis = lire("../components/admin-agency-devis.tsx");
const relaisPdf = lire("../app/api/admin/agency/devis/[id]/pdf/route.ts");

function remplacerFetch(implementation) {
  const original = globalThis.fetch;
  globalThis.fetch = implementation;
  return () => {
    globalThis.fetch = original;
  };
}

test("WhatsApp : aucun numero ou numero illisible = null, jamais un lien wa.me sans cible", () => {
  const base = { numero: "DEV-2026-001", montantTexte: "1 500 000 FCFA" };
  assert.equal(construireLienWhatsAppDevis({ ...base, telephone: null }), null);
  assert.equal(construireLienWhatsAppDevis({ ...base, telephone: undefined }), null);
  assert.equal(construireLienWhatsAppDevis({ ...base, telephone: "" }), null);
  assert.equal(construireLienWhatsAppDevis({ ...base, telephone: "123" }), null);
  assert.equal(construireLienWhatsAppDevis({ ...base, telephone: "abc" }), null);
});

test("WhatsApp : numero nettoye en chiffres, message sobre sur une ligne avec nom, numero et montant", () => {
  const lien = construireLienWhatsAppDevis({
    telephone: "+226 70 12 34 56",
    nom: "Awa Diallo",
    numero: "DEV-2026-001",
    montantTexte: "1 500 000 FCFA",
  });
  assert.ok(lien.startsWith("https://wa.me/22670123456?text="), lien);
  assert.doesNotMatch(lien, /[+\s]/);
  const message = decodeURIComponent(lien.split("?text=")[1]);
  assert.equal(message, "Bonjour Awa Diallo, votre devis DEV-2026-001 d’un montant de 1 500 000 FCFA est prêt.");
  assert.doesNotMatch(message, /[\r\n]/);
});

test("WhatsApp : sans nom ni montant, salutation et clause de montant omises sans trou", () => {
  const lien = construireLienWhatsAppDevis({
    telephone: "00226 70 12 34 56",
    nom: " ",
    numero: "DEV-2026-002",
    montantTexte: null,
  });
  assert.ok(lien.startsWith("https://wa.me/22670123456?text="), lien);
  const message = decodeURIComponent(lien.split("?text=")[1]);
  assert.equal(message, "Bonjour, votre devis DEV-2026-002 est prêt.");
});

test("WhatsApp : un saut de ligne dans le nom ne survit pas dans le message", () => {
  const lien = construireLienWhatsAppDevis({
    telephone: "70 12 34 56",
    nom: "Awa\nDiallo",
    numero: "DEV-3",
    montantTexte: "10 FCFA",
  });
  const message = decodeURIComponent(lien.split("?text=")[1]);
  assert.doesNotMatch(message, /[\r\n]/);
  assert.match(message, /Awa Diallo/);
});

test("PDF : le nom de fichier vient du Content-Disposition du backend, repli sur le numero du devis", () => {
  assert.equal(
    nomFichierPdfDevis('attachment; filename="devis-DEV-2026-001.pdf"', "DEV-2026-001"),
    "devis-DEV-2026-001.pdf",
  );
  assert.equal(nomFichierPdfDevis(null, "DEV/2026 001"), "devis-DEV-2026-001.pdf");
  assert.equal(nomFichierPdfDevis("", "DEV-1"), "devis-DEV-1.pdf");
});

test("PDF : le motif de refus suit l'enveloppe backend ou le relais, jamais un succes invente", () => {
  assert.equal(
    messageErreurPdf({ error: { code: "INTROUVABLE", message: "Devis introuvable." } }, 404),
    "Devis introuvable.",
  );
  assert.equal(messageErreurPdf({ error: "Le PDF est indisponible." }, 503), "Le PDF est indisponible.");
  assert.match(messageErreurPdf(null, 503), /code 503/);
  assert.match(messageErreurPdf({}, 404), /code 404/);
});

test("relais PDF : succes streame avec le Content-Disposition du backend preserve", async () => {
  const octets = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  let capture = null;
  const restaurer = remplacerFetch(async (url, init) => {
    capture = { url: String(url), init };
    return new Response(octets, {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": 'attachment; filename="devis-DEV-2026-001.pdf"',
      },
    });
  });
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/agency/devis/dev-1/pdf"),
      { chemin: "/v1/admin/agency/devis/dev-1/pdf", brut: true },
    );
    assert.equal(capture.url, "https://api.test/v1/admin/agency/devis/dev-1/pdf");
    assert.equal(reponse.status, 200);
    assert.match(reponse.headers.get("content-type"), /application\/pdf/);
    assert.equal(reponse.headers.get("content-disposition"), 'attachment; filename="devis-DEV-2026-001.pdf"');
    assert.deepEqual(new Uint8Array(await reponse.arrayBuffer()), octets);
  } finally {
    restaurer();
  }
});

test("relais PDF : une erreur du backend garde son statut et son corps JSON", async () => {
  const corpsBackend = { error: { code: "INTROUVABLE", message: "Devis introuvable." } };
  const restaurer = remplacerFetch(async () => Response.json(corpsBackend, { status: 404 }));
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/agency/devis/introuvable/pdf"),
      { chemin: "/v1/admin/agency/devis/introuvable/pdf", brut: true },
    );
    assert.equal(reponse.status, 404);
    assert.match(reponse.headers.get("content-type"), /application\/json/);
    assert.deepEqual(await reponse.json(), corpsBackend);
  } finally {
    restaurer();
  }
});

test("relais console du PDF : GET seul, garde agency.view, proxyAdmin brut vers mgs", () => {
  assert.match(relaisPdf, /export async function GET\(/);
  assert.doesNotMatch(relaisPdf, /export async function (POST|PATCH|PUT|DELETE)\(/);
  assert.match(relaisPdf, /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(
    relaisPdf,
    /proxyAdmin\(request, \{\s+chemin: `\/v1\/admin\/agency\/devis\/\$\{encodeURIComponent\(id\)\}\/pdf`,\s+brut: true,\s+\}\)/,
  );
  const garde = relaisPdf.indexOf('requirePlatformPermission(request, "agency.view")');
  const relais = relaisPdf.indexOf("proxyAdmin(request");
  assert.ok(garde >= 0 && relais > garde, "garde puis relais");
  assert.doesNotMatch(relaisPdf, /getAdminClient|supabase|journaliserAction/);
});

test("bouton PDF du tiroir : telecharge le relais, etat d'attente, erreur dans le patron du tiroir", () => {
  assert.match(devis, /fetch\(`\/api\/admin\/agency\/devis\/\$\{devisId\}\/pdf`, \{ cache: "no-store" \}\)/);
  assert.match(devis, /URL\.createObjectURL\(blob\)/);
  assert.match(devis, /nomFichierPdfDevis\(reponse\.headers\.get\("content-disposition"\), devis\.number\)/);
  assert.match(devis, /messageErreurPdf\(await reponse\.json\(\)\.catch\(\(\) => null\), reponse\.status\)/);
  assert.match(devis, /ajouter\("rouge", messageErreurPdf/);
  assert.match(devis, /chargement=\{occupe === "pdf"\}/);
  assert.match(devis, /occupe === "pdf" \? "Téléchargement…" : "Télécharger le PDF"/);
  // Meme garde que le detail (`agency.view` au relais) : jamais `peutGerer`.
  const boutonPdf = devis.slice(devis.indexOf('occupe === "pdf" ? "Téléchargement…"'));
  assert.doesNotMatch(boutonPdf.slice(0, 600), /peutGerer|titreLectureSeuleAgence/);
});

test("bouton WhatsApp du tiroir : lien seulement avec un numero connu, desactive avec motif sinon", () => {
  assert.match(devis, /construireLienWhatsAppDevis\(\{/);
  assert.match(devis, /requester_phone/);
  assert.match(devis, /requester_name/);
  assert.match(devis, /montantTexte: devis\.total_cents === null \? null : montant\(devis\.total_cents, devis\.currency\)/);
  assert.match(devis, /href=\{lienWhatsAppDevis\}/);
  assert.match(devis, /target="_blank"/);
  assert.match(
    devis,
    /disabled\s+title="Aucun numéro de téléphone n’est connu pour ce devis : la conversation WhatsApp ne peut pas être ouverte\."/,
  );
  // Aucun lien wa.me construit a la main dans le tiroir : le helper partage tranche.
  assert.doesNotMatch(devis, /wa\.me/);
  assert.equal((devis.match(/Envoyer par WhatsApp/g) ?? []).length, 2);
});

test("envoi du devis : la notification rendue suit notification_email_envoye et le destinataire renvoyes", () => {
  assert.deepEqual(
    messageNotificationEnvoiDevis({ notification_email_envoye: true, notification_destinataire: "client@exemple.fr" }),
    { ton: "vert", texte: "Devis envoyé : le client a été notifié à client@exemple.fr." },
  );
  const sansAdresse = messageNotificationEnvoiDevis({ notification_email_envoye: false, notification_destinataire: null });
  assert.equal(sansAdresse.ton, "orange");
  assert.match(sansAdresse.texte, /le client n’a pas été notifié par e-mail \(aucune adresse\)/);
  assert.doesNotMatch(sansAdresse.texte, /a été notifié à/);
  // Adresse resolue mais envoi non abouti : jamais « aucune adresse », jamais un succes.
  const avecAdresse = messageNotificationEnvoiDevis({ notification_email_envoye: false, notification_destinataire: "client@exemple.fr" });
  assert.equal(avecAdresse.ton, "orange");
  assert.match(avecAdresse.texte, /n’a pas été notifié par e-mail à client@exemple\.fr/);
  // Backend ancien sans les champs additifs : aucun message invente.
  assert.equal(messageNotificationEnvoiDevis({ devis: { id: "d1" } }), null);
  assert.equal(messageNotificationEnvoiDevis({ notification_email_envoye: "oui" }), null);
  assert.equal(messageNotificationEnvoiDevis(null), null);
});

test("envoi du devis : appeler lit la reponse seulement pour clef envoyer, annonce avant relecture", () => {
  const debut = devis.indexOf("async function appeler(");
  assert.ok(debut >= 0, "handler appeler introuvable");
  const handler = devis.slice(debut, devis.indexOf("async function relancer(", debut));
  assert.match(handler, /clef === "envoyer" \? messageNotificationEnvoiDevis\(await reponse\.json\(\)\.catch\(\(\) => null\)\)/);
  assert.match(handler, /if \(notification\) ajouter\(notification\.ton, notification\.texte\);/);
  const indiceNotification = handler.indexOf("if (notification) ajouter(notification.ton, notification.texte);");
  const indiceRelire = handler.indexOf("await relire();");
  const indiceRefus = handler.indexOf("if (!reponse.ok)");
  assert.ok(indiceRefus >= 0 && indiceNotification > indiceRefus && indiceRelire > indiceNotification, "refus d'abord, notification annoncee, puis relecture");
  assert.match(devis, /messageNotificationEnvoiDevis,\s+nomFichierPdfDevis,\s*\} from "\.\/admin\/devis-transmission"/);
  // Aucun autre appelant ne lit ces champs : un seul site de lecture dans le tiroir.
  assert.equal((devis.match(/notification_email_envoye|notification_destinataire/g) ?? []).length, 0);
});

test("les handlers des lots precedents du tiroir restent en place", () => {
  assert.match(devis, /async function relancer\(chemin: string, clef: "relance-devis" \| "relance-facture"\)/);
  assert.match(devis, /async function dupliquerDevis\(\)/);
  assert.match(devis, /async function enregistrerDecision\(\)/);
  assert.match(devis, /setConfirmer\("relance-devis"\)/);
});
