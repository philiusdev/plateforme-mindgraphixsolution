import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  analyserSessionWave,
  recupererSessionWave,
  verifyingWaveWebhookSignature,
} from "../lib/billing/wave.ts";
import {
  analyserNotificationOrangeMoney,
  analyserSessionOrangeMoney,
  recupererSessionOrangeMoney,
  verifyingOrangeMoneySignature,
} from "../lib/billing/orange-money.ts";
import { confirmerEncaissementViaProvider, encaisserViaProvider } from "../lib/billing/payments.ts";

// Ce test tourne AVEC node --experimental-strip-types : il importe les modules
// TypeScript directement. Aucun appel reseau reel n'est effectue : `fetch` est
// remplace par des bouchons la ou un parcours complet l'exige.

const ENV_GERES = [
  "MGS_BILLING_PROVIDER",
  "MGS_BILLING_SUCCESS_URL",
  "MGS_BILLING_CANCEL_URL",
  "WAVE_API_KEY",
  "WAVE_WEBHOOK_SECRET",
  "WAVE_API_BASE_URL",
  "WAVE_CHECKOUT_PATH",
  "WAVE_DIVISEUR_MONTANT",
  "WAVE_DELAI_MS",
  "ORANGE_MONEY_API_KEY",
  "ORANGE_MONEY_CHECKOUT_BASE_URL",
  "ORANGE_MONEY_CHECKOUT_PATH",
  "ORANGE_MONEY_DIVISEUR_MONTANT",
  "ORANGE_MONEY_DELAI_MS",
  "ORANGE_MONEY_MERCHANT_KEY",
  "ORANGE_MONEY_CLIENT_SECRET",
  "ORANGE_MONEY_URL_NOTIFICATION",
  "ORANGE_MONEY_NOTIFICATION_SECRET",
  "ORANGE_MONEY_SCHEMA_SIGNATURE",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];

function sansEnvFactures(fn) {
  return async () => {
    const sauvage = new Map();
    for (const nom of ENV_GERES) {
      sauvage.set(nom, process.env[nom]);
      delete process.env[nom];
    }
    const fetchOriginal = globalThis.fetch;
    try {
      await fn(globalThis);
    } finally {
      globalThis.fetch = fetchOriginal;
      for (const nom of ENV_GERES) {
        const valeur = sauvage.get(nom);
        if (valeur === undefined) delete process.env[nom];
        else process.env[nom] = valeur;
      }
    }
  };
}

function reponseFetch(stat, corps) {
  return {
    ok: stat >= 200 && stat < 300,
    status: stat,
    text: async () => (typeof corps === "string" ? corps : JSON.stringify(corps)),
  };
}

test(
  "verifyingWaveWebhookSignature accepte la formule t=..,v1=.. et rejete les astuces",
  sansEnvFactures(async () => {
    process.env.WAVE_API_KEY = "cle-test";
    process.env.WAVE_WEBHOOK_SECRET = "secret-test";
    const corps = JSON.stringify({ type: "checkout.session.completed", data: { id: "cos-123" } });
    const maintenant = Math.floor(Date.now() / 1000);
    const bonHmac = crypto.createHmac("sha256", "secret-test").update(String(maintenant) + corps, "utf8").digest("hex");

    assert.equal(verifyingWaveWebhookSignature(corps, `t=${maintenant},v1=${bonHmac}`), true);
    // Rotation de cle : deux v1=, un seul bon.
    assert.equal(verifyingWaveWebhookSignature(corps, `t=${maintenant},v1=00,v1=${bonHmac}`), true);
    // Corps altere apres signature : refus.
    assert.equal(verifyingWaveWebhookSignature(corps + " ", `t=${maintenant},v1=${bonHmac}`), false);
    // Hors fenetre de rejeu (10 minutes) : refus.
    const vieux = maintenant - 600;
    const vieuxHmac = crypto.createHmac("sha256", "secret-test").update(String(vieux) + corps, "utf8").digest("hex");
    assert.equal(verifyingWaveWebhookSignature(corps, `t=${vieux},v1=${vieuxHmac}`), false);
    // En-tete mal forme / absent : refus.
    assert.equal(verifyingWaveWebhookSignature(corps, "nimportequoi"), false);
    assert.equal(verifyingWaveWebhookSignature(corps, null), false);
    // Sans secret configure : refus systematique.
    delete process.env.WAVE_WEBHOOK_SECRET;
    assert.equal(verifyingWaveWebhookSignature(corps, `t=${maintenant},v1=${bonHmac}`), false);
  }),
);

test(
  "analyserSessionWave lit une session, convertit les centimes et exige un vrai succes",
  sansEnvFactures(async () => {
    const session = analyserSessionWave({
      id: "cos-abc",
      wave_launch_url: "https://wave.test/launch/cos-abc",
      payment_status: "succeeded",
      checkout_status: "complete",
      amount: "250",
      currency: "xof",
      client_reference: "MGS-2026-0001",
      client_reference_id: "6f4b3d3a-0000-4000-8000-000000000001",
      when_completed: "2026-11-16T10:00:00Z",
    });
    assert.equal(session?.id, "cos-abc");
    assert.equal(session?.payUrl, "https://wave.test/launch/cos-abc");
    assert.equal(session?.montantCents, 25000);
    assert.equal(session?.devise, "XOF");
    assert.equal(session?.clientReferenceId, "6f4b3d3a-0000-4000-8000-000000000001");
    assert.equal(session?.payee, true);

    // Accepte aussi la serialisation textuelle.
    const depuisTexte = analyserSessionWave(JSON.stringify({ id: "cos-2", payment_status: "succeeded", checkout_status: "complete" }));
    assert.equal(depuisTexte?.id, "cos-2");
    assert.equal(depuisTexte?.payee, true);

    // Un paiement en attente n'est pas un paiement encaisse.
    const enAttente = analyserSessionWave({ id: "cos-3", payment_status: "pending", checkout_status: "open" });
    assert.equal(enAttente?.payee, false);

    // Un paiement reussi sans statut de session explicite reste accepte.
    const sansStatutSession = analyserSessionWave({ id: "cos-4", payment_status: "succeeded" });
    assert.equal(sansStatutSession?.payee, true);

    // Illisible ou sans identifiant : null, jamais un succes suppose.
    assert.equal(analyserSessionWave("pas du json"), null);
    assert.equal(analyserSessionWave({ payment_status: "succeeded" }), null);
    assert.equal(analyserSessionWave(null), null);
  }),
);

test(
  "recupererSessionWave confirme via GET sans jamais ecrire, et refuse proprement",
  sansEnvFactures(async () => {
    process.env.WAVE_API_KEY = "cle-test";
    process.env.WAVE_WEBHOOK_SECRET = "secret-test";
    const appels = [];
    globalThis.fetch = async (url, options) => {
      appels.push({ url, options });
      return reponseFetch(200, {
        id: "cos-xyz",
        payment_status: "succeeded",
        checkout_status: "complete",
        amount: "100",
        currency: "XOF",
        client_reference_id: "facture-uuid",
      });
    };
    const confirmation = await recupererSessionWave("cos-xyz");
    assert.equal(confirmation.configure, true);
    assert.equal(confirmation.trouvee, true);
    assert.equal(confirmation.payee, true);
    assert.equal(confirmation.session?.clientReferenceId, "facture-uuid");
    assert.equal(appels.length, 1);
    assert.equal(appels[0].url, "https://api.wave.com/v1/checkout/sessions/cos-xyz");
    assert.equal(appels[0].options.method, "GET");
    assert.match(String(appels[0].options.headers.Authorization), /^Bearer /);

    // Identifiant a risque de traverser un chemin : refuse avant tout appel.
    const appelsAvant = appels.length;
    const refuse = await recupererSessionWave("../../admin");
    assert.equal(refuse.trouvee, false);
    assert.equal(appels.length, appelsAvant);

    // Cle rejetee : pas de confirmation, motif explicite.
    globalThis.fetch = async () => reponseFetch(401, { message: "invalid api key" });
    const refusee = await recupererSessionWave("cos-xyz");
    assert.equal(refusee.payee, false);
    assert.equal(refusee.trouvee, false);

    // Reseau en panne : pas de confirmation non plus.
    globalThis.fetch = async () => {
      throw new Error("socket hang up");
    };
    const enPanne = await recupererSessionWave("cos-xyz");
    assert.equal(enPanne.payee, false);
    assert.equal(enPanne.trouvee, false);

    // Sans configuration complete : aucune requete n'est tentee.
    delete process.env.WAVE_API_KEY;
    const appelsAvantPanne = appels.length;
    const sansConfig = await recupererSessionWave("cos-xyz");
    assert.equal(sansConfig.configure, false);
    assert.equal(appels.length, appelsAvantPanne);
  }),
);

test(
  "verifyingOrangeMoneySignature est fail-closed sans schema documente",
  sansEnvFactures(async () => {
    process.env.ORANGE_MONEY_MERCHANT_KEY = "merchant-test";
    process.env.ORANGE_MONEY_CLIENT_SECRET = "client-test";
    process.env.ORANGE_MONEY_URL_NOTIFICATION = "https://plateforme.test/api/v1/billing/notification";
    process.env.ORANGE_MONEY_NOTIFICATION_SECRET = "secret-orange-test";
    const corps = "order_id=MGS-1&status=SUCCESS&amount=1000&currency=XOF";

    // Sans schema = aucun (defaut) : toute signature est refusee.
    assert.equal(verifyingOrangeMoneySignature(corps, "nimportequoi"), false);

    // Avec le schema hmac_sha256 documente : la formule HMAC est exigee.
    process.env.ORANGE_MONEY_SCHEMA_SIGNATURE = "hmac_sha256";
    const calculee = crypto.createHmac("sha256", "secret-orange-test").update(corps, "utf8").digest("hex");
    assert.equal(verifyingOrangeMoneySignature(corps, calculee), true);
    assert.equal(verifyingOrangeMoneySignature(corps + "&x=1", calculee), false);
    assert.equal(verifyingOrangeMoneySignature(corps, calculee.toUpperCase()), false);
    // Variante base64, envoyee par certains portails.
    const base64 = Buffer.from(calculee, "hex").toString("base64");
    assert.equal(verifyingOrangeMoneySignature(corps, base64), true);
  }),
);

test(
  "analyserNotificationOrangeMoney lit SUCCESS et laisse le reste en attente",
  sansEnvFactures(async () => {
    const ok = analyserNotificationOrangeMoney("order_id=MGS-9&status=SUCCESS&amount=1500&currency=XOF&payment_id=pay-1");
    assert.equal(ok?.reussi, true);
    assert.equal(ok?.referenceClient, "MGS-9");
    assert.equal(ok?.idPrestataire, "pay-1");

    const attente = analyserNotificationOrangeMoney('{"order_id":"MGS-10","status":"PENDING","amount":"1500","currency":"XOF"}');
    assert.equal(attente?.reussi, false);

    assert.equal(analyserNotificationOrangeMoney("aucun champ exploitable=ceci"), null);
  }),
);

test(
  "analyserSessionOrangeMoney n'accepte qu'un marqueur de succes explicite",
  sansEnvFactures(async () => {
    const ok = analyserSessionOrangeMoney({ id: "oms-1", pay_url: "https://om.test/pay/oms-1", status: "SUCCESS", amount: "42", currency: "XOF" });
    assert.equal(ok?.payee, true);
    assert.equal(ok?.montantCents, 4200);

    const partiel = analyserSessionOrangeMoney({ id: "oms-2", status: "pending" });
    assert.equal(partiel?.payee, false);

    const illegible = analyserSessionOrangeMoney("{pas json");
    assert.equal(illegible, null);
    const sansId = analyserSessionOrangeMoney({ status: "SUCCESS" });
    assert.equal(sansId, null);
  }),
);

test(
  "recupererSessionOrangeMoney intervient sur l'endpoint wave-like en lecture seule",
  sansEnvFactures(async () => {
    const appels = [];
    // Sans ORANGE_MONEY_API_KEY : aucune requete, configure=false.
    const sansCle = await recupererSessionOrangeMoney("oms-9");
    assert.equal(sansCle.configure, false);

    process.env.ORANGE_MONEY_API_KEY = "cle-orange-test";
    globalThis.fetch = async (url, options) => {
      appels.push({ url, options });
      return reponseFetch(200, { id: "oms-9", status: "SUCCESS", amount: "100", currency: "XOF", client_reference_id: "facture-uuid" });
    };
    const confirmation = await recupererSessionOrangeMoney("oms-9");
    assert.equal(confirmation.trouvee, true);
    assert.equal(confirmation.payee, true);
    assert.equal(appels.length, 1);
    assert.equal(appels[0].url, "https://api.orangemoney.com/v1/checkout/sessions/oms-9");
    assert.equal(appels[0].options.method, "GET");
  }),
);

test(
  "encaisserViaProvider sans prestataire configure ne tente aucun reseau et n'echoue jamais en faux succes",
  sansEnvFactures(async () => {
    let appele = false;
    globalThis.fetch = async () => {
      appele = true;
      return reponseFetch(200, {});
    };
    const sansChoix = await encaisserViaProvider("facture-uuid", "tenant-uuid", 150000, "XOF");
    assert.equal(sansChoix.ok, false);
    assert.equal(appele, false);

    const urls = { successUrl: "https://boutique.test/merci", cancelUrl: "https://boutique.test/annule" };

    process.env.MGS_BILLING_PROVIDER = "wave";
    const sansCle = await encaisserViaProvider("facture-uuid", "tenant-uuid", 150000, "XOF", urls);
    assert.equal(sansCle.ok, false);
    assert.match(String(sansCle.erreur), /WAVE_API_KEY/);
    assert.equal(appele, false);

    process.env.MGS_BILLING_PROVIDER = "orange_money";
    const sansCleOrange = await encaisserViaProvider("facture-uuid", "tenant-uuid", 150000, "XOF", urls);
    assert.equal(sansCleOrange.ok, false);
    assert.match(String(sansCleOrange.erreur), /ORANGE_MONEY_API_KEY/);
    assert.equal(appele, false);
  }),
);

test(
  "encaisserViaProvider valide les entrees avant tout appel reseau",
  sansEnvFactures(async () => {
    let appele = false;
    globalThis.fetch = async () => {
      appele = true;
      return reponseFetch(200, {});
    };
    process.env.MGS_BILLING_PROVIDER = "wave";
    process.env.WAVE_API_KEY = "cle-test";

    assert.equal((await encaisserViaProvider("", "tenant-uuid", 100, "XOF")).ok, false);
    assert.equal((await encaisserViaProvider("facture-uuid", "tenant-uuid", 0, "XOF")).ok, false);
    assert.equal((await encaisserViaProvider("facture-uuid", "tenant-uuid", 10.5, "XOF")).ok, false);
    assert.equal((await encaisserViaProvider("facture-uuid", "tenant-uuid", -50, "XOF")).ok, false);
    assert.equal((await encaisserViaProvider("facture-uuid", "tenant-uuid", 100, "FR")).ok, false);
    assert.equal(appele, false);
  }),
);

test(
  "encaisserViaProvider ouvre une session Wave avec client_reference_id et les centimes convertis",
  sansEnvFactures(async () => {
    process.env.MGS_BILLING_PROVIDER = "wave";
    process.env.WAVE_API_KEY = "cle-wave-test";
    const appels = [];
    globalThis.fetch = async (url, options) => {
      appels.push({ url, options, corps: JSON.parse(String(options?.body)) });
      return reponseFetch(200, { id: "cos-live", wave_launch_url: "https://wave.test/launch/cos-live" });
    };

    const resultat = await encaisserViaProvider(
      "facture-uuid",
      "tenant-uuid",
      250000, // centimes = 2500 XOF entiers, WAVE_DIVISEUR_MONTANT par defaut = 100
      "xof",
      { successUrl: "https://boutique.test/merci?facture=MGS-1", cancelUrl: "https://boutique.test/panier?paiement=annule&facture=MGS-1" },
    );

    assert.equal(resultat.ok, true);
    assert.equal(resultat.pay_url, "https://wave.test/launch/cos-live");
    assert.equal(resultat.id, "cos-live");
    assert.equal(appels.length, 1);
    assert.equal(appels[0].url, "https://api.wave.com/v1/checkout/sessions");
    assert.equal(appels[0].options.method, "POST");
    assert.match(String(appels[0].options.headers.Authorization), /^Bearer cle-wave-test/);
    assert.deepEqual(appels[0].corps, {
      amount: "2500",
      currency: "XOF",
      success_url: "https://boutique.test/merci?facture=MGS-1",
      cancel_url: "https://boutique.test/panier?paiement=annule&facture=MGS-1",
      client_reference_id: "facture-uuid",
    });
  }),
);

test(
  "encaisserViaProvider n'echoue jamais en faux succes quand Wave refuse ou tombe",
  sansEnvFactures(async () => {
    process.env.MGS_BILLING_PROVIDER = "wave";
    process.env.WAVE_API_KEY = "cle-invalide";
    const urls = { successUrl: "https://boutique.test/merci", cancelUrl: "https://boutique.test/annule" };

    globalThis.fetch = async () => reponseFetch(401, { message: "invalid api key" });
    const refusee = await encaisserViaProvider("facture-uuid", "tenant-uuid", 100, "XOF", urls);
    assert.equal(refusee.ok, false);
    assert.match(String(refusee.erreur), /WAVE_API_KEY/);

    globalThis.fetch = async () => reponseFetch(200, { objet: "sans id ni url" });
    const sessionVide = await encaisserViaProvider("facture-uuid", "tenant-uuid", 100, "XOF", urls);
    assert.equal(sessionVide.ok, false);

    globalThis.fetch = async () => {
      throw new Error("dns");
    };
    const enPanne = await encaisserViaProvider("facture-uuid", "tenant-uuid", 100, "XOF", urls);
    assert.equal(enPanne.ok, false);
  }),
);

test(
  "encaisserViaProvider appelle Orange Money sur l'endpoint wave-like quand configure",
  sansEnvFactures(async () => {
    process.env.MGS_BILLING_PROVIDER = "orange_money";
    process.env.ORANGE_MONEY_API_KEY = "cle-orange-test";
    const appels = [];
    globalThis.fetch = async (url, options) => {
      appels.push({ url, options, corps: JSON.parse(String(options?.body)) });
      return reponseFetch(200, { id: "oms-live", pay_url: "https://om.test/pay/oms-live" });
    };

    const resultat = await encaisserViaProvider(
      "facture-uuid",
      "tenant-uuid",
      75000,
      "XOF",
      { successUrl: "https://boutique.test/merci" },
    );
    assert.equal(resultat.ok, true);
    assert.equal(resultat.pay_url, "https://om.test/pay/oms-live");
    assert.equal(appels[0].url, "https://api.orangemoney.com/v1/checkout/sessions");
    assert.deepEqual(appels[0].corps, {
      amount: "750",
      currency: "XOF",
      success_url: "https://boutique.test/merci",
      // cancel_url derivee de success_url.
      cancel_url: "https://boutique.test/merci?paiement=annule",
      client_reference_id: "facture-uuid",
    });
  }),
);

test(
  "confirmerEncaissementViaProvider refuse proprement sans prestataire ni base",
  sansEnvFactures(async () => {
    const sansProvider = await confirmerEncaissementViaProvider("facture-uuid", "tenant-uuid");
    assert.equal(sansProvider.confirme, false);
    assert.equal(sansProvider.ok, false);

    process.env.MGS_BILLING_PROVIDER = "wave";
    // Sans configuration Supabase exploitable : refus propre, aucune ecriture.
    const sansBase = await confirmerEncaissementViaProvider("facture-uuid", "tenant-uuid");
    assert.equal(sansBase.confirme, false);
    assert.equal(sansBase.ok, false);
  }),
);

test("la route checkout relaie le paiement sans solder ni lire de base", () => {
  // La variante checkout est un simple relais vers la route paiement de
  // mgs-vps (pay_url: null, can_pay_online: false) : aucun prestataire
  // n'est appele par la console et aucune facture n'est soldee ici. Le seul
  // chemin historique de solde (notification signee) est lui-meme retire et
  // refuse explicitement (voir app/api/v1/billing/notification/route.ts).
  const source = readFileSync(
    new URL("../app/api/v1/billing/paiement/checkout/route.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /status:\s*["']paid["']/);
  assert.doesNotMatch(source, /\.update\(\{[^}]*paid_at/);
  assert.doesNotMatch(source, /getAdminClient|@supabase\/|\.from\(|\.update\(/);
  assert.match(source, /proxySite\(request, "\/api\/v1\/billing\/paiement"\)/);
});;
