/**
 * Prestataires de paiement.
 *
 * Le marche est le Burkina Faso : Wave et Orange Money sont les deux acteurs de
 * reference. On definit ici ce qu'un prestataire doit savoir faire, et deux
 * classes viennent s'y brancher derriere : `PrestataireWave` (Wave Business,
 * Checkout API) et `PrestataireOrangeMoney` (Orange Money Web Payment). Ni le
 * schema, ni l'API, ni le tableau de bord ne bougent : brancher un prestataire
 * consiste a ecrire une classe qui respecte cette interface et a l'enregistrer
 * dans `prestataireActif`.
 *
 * Regle non negociable, rappelee partout : aucun paiement n'est declare reussi
 * sans une preuve portant la signature du prestataire. Une notification non
 * signee est rejetee, et un prestataire dont on ne peut pas verifier les
 * notifications n'est jamais considere « configure » — le systeme retombe alors
 * sur le refus explicite, plutot que de simuler un encaissement.
 */

import {
  PrestataireOrangeMoney,
  analyserNotificationOrangeMoney,
  variablesManquantesOrangeMoney,
} from "./orange-money";
import { PrestataireWave, analyserNotificationWave, variablesManquantesWave } from "./wave";

export type IdentifiantPrestataire = "aucun" | "wave" | "orange_money";

export type StatutPaiement = "impayable" | "redirection";

export interface DemandePaiement {
  tenantId: string;
  tenantName: string;
  planCode: string;
  amountCents: number;
  currency: string;
  returnUrl: string;
  customerEmail?: string;
  /**
   * Reference de la facture chez nous (son numero). C'est elle qui permet de
   * rapprocher une notification du bon facture : sans elle, aucun paiement ne
   * peut etre rattache a rien.
   */
  reference?: string;
  /** Adresse de retour en cas d'echec. Par defaut, derivee de `returnUrl`. */
  erreurUrl?: string;
}

export interface ReponsePaiement {
  statut: StatutPaiement;
  /** Renseignee uniquement si le prestataire redirige le client vers sa page. */
  redirectUrl?: string;
  /** Reference chez le prestataire, pour rapprocher la facture du paiement. */
  reference?: string;
  /** Motif lisible quand `statut` vaut "impayable". */
  motif?: string;
}

/** Ce qu'une notification signee dit du paiement, une fois leve le voile. */
export interface ResultatNotification {
  /** Evenement recu, pour le journal et les tests du prestataire. */
  type: string;
  /** Reference du paiement chez le prestataire (ex. `cos-...` chez Wave). */
  idPrestataire: string;
  /** Reference de la facture chez nous, si le prestataire l'a restituee. */
  referenceClient: string | null;
  /** Montant annonce, ramene en centimes, ou `null` si la notification ne le dit pas. */
  montantCents: number | null;
  devise: string | null;
  /** Le prestataire dit-il que l'argent est entre ? */
  reussi: boolean;
  /** Date de paiement annoncee, si elle est exploitable. */
  date: string | null;
}

export interface Prestataire {
  readonly id: IdentifiantPrestataire;
  readonly libelle: string;
  readonly estConfigure: boolean;
  /** En-tete HTTP dans lequel lire la signature d'une notification. */
  readonly enteteSignature: string;

  /** Ouvre une session de paiement chez le prestataire. */
  creerSessionPaiement(demande: DemandePaiement): Promise<ReponsePaiement>;

  /**
   * Verifie la signature d'une notification de paiement. Une notification non
   * signee doit etre rejetee : c'est ce qui empeche un tiers de declarer une
   * facture payee.
   */
  verifierNotification(corpsBrut: string, signature: string | null): boolean;
}

/**
 * Comportement par defaut : aucun encaissement automatique.
 *
 * On ne simule surtout pas un paiement reussi. Un prestataire qui pretend avoir
 * encaisse alors que non, ferait trescailler des factures en "payee" : pire que
 * de ne rien encaisser du tout. On refuse donc explicitement, et l'interface
 * affiche que l'encaissement se fait a la main.
 */
class AucunPrestataire implements Prestataire {
  readonly id = "aucun" as const;
  readonly libelle = "Aucun prestataire configure";
  readonly estConfigure = false;
  readonly enteteSignature = "x-signature";

  async creerSessionPaiement(): Promise<ReponsePaiement> {
    return {
      statut: "impayable",
      motif:
        "Aucun prestataire de paiement n'est configure. La facture est enregistree et " +
        "l'encaissement se fait manuellement, jusqu'au branchement d'un prestataire.",
    };
  }

  verifierNotification(): boolean {
    return false;
  }
}

/**
 * Prestataire annonce par l'environnement mais incomplet.
 *
 * On ne leve pas une erreur : une erreur 500 au moment de payer ferait croire a
 * une panne. On renvoie le meme refus explicite que `AucunPrestataire`, en
 * disant quelle variable manque. Aucun secret n'est affiche.
 */
class PrestataireIncomplet implements Prestataire {
  constructor(
    readonly id: Exclude<IdentifiantPrestataire, "aucun">,
    readonly libelle: string,
    private readonly variablesManquantes: string[],
  ) {}

  readonly estConfigure = false;
  readonly enteteSignature = "x-signature";

  async creerSessionPaiement(): Promise<ReponsePaiement> {
    return {
      statut: "impayable",
      motif:
        `${this.libelle} est choisi mais pas configure : ${this.variablesManquantes.join(", ")} ` +
        `manque${this.variablesManquantes.length > 1 ? "nt" : ""}. ` +
        "Aucun encaissement n'est declenche, la facture reste a regler a la main.",
    };
  }

  verifierNotification(): boolean {
    return false;
  }
}

const aucun = new AucunPrestataire();

/**
 * Prestataire a utiliser. Un prestataire « configure » se declare par ses
 * variables d'environnement ; tant qu'elles sont absentes, on renvoie le refus
 * explicite plutot qu'une erreur obscure.
 */
export function prestataireActif(): Prestataire {
  const choix = (process.env.MGS_BILLING_PROVIDER ?? "aucun").trim().toLowerCase();

  if (choix === "wave") {
    const wave = new PrestataireWave();
    if (wave.estConfigure) return wave;
    return new PrestataireIncomplet("wave", "Wave", variablesManquantesWave());
  }

  if (choix === "orange_money") {
    const orange = new PrestataireOrangeMoney();
    if (orange.estConfigure) return orange;
    return new PrestataireIncomplet("orange_money", "Orange Money", variablesManquantesOrangeMoney());
  }

  return aucun;
}

/**
 * Traduit une notification deja verifiee en information exploitable.
 *
 * Chaque prestataire a son propre vocabulaire : les specifics restent dans son
 * module. Un corps illisible, ou un evenement qui ne parle pas de paiement,
 * donne `null` — jamais un paiement suppose reussi.
 */
export function analyserNotification(prestataire: Prestataire, corpsBrut: string): ResultatNotification | null {
  try {
    if (prestataire.id === "wave") return analyserNotificationWave(corpsBrut);
    if (prestataire.id === "orange_money") return analyserNotificationOrangeMoney(corpsBrut);
  } catch (erreur) {
    // Un corps illisible se refuse silencieusement : on ne devine pas ce que le
    // prestataire a voulu dire.
    console.warn("[mgs-billing] Notification illisible.", erreur);
  }
  return null;
}

export function situationFacturation(): {
  configure: boolean;
  prestataire: string;
  /** Affiche au proprietaire : ce qui se passe quand un client tente de payer. */
  message: string;
} {
  const prestataire = prestataireActif();

  if (!prestataire.estConfigure && prestataire.id !== "aucun") {
    return {
      configure: false,
      prestataire: prestataire.libelle,
      message:
        `${prestataire.libelle} est choisi mais incomplet : l'encaissement est refuse. ` +
        "Completes les variables manquantes, ou remets MGS_BILLING_PROVIDER sur « aucun » " +
        "pour repasser en encaissement manuel. Aucun paiement ne sera declare reussi sans " +
        "notification signee par le prestataire.",
    };
  }

  return {
    configure: prestataire.estConfigure,
    prestataire: prestataire.libelle,
    message: prestataire.estConfigure
      ? `Encaissement automatique via ${prestataire.libelle}. Une facture n'est passee payee ` +
        "que sur notification signee du prestataire."
      : "Encaissement manuel : les factures sont creees puis reglees par virement ou especes. " +
        "Aucun prestataire de paiement n'est encore branche.",
  };
}
