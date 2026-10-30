import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";

const schema = z.object({
  to: z.string().trim().min(8, "Numéro de téléphone invalide.").max(20, "Numéro trop long."),
  message: z.string().trim().min(1, "Le message est requis.").max(1600, "Le message est trop long."),
  demandeId: z.string().uuid().optional(),
  canal: z.enum(["wave", "orange_money"]).optional(),
});

/**
 * Envoi de SMS depuis la plateforme, au nom d'un site client.
 *
 * Authentification : `authenticateSite` (clé + secret du site).
 *
 * Cette route délègue l'envoi à Wave ou Orange Money selon le canal
 * spécifié (configuré via `WAVE_API_KEY` / `ORANGE_MONEY_API_KEY`).
 *
 * Elle est utilisée par les sites clients pour notifier leurs clients
 * (confirmation de demande, rappel de paiement, livraison de prestation).
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Données invalides.", champs: parsed.error.issues },
      { status: 400 },
    );
  }

  const { to, message, demandeId, canal } = parsed.data;

  if (demandeId) {
    const { data: demande, error: erreurDemande } = await auth.supabase
      .from("agency_requests")
      .select("id")
      .eq("id", demandeId)
      .eq("tenant_id", auth.tenantId)
      .eq("site_id", auth.siteId)
      .maybeSingle();
    if (erreurDemande) {
      return NextResponse.json(
        { error: "Impossible de vérifier la demande." },
        { status: 503 },
      );
    }
    if (!demande) {
      return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    }
  }

  const heurePrecedente = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: erreurComptage } = await auth.supabase
    .from("notifications_envoyees")
    .select("id", { count: "exact", head: true })
    .eq("site_id", auth.siteId)
    .eq("type", "sms")
    .gte("created_at", heurePrecedente);
  if (erreurComptage) {
    return NextResponse.json(
      { error: "Le quota d'envoi ne peut pas être vérifié." },
      { status: 503 },
    );
  }
  if ((count ?? 0) >= 30) {
    return NextResponse.json(
      { error: "Quota d'envoi de SMS atteint pour cette heure." },
      { status: 429 },
    );
  }

  const provider = canal ?? process.env.MGS_SMS_PROVIDEUR ?? "wave";
  const apiKey = provider === "wave"
    ? process.env.WAVE_API_KEY
    : process.env.ORANGE_MONEY_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: `Le prestataire SMS ${provider} n'est pas configuré.` },
      { status: 503 },
    );
  }

  try {
    let endpoint: string;
    let body: unknown;

    if (provider === "wave") {
      endpoint = "https://api.wave.com/v1/sms";
      body = {
        phone: to,
        message,
        api_key: apiKey,
      };
    } else {
      endpoint = "https://api.orangemoney.com/v1/sms";
      body = {
        destinataire: to,
        contenu: message,
        cle_api: apiKey,
      };
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      console.error(`[mgs-notification] Échec envoi SMS (${provider}).`);
      return NextResponse.json(
        { error: "L'envoi du SMS a échoué." },
        { status: 502 },
      );
    }

    // Le quota ne compte que les envois acceptes par le prestataire. Un echec
    // ne doit pas consommer le droit d'envoyer le message suivant.
    const { error: erreurJournal } = await auth.supabase
      .from("notifications_envoyees")
      .insert({
        type: "sms",
        destinataire: to,
        contenu: message,
        statut: "envoye",
        site_id: auth.siteId,
      });
    if (erreurJournal) {
      console.error("[mgs-notification] Impossible d'enregistrer le SMS envoyé.", erreurJournal.message);
    }

    // Si la notification est liée à une demande, on enregistre l'événement.
    if (demandeId && auth.supabase) {
      const { error } = await auth.supabase
        .from("agency_request_events")
        .insert({
          request_id: demandeId,
          tenant_id: auth.tenantId,
          site_id: auth.siteId,
          type: "sms_envoye",
          auteur: "systeme",
          contenu: `SMS envoyé à ${to} via ${provider}`,
          created_at: new Date().toISOString(),
        });
      if (error) {
        console.error("[mgs-notification] Impossible d'enregistrer l'événement SMS.", error.message);
      }
    }

    return NextResponse.json({ ok: true, provider }, { status: 200 });
  } catch (error) {
    console.error("[mgs-notification] Exception lors de l'envoi SMS.", error);
    return NextResponse.json(
      { error: "Le service SMS est momentanément indisponible." },
      { status: 503 },
    );
  }
}