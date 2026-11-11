import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { construireEnTetesWebhook, genererWebhookId } from "@/lib/webhooks/signing";
import { fetchWebhookSecurise, verifierDestinationWebhook } from "@/lib/webhooks/url";

const schemaTest = z.object({
  url: z.string().url("L'URL de destination est invalide."),
  secret: z.string().min(1, "Le secret est requis."),
  type: z.string().min(1, "Le type d'événement est requis."),
  donnees: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Teste l'envoi d'un webhook vers une URL donnée.
 *
 * Utile pour vérifier qu'un webhook configuré fonctionne avant de l'activer.
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const parsed = schemaTest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides.", champs: parsed.error.issues }, { status: 400 });
  }

  const { url, secret, type, donnees } = parsed.data;
  const destinationRefusee = await verifierDestinationWebhook(url);
  if (destinationRefusee) {
    return NextResponse.json({ error: destinationRefusee }, { status: 400 });
  }

  const webhookId = genererWebhookId();
  const payload = JSON.stringify({ type, donnees: donnees ?? {}, timestamp: new Date().toISOString(), webhookId });
  const enTetes = construireEnTetesWebhook(secret, webhookId, payload);

  try {
    const response = await fetchWebhookSecurise(url, {
      method: "POST",
      headers: enTetes,
      body: payload,
      signal: AbortSignal.timeout(10_000),
    });

    const corps = await response.text();

    return NextResponse.json(
      {
        ok: response.ok,
        statut: response.status,
        corps: corps.slice(0, 500),
        webhookId,
      },
      { status: 200, headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (erreur) {
    return NextResponse.json(
      {
        ok: false,
        erreur: erreur instanceof Error ? erreur.message : String(erreur),
        webhookId,
      },
      { status: 502, headers: { "Cache-Control": "no-store, private" } },
    );
  }
}