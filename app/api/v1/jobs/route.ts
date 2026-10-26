import { after, NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import {
  creerJob,
  listerJobs,
  type JobCreate,
  type JobStatus,
} from "@/lib/jobs/queue";
import { entretenirFile } from "@/lib/jobs/runtime";

// L'entretien de la file est lance avec `after()` : il doit disposer du meme
// budget que la reponse HTTP, sinon Vercel coupe le worker en plein job.
export const maxDuration = 60;

const STATUTS = [
  "en_attente",
  "en_cours",
  "termine",
  "echec",
  "planifie",
  "annule",
] as const;
const TYPES_JOB = [
  "email.send",
  "sms.send",
  "webhook.deliver",
  "notification.push",
  "backup.create",
  "report.generate",
  "workflow.execute",
] as const;

// Ces types exportent ou orchestrent des donnees de plateforme : ils restent
// reserves au scheduler et au cron, jamais a une boutique authentifiee.
const TYPES_INTERNES = new Set(["backup.create", "workflow.execute"]);

const schemaCreer = z.object({
  type: z.enum(TYPES_JOB),
  payload: z.record(z.string(), z.unknown()),
  priority: z.enum(["basse", "normale", "haute", "critique"]).optional(),
  disponibleA: z.string().datetime().optional(),
  maxTentatives: z.number().int().min(1).max(10).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
  idempotencyKey: z.string().min(1).max(200).optional(),
});

/**
 * Liste les jobs du site authentifie.
 *
 * GET /api/v1/jobs?status=echec&type=email.send&limit=100&before=2026-10-24T12:00:00.000Z
 *
 * Le site ne voit que ses propres jobs. Un job global (sauvegarde, rapport)
 * n'a pas de `site_id` et reste hors de cette vue. `before` est le curseur de
 * pagination : renvoyer `nextBefore` de la reponse precedente.
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { supabase, siteId } = auth;

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status");
  if (statusParam && !STATUTS.includes(statusParam as JobStatus)) {
    return NextResponse.json({ error: "Statut de job inconnu." }, { status: 400 });
  }
  const status = (statusParam ?? undefined) as JobStatus | undefined;

  const typeParam = searchParams.get("type");
  if (typeParam && !TYPES_JOB.includes(typeParam as (typeof TYPES_JOB)[number])) {
    return NextResponse.json({ error: "Type de job inconnu." }, { status: 400 });
  }
  const type = (typeParam ?? undefined) as (typeof TYPES_JOB)[number] | undefined;

  const beforeParam = searchParams.get("before");
  if (beforeParam && Number.isNaN(Date.parse(beforeParam))) {
    return NextResponse.json({ error: "Curseur `before` invalide." }, { status: 400 });
  }
  const before = beforeParam ? new Date(beforeParam).toISOString() : undefined;

  const limiteDemandee = Number(searchParams.get("limit") ?? 100);
  const limit = Number.isFinite(limiteDemandee) ? limiteDemandee : 100;

  const { jobs, error } = await listerJobs(supabase, { limit, status, type, siteId, before });
  if (error) {
    return NextResponse.json({ error: "Impossible de lister les jobs." }, { status: 500 });
  }

  // L'entretien se fait apres la reponse, et seulement sur la file de ce site :
  // une boutique ne declenche jamais les jobs globaux ou ceux d'une autre.
  after(async () => {
    try {
      await entretenirFile(supabase, { siteId });
    } catch (erreur) {
      console.error("[mgs-jobs] Entretien de la file impossible.", erreur);
    }
  });

  const limiteEffective = Math.min(Math.max(limit, 1), 200);
  const nextBefore =
    jobs.length === limiteEffective && jobs.length > 0
      ? jobs[jobs.length - 1].createdAt
      : null;

  return NextResponse.json({ jobs, total: jobs.length, nextBefore });
}

/**
 * Cree un job pour le site authentifie.
 *
 * POST /api/v1/jobs
 * Body: { type, payload, priority?, disponibleA?, maxTentatives?, meta?, idempotencyKey? }
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { supabase, siteId } = auth;

  const parsed = schemaCreer.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Données invalides.", champs: parsed.error.issues },
      { status: 400 },
    );
  }

  if (TYPES_INTERNES.has(parsed.data.type)) {
    return NextResponse.json(
      { error: "Ce type de job est réservé aux tâches internes de la plateforme." },
      { status: 403 },
    );
  }

  const input: JobCreate = {
    type: parsed.data.type,
    payload: parsed.data.payload,
    priority: parsed.data.priority,
    disponibleA: parsed.data.disponibleA ? new Date(parsed.data.disponibleA) : undefined,
    maxTentatives: parsed.data.maxTentatives,
    meta: parsed.data.meta,
    siteId,
    idempotencyKey: parsed.data.idempotencyKey,
  };

  const { job, error, cree, conflit, tropVolumineux } = await creerJob(supabase, input);
  if (tropVolumineux) {
    return NextResponse.json(
      { error: error ?? "Payload de job trop volumineux." },
      { status: 413 },
    );
  }
  if (conflit) {
    return NextResponse.json(
      { error: error ?? "Cle d'idempotence en conflit." },
      { status: 409 },
    );
  }
  if (error || !job) {
    return NextResponse.json({ error: error ?? "Impossible de créer le job." }, { status: 500 });
  }

  after(async () => {
    try {
      await entretenirFile(supabase, { siteId });
    } catch (erreur) {
      console.error("[mgs-jobs] Entretien de la file impossible.", erreur);
    }
  });

  return NextResponse.json({ job, dedupe: !cree }, { status: cree ? 201 : 200 });
}
