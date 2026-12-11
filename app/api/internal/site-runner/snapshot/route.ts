import { NextResponse } from "next/server";
import { z } from "zod";

import { ARRET_SNAPSHOT_RUNNER } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";
import { verifierDemandeSnapshot } from "@/services/site-runner/github-ticket";

/**
 * Snapshot GitHub demande par le runner de site : indisponible.
 *
 * Le ticket a usage unique vivait dans une table de la base de la console
 * et mgs n'expose pas d'equivalent : la route conserve la validation du
 * corps borne et la signature HMAC de la demande (400/401 inchanges), puis
 * repond `503` explicite. Aucun ticket n'est consomme, aucun depot n'est
 * lu et aucun fichier n'est renvoye ici ; le runner echoue alors avec son
 * propre message, sans snapshot invente.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 45;

const schema = z.object({ request_id: z.string().uuid() });

function erreurJson(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

async function lireCorpsLimite(request: Request): Promise<unknown | null> {
  const announcedSize = Number(request.headers.get("content-length"));
  if (Number.isFinite(announcedSize) && announcedSize > 4_096) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 4_096) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
    )) as unknown;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const parsedBody = await lireCorpsLimite(request);
  if (parsedBody === null) return erreurJson("Requete de transfert invalide.", 400);
  const parsed = schema.safeParse(parsedBody);
  if (!parsed.success) return erreurJson("Identifiant de transfert invalide.", 400);

  const secret = process.env.MGS_SITE_RUNNER_HMAC_SECRET?.trim() ?? "";
  const timestamp = request.headers.get("x-mgs-runner-timestamp") ?? "";
  const nonce = request.headers.get("x-mgs-runner-nonce") ?? "";
  const signature = request.headers.get("x-mgs-runner-signature") ?? "";
  if (!verifierDemandeSnapshot({
    secret,
    requestId: parsed.data.request_id,
    timestamp,
    nonce,
    signature,
  })) return erreurJson("Signature runner absente, invalide ou expiree.", 401);

  return arretConsole(ARRET_SNAPSHOT_RUNNER);
}
