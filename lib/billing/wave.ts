import crypto from "node:crypto";

import type { DemandePaiement, Prestataire, ReponsePaiement, ResultatNotification } from "./provider";

/**
 * Wave — Wave Business, Checkout API (https://api.wave.com).
 *
 * Ce qui est verifie dans la documentation publique de Wave :
 *
 *  - l'authentification est un jeton porteur : `Authorization: Bearer <cle>` ;
 *  - la creation d'une session de paiement est `POST /v1/checkout/sessions`,
 *    avec `amount`, `currency`, `success_url`, `error_url`, et la reference
 *    metier `client_reference` ;
 *  - la reponse contient `id` (prefixe `cos-`) et `wave_launch_url`, l'adresse
 *    qu'il faut ouvrir dans le navigateur du client — la capturer ou l'afficher
 *    dans une vue web casse le paiement, la documentation est explicite ;
 *  - les notifications portent l'en-tete `Wave-Signature: t=<horodatage>,v1=<hmac>`,
 *    ou le HMAC-SHA256, en hexadecimal, de la concatenation `<horodatage><corps
 *    brut>` avec le secret de signature. Le corps se verifie BRUT : le
 *    reanalyser en JSON, meme equivalent, change la signature. En cas de
 *    rotation de cle, plusieurs `v1=` peuvent coexister, on les accepte tous.
 *
 * Ce qui n'est PAS verifiable ici, et qu'il faut confirmer sur un compte Wave
 * reel avant de mettre en service : l'unite de `amount` pour le franc CFA (voir
 * `WAVE_DIVISEUR_MONTANT` plus bas). Tout le reste est une variable
 * d'environnement : une URL ou un chemin d'API se corrige sans toucher au code.
 *
 * Regle de securite : sans `WAVE_WEBHOOK_SECRET`, la classe se declare non
 * configuree. On ne peut pas prouver un paiement sans verifier sa signature ;
 * mieux vaut refuser d'encaisser que d'accepter une facture sur parole.
 */

const BASE_PAR_DEFAUT = "https://api.wave.com";
const CHEMIN_SESSION_PAR_DEFAUT = "/v1/checkout/sessions";

/**
 * Fenetre de rejeu. La documentation de Wave recommande de refuser une
 * notification de plus de cinq minutes, sans quoi une capture rejouee ferait
 * payer deux fois.
 */
const FENETRE_REJEU_MS = 5 * 60 * 1000;

const DELAI_PAR_DEFAUT_MS = 15_000;

function valeur(nom: string, defaut: string): string {
  const brut = process.env[nom]?.trim();
  return brut ? brut : defaut;
}

function secret(nom: string): string | null {
  const brut = process.env[nom]?.trim();
  return brut ? brut : null;
}

function nombre(nom: string, defaut: number): number {
  const brut = process.env[nom]?.trim();
  const lu = brut ? Number(brut) : NaN;
  return Number.isFinite(lu) && lu > 0 ? lu : defaut;
}

/** Variables manquantes pour encaisser ET pouvoir prouver l'encaissement. */
export function variablesManquantesWave(): string[] {
  const manquantes: string[] = [];
  if (!secret("WAVE_API_KEY")) manquantes.push("WAVE_API_KEY");
  // Sans le secret de signature, aucune notification ne peut etre verifiee :
  // encaisser sans pouvoir le prouver reviendrait a inventer un paiement.
  if (!secret("WAVE_WEBHOOK_SECRET")) manquantes.push("WAVE_WEBHOOK_SECRET");
  return manquantes;
}

interface ConfigurationWave {
  cle: string;
  secretSignature: string;
  base: string;
  cheminSession: string;
  /**
   * Conversion des centimes de la facture vers l'unite attendue par Wave.
   * 100 (defaut) donne des francs entiers, ce qui est le sens du franc CFA ;
   * mettez 1 si votre portefeuille attend la plus petite unite.
   */
  diviseur: number;
  delaiMs: number;
}

function configuration(): ConfigurationWave | null {
  const cle = secret("WAVE_API_KEY");
  const secretSignature = secret("WAVE_WEBHOOK_SECRET");
  if (!cle || !secretSignature) return null;
  return {
    cle,
    secretSignature,
    base: valeur("WAVE_API_BASE_URL", BASE_PAR_DEFAUT).replace(/\/+$/, ""),
    cheminSession: valeur("WAVE_CHECKOUT_PATH", CHEMIN_SESSION_PAR_DEFAUT),
    diviseur: nombre("WAVE_DIVISEUR_MONTANT", 100),
    delaiMs: nombre("WAVE_DELAI_MS", DELAI_PAR_DEFAUT_MS),
  };
}

/** Comparaison a temps constant : sinon la signature se devine caractère par caractère. */
function signaturesEgales(attendue: string, recue: string): boolean {
  const a = Buffer.from(attendue, "utf8");
  const b = Buffer.from(recue, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** `t=1667920421,v1=abc,v1=def` -> { horodatage, signatures }. */
function lireEnteteSignature(entete: string): { horodatage: string; signatures: string[] } {
  let horodatage = "";
  const signatures: string[] = [];
  for (const morceau of entete.split(",")) {
    const egal = morceau.indexOf("=");
    if (egal < 0) continue;
    const cle = morceau.slice(0, egal).trim();
    const val = morceau.slice(egal + 1).trim();
    if (cle === "t") horodatage = val;
    if (cle === "v1" && val) signatures.push(val);
  }
  return { horodatage, signatures };
}

export class PrestataireWave implements Prestataire {
  readonly id = "wave" as const;
  readonly libelle = "Wave";
  readonly enteteSignature = "wave-signature";

  get estConfigure(): boolean {
    return configuration() !== null;
  }

  /**
   * Ouvre une session de paiement et renvoie l'adresse a ouvrir.
   *
   * Cette methode ne marque aucune facture payee, et ne le peut pas : elle ne
   * fait qu'ouvrir une session chez Wave. La facture ne bougera que sur
   * notification signee, dans `/api/v1/billing/notification`.
   */
  async creerSessionPaiement(demande: DemandePaiement): Promise<ReponsePaiement> {
    const conf = configuration();
    if (!conf) {
      return {
        statut: "impayable",
        motif: "Wave n'est pas configure : il manque la cle d'API ou le secret de signature.",
      };
    }

    if (demande.amountCents <= 0) {
      return { statut: "impayable", motif: "Le montant de la facture est nul ou invalide." };
    }

    const montant = Math.round(demande.amountCents / conf.diviseur);
    if (montant <= 0) {
      return {
        statut: "impayable",
        motif: "Le montant de la facture est trop faible pour etre encaisse par Wave.",
      };
    }

    // `client_reference` porte le numero de facture : c'est ce qui permet de
    // rattacher une notification a la bonne facture, sans se fier a l'adresse
    // de retour, que le client peut modifier.
    const corps: Record<string, string> = {
      amount: String(montant),
      currency: demande.currency || "XOF",
      success_url: demande.returnUrl,
      error_url: demande.erreurUrl ?? urlDErreur(demande.returnUrl),
    };
    if (demande.reference) corps.client_reference = demande.reference;

    const reponse = await appelerWave(conf, conf.base + conf.cheminSession, corps);
    if (!reponse.ok) {
      return { statut: "impayable", motif: messageDErreur(reponse, "Wave a refuse l'ouverture du paiement.") };
    }

    const session = reponse.donnees as { id?: unknown; wave_launch_url?: unknown } | null;
    const id = typeof session?.id === "string" ? session.id : null;
    const adresse = typeof session?.wave_launch_url === "string" ? session.wave_launch_url : null;
    if (!id || !adresse) {
      return {
        statut: "impayable",
        motif: "Wave n'a pas renvoye d'adresse de paiement. Aucune somme n'a ete debitee.",
      };
    }

    return { statut: "redirection", redirectUrl: adresse, reference: id };
  }

  /**
   * Verifie la notification. Toute signature absente, mal formee, hors fenetre
   * de rejeu ou differente de celle calculee donne `false` : la notification
   * est alors rejetee, et aucune facture n'est modifiee.
   */
  verifierNotification(corpsBrut: string, signature: string | null): boolean {
    return verifyingWaveWebhookSignature(corpsBrut, signature);
  }
}

/** Wave l'URL de retour telle quelle ; on y ajoute le marqueur d'echec. */
function urlDErreur(returnUrl: string): string {
  try {
    const url = new URL(returnUrl);
    url.searchParams.set("paiement", "echec");
    return url.toString();
  } catch {
    return returnUrl;
  }
}

interface ReponseWave {
  ok: boolean;
  code: number;
  donnees: unknown;
}

async function appelerWave(conf: ConfigurationWave, url: string, corps: Record<string, string>): Promise<ReponseWave> {
  const controleur = new AbortController();
  const minuterie = setTimeout(() => controleur.abort(), conf.delaiMs);
  try {
    const reponse = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${conf.cle}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(corps),
      signal: controleur.signal,
    });
    const texte = await reponse.text();
    let donnees: unknown = null;
    try {
      donnees = texte ? JSON.parse(texte) : null;
    } catch {
      donnees = null;
    }
    return { ok: reponse.ok, code: reponse.status, donnees };
  } catch (erreur) {
    // Panne reseau ou delai depasse : on refuse, on ne declare rien.
    console.error("[mgs-billing] Appel Wave impossible.", erreur);
    return { ok: false, code: 0, donnees: null };
  } finally {
    clearTimeout(minuterie);
  }
}

/** Message lisible pour le client, sans jamais divulguer la cle d'API. */
function messageDErreur(reponse: ReponseWave, defaut: string): string {
  const donnees = reponse.donnees as { message?: unknown; error_description?: unknown } | null;
  const detail = donnees?.message ?? donnees?.error_description;
  const suffixe = typeof detail === "string" && detail ? ` (${detail})` : "";
  if (reponse.code === 401 || reponse.code === 403) {
    return `Wave a refuse la cle d'API${suffixe}. Verifiez WAVE_API_KEY.`;
  }
  return `${defaut}${suffixe}`;
}

/**
 * Lit un evenement de notification Wave.
 *
 * SPECIFIQUE A WAVE, ISOLE ICI : c'est le seul endroit a corriger si le
 * vocabulaire des evenements change. Un evenement qui n'est pas un paiement
 * donne `null`, jamais un paiement suppose reussi.
 */
export function analyserNotificationWave(corpsBrut: string): ResultatNotification | null {
  const evenement = JSON.parse(corpsBrut) as {
    id?: unknown;
    type?: unknown;
    data?: {
      id?: unknown;
      amount?: unknown;
      currency?: unknown;
      client_reference?: unknown;
      payment_status?: unknown;
      checkout_status?: unknown;
      when_completed?: unknown;
    } | null;
  };

  const type = typeof evenement.type === "string" ? evenement.type : "";
  const donnees = evenement.data;
  const id = typeof donnees?.id === "string" ? donnees.id : null;
  if (!type.startsWith("checkout.session.") || !id) return null;

  // « completed » ne suffit pas : Wave envoie aussi des evenements de session
  // terminee sans paiement (abandon, expiration). Le paiement n'est dit reussi
  // que si la session ET le paiement le sont.
  const reussi =
    type === "checkout.session.completed" &&
    donnees?.payment_status === "succeeded" &&
    donnees?.checkout_status === "complete";

  const diviseur = nombre("WAVE_DIVISEUR_MONTANT", 100);
  const montantBrut = Number(donnees?.amount);
  const montantCents = Number.isFinite(montantBrut) ? Math.round(montantBrut * diviseur) : null;
  const devise = typeof donnees?.currency === "string" ? donnees.currency.toUpperCase() : null;
  const reference = typeof donnees?.client_reference === "string" ? donnees.client_reference : null;
  const terminee = typeof donnees?.when_completed === "string" ? donnees.when_completed : null;

  return {
    type,
    idPrestataire: id,
    referenceClient: reference,
    montantCents,
    devise,
    reussi,
    date: dateUtilisable(terminee),
  };
}

/** Une date illisible ne doit jamais devenir une date de reglement. */
function dateUtilisable(valeur: string | null): string | null {
  if (!valeur) return null;
  const instant = Date.parse(valeur);
  return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
}

/**
 * Verifie l'en-tete `Wave-Signature` d'une notification, sans dependre de la
 * classe. C'est la forme reutilisable de `PrestataireWave.verifierNotification`
 * (les deux passent par ici : une seule formule, pas deux qui divergent).
 *
 * Fail-closed : toute signature absente, mal formee, hors fenetre de rejeu ou
 * differente de celle calculee donne `false`. Sans `WAVE_WEBHOOK_SECRET`, rien
 * n'est verifiable, donc tout est refuse.
 */
export function verifyingWaveWebhookSignature(corpsBrut: string, signature: string | null): boolean {
  const conf = configuration();
  if (!conf || !signature || corpsBrut.length === 0) return false;

  const { horodatage, signatures } = lireEnteteSignature(signature);
  if (!horodatage || signatures.length === 0) return false;

  const instant = Number(horodatage) * 1000;
  if (!Number.isFinite(instant)) return false;
  if (Math.abs(Date.now() - instant) > FENETRE_REJEU_MS) return false;

  const attendue = crypto
    .createHmac("sha256", conf.secretSignature)
    .update(horodatage + corpsBrut, "utf8")
    .digest("hex");

  return signatures.some((recue) => signaturesEgales(attendue, recue));
}

/** Ce qu'on lit dans une session Wave, une fois le voile levee. */
export type ResultatSessionWave = {
  id: string;
  /** Adresse a ouvrir dans le navigateur du client, ou `null` si absente. */
  payUrl: string | null;
  paymentStatus: string | null;
  checkoutStatus: string | null;
  /** Montant annonce, ramene en centimes, ou `null` si illisible/absent. */
  montantCents: number | null;
  devise: string | null;
  /** Reference de la facture passee en `client_reference` par l'integrateur historique. */
  clientReference: string | null;
  /** Reference passee en `client_reference_id` (identifiant interne), si presente. */
  clientReferenceId: string | null;
  whenCompleted: string | null;
  /** true uniquement si Wave dit que l'argent est entre. */
  payee: boolean;
};

/** Referances acceptees dans un chemin d'API : evite toute injection de trajet. */
const REFERENCE_SESSION_SURE = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * Lit le payload d'une session Wave (`GET /v1/checkout/sessions/{id}` ou reponse
 * de creation). Accepte l'objet JSON ou sa serialisation textuelle.
 *
 * Renvoie `null` quand rien d'exploitable n'est reconnaissable : un payload
 * illisible ne doit jamais devenir un paiement suppose reussi.
 */
export function analyserSessionWave(payload: unknown): ResultatSessionWave | null {
  let objet: unknown = payload;
  if (typeof objet === "string") {
    try {
      objet = JSON.parse(objet) as unknown;
    } catch {
      return null;
    }
  }
  const session = objet as {
    id?: unknown;
    wave_launch_url?: unknown;
    pay_url?: unknown;
    launch_url?: unknown;
    payment_status?: unknown;
    checkout_status?: unknown;
    status?: unknown;
    amount?: unknown;
    currency?: unknown;
    client_reference?: unknown;
    client_reference_id?: unknown;
    when_completed?: unknown;
  } | null;
  if (!session || typeof session !== "object") return null;

  const id = typeof session.id === "string" && session.id ? session.id : null;
  if (!id) return null;

  const payUrl =
    (typeof session.wave_launch_url === "string" && session.wave_launch_url ? session.wave_launch_url : null) ??
    (typeof session.pay_url === "string" && session.pay_url ? session.pay_url : null) ??
    (typeof session.launch_url === "string" && session.launch_url ? session.launch_url : null);

  const paymentStatus = premiereChaine(session.payment_status, session.status);
  const checkoutStatus = premiereChaine(session.checkout_status);

  const diviseur = nombre("WAVE_DIVISEUR_MONTANT", 100);
  const montantBrut = Number(session.amount);
  const montantCents = Number.isFinite(montantBrut) ? Math.round(montantBrut * diviseur) : null;
  const devise = typeof session.currency === "string" && session.currency ? session.currency.toUpperCase() : null;
  const clientReference =
    typeof session.client_reference === "string" && session.client_reference ? session.client_reference : null;
  const clientReferenceId =
    typeof session.client_reference_id === "string" && session.client_reference_id
      ? session.client_reference_id
      : null;
  const whenCompletedBrute = premiereChaine(session.when_completed);
  const whenCompleted = whenCompletedBrute ? dateUtilisable(whenCompletedBrute) : null;

  // Meme regle que la notification : "completed" ne suffit pas. Le paiement
  // n'est dit reussi que si la session ET le paiement le sont (ou, a defaut de
  // statut de session renvoye, si le paiement est clairement reussi).
  const paiementOk = estStatutSucces(paymentStatus);
  const sessionOk = checkoutStatus === null ? true : estStatutComplet(checkoutStatus);
  const payee = paiementOk && sessionOk;

  return {
    id,
    payUrl,
    paymentStatus,
    checkoutStatus,
    montantCents,
    devise,
    clientReference,
    clientReferenceId,
    whenCompleted,
    payee,
  };
}

function premiereChaine(...valeurs: unknown[]): string | null {
  for (const valeur of valeurs) {
    if (typeof valeur === "string" && valeur.trim()) return valeur.trim().toLowerCase();
  }
  return null;
}

function estStatutSucces(statut: string | null): boolean {
  return statut !== null && ["succeeded", "success", "paid", "completed", "complete"].includes(statut);
}

function estStatutComplet(statut: string | null): boolean {
  return statut !== null && ["complete", "completed", "succeeded", "success", "paid"].includes(statut);
}

/**
 * Ce que renvoie `recupererSessionWave` : un etat exploitable sans exception,
 * jamais un « payee » devine.
 */
export type ConfirmationSessionWave = {
  /** false si la configuration est incomplete : aucune requete n'a ete faite. */
  configure: boolean;
  /** true si Wave a repondu avec une session lisible. */
  trouvee: boolean;
  /** true uniquement si Wave dit que l'argent est entre (voir `payee` du payload). */
  payee: boolean;
  session: ResultatSessionWave | null;
  motif?: string;
};

/**
 * Relit une session Wave par son identifiant (`GET {base}{cheminSession}/{id}`)
 * pour confirmer un paiement cote serveur, en complement — jamais en
 * remplacement — de la notification signee.
 *
 * Cette fonction est en LECTURE SEULE : elle ne modifie aucune facture. Seul le
 * chemin `/api/v1/billing/notification` solde une facture, sur signature
 * verifiee. Elle sert au rapprochement (« le paiement est-il bien encaisse
 * chez Wave ? ») sans jamais ecrire.
 */
export async function recupererSessionWave(sessionId: string): Promise<ConfirmationSessionWave> {
  const conf = configuration();
  if (!conf) {
    return {
      configure: false,
      trouvee: false,
      payee: false,
      session: null,
      motif: "Wave n'est pas configure : il manque la cle d'API ou le secret de signature.",
    };
  }
  const id = sessionId.trim();
  if (!REFERENCE_SESSION_SURE.test(id)) {
    return { configure: true, trouvee: false, payee: false, session: null, motif: "Identifiant de session Wave invalide." };
  }

  const base = conf.base.replace(/\/+$/, "");
  const chemin = conf.cheminSession.replace(/\/+$/, "");
  const url = `${base}${chemin}/${encodeURIComponent(id)}`;

  const controleur = new AbortController();
  const minuterie = setTimeout(() => controleur.abort(), conf.delaiMs);
  try {
    const reponse = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${conf.cle}` },
      signal: controleur.signal,
    });
    const texte = await reponse.text();
    if (!reponse.ok) {
      console.warn("[mgs-billing] Wave a refuse la relecture de session.", { code: reponse.status });
      return {
        configure: true,
        trouvee: false,
        payee: false,
        session: null,
        motif:
          reponse.status === 401 || reponse.status === 403
            ? "Wave a refuse la cle d'API. Verifiez WAVE_API_KEY."
            : `Wave a repondu ${reponse.status} a la relecture de session. Le paiement n'est pas confirme.`,
      };
    }
    const session = analyserSessionWave(texte);
    if (!session) {
      return {
        configure: true,
        trouvee: false,
        payee: false,
        session: null,
        motif: "Reponse de Wave illisible : le paiement n'est pas confirme.",
      };
    }
    return { configure: true, trouvee: true, payee: session.payee, session };
  } catch (erreur) {
    // Panne reseau ou delai depasse : on ne confirme rien.
    console.error("[mgs-billing] Relecture de session Wave impossible.", erreur);
    return {
      configure: true,
      trouvee: false,
      payee: false,
      session: null,
      motif: "Wave injoignable pour relire la session. Le paiement n'est pas confirme.",
    };
  } finally {
    clearTimeout(minuterie);
  }
}
