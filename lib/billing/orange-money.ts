import crypto from "node:crypto";

import type { DemandePaiement, Prestataire, ReponsePaiement, ResultatNotification } from "./provider";

/**
 * Orange Money — Orange Money Web Payment / M Payment, marche burkinabe.
 *
 * CE QUI EST DOCUMENTE, ET CE QUI NE L'EST PAS — a lire avant de mettre en
 * service, car c'est tout l'objet de ce module.
 *
 * Ce que la documentation publique d'Orange permet d'affirmer :
 *  - l'offre est reservee aux commercants Orange Money enregistres (KYC), et le
 *    contrat d'integration se signe avec Orange Burkina (ou un agregateur
 *    agree). Les identifiants ne s'obtiennent donc pas en ligne ;
 *  - le parcours est une redirection : le marchand renvoie le client vers une
 *    adresse de paiement Orange Money, qui appelle ensuite l'URL de
 *    notification du marchand. Il n'y a pas d'appel serveur « creer une
 *    session » comme chez Wave.
 *
 * Ce qui n'est PAS public, et que je ne vais pas inventer :
 *  - l'adresse exacte de l'API et le chemin de la page de paiement varient selon
 *    le contrat et le pays. Ils sont donc des variables d'environnement, pour
 *    que le proprietaire les corrige sans toucher au code ;
 *  - surtout, Orange Money ne publie pas d'algorithme de signature de ses
 *    notifications. On ne peut donc pas ecrire une verification « exacte ».
 *    Celle ecrite ici calcule un HMAC-SHA256 du corps brut — un schema
 *    fail-closed : une formule qui ne correspond pas rejette, elle n'accepte
 *    jamais — et elle est inactive par defaut.
 *
 * Consequence assumee : tant que le schema n'est pas explicitement indique
 * (`ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256`), Orange Money est considere
 * comme NON CONFIGURE : les paiements sont refuses, et aucune facture ne peut
 * etre marquee payee automatiquement. Encaisser sans pouvoir prouver
 * l'encaissement laisserait des clients ayant paye et une facture ouverte.
 */

const BASE_PAR_DEFAUT = "https://api.orange.com";
const CHEMIN_PAIEMENT_PAR_DEFAUT = "/webpayment/v1/merchantpayment";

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

interface ConfigurationOrangeMoney {
  merchantKey: string;
  /**
   * Secret client du contrat. Le parcours de redirection ne l'utilise pas
   * directement, mais il fait partie de ce qu'Orange.delivre au commercant, et
   * il sert aux appels authentifies (jeton, verification d'etat d'un
   * paiement) que l'integrateur peut avoir a brancher. Son absence signifie
   * que le contrat n'est pas complet : on ne declare pas le prestataire
   * configure.
   */
  clientSecret: string;
  secretNotification: string;
  urlNotification: string;
  base: string;
  cheminPaiement: string;
  enteteSignature: string;
  schema: string;
  /** 100 (defaut) : les centimes de la facture deviennent des francs entiers. */
  diviseur: number;
}

function configuration(): ConfigurationOrangeMoney | null {
  const merchantKey = secret("ORANGE_MONEY_MERCHANT_KEY");
  const clientSecret = secret("ORANGE_MONEY_CLIENT_SECRET");
  const secretNotification = secret("ORANGE_MONEY_NOTIFICATION_SECRET");
  const urlNotification = secret("ORANGE_MONEY_URL_NOTIFICATION");
  const schema = valeur("ORANGE_MONEY_SCHEMA_SIGNATURE", "aucun").toLowerCase();
  // Sans schema de signature connu, aucune notification ne peut etre verifiee.
  // Le prestataire n'est donc pas « configure » : encaisser sans pouvoir le
  // prouver laisserait des factures bloquees apres un paiement reel.
  if (!merchantKey || !clientSecret || !secretNotification || !urlNotification) return null;
  if (schema !== "hmac_sha256") return null;
  return {
    merchantKey,
    clientSecret,
    secretNotification,
    urlNotification,
    base: valeur("ORANGE_MONEY_API_BASE_URL", BASE_PAR_DEFAUT).replace(/\/+$/, ""),
    cheminPaiement: valeur("ORANGE_MONEY_PAIEMENT_PATH", CHEMIN_PAIEMENT_PAR_DEFAUT),
    enteteSignature: valeur("ORANGE_MONEY_ENTETE_SIGNATURE", "x-orange-signature"),
    schema,
    diviseur: nombre("ORANGE_MONEY_DIVISEUR_MONTANT", 100),
  };
}

/** Variables manquantes pour encaisser ET pouvoir prouver l'encaissement. */
export function variablesManquantesOrangeMoney(): string[] {
  const manquantes: string[] = [];
  if (!secret("ORANGE_MONEY_MERCHANT_KEY")) manquantes.push("ORANGE_MONEY_MERCHANT_KEY");
  if (!secret("ORANGE_MONEY_CLIENT_SECRET")) manquantes.push("ORANGE_MONEY_CLIENT_SECRET");
  if (!secret("ORANGE_MONEY_URL_NOTIFICATION")) manquantes.push("ORANGE_MONEY_URL_NOTIFICATION");
  if (!secret("ORANGE_MONEY_NOTIFICATION_SECRET")) manquantes.push("ORANGE_MONEY_NOTIFICATION_SECRET");
  if (valeur("ORANGE_MONEY_SCHEMA_SIGNATURE", "aucun").toLowerCase() !== "hmac_sha256") {
    manquantes.push("ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256");
  }
  return manquantes;
}

export class PrestataireOrangeMoney implements Prestataire {
  readonly id = "orange_money" as const;
  readonly libelle = "Orange Money";

  get enteteSignature(): string {
    return valeur("ORANGE_MONEY_ENTETE_SIGNATURE", "x-orange-signature");
  }

  get estConfigure(): boolean {
    return configuration() !== null;
  }

  /**
   * Ouvre une session de paiement.
   *
   * Orange Money fonctionne par redirection : on construit l'adresse de
   * paiement, et c'est le navigateur du client qui la suit. Comme chez Wave,
   * cette methode n'encaisse rien et ne marque aucune facture : elle donne
   * seulement le moyen de payer.
   */
  async creerSessionPaiement(demande: DemandePaiement): Promise<ReponsePaiement> {
    const conf = configuration();
    if (!conf) {
      return {
        statut: "impayable",
        motif: `Orange Money n'est pas configure : ${variablesManquantesOrangeMoney().join(", ")} manque.`,
      };
    }

    if (demande.amountCents <= 0) {
      return { statut: "impayable", motif: "Le montant de la facture est nul ou invalide." };
    }

    // Sans reference, un paiement Orange Money ne pourrait etre rattache a
    // aucune facture. On refuse plutot que d'ouvrir un paiement orphelin que
    // personne ne pourrait rapprocher.
    if (!demande.reference) {
      return {
        statut: "impayable",
        motif: "Paiement impossible : la facture n'a pas de numero de reference a transmettre.",
      };
    }

    const montant = Math.round(demande.amountCents / conf.diviseur);
    if (montant <= 0) {
      return {
        statut: "impayable",
        motif: "Le montant de la facture est trop faible pour etre encaisse par Orange Money.",
      };
    }

    let adresse: URL;
    try {
      adresse = new URL(conf.base + conf.cheminPaiement);
    } catch {
      return {
        statut: "impayable",
        motif: "Adresse de paiement Orange Money invalide : verifiez ORANGE_MONEY_API_BASE_URL et ORANGE_MONEY_PAIEMENT_PATH.",
      };
    }

    adresse.searchParams.set("merchant_key", conf.merchantKey);
    adresse.searchParams.set("order_id", demande.reference);
    adresse.searchParams.set("currency", demande.currency || "XOF");
    adresse.searchParams.set("amount", String(montant));
    adresse.searchParams.set("return_url", demande.returnUrl);
    adresse.searchParams.set("cancel_url", demande.erreurUrl ?? urlDErreur(demande.returnUrl));
    adresse.searchParams.set("notif_url", conf.urlNotification);
    adresse.searchParams.set("lang", valeur("ORANGE_MONEY_LANGUE", "fr"));

    return { statut: "redirection", redirectUrl: adresse.toString(), reference: demande.reference };
  }

  /**
   * Verifie la signature d'une notification.
   *
   * `ORANGE_MONEY_SCHEMA_SIGNATURE` vaut `aucun` par defaut : aucun algorithme
   * de signature Orange Money n'etant public, la classe se declare alors non
   * configuree et toute notification est refusee plutot que d'accepter une
   * facture sur une formule devinee. Pour activer la verification, le
   * proprietaire doit indiquer le schema prevu par son contrat partenaire et
   * fournir le secret correspondant.
   */
  verifierNotification(corpsBrut: string, signature: string | null): boolean {
    const conf = configuration();
    if (!conf || !signature || corpsBrut.length === 0) return false;

    const calculee = crypto
      .createHmac("sha256", conf.secretNotification)
      .update(corpsBrut, "utf8")
      .digest("hex");
    const recue = signature.trim();
    if (signaturesEgales(calculee, recue)) return true;
    // Certains portails envoient la meme valeur en base64.
    return signaturesEgales(Buffer.from(calculee, "hex").toString("base64"), recue);
  }
}

function signaturesEgales(attendue: string, recue: string): boolean {
  const a = Buffer.from(attendue, "utf8");
  const b = Buffer.from(recue, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function urlDErreur(returnUrl: string): string {
  try {
    const url = new URL(returnUrl);
    url.searchParams.set("paiement", "annule");
    return url.toString();
  } catch {
    return returnUrl;
  }
}

/**
 * Lit une notification Orange Money.
 *
 * SPECIFIQUE A ORANGE MONEY, ISOLE ICI. La notification arrive generalement en
 * formulaire (`order_id`, `payment_id`, `status`, `amount`, `currency`, `key`) ;
 * un corps JSON est aussi accepte. Le champ `key` n'est qu'un rappel de la
 * cle commercant : ce n'est pas une authentification, et il n'est pas utilise
 * comme telle. L'authentification, c'est la signature, traitee plus haut.
 */
export function analyserNotificationOrangeMoney(corpsBrut: string): ResultatNotification | null {
  const champs = lireChamps(corpsBrut);

  const orderId = champs.get("order_id") ?? champs.get("orderId");
  if (!orderId) return null;

  const statut = (champs.get("status") ?? "").toUpperCase();
  // `SUCCESS` est le seul statut qui dit que l'argent est entre. Tout le reste
  // — paiement en attente, echec, notification de test — laisse la facture en
  // attente, telle quelle.
  const reussi = statut === "SUCCESS";

  const montantBrut = Number((champs.get("amount") ?? "").replace(/\s/g, ""));
  const diviseur = nombre("ORANGE_MONEY_DIVISEUR_MONTANT", 100);
  const montantCents = reussi && Number.isFinite(montantBrut) ? Math.round(montantBrut * diviseur) : null;
  const deviseBrute = champs.get("currency");
  const devise = deviseBrute ? deviseBrute.toUpperCase() : null;

  return {
    type: `orange_money.${statut.toLowerCase() || "inconnue"}`,
    idPrestataire: champs.get("payment_id") ?? orderId,
    referenceClient: orderId,
    montantCents,
    devise,
    reussi,
    date: null,
  };
}

function lireChamps(corpsBrut: string): Map<string, string> {
  const champs = new Map<string, string>();
  const texte = corpsBrut.trim();
  if (!texte) return champs;

  if (texte.startsWith("{")) {
    const objet = JSON.parse(texte) as Record<string, unknown>;
    for (const [cle, valeur] of Object.entries(objet)) {
      if (typeof valeur === "string" || typeof valeur === "number") champs.set(cle, String(valeur));
    }
    return champs;
  }

  for (const [cle, valeur] of new URLSearchParams(texte)) champs.set(cle, valeur);
  return champs;
}
