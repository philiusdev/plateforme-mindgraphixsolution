import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const now = new Date().toISOString();
  const { data, error } = await auth.supabase
    .from("announcements")
    .select("id,title,body,severity,starts_at,ends_at")
    .lte("starts_at", now)
    .or(
      [
        `and(ends_at.is.null,target_site_ids.is.null)`,
        `and(ends_at.is.null,target_site_ids.cs.{${auth.siteId}})`,
        `and(ends_at.gte.${now},target_site_ids.is.null)`,
        `and(ends_at.gte.${now},target_site_ids.cs.{${auth.siteId}})`,
      ].join(","),
    )
    .order("starts_at", { ascending: false });

  if (error) {
    console.error("[mgs-api] Annonces de la boutique illisibles.", error.message);
    return NextResponse.json({ error: "Service indisponible" }, { status: 503 });
  }

  return NextResponse.json(data ?? []);
}
