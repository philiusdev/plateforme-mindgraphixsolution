// Définition des événements de webhook disponibles.
//
// Chaque événement a un nom unique et un schéma de payload documenté.
// Les sites clients peuvent s'abonner aux événements qui les intéressent.

/** Tous les événements supportés par la plateforme MGS. */
export const WEBHOOK_EVENTS = {
  // Demandes
  demande_creee: "demande.creee",
  demande_statut_modifie: "demande.statut_modifie",
  demande_message_recu: "demande.message.recu",

  // Devis
  devis_envoye: "devis.envoye",
  devis_accepte: "devis.accepte",
  devis_refuse: "devis.refuse",

  // Facturation
  facture_impayee: "facture.impayee",
  facture_payee: "facture.payee",
  abonnement_expirant: "abonnement.expirant",
  abonnement_renouvele: "abonnement.renouvele",

  // Offres et prestations
  offre_modifiee: "offre.modifiee",
  prestation_ajoutee: "prestation.ajoutee",

  // Site
  site_suspendu: "site.suspendu",
  site_reactive: "site.reactive",
} as const;

/** Type des noms d'événements. */
export type WebhookEventName = (typeof WEBHOOK_EVENTS)[keyof typeof WEBHOOK_EVENTS];

/** Schéma de payload pour chaque événement. */
export type WebhookPayload = {
  [WEBHOOK_EVENTS.demande_creee]: {
    demande_id: string;
    site_id: string;
    tenant_id: string;
    sujet: string;
    created_at: string;
  };
  [WEBHOOK_EVENTS.demande_statut_modifie]: {
    demande_id: string;
    ancien_statut: string;
    nouveau_statut: string;
    modified_at: string;
  };
  [WEBHOOK_EVENTS.demande_message_recu]: {
    demande_id: string;
    message_id: string;
    auteur: "client" | "agent" | "systeme";
    contenu: string;
    created_at: string;
  };
  [WEBHOOK_EVENTS.devis_envoye]: {
    demande_id: string;
    devis_id: string;
    montant: number;
    devise: string;
    envoye_le: string;
  };
  [WEBHOOK_EVENTS.devis_accepte]: {
    demande_id: string;
    devis_id: string;
    accepte_le: string;
  };
  [WEBHOOK_EVENTS.devis_refuse]: {
    demande_id: string;
    devis_id: string;
    refuse_le: string;
    motif?: string;
  };
  [WEBHOOK_EVENTS.facture_impayee]: {
    facture_id: string;
    montant: number;
    echeance: string;
    jours_retard: number;
  };
  [WEBHOOK_EVENTS.facture_payee]: {
    facture_id: string;
    montant: number;
    payee_le: string;
  };
  [WEBHOOK_EVENTS.abonnement_expirant]: {
    tenant_id: string;
    date_expiration: string;
    jours_restants: number;
  };
  [WEBHOOK_EVENTS.abonnement_renouvele]: {
    tenant_id: string;
    date_renouvellement: string;
    nouveau_plan?: string;
  };
  [WEBHOOK_EVENTS.offre_modifiee]: {
    offre_id: string;
    titre: string;
    modified_at: string;
  };
  [WEBHOOK_EVENTS.prestation_ajoutee]: {
    prestation_id: string;
    titre: string;
    created_at: string;
  };
  [WEBHOOK_EVENTS.site_suspendu]: {
    site_id: string;
    tenant_id: string;
    motif: string;
  };
  [WEBHOOK_EVENTS.site_reactive]: {
    site_id: string;
    tenant_id: string;
  };
};

/** Description lisible de chaque événement. */
export const WEBHOOK_EVENT_DESCRIPTIONS: Record<WebhookEventName, string> = {
  [WEBHOOK_EVENTS.demande_creee]: "Une nouvelle demande a été créée par un client.",
  [WEBHOOK_EVENTS.demande_statut_modifie]: "Le statut d'une demande a changé.",
  [WEBHOOK_EVENTS.demande_message_recu]: "Un nouveau message a été reçu sur une demande.",
  [WEBHOOK_EVENTS.devis_envoye]: "Un devis a été envoyé au client.",
  [WEBHOOK_EVENTS.devis_accepte]: "Un client a accepté un devis.",
  [WEBHOOK_EVENTS.devis_refuse]: "Un client a refusé un devis.",
  [WEBHOOK_EVENTS.facture_impayee]: "Une facture est impayée.",
  [WEBHOOK_EVENTS.facture_payee]: "Une facture a été payée.",
  [WEBHOOK_EVENTS.abonnement_expirant]: "Un abonnement expire bientôt.",
  [WEBHOOK_EVENTS.abonnement_renouvele]: "Un abonnement a été renouvelé.",
  [WEBHOOK_EVENTS.offre_modifiee]: "Une offre a été modifiée.",
  [WEBHOOK_EVENTS.prestation_ajoutee]: "Une nouvelle prestation a été publiée.",
  [WEBHOOK_EVENTS.site_suspendu]: "Un site a été suspendu.",
  [WEBHOOK_EVENTS.site_reactive]: "Un site a été réactivé.",
};