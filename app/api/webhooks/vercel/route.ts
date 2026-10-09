import { NextResponse } from "next/server";

import {
  normaliserEvenementDeploiementVercel,
  verifierSignatureWebhookVercel,
} from "@/lib/vercel-webhook";
import { getAdminClient } from "@/lib/supabase-admin";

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
  const secret = process.env.MGS_VERCEL_WEBHOOK_SECRET?.trim() ?? "";
  if (Buffer.byteLength(secret) < 32) {
    return reponse({ error: "Webhook Vercel non configure." }, 503);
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

  try {
    const admin = getAdminClient();
    const { data: sites, error: erreurSite } = await admin
      .from("sites")
      .select("id")
      .eq("vercel_project_id", evenement.event.project_id)
      .limit(2);
    if (erreurSite) {
      console.error("[mgs-vercel-webhook] Recherche du projet impossible.", erreurSite.code);
      return reponse({ error: "Le projet Vercel ne peut pas etre verifie." }, 503);
    }
    if (!sites?.length) return reponse({ received: true, ignored: true }, 202);
    if (sites.length !== 1) {
      console.error("[mgs-vercel-webhook] Identifiant de projet Vercel ambigu.");
      return reponse({ error: "Le projet Vercel est ambigu." }, 409);
    }

    const { data, error } = await admin.rpc("enregistrer_evenement_deploiement_vercel", {
      p_event_id: evenement.event.event_id,
      p_site_id: sites[0].id,
      p_project_id: evenement.event.project_id,
      p_deployment_id: evenement.event.deployment_id,
      p_event_type: evenement.event.event_type,
      p_target: evenement.event.target,
      p_created_at: evenement.event.created_at,
    });
    if (error) {
      console.error("[mgs-vercel-webhook] Enregistrement impossible.", error.code);
      return reponse({ error: "L'evenement Vercel ne peut pas etre enregistre." }, 503);
    }
    if (data !== "updated" && data !== "recorded" && data !== "duplicate") {
      console.error("[mgs-vercel-webhook] Resultat SQL inattendu.");
      return reponse({ error: "L'evenement Vercel n'a pas ete confirme." }, 503);
    }

    return reponse({ received: true, duplicate: data === "duplicate" }, 200);
  } catch (cause) {
    console.error("[mgs-vercel-webhook] Traitement impossible.", cause);
    return reponse({ error: "Le webhook Vercel est momentanement indisponible." }, 503);
  }
}
