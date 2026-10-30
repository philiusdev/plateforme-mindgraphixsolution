import { NextResponse } from "next/server";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  return NextResponse.json(
    { error: "La suppression définitive des sites et espaces est désactivée. Archivez un site ou suspendez un espace client." },
    { status: 409, headers: { "cache-control": "no-store, private" } },
  );
}
