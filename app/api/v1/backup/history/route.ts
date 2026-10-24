import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { listerSauvegardes } from "@/lib/backup/scheduler";

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sauvegardes = listerSauvegardes();

  return NextResponse.json({ sauvegardes, total: sauvegardes.length });
}
