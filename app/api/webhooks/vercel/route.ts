import { NextResponse } from "next/server";

import {
  ARRET_WEBHOOK_VERCEL_NON_CONFIGURE,
  ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT,
} from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";
import { appelMgs } from "@/lib/mgs-api/server";
import {
  normaliserEvenementDeploiementVercel,
  verifierSignatureWebhookVercel,
} from "@/lib/vercel-webhook";

/**
 * Webhook Vercel de deploiement : refuse explicitement, jamais enregistre.
 *
 * Le secret `MGS_VERCEL_WEBHOOK_SECRET` (identique a celui pose cote mgs
 * dans `VERCEL_WEBHOOK_SECRET`) est verifie AVANT toute lecture du
 * corps et avant tout acces a une base : absent ou trop court (constate en
 * production le 10 decembre), la route repond `503` immediatement. Secret
 * present, la signature SHA-1 sur le corps brut reste exigee (401 sinon) ;
 * un evenement de deploiement valide est relaie tel quel (corps brut et
 * signature) a la reception mgs, qui journalise l'evenement de maniere
 * idempotente ; mgs injoignable ou non configure donne un refus explicite,
 * jamais un faux `200`.
 * Les types d'evenements que la plateforme ignorait restent ignores (202).
 */

export const maxDuration = 10;

const CORPS_MAX = 64 * 1024;

function reponse(payload: Record<string, unknown>, status: number) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

async function lireCorpsBrut(request: Request): Promise<Buffer | null> {
  const tailleAnnoncee = Number(request.headers.get("content-length"));
  if (Number.isFinite(tailleAnnoncee) && tailleAnnoncee > CORPS_MAX) return null;
  const lecteur = request.body?.getReader();
  if (!lecteur) return Buffer.alloc(0);

  const morceaux: Buffer[] = [];
  let taille = 0;
  while (true) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > CORPS_MAX) {
      await lecteur.cancel();
      return null;
    }
    morceaux.push(Buffer.from(value));
  }
  return Buffer.concat(morceaux);
}

export async function POST(request: Request) {
  // Garde en premier, avant le corps et avant toute base : un secret absent
  // ne doit ouvrir aucun autre chemin.
  const secret = process.env.MGS_VERCEL_WEBHOOK_SECRET?.trim() ?? "";
  if (Buffer.byteLength(secret) < 32) {
    return arretConsole(ARRET_WEBHOOK_VERCEL_NON_CONFIGURE);
  }

  let rawBody: Buffer;
  try {
    const body = await lireCorpsBrut(request);
    if (body === null) return reponse({ error: "Webhook trop volumineux." }, 413);
    rawBody = body;
  } catch (cause) {
    console.error("[mgs-vercel-webhook] Lecture du corps impossible.", cause);
    return reponse({ error: "Webhook illisible." }, 400);
  }

  if (!verifierSignatureWebhookVercel(
    secret,
    rawBody,
    request.headers.get("x-vercel-signature"),
  )) {
    return reponse({ error: "Signature Vercel invalide." }, 401);
  }

  let webhook: unknown;
  try {
    webhook = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)) as unknown;
  } catch {
    return reponse({ error: "JSON Vercel invalide." }, 400);
  }
  const evenement = normaliserEvenementDeploiementVercel(webhook);
  if (evenement.type === "ignore") return reponse({ received: true, ignored: true }, 202);
  if (evenement.type === "invalid") return reponse({ error: "Evenement Vercel invalide." }, 400);

  // Evenement de deploiement valide : relais du corps BRUT et de la
  // signature tels quels a la reception mgs (qui reverifie la signature
  // avec le meme secret et journalise l'evenement de maniere idempotente).
  // Ne jamais re-serialiser le JSON : la signature casserait.
  let reception: Response;
  try {
    reception = await appelMgs("/v1/webhooks/vercel", {
      method: "POST",
      headers: new Headers({
        "content-type": "application/json",
        "x-vercel-signature": request.headers.get("x-vercel-signature") ?? "",
      }),
      body: new Uint8Array(rawBody),
    });
  } catch {
    return reponse(
      { error: "Réception des événements Vercel indisponible (MGS injoignable).", code: "RECEPTION_MGS_INDISPONIBLE" },
      503,
    );
  }
  if (reception.status === 200) {
    const corps = (await reception.json().catch(() => null)) as { enregistre?: unknown } | null;
    return reponse({ received: true, enregistre: corps?.enregistre === true }, 200);
  }
  if (reception.status === 503) {
    // Secret absent ou reception non configuree cote mgs : refus explicite
    // conserve, jamais d'accuse de reception invente.
    return arretConsole(ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT);
  }
  return reponse(
    { error: "Réception des événements Vercel refusée par MGS.", code: "RECEPTION_MGS_REFUSEE" },
    502,
  );
}
