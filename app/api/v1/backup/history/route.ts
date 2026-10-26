import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { listerSauvegardes } from "@/lib/backup/scheduler";

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { sauvegardes, error } = await listerSauvegardes(auth.supabase);
  if (error) {
    return NextResponse.json({ error: "Impossible de lister les sauvegardes." }, { status: 500 });
  }

  return NextResponse.json({ sauvegardes, total: sauvegardes.length });
}
