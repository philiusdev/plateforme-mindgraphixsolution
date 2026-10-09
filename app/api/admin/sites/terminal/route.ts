import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { brancheDeveloppementValide } from "@/lib/github-source-safety";
import { masquerSortieRunner } from "@/lib/masquer-secrets.mjs";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  annulerExecutionWorkflow,
  declencherWorkflowSite,
  trouverExecutionWorkflow,
  lireResultatWorkflow,
} from "@/services/site-runner/github-actions";
import { creerTicketSnapshot, verifierTicketSnapshot } from "@/services/site-runner/github-ticket";

export const maxDuration = 60;

const schema = z.object({
  site_id: z.string().uuid(),
  branch: z.string().min(1).max(200),
  command: z.enum(["npm", "node"]),
  args: z.array(z.string().max(1_000).refine((arg) => !arg.includes("\0"))).max(32),
});
const CORPS_REQUETE_MAX = 16 * 1024;
const COMMANDES_PAR_MINUTE = 5;
const fenetresCommandes = new Map<string, number[]>();
const WORKFLOW = "site-runner.yml";

function erreurJson(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

async function lireCorpsLimite(request: Request): Promise<string | null> {
  const tailleAnnoncee = Number(request.headers.get("content-length"));
  if (Number.isFinite(tailleAnnoncee) && tailleAnnoncee > CORPS_REQUETE_MAX) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > CORPS_REQUETE_MAX) {
      await reader.cancel();
      return null;
    }
    morceaux.push(value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau))),
  );
}

function repoParts(value: string): { owner: string; repository: string } | null {
  const parts = value.split("/");
  if (parts.length !== 2 || !parts.every((part) => /^[A-Za-z0-9_.-]+$/.test(part))) return null;
  return { owner: parts[0], repository: parts[1] };
}

function autoriserCadence(admin: string, siteId: string): boolean {
  const key = `${admin}:${siteId}`;
  const now = Date.now();
  const dates = (fenetresCommandes.get(key) ?? []).filter((date) => now - date < 60_000);
  if (dates.length >= COMMANDES_PAR_MINUTE) {
    fenetresCommandes.set(key, dates);
    return false;
  }
  dates.push(now);
  fenetresCommandes.set(key, dates);
  return true;
}

function configurationRunner() {
  const token = process.env.MGS_GITHUB_TOKEN?.trim();
  const secret = process.env.MGS_SITE_RUNNER_HMAC_SECRET?.trim();
  const runnerRepository = repoParts(process.env.MGS_SITE_RUNNER_REPOSITORY?.trim() ?? "");
  const runnerBranch = process.env.MGS_SITE_RUNNER_BRANCH?.trim() || "master";
  if (!token || !secret || Buffer.byteLength(secret) < 32 || !runnerRepository) {
    return { ok: false, error: "Le runner GitHub MGS n'est pas configure cote serveur." } as const;
  }
  if (
    !/^[A-Za-z0-9._/-]+$/.test(runnerBranch) ||
    runnerBranch.includes("..") ||
    runnerBranch.includes("//")
  ) return { ok: false, error: "La branche du workflow GitHub est invalide." } as const;
  return { ok: true, token, secret, runnerRepository, runnerBranch } as const;
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.terminal");
  if ("response" in authorization) return authorization.response;

  let body: unknown;
  try {
    const text = await lireCorpsLimite(request);
    if (text === null) return erreurJson("Requete trop volumineuse.", 413);
    body = JSON.parse(text) as unknown;
  } catch {
    return erreurJson("Corps de requete illisible.", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return erreurJson("Commande terminale ou identifiant de site invalide.", 400);
  const { site_id: siteId, branch, command, args } = parsed.data;
  if (!brancheDeveloppementValide(siteId, branch)) {
    return erreurJson("Le terminal est limite aux branches de developpement propres a ce site.", 403);
  }
  if (!autoriserCadence(authorization.email, siteId)) {
    return erreurJson("Limite de commandes atteinte; reessayez dans une minute.", 429);
  }

  const admin = getAdminClient();
  const { data: site, error: siteError } = await admin
    .from("sites")
    .select("id,tenant_id,github_repository")
    .eq("id", siteId)
    .maybeSingle();
  if (siteError) {
    console.error("[mgs-terminal] Lecture du site impossible.", siteError.message);
    return erreurJson("Le site est momentanement indisponible.", 503);
  }
  if (!site) return erreurJson("Site introuvable.", 404);
  if (typeof site.tenant_id !== "string" || typeof site.github_repository !== "string") {
    return erreurJson("Le site doit avoir un espace et un depot GitHub associes.", 409);
  }
  const runner = configurationRunner();
  if (!runner.ok) return erreurJson(runner.error, 503);

  const requestId = randomUUID();
  const snapshotToken = creerTicketSnapshot({
    secret: runner.secret,
    requestId,
    siteId,
    branch,
  });
  const ticket = verifierTicketSnapshot({ secret: runner.secret, token: snapshotToken });
  if (!ticket) return erreurJson("Impossible de signer le transfert du snapshot.", 503);
  const { error: expiredTicketError } = await admin
    .from("site_runner_snapshot_tickets")
    .delete()
    .lt("expires_at", new Date().toISOString());
  if (expiredTicketError) {
    console.error("[mgs-terminal] Purge des tickets expires impossible.", expiredTicketError.message);
    return erreurJson("Le runner GitHub est momentanement indisponible.", 503);
  }
  const { error: ticketError } = await admin.from("site_runner_snapshot_tickets").insert({
    nonce: ticket.nonce,
    request_id: ticket.request_id,
    site_id: ticket.site_id,
    branch: ticket.branch,
    expires_at: new Date(ticket.issued_at + 5 * 60_000).toISOString(),
  });
  if (ticketError) {
    console.error("[mgs-terminal] Enregistrement du ticket de snapshot impossible.", ticketError.message);
    return erreurJson("Le runner GitHub est momentanement indisponible.", 503);
  }
  try {
    await declencherWorkflowSite({
      ...runner.runnerRepository,
      token: runner.token,
      workflow: WORKFLOW,
      ref: runner.runnerBranch,
      inputs: {
        request_id: requestId,
        command,
        args_json: JSON.stringify(args),
      },
    });
    await journaliserAction(admin, authorization.email, {
      action: "commande_terminal_site_demarree",
      cible: "sites",
      cible_id: siteId,
      detail: {
        branche: branch,
        commande: command,
        nombre_arguments: args.length,
        execution_id: requestId,
        execution: "github_hosted_ephemeral",
      },
    });
    return NextResponse.json({ job_id: requestId, status: "queued" }, {
      status: 202,
      headers: { "Cache-Control": "no-store, private" },
    });
  } catch (cause) {
    const { error: cleanupError } = await admin.from("site_runner_snapshot_tickets").delete().eq("nonce", ticket.nonce);
    if (cleanupError) {
      console.error("[mgs-terminal] Nettoyage du ticket inutilise impossible.", cleanupError.message);
    }
    console.error("[mgs-terminal] Declenchement du runner GitHub impossible.", cause);
    return erreurJson("Le runner GitHub n'a pas pu demarrer. Verifiez les permissions Actions du jeton MGS.", 503);
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.terminal");
  if ("response" in authorization) return authorization.response;

  const requestId = new URL(request.url).searchParams.get("job_id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return erreurJson("Identifiant d'execution invalide.", 400);
  const runner = configurationRunner();
  if (!runner.ok) return erreurJson(runner.error, 503);

  try {
    const run = await trouverExecutionWorkflow({
      ...runner.runnerRepository,
      token: runner.token,
      workflow: WORKFLOW,
      requestId,
      since: Date.now() - 15 * 60_000,
    });
    if (!run) {
      return NextResponse.json({ job_id: requestId, status: "queued" }, {
        status: 202,
        headers: { "Cache-Control": "no-store, private" },
      });
    }

    if (run.status !== "completed") {
      const startTime = typeof run.created_at === "string" ? Date.parse(run.created_at) : NaN;
      if (Number.isFinite(startTime) && Date.now() - startTime > 3 * 60_000 && Number.isInteger(run.id)) {
        await annulerExecutionWorkflow({
          ...runner.runnerRepository,
          token: runner.token,
          runId: run.id as number,
        });
        return erreurJson("Le runner a depasse le delai maximal et a ete annule.", 504);
      }
      return NextResponse.json({
        job_id: requestId,
        status: run.status === "in_progress" ? "running" : "queued",
      }, {
        status: 202,
        headers: { "Cache-Control": "no-store, private" },
      });
    }

    if (!Number.isInteger(run.id)) return erreurJson("Execution GitHub invalide.", 502);
    const result = await lireResultatWorkflow({
      ...runner.runnerRepository,
      token: runner.token,
      runId: run.id as number,
      requestId,
    });
    if (!result) {
      return erreurJson(
        `Le runner s'est termine sans resultat exploitable (${String(run.conclusion ?? "inconnu")}).`,
        502,
      );
    }

    const stdout = masquerSortieRunner(result.stdout).contenu;
    const stderr = masquerSortieRunner(result.stderr).contenu;
    const admin = getAdminClient();
    await journaliserAction(admin, authorization.email, {
      action: "commande_terminal_site_terminee",
      cible: "sites",
      cible_id: undefined,
      detail: {
        execution_id: requestId,
        code_sortie: result.status,
        delai_depasse: result.timed_out,
        fichiers_charges: result.files_loaded,
      },
    });
    return NextResponse.json({ ...result, stdout, stderr }, {
      headers: { "Cache-Control": "no-store, private" },
    });
  } catch (cause) {
    console.error("[mgs-terminal] Lecture du resultat GitHub impossible.", cause);
    return erreurJson("Le resultat du runner GitHub est momentanement indisponible.", 503);
  }
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.terminal");
  if ("response" in authorization) return authorization.response;

  const requestId = new URL(request.url).searchParams.get("job_id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return erreurJson("Identifiant d'execution invalide.", 400);
  const runner = configurationRunner();
  if (!runner.ok) return erreurJson(runner.error, 503);

  try {
    const run = await trouverExecutionWorkflow({
      ...runner.runnerRepository,
      token: runner.token,
      workflow: WORKFLOW,
      requestId,
      since: Date.now() - 15 * 60_000,
    });
    if (!run || !Number.isInteger(run.id)) return erreurJson("Execution GitHub introuvable.", 404);
    if (run.status === "completed") return erreurJson("L'execution est deja terminee.", 409);
    await annulerExecutionWorkflow({
      ...runner.runnerRepository,
      token: runner.token,
      runId: run.id as number,
    });
    return NextResponse.json({ job_id: requestId, status: "cancelling" }, {
      status: 202,
      headers: { "Cache-Control": "no-store, private" },
    });
  } catch (cause) {
    console.error("[mgs-terminal] Annulation du runner GitHub impossible.", cause);
    return erreurJson("L'annulation du runner GitHub n'a pas pu etre confirmee.", 503);
  }
}
