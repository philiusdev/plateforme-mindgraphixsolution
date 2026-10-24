import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";

const schema = z.object({
  to: z.string().email("Email destinataire invalide."),
  subject: z.string().trim().min(1, "Le sujet est requis.").max(200, "Le sujet est trop long."),
  texte: z.string().trim().min(1, "Le contenu est requis.").max(10000, "Le contenu est trop long."),
  html: z.string().optional(),
  demandeId: z.string().uuid().optional(),
});

/**
 * Envoi d'email depuis la plateforme, au nom d'un site client.
 *
 * Authentification : `authenticateSite` (clé + secret du site).
 *
 * Cette route délègue l'envoi à Resend (configuré via `RESEND_API_KEY`).
 * Elle est utilisée par les sites clients pour notifier leurs clients
 * (confirmation de demande, envoi de devis, rappel de facture).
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

  const { to, subject, texte, html, demandeId } = parsed.data;

  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    return NextResponse.json(
      { error: "Le service d'email n'est pas configuré sur la plateforme." },
      { status: 503 },
    );
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.MGS_EMAIL_FROM || "MindGraphixSolution <noreply@mgs>",
        to,
        subject,
        text: texte,
        html: html ?? texte,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const erreur = await response.json().catch(() => null);
      console.error("[mgs-notification] Échec envoi email.", erreur);
      return NextResponse.json(
        { error: "L'envoi de l'email a échoué." },
        { status: 502 },
      );
    }

    const resultat = await response.json();

    // Si la notification est liée à une demande, on enregistre l'événement.
    if (demandeId && auth.supabase) {
      const { error } = await auth.supabase
        .from("agency_request_events")
        .insert({
          request_id: demandeId,
          tenant_id: auth.tenantId,
          site_id: auth.siteId,
          type: "email_envoye",
          auteur: "systeme",
          contenu: `Email envoyé à ${to} : ${subject}`,
          created_at: new Date().toISOString(),
        });
      if (error) {
        console.error("[mgs-notification] Impossible d'enregistrer l'événement email.", error.message);
      }
    }

    return NextResponse.json({ ok: true, id: resultat.id }, { status: 200 });
  } catch (error) {
    console.error("[mgs-notification] Exception lors de l'envoi email.", error);
    return NextResponse.json(
      { error: "Le service d'email est momentanément indisponible." },
      { status: 503 },
    );
  }
}