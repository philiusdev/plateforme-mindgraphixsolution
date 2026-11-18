/**
 * Le diagnostic destructeur de la console d'administration.
 *
 * DECISION DU PROPRIETAIRE (objectif 2026-11) : les boutons de la console
 * agissent SANS code personnel, sauf pour les actions destructrices. Ce
 * module est l'unique définition de ce qui est destructeur ; chaque route
 * d'administration qui mélange gestes courants et gestes destructeurs le
 * consulte au lieu de décider seule. Un seul endroit à modifier si la
 * frontière bouge : c'est le rôle de `ACTIONS_DESTRUCTRICES` ci-dessous.
 *
 * ---------------------------------------------------------------------------
 * LA TABLE DESTRUCTRICE (exhaustive, fait autorité)
 * ---------------------------------------------------------------------------
 *
 *   #  Mutation (kind)                                    Raison                    Pourquoi
 *   1  billing_subscription, status ∈ {canceled,         abonnement_resilie       Repérer un abonné payant qui
 *      past_due, unpaid} (sur une résiliation en cours   ou résiliation_         bascule en impayé ou qui part :
 *      ou demandée à la prochaine échéance)              programmee               la plateforme perd l'argent,
 *                                                                               la décision se confirme.
 *      billing_subscription, cancel_at_period_end=true    résiliation_programmee    Même geste que canceled, étalé.
 *   2  billing_settings.require_active_subscription      coupure_acces            « Couper l'accès » : bascule du
 *      (toute transition, dans les deux sens)                                       droit des sites non abonnés à
 *                                                                               répondre. Le sens inverse
 *                                                                               (rétablir) rouvre l'accès d'un
 *                                                                               coup à tous les impayés : même
 *                                                                               garde, le bouton n'est pas anodin.
 *   3  billing_invoice, status → "paid"                  encaissement_facture     Enregistrer un encaissement
 *                                                                               (l'argent entre pour de bon).
 *      billing_invoice, status ∈ {void, uncollectible}   creance_effacee          Effacer une créance : la facture
 *                                                                               ne sera jamais réglée. (Extension
 *                                                                               documentée de la liste — void et
 *                                                                               uncollectible effacent une
 *                                                                               créance comme un paid l'encaisse,
 *                                                                               donc même famille.)
 *   4  site_admin (nommer ou retirer un administrateur   retrait_administrateur   La liste cite le retrait ;
 *      d'espace — accorder et retirer le même droit)                            accorder le même droit en un
 *                                                                               clic d'un seul geste non
 *                                                                               confirmé serait une porte
 *                                                                               ouverte à l'élévation.
 *   5  tenant, status → "suspended"                       suspension_client        Suspendre un client coupe
 *                                                                               l'accès public de tous ses sites.
 *                                                                               (Le sens inverse, réactivation,
 *                                                                               n'est pas destructeur.)
 *   6  site, archived_at fourni (archivage)              archivage_site           Archiver un site le sort de la
 *                                                                               sonde et des accès ; la donnée
 *                                                                               survit, le service s'arrête.
 *   7  agency_vitrine, severity → "critical"             vitrine_critique         Diffuser un bandeau critique
 *                                                                               sur la vitrine publique. Aucun
 *                                                                               kind « agency_vitrine » n'existe
 *                                                                               aujourd'hui ; la règle est posée
 *                                                                               pour le jour où elle apparaît.
 *   8  announcement, severity → "critical"               annonce_critique         Même geste : un bandeau critique
 *                                                                               sur tous les sites clients. C'est
 *                                                                               l'équivalent vivant du cas n° 7.
 *
 *   « Paying subscriber » : chaque ligne `billing_subscriptions` EST un
 *   abonné payant — c'est la seule table où un abonnement est enregistré.
 *   Peu importe le prix de l'offre : un abonné qui bascule en impayé ou en
 *   annulé est un abonné qui cesse de payer, donc la décision est traitée
 *   comme destructive quelle que soit l'offre.
 *
 *   Aucune mutation actuelle ne bascule la RLS via cette API : le pilotage de
 *   la base (`app/api/admin/development/base-de-donnees/route.ts`, toute
 *   application de migration — RLS comprise) vit hors de ce diagnostic et
 *   garde sa reauthentification complète, comme avant. Toute nouvelle kind
 *   qui franchirait la RLS DOIT être ajoutée à cette table, dans le même
 *   commit que sa route.
 *
 *   Tout ce qui n'est PAS dans cette table est, par définition, du geste
 *   courant de la console : sites (nom, url, type, échéance), tickets,
 *   demandes, offres, annonces non critiques, cloche, suivi, messages,
 *   devis et factures hors paiement. Un clic, aucun code personnel.
 */

/** Raisons reconnues, dans l'ordre de la table. */
export const ACTIONS_DESTRUCTRICES = [
  "abonnement_resilie",
  "resiliation_programmee",
  "coupure_acces",
  "encaissement_facture",
  "creance_effacee",
  "retrait_administrateur",
  "suspension_client",
  "archivage_site",
  "vitrine_critique",
  "annonce_critique",
] as const;

export type RaisonActionDestructrice = (typeof ACTIONS_DESTRUCTRICES)[number];

/** Statuts d'abonnement qui mettent fin (ou n'ouvrent jamais) à un abonnement payant. */
export const STATUTS_ABONNEMENT_FIN = ["canceled", "past_due", "unpaid"] as const;

/** Statuts de facture qui effacent la créance sans l'encaisser. */
export const STATUTS_FACTURE_EFFACEMENT = ["void", "uncollectible"] as const;

/**
 * Forme minimale d'une mutation à diagnostiquer. Les champs sont ceux que
 * les routes manipulent ; tout ce qui est absent vaut « non fourni ».
 */
export interface MutationAdministrative {
  kind: string;
  status?: string | null | undefined;
  severity?: string | null | undefined;
  require_active_subscription?: boolean | null | undefined;
  cancel_at_period_end?: boolean | null | undefined;
  /** Présent dans le payload => l'appel archive (date) ou restaure (null) le site. */
  archived_at?: unknown;
}

export interface DiagnosticActionDestructrice {
  destructrice: boolean;
  raison: RaisonActionDestructrice | null;
}

const NON_DESTRUCTRICE: DiagnosticActionDestructrice = { destructrice: false, raison: null };

/**
 * Diagnostique une mutation de la console. Pur, synchrone, sans I/O : le
 * rôle de la base (vérifier qu'un abonnement est payant) est déjà garanti
 * par la présence de la ligne `billing_subscriptions` ciblée.
 */
export function diagnostiquerActionDestructrice(
  mutation: MutationAdministrative,
): DiagnosticActionDestructrice {
  const { kind, status, severity, require_active_subscription, cancel_at_period_end, archived_at } = mutation;

  switch (kind) {
    case "billing_subscription":
      // Un passage à un statut de fin d'abonnement, ou la programmation
      // d'une résiliation à l'échéance : même geste, même confirmation.
      if (typeof status === "string" && (STATUTS_ABONNEMENT_FIN as readonly string[]).includes(status)) {
        return { destructrice: true, raison: "abonnement_resilie" };
      }
      if (cancel_at_period_end === true) {
        return { destructrice: true, raison: "resiliation_programmee" };
      }
      return NON_DESTRUCTRICE;

    case "billing_settings":
      if (typeof require_active_subscription === "boolean") {
        return { destructrice: true, raison: "coupure_acces" };
      }
      return NON_DESTRUCTRICE;

    case "billing_invoice":
      if (status === "paid") return { destructrice: true, raison: "encaissement_facture" };
      if (typeof status === "string" && (STATUTS_FACTURE_EFFACEMENT as readonly string[]).includes(status)) {
        return { destructrice: true, raison: "creance_effacee" };
      }
      return NON_DESTRUCTRICE;

    case "site_admin":
      return { destructrice: true, raison: "retrait_administrateur" };

    case "tenant":
      return status === "suspended"
        ? { destructrice: true, raison: "suspension_client" }
        : NON_DESTRUCTRICE;

    case "site":
      // L'archivage porte sur `archived_at`, absent des schémas `update`
      // actuels : la règle est posée pour le payload qui le portera.
      // `archived_at !== undefined` dans les deux sens — poser la date
      // archive, poser NULL rouvre le site au public : les deux franchissent
      // la frontière public/hors-ligne, donc la règle littérale du
      // propriétaire les traite toutes deux comme destructrices.
      return archived_at !== undefined
        ? { destructrice: true, raison: "archivage_site" }
        : NON_DESTRUCTRICE;

    case "agency_vitrine":
      return severity === "critical"
        ? { destructrice: true, raison: "vitrine_critique" }
        : NON_DESTRUCTRICE;

    case "announcement":
      return severity === "critical"
        ? { destructrice: true, raison: "annonce_critique" }
        : NON_DESTRUCTRICE;

    default:
      return NON_DESTRUCTRICE;
  }
}
