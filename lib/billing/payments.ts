/**
 * Encaissement via prestataire — Wave et Orange Money, chemin « checkout ».
 *
 * Ce module porte deux besoins de l'espace appelant :
 *
 *  1. `encaisserViaProvider(invoiceId, tenantId, montant, devise)` ouvre une
 *     session de paiement chez le prestataire choisi (`MGS_BILLING_PROVIDER`)
 *     et renvoie l'adresse a ouvrir (`pay_url`) et la reference prestataire
 *     (`id`) a conserver pour le rapprochement. Le montant vient TOUJOURS de
 *     la base (centimes), jamais du client ;
 *  2. `confirmerEncaissementViaProvider(invoiceId, tenantId)` RELIT la session
 *     chez le prestataire pour confirmer un paiement. LECTURE SEULE : seule la
 *     notification signee (`/api/v1/billing/notification`) solde une facture.
 *     Cette relecture sert au rapprochement, elle n'ecrit rien.
 *
 * Invariants tenus ici, comme partout dans `lib/billing/` :
 *
 *  - un prestataire choisi mais incomplet (cle absente, cle rejetee, Wave ou
 *    Orange Money injoignable) ne produit JAMAIS un « paye » : la fonction
 *    renvoie une erreur comprise, jamais un succes ;
 *  - `encaisserViaProvider` n'encaisse rien : elle ouvre une session et rend
 *    la main. Aucune facture n'est modifiee ici ;
 *  - le corps brut et la signature ne sont verifies que dans
 *    `/api/v1/billing/notification` (et par les fonctions `verifying*`).
 *
 * Orange Money : l'endpoint `https://api.orangemoney.com/v1/checkout/sessions`
 * est implemente de la meme structure wave-like, mais n'a pas ete eprouve sur
 * un compte reel (le contrat partenaire n'est pas publiquement accessible).
 * ORANGE_MONEY_* : voir docs/BILLING-WAVE-OM.md — Orange Money n'est PAS
 * considere teste reellement par manque de credentials.
 *
 * Note d'import : les modules voisins sont importes AVEC l'extension `.ts`
 * (autorisee par `allowImportingTsExtensions`) pour que les tests
 * `node --experimental-strip-types` puissent charger ce fichier sans etape de
 * compilation. Ne pas « corriger » ces imports.
 */

import { getAdminClient } from "../supabase-admin.ts";
import {
  configurationCheckoutOrangeMoney,
  recupererSessionOrangeMoney,
  type ResultatSessionOrangeMoney,
} from "./orange-money.ts";
import { recupererSessionWave, type ResultatSessionWave } from "./wave.ts";

const DEVISE_SURE = /^[A-Za-z]{3}$/;

export type OptionsEncaissement = {
  /** Adresse de retour apres paiement reussi. Defaut : MGS_BILLING_SUCCESS_URL. */
  successUrl?: string;
  /**
   * Adresse de retour en cas d'abandon ou d'echec. Defaut :
   * MGS_BILLING_CANCEL_URL, sinon derivee de successUrl (?paiement=annule).
   */
  cancelUrl?: string;
};

export type ResultatEncaissement =
  | { ok: true; pay_url: string; id: string }
  | { ok: false; erreur: string };

export type ResultatConfirmation = {
  /** false si aucune reponse fiable n'est exploitable (configuration, base...). */
  ok: boolean;
  /** true uniquement si le prestataire confirme ET que tout concorde avec la facture. */
  confirme: boolean;
  motif?: string;
  factureId?: string;
  sessionId?: string | null;
  montantAttenduCents?: number | null;
  montantAnnonceCents?: number | null;
  deviseAttendue?: string | null;
  deviseAnnoncee?: string | null;
  /** null quand le prestataire ne renvoie pas la reference : rien a comparer. */
  referenceCoherente?: boolean | null;
  session?: ResultatSessionWave | ResultatSessionOrangeMoney | null;
};

function valeurAvecDefaut(nom: string, defaut: string): string {
  const brut = process.env[nom]?.trim();
  return brut ? brut : defaut;
}

function nombre(nom: string, defaut: number): number {
  const brut = process.env[nom]?.trim();
  const lu = brut ? Number(brut) : NaN;
  return Number.isFinite(lu) && lu > 0 ? lu : defaut;
}

/** Une URL de retour doit etre absolue et web ; sinon le prestataire renvoie le client nulle part. */
function urlWeb(url: string): string | null {
  try {
    const analysee = new URL(url);
    if (analysee.protocol !== "https:" && analysee.protocol !== "http:") return null;
    return analysee.toString();
  } catch {
    return null;
  }
}

/** Sans URL explicite d'abandon, on derive de la success_url avec un marqueur d'echec. */
function deriverUrlAnnulation(successUrl: string): string | null {
  try {
    const url = new URL(successUrl);
    url.searchParams.set("paiement", "annule");
    return url.toString();
  } catch {
    return null;
  }
}

function resoudreUrls(options: OptionsEncaissement | undefined): { successUrl: string; cancelUrl: string } | { erreur: string } {
  const successBrute = options?.successUrl ?? process.env.MGS_BILLING_SUCCESS_URL?.trim() ?? "";
  if (!successBrute) {
    return {
      erreur:
        "Adresse de retour manquante : renseignez successUrl (ou MGS_BILLING_SUCCESS_URL). " +
        "L'encaissement est refuse, la facture reste a regler a la main.",
    };
  }
  const successUrl = urlWeb(successBrute);
  if (!successUrl) {
    return { erreur: "Adresse de retour invalide : seules les URL web (http/https) sont acceptees." };
  }

  const cancelBrute = options?.cancelUrl ?? process.env.MGS_BILLING_CANCEL_URL?.trim() ?? "";
  let cancelUrl: string | null = null;
  if (cancelBrute) {
    cancelUrl = urlWeb(cancelBrute);
    if (!cancelUrl) {
      return { erreur: "Adresse d'annulation invalide : seules les URL web (http/https) sont acceptees." };
    }
  } else {
    cancelUrl = deriverUrlAnnulation(successUrl);
  }
  if (!cancelUrl) {
    return { erreur: "Adresse d'annulation derivable : passez cancelUrl (ou MGS_BILLING_CANCEL_URL)." };
  }
  return { successUrl, cancelUrl };
}

type ReponsePrestataire = { ok: boolean; code: number; corps: unknown; brut: string };

async function posterSession(
  libelle: string,
  url: string,
  cle: string,
  corps: Record<string, string>,
  delaiMs: number,
): Promise<ReponsePrestataire> {
  const controleur = new AbortController();
  const minuterie = setTimeout(() => controleur.abort(), delaiMs);
  try {
    const reponse = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cle}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(corps),
      signal: controleur.signal,
    });
    const brut = await reponse.text();
    let corpsParse: unknown = null;
    try {
      corpsParse = brut ? JSON.parse(brut) : null;
    } catch {
      corpsParse = null;
    }
    return { ok: reponse.ok, code: reponse.status, corps: corpsParse, brut };
  } catch (erreur) {
    // Panne reseau ou delai depasse : on ne declare rien, on rend la main.
    console.error(`[mgs-billing] Appel ${libelle} impossible.`, erreur);
    return { ok: false, code: 0, corps: null, brut: "" };
  } finally {
    clearTimeout(minuterie);
  }
}

/** Message d'erreur du prestataire, borne, sans jamais exposer la cle d'API. */
function precisionErreur(corps: unknown): string {
  const donnees = corps as { message?: unknown; error_description?: unknown; error?: unknown } | null;
  const detail = donnees?.message ?? donnees?.error_description ?? donnees?.error;
  if (typeof detail !== "string" || !detail.trim()) return "";
  const tronque = detail.trim().slice(0, 200);
  return ` (${tronque})`;
}

function lireSessionCreee(libelle: string, nomCle: string, reponse: ReponsePrestataire): ResultatEncaissement {
  if (!reponse.ok) {
    if (reponse.code === 0) {
      return { ok: false, erreur: `${libelle} est injoignable : le paiement n'a pas ete ouvert.` };
    }
    if (reponse.code === 401 || reponse.code === 403) {
      return { ok: false, erreur: `${libelle} a refuse la cle d'API${precisionErreur(reponse.corps)}. Verifiez ${nomCle}.` };
    }
    return {
      ok: false,
      erreur: `${libelle} a refuse l'ouverture du paiement (code ${reponse.code})${precisionErreur(reponse.corps)}.`,
    };
  }

  const session = reponse.corps as {
    id?: unknown;
    wave_launch_url?: unknown;
    pay_url?: unknown;
    launch_url?: unknown;
    redirect_url?: unknown;
  } | null;
  const id = typeof session?.id === "string" && session.id ? session.id : null;
  const payUrl =
    (typeof session?.pay_url === "string" && session.pay_url ? session.pay_url : null) ??
    (typeof session?.wave_launch_url === "string" && session.wave_launch_url ? session.wave_launch_url : null) ??
    (typeof session?.launch_url === "string" && session.launch_url ? session.launch_url : null) ??
    (typeof session?.redirect_url === "string" && session.redirect_url ? session.redirect_url : null);

  if (!id || !payUrl) {
    return {
      ok: false,
      erreur: `${libelle} n'a pas renvoye d'adresse de paiement. Aucune somme n'a ete debitee.`,
    };
  }
  return { ok: true, pay_url: payUrl, id };
}

/**
 * Ouvre une session de paiement chez le prestataire actif.
 *
 * @param invoiceId identifiant interne de la facture (billing_invoices.id) ;
 *   il part comme `client_reference_id` chez le prestataire — c'est ce qui
 *   permet de retirer la session a la facture sans se fier aux URL de retour.
 * @param tenantId espace proprietaire de la facture (journalisation et
 *   deductions uniquement ; aucun filtre base n'est necessaire ici).
 * @param montant   montant en centimes (jamais une valeur flottante).
 * @param devise    code ISO 4217 a trois lettres (ex. XOF).
 */
export async function encaisserViaProvider(
  invoiceId: string,
  tenantId: string,
  montant: number,
  devise: string,
  options?: OptionsEncaissement,
): Promise<ResultatEncaissement> {
  const factureId = typeof invoiceId === "string" ? invoiceId.trim() : "";
  const espace = typeof tenantId === "string" ? tenantId.trim() : "";
  if (!factureId || !espace) {
    return { ok: false, erreur: "Facture ou espace invalide : aucun paiement n'est ouvert." };
  }
  if (!Number.isFinite(montant) || !Number.isInteger(montant) || montant <= 0) {
    return { ok: false, erreur: "Montant de facture invalide (centimes entiers attendus, strictement positifs)." };
  }
  const devisNorm = typeof devise === "string" && DEVISE_SURE.test(devise.trim()) ? devise.trim().toUpperCase() : null;
  if (!devisNorm) {
    return { ok: false, erreur: "Devise de facture invalide (code ISO 4217 a trois lettres attendu, ex. XOF)." };
  }

  const urls = resoudreUrls(options);
  if ("erreur" in urls) {
    return { ok: false, erreur: urls.erreur };
  }

  const choix = (process.env.MGS_BILLING_PROVIDER ?? "aucun").trim().toLowerCase();

  if (choix === "wave") {
    return encaisserWave(factureId, montant, devisNorm, urls);
  }
  if (choix === "orange_money") {
    return encaisserOrangeMoney(factureId, montant, devisNorm, urls);
  }
  return {
    ok: false,
    erreur:
      "Aucun prestataire de paiement n'est configure (MGS_BILLING_PROVIDER). " +
      "La facture est enregistree et l'encaissement se fait manuellement.",
  };
}

async function encaisserWave(
  factureId: string,
  montant: number,
  devisNorm: string,
  urls: { successUrl: string; cancelUrl: string },
): Promise<ResultatEncaissement> {
  const cle = process.env.WAVE_API_KEY?.trim();
  if (!cle) {
    return {
      ok: false,
      erreur: "Wave est choisi mais WAVE_API_KEY manque : l'encaissement est refuse, la facture reste a regler a la main.",
    };
  }

  const base = valeurAvecDefaut("WAVE_API_BASE_URL", "https://api.wave.com").replace(/\/+$/, "");
  const chemin = valeurAvecDefaut("WAVE_CHECKOUT_PATH", "/v1/checkout/sessions").replace(/\/+$/, "");
  const diviseur = nombre("WAVE_DIVISEUR_MONTANT", 100);
  const delaiMs = nombre("WAVE_DELAI_MS", 15_000);

  const montantUnite = Math.round(montant / diviseur);
  if (montantUnite <= 0) {
    return { ok: false, erreur: "Montant trop faible pour etre encaisse par Wave." };
  }

  // Le corps transmis reprend le parcours Wave : montant, devise, URL de
  // retour, URL d'annulation, et la reference metier passe en
  // client_reference_id (identifiant interne de la facture).
  const corps: Record<string, string> = {
    amount: String(montantUnite),
    currency: devisNorm,
    success_url: urls.successUrl,
    cancel_url: urls.cancelUrl,
    client_reference_id: factureId,
  };

  const reponse = await posterSession("Wave", `${base}${chemin}`, cle, corps, delaiMs);
  return lireSessionCreee("Wave", "WAVE_API_KEY", reponse);
}

async function encaisserOrangeMoney(
  factureId: string,
  montant: number,
  devisNorm: string,
  urls: { successUrl: string; cancelUrl: string },
): Promise<ResultatEncaissement> {
  // Endpoint wave-like : NON TESTE sur un compte reel (contrat partenaire
  // requis). Voir docs/BILLING-WAVE-OM.md.
  const conf = configurationCheckoutOrangeMoney();
  if (!conf) {
    return {
      ok: false,
      erreur:
        "Orange Money est choisi mais ORANGE_MONEY_API_KEY manque : l'encaissement est refuse, la facture reste a regler a la main. " +
        "L'endpoint checkout d'Orange Money n'a pas ete eprouve sur un compte reel (docs/BILLING-WAVE-OM.md).",
    };
  }

  const montantUnite = Math.round(montant / conf.diviseur);
  if (montantUnite <= 0) {
    return { ok: false, erreur: "Montant trop faible pour etre encaisse par Orange Money." };
  }

  const corps: Record<string, string> = {
    amount: String(montantUnite),
    currency: devisNorm,
    success_url: urls.successUrl,
    cancel_url: urls.cancelUrl,
    client_reference_id: factureId,
  };

  const reponse = await posterSession("Orange Money", `${conf.base}${conf.chemin}`, conf.cle, corps, conf.delaiMs);
  return lireSessionCreee("Orange Money", "ORANGE_MONEY_API_KEY", reponse);
}

type LigneFactureConfirmation = {
  id: string;
  number: string;
  status: string;
  amount_cents: number;
  currency: string;
  provider_invoice_ref: string | null;
};

/**
 * Relit la session de paiement d'une facture chez le prestataire et dit si
 * l'argent est vraiment entre. En partant de l'identifiant interne de la
 * facture : la session est connue via `provider_invoice_ref`.
 *
 * LECTURE SEULE, sans ecriture : le seul chemin qui solde une facture est la
 * notification signee. `confirme: true` est une INFORMATION de rapprochement
 * (« le prestataire affiche le paiement fini ») ; il n'autorise a lui seul
 * aucune ecriture sur la facture.
 *
 * `confirme` exige en outre que tout ce que le prestataire renvoie concorde :
 * montant annonce = montant de la facture, devise identique, reference client
 * identique a `invoiceId` si elle est renvoyee. Un ecart, ou un payload
 * illisible, donne `confirme: false`.
 */
export async function confirmerEncaissementViaProvider(
  invoiceId: string,
  tenantId: string,
): Promise<ResultatConfirmation> {
  const factureId = typeof invoiceId === "string" ? invoiceId.trim() : "";
  const espace = typeof tenantId === "string" ? tenantId.trim() : "";
  if (!factureId || !espace) {
    return { ok: false, confirme: false, motif: "Facture ou espace invalide." };
  }

  const choix = (process.env.MGS_BILLING_PROVIDER ?? "aucun").trim().toLowerCase();
  if (choix !== "wave" && choix !== "orange_money") {
    return {
      ok: false,
      confirme: false,
      motif: "Aucun prestataire de paiement n'est configure : il n'y a rien a relire.",
    };
  }

  let supabase: ReturnType<typeof getAdminClient>;
  try {
    supabase = getAdminClient();
  } catch {
    return {
      ok: false,
      confirme: false,
      motif: "Configuration Supabase manquante : la facture ne peut pas etre relue.",
    };
  }

  const { data: trouvees, error: erreurFacture } = await supabase
    .from("billing_invoices")
    .select("id,number,status,amount_cents,currency,provider_invoice_ref")
    .eq("id", factureId)
    .eq("tenant_id", espace)
    .limit(1);

  if (erreurFacture) {
    console.error("[mgs-billing] Lecture de la facture impossible.", erreurFacture.message);
    return { ok: false, confirme: false, motif: "Service momentanement indisponible." };
  }
  const facture = (trouvees?.[0] as LigneFactureConfirmation | undefined) ?? null;
  if (!facture) {
    // Pas de fuite d'information entre espaces.
    return { ok: false, confirme: false, motif: "Facture introuvable." };
  }

  const commun = {
    factureId: facture.id,
    montantAttenduCents: facture.amount_cents,
    deviseAttendue: facture.currency.toUpperCase(),
  };

  if (!facture.provider_invoice_ref) {
    return {
      ...commun,
      ok: true,
      confirme: false,
      sessionId: null,
      motif: "Aucune session de paiement n'est rattachee a cette facture.",
    };
  }

  const reference = facture.provider_invoice_ref;
  const relecture =
    choix === "wave"
      ? await recupererSessionWave(reference)
      : await recupererSessionOrangeMoney(reference);

  if (!relecture.configure) {
    return { ...commun, ok: false, confirme: false, sessionId: reference, motif: relecture.motif };
  }
  if (!relecture.trouvee || !relecture.session) {
    return { ...commun, ok: true, confirme: false, sessionId: reference, motif: relecture.motif };
  }

  const session = relecture.session;
  const deviseAnnoncee = session.devise;
  const montantAnnonce = session.montantCents;
  const referenceAnnoncee = session.clientReferenceId;

  const montantConcorde = montantAnnonce === null || montantAnnonce === facture.amount_cents;
  const deviseConcorde =
    deviseAnnoncee === null || deviseAnnoncee === facture.currency.toUpperCase();
  const referenceConcorde =
    referenceAnnoncee === null || referenceAnnoncee === facture.id;

  const confirme = relecture.payee && montantConcorde && deviseConcorde && referenceConcorde;
  let motif: string | undefined;
  if (!relecture.payee) {
    motif = "Le prestataire ne confirme pas un paiement termine pour cette session.";
  } else if (!montantConcorde) {
    motif = "Le montant annonce par le prestataire differe de la facture.";
  } else if (!deviseConcorde) {
    motif = "La devise annoncee par le prestataire differe de la facture.";
  } else if (!referenceConcorde) {
    motif = "La reference de la session ne correspond pas a cette facture.";
  }
  if (confirme) motif = "Le prestataire confirme le paiement et tout concorde avec la facture.";

  return {
    ...commun,
    ok: true,
    confirme,
    motif,
    sessionId: reference,
    montantAnnonceCents: montantAnnonce,
    deviseAnnoncee,
    referenceCoherente: referenceAnnoncee === null ? null : referenceConcorde,
    session,
  };
}
