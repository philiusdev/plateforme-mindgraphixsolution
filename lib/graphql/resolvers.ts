// Résolveurs GraphQL de la plateforme MGS (partie 1).
//
// Chaque résolveur appelle les fonctions de lecture existantes de la plateforme
// (agency-service-couche, site-auth) pour rester cohérent avec l'API REST.

import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticateSite } from "@/lib/site-auth";
import {
  lireAgence,
  lirePrestations,
  lireOffres,
  lireAbonnement,
  lireDemandes,
  lireEvenements,
} from "@/lib/agency-service-couche";
import { getAdminClient } from "@/lib/supabase-admin";

/** Contexte d'exécution GraphQL. */
export type ContexteGraphQL = {
  supabase: SupabaseClient;
  siteId: string;
  tenantId: string;
};

/** Crée le contexte à partir d'une requête authentifiée. */
export async function creerContexteGraphQL(
  request: Request,
): Promise<{ contexte: ContexteGraphQL | null; error: string | null }> {
  const auth = await authenticateSite(request);
  if ("error" in auth) {
    return { contexte: null, error: auth.error ?? null };
  }

  return {
    contexte: {
      supabase: auth.supabase,
      siteId: auth.siteId,
      tenantId: auth.tenantId,
    },
    error: null,
  };
}

/** Résolveurs Query. */
export const resolversQuery = {
  agence: async (_: unknown, __: unknown, contexte: ContexteGraphQL) => {
    const lectureAgence = await lireAgence(contexte.supabase);
    const data = lectureAgence.ok ? (lectureAgence.valeur as any) : null;
    if (!data) return null;
    return {
      id: data.id,
      nom: data.nom,
      ville: data.ville,
      pays: data.pays,
      email: data.email,
      telephone: data.telephone,
      adresse: data.adresse,
      horaires: data.horaires,
      domaine: data.domaine,
    };
  },

  prestations: async (
    _: unknown,
    { filtreActive }: { filtreActive?: boolean },
    contexte: ContexteGraphQL,
  ) => {
    const lecturePrestations = await lirePrestations(contexte.supabase, contexte.tenantId);
    const data = lecturePrestations.ok ? lecturePrestations.valeur : null;
    let prestations = (data ?? []) as unknown as Array<{
      id: string; titre: string; description: string; prix: number;
      devise: string; active: boolean; plan_facturation: string | null;
    }>;
    if (filtreActive !== undefined) {
      prestations = prestations.filter((p) => p.active === filtreActive);
    }
    return {
      prestations: prestations.map((p) => ({
        id: p.id,
        titre: p.titre,
        description: p.description,
        prix: p.prix,
        devise: p.devise,
        active: p.active,
        planFacturation: p.plan_facturation,
      })),
      total: prestations.length,
    };
  },

  offres: async (_: unknown, __: unknown, contexte: ContexteGraphQL) => {
    const lectureOffres = await lireOffres(contexte.supabase);
    const data = lectureOffres.ok ? lectureOffres.valeur : null;
    return (data ?? []).map((offre: unknown) => ({
      id: (offre as { id: string }).id,
      titre: (offre as { titre: string }).titre,
      description: (offre as { description: string }).description,
      prix: (offre as { prix: number }).prix,
      devise: (offre as { devise: string }).devise,
      active: (offre as { active: boolean }).active,
    }));
  },

  abonnement: async (_: unknown, __: unknown, contexte: ContexteGraphQL) => {
    const lectureAbonnement = await lireAbonnement(contexte.supabase, contexte.tenantId);
    const data = lectureAbonnement.ok ? (lectureAbonnement.valeur as any) : null;
    const abo = data?.abonnement ?? data;
    if (!abo) return null;
    return {
      id: abo.id,
      plan: abo.plan ?? data?.plan?.nom ?? null,
      statut: abo.statut,
      dateDebut: abo.date_debut,
      dateFin: abo.date_fin,
      renouvellementAuto: abo.renouvellement_auto,
    };
  },

  demandes: async (
    _: unknown,
    { limite }: { limite?: number },
    contexte: ContexteGraphQL,
  ) => {
    const lectureDemandes = await lireDemandes(
      contexte.supabase,
      contexte.tenantId,
      contexte.siteId,
    );
    const data = lectureDemandes.ok ? lectureDemandes.valeur : null;
    const demandes = (data ?? []) as unknown as Array<{
      id: string; sujet: string; description: string; statut: string;
      priorite: string; prix: number; devise: string;
      created_at: string; updated_at: string; requester_email: string;
    }>;
    const limitee = limite ? demandes.slice(0, limite) : demandes;
    return {
      demandes: limitee.map((d) => ({
        id: d.id,
        sujet: d.sujet,
        description: d.description,
        statut: d.statut,
        priorite: d.priorite,
        prix: d.prix,
        devise: d.devise,
        dateCreation: d.created_at,
        dateMiseAJour: d.updated_at,
        clientEmail: d.requester_email,
      })),
      total: demandes.length,
    };
  },

  demande: async (
    _: unknown,
    { id }: { id: string },
    contexte: ContexteGraphQL,
  ) => {
    const lectureDemandes = await lireDemandes(
      contexte.supabase,
      contexte.tenantId,
      contexte.siteId,
    );
    const data = lectureDemandes.ok ? lectureDemandes.valeur : null;
    const demande = (data ?? []).find((d: unknown) => (d as { id: string }).id === id);
    if (!demande) return null;
    const d = demande as unknown as { id: string; sujet: string; description: string; statut: string; priorite: string; prix: number; devise: string; created_at: string; updated_at: string; requester_email: string };
    return {
      id: d.id,
      sujet: d.sujet,
      description: d.description,
      statut: d.statut,
      priorite: d.priorite,
      prix: d.prix,
      devise: d.devise,
      dateCreation: d.created_at,
      dateMiseAJour: d.updated_at,
      clientEmail: d.requester_email,
    };
  },

  factures: async (_: unknown, __: unknown, contexte: ContexteGraphQL) => {
    const supabase = getAdminClient();
    const { data } = await supabase
      .from("factures")
      .select("id,numero,montant,devise,statut,date_echeance,date_paiement,created_at")
      .eq("site_id", contexte.siteId)
      .order("created_at", { ascending: false });

    return (data ?? []).map((facture: unknown) => ({
      id: (facture as { id: string }).id,
      numero: (facture as { numero: string }).numero,
      montant: (facture as { montant: number }).montant,
      devise: (facture as { devise: string }).devise,
      statut: (facture as { statut: string }).statut,
      dateEcheance: (facture as { date_echeance: string }).date_echeance,
      datePaiement: (facture as { date_paiement: string | null }).date_paiement,
    }));
  },

  sante: async () => {
    return "ok";
  },

  version: async () => {
    return process.env.MGS_PLATFORM_VERSION ?? "1.0.0";
  },
};

/** Résolveurs Mutation. */
export const resolversMutation = {
  creerDemande: async (
    _: unknown,
    args: {
      sujet: string;
      description: string;
      prestationId?: string;
      clientEmail: string;
      clientTelephone?: string;
    },
    contexte: ContexteGraphQL,
  ) => {
    const supabase = getAdminClient();
    const { data, error } = await supabase
      .from("agency_requests")
      .insert({
        tenant_id: contexte.tenantId,
        site_id: contexte.siteId,
        requester_name: args.clientEmail,
        requester_email: args.clientEmail,
        requester_phone: args.clientTelephone ?? null,
        subject: args.sujet,
        description: args.description,
        service_id: args.prestationId ?? null,
        currency: "XOF",
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Impossible de créer la demande.");
    }

    return {
      id: data.id,
      sujet: data.subject,
      description: data.description,
      statut: data.statut,
      priorite: data.priorite,
      prix: data.quoted_price_cents ? data.quoted_price_cents / 100 : 0,
      devise: data.currency,
      dateCreation: data.created_at,
      dateMiseAJour: data.updated_at,
      clientEmail: data.requester_email,
    };
  },

  repondreDemande: async (
    _: unknown,
    args: { demandeId: string; reponse: string; motif?: string },
    contexte: ContexteGraphQL,
  ) => {
    const supabase = getAdminClient();
    const { error } = await supabase
      .from("agency_requests")
      .update({
        reponse_client: args.reponse,
        motif_reponse: args.motif ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", args.demandeId)
      .eq("site_id", contexte.siteId);

    if (error) {
      throw new Error(error.message);
    }

    return {
      id: args.demandeId,
      sujet: "",
      description: "",
      statut: "repondu",
      priorite: "",
      prix: 0,
      devise: "XOF",
      dateCreation: "",
      clientEmail: "",
    };
  },

  envoyerMessage: async (
    _: unknown,
    args: { demandeId: string; contenu: string },
    contexte: ContexteGraphQL,
  ) => {
    const supabase = getAdminClient();
    const { data, error } = await supabase.rpc("agency_request_message_send", {
      p_request_id: args.demandeId,
      p_tenant_id: contexte.tenantId,
      p_site_id: contexte.siteId,
      p_auteur: "client",
      p_contenu: args.contenu,
    });

    if (error || !data) {
      throw new Error(error?.message ?? "Impossible d'envoyer le message.");
    }

    const message = Array.isArray(data) ? data[0] : data;
    return {
      id: message.id,
      contenu: message.contenu,
      auteur: message.auteur,
      lu: message.lu,
      dateCreation: message.created_at,
    };
  },
};