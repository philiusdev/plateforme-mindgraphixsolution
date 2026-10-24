import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { declencherWorkflow } from "@/lib/workflow/rules";

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => ({}));
  const declencheur = body.declencheur;
  const donnees = body.donnees || {};

  if (!declencheur) {
    return NextResponse.json({ error: "declencheur requis." }, { status: 400 });
  }

  const result = await declencherWorkflow(auth.supabase, declencheur, donnees);

  return NextResponse.json(result);
}
