import { NextResponse } from "next/server";

import {
  ARRET_WEBHOOK_VERCEL_NON_CONFIGURE,
  ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT,
} from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";
import {
  normaliserEvenementDeploiementVercel,
  verifierSignatureWebhookVercel,
} from "@/lib/vercel-webhook";

/**
 * Webhook Vercel de deploiement : refuse explicitement, jamais enregistre.
 *
 * Le secret `MGS_VERCEL_WEBHOOK_SECRET` est verifie AVANT toute lecture du
 * corps et avant tout acces a une base : absent ou trop court (constate en
 * production le 10 decembre), la route repond `503` immediatement. Secret
 * present, la signature SHA-1 sur le corps brut reste exigee (401 sinon) ;
 * un evenement de deploiement valide repond ensuite `503`, car mgs
 * n'expose pas d'endpoint d'enregistrement des evenements Vercel. Aucun
 * evenement n'est lu ni ecrit en base ici, et aucun faux `200` n'est rendu.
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

  // Evenement de deploiement valide : aucun endpoint mgs ne l'enregistre.
  // On refuse explicitement plutot que d'accuser reception.
  return arretConsole(ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT);
}
