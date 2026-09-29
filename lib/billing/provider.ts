/**
 * Prestataires de paiement.
 *
 * Aucun prestataire n'est branche a ce jour. Plutot que d'ecrire du code
 * Orange Money ou Wave a l'avance et de le retrancher plus tard, on definit ce
 * qu'un prestataire doit savoir faire. Brancher un prestataire consiste a
 * ecrire une classe qui respecte cette interface, et a l'enregistrer dans
 * `prestataireActif`. Ni le schema, ni l'API, ni l'interface ne bougent.
 *
 * Le marche est le Burkina Faso : Wave et Orange Money sont les deux acteurs de
 * reference, mais le choix appartient au proprietaire, pas a ce code.
 */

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

export interface Prestataire {
  readonly id: IdentifiantPrestataire;
  readonly libelle: string;
  readonly estConfigure: boolean;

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

const aucun = new AucunPrestataire();

/**
 * Prestataire a utiliser. Un prestataire « configure » se declare par sa
 * variable d'environnement ; tant qu'elle est absente, on renvoie le refus
 * explicite plutot qu'une erreur obscure.
 */
export function prestataireActif(): Prestataire {
  const choix = (process.env.MGS_BILLING_PROVIDER ?? "aucun").trim().toLowerCase();
  if (choix === "aucun") return aucun;
  // Un prestataire annonce mais sans ses secrets : on retombe sur le refus
  // explicite, et non sur une erreur 500 au moment de payer.
  if (choix === "wave" && !process.env.WAVE_API_KEY) return aucun;
  if (choix === "orange_money" && !process.env.ORANGE_MONEY_CLIENT_SECRET) return aucun;
  return aucun;
}

export function situationFacturation(): {
  configure: boolean;
  prestataire: string;
  /** Affiche au proprietaire : ce qui se passe quand un client tente de payer. */
  message: string;
} {
  const prestataire = prestataireActif();
  return {
    configure: prestataire.estConfigure,
    prestataire: prestataire.libelle,
    message: prestataire.estConfigure
      ? `Encaissement automatique via ${prestataire.libelle}.`
      : "Encaissement manuel : les factures sont creees puis reglees par virement ou especes. " +
        "Aucun prestataire de paiement n'est encore branche.",
  };
}
