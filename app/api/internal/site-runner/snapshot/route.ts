import { NextResponse } from "next/server";
import { z } from "zod";

import { brancheDeveloppementValide } from "@/lib/github-source-safety";
import { getAdminClient } from "@/lib/supabase-admin";
import { lireIdentifiantsFournisseurSite } from "@/lib/admin-provider-connections";
import { GitHubSnapshotError, chargerSnapshotGitHub } from "@/services/site-runner/github-snapshot";
import { verifierDemandeSnapshot } from "@/services/site-runner/github-ticket";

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

  const admin = getAdminClient();
  const { data: ticket, error: consumeError } = await admin
    .from("site_runner_snapshot_tickets")
    .delete()
    .eq("request_id", parsed.data.request_id)
    .gt("expires_at", new Date().toISOString())
    .select("site_id,branch")
    .maybeSingle();
  if (consumeError) {
    console.error("[mgs-site-runner] Consommation du ticket impossible.", consumeError.message);
    return erreurJson("Le controle du ticket est momentanement indisponible.", 503);
  }
  if (!ticket || typeof ticket.site_id !== "string" || typeof ticket.branch !== "string") {
    return erreurJson("Le ticket est expire, invalide ou deja utilise.", 401);
  }
  if (!brancheDeveloppementValide(ticket.site_id, ticket.branch)) {
    return erreurJson("La branche n'est pas autorisee pour ce site.", 403);
  }

  const { data: site, error: siteError } = await admin
    .from("sites")
    .select("github_repository")
    .eq("id", ticket.site_id)
    .maybeSingle();
  if (siteError) {
    console.error("[mgs-site-runner] Lecture du depot associe impossible.", siteError.message);
    return erreurJson("Le site est momentanement indisponible.", 503);
  }
  if (!site || typeof site.github_repository !== "string") {
    return erreurJson("Le depot GitHub du site est indisponible.", 404);
  }
  const repositoryParts = site.github_repository.split("/");
  if (
    repositoryParts.length !== 2 ||
    !repositoryParts.every((part) => /^[A-Za-z0-9_.-]+$/.test(part))
  ) {
    return erreurJson("Le depot GitHub associe au site est invalide.", 409);
  }
  let connexion;
  try {
    connexion = await lireIdentifiantsFournisseurSite(ticket.site_id, "github");
  } catch (error) {
    console.error("[mgs-site-runner] Connexion GitHub du site illisible.", error);
    return erreurJson("La connexion GitHub du site est indisponible.", 503);
  }
  if (!connexion) return erreurJson("La connexion GitHub du site est indisponible.", 503);

  try {
    const files = await chargerSnapshotGitHub({
      owner: repositoryParts[0],
      repository: repositoryParts[1],
      branch: ticket.branch,
      token: connexion.token,
      signal: AbortSignal.timeout(40_000),
    });
    return NextResponse.json({
      request_id: parsed.data.request_id,
      files,
    }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (cause) {
    if (cause instanceof GitHubSnapshotError) return erreurJson(cause.message, cause.status);
    console.error("[mgs-site-runner] Lecture du snapshot impossible.", cause);
    return erreurJson("Le snapshot du site n'a pas pu etre prepare.", 503);
  }
}
