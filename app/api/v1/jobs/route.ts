import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { creerJob, listerJobsEchec, type JobCreate, type JobType, type JobPriority } from "@/lib/jobs/queue";
import { traiterJob, gererCycleJob, workerState } from "@/lib/jobs/worker";

const schemaCreer = z.object({
  type: z.enum(["email.send", "sms.send", "webhook.deliver", "notification.push", "backup.create", "report.generate", "workflow.execute"]),
  payload: z.record(z.string(), z.unknown()),
  priority: z.enum(["basse", "normale", "haute", "critique"]).optional(),
  disponibleA: z.string().datetime().optional(),
  maxTentatives: z.number().int().min(1).max(10).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const supabase = auth.supabase;
  const { jobs, error } = await listerJobsEchec(supabase, 100);
  if (error) return NextResponse.json({ error: "Impossible de lister les jobs en échec." }, { status: 500 });
  return NextResponse.json({ jobs, total: jobs.length });
}

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { supabase, siteId } = auth;
  const parsed = schemaCreer.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides.", champs: parsed.error.issues }, { status: 400 });
  }
  const input: JobCreate = {
    type: parsed.data.type,
    payload: parsed.data.payload,
    priority: parsed.data.priority,
    disponibleA: parsed.data.disponibleA ? new Date(parsed.data.disponibleA) : undefined,
    maxTentatives: parsed.data.maxTentatives,
    meta: { ...(parsed.data.meta ?? {}), siteId },
  };
  const { job, error } = await creerJob(supabase, input);
  if (error) return NextResponse.json({ error }, { status: 500 });
  return NextResponse.json({ job }, { status: 201 });
}

export async function traiter(request: Request) {
  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("jobId");
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const supabase = auth.supabase;
  if (jobId) {
    const { data: jobData, error: fetchErr } = await supabase.from("jobs").select("*").eq("id", jobId).single();
    if (fetchErr || !jobData) return NextResponse.json({ error: "Job introuvable" }, { status: 404 });
    const result = await gererCycleJob(supabase, jobData.id, "executer");
    return NextResponse.json({ job: result.job, error: result.error });
  }
  const { data: pendingJobs, error: listErr } = await supabase.from("jobs").select("*").eq("status", "en_attente").limit(workerState.getMaxConcurrent());
  if (listErr) return NextResponse.json({ error: listErr.message }, { status: 500 });
  const resultats = [];
  for (const job of pendingJobs as any[]) {
    const cycleResult = await gererCycleJob(supabase, job.id, "executer");
    resultats.push({ jobId: job.id, result: cycleResult });
    await new Promise((r) => setTimeout(r, 200));
  }
  return NextResponse.json({ treated: resultats.length, details: resultats });
}

export async function GET_cron(request: Request) {
  return traiter(request);
}

export async function POST_cron(request: Request) {
  return traiter(request);
}