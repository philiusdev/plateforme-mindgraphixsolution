import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { rechercher } from "@/lib/search/indexer";

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") || "";
  const page = Number(searchParams.get("page") || "1");
  const limit = Number(searchParams.get("limit") || "20");
  const type = searchParams.get("type") as any;

  if (!query) {
    return NextResponse.json({ results: [], total: 0, page: 1, totalPages: 0 });
  }

  const result = await rechercher(auth.supabase, query, {
    page,
    limit,
    filters: { siteId: auth.siteId, tenantId: auth.tenantId, ...(type ? { type } : {}) },
  });

  return NextResponse.json(result);
}
