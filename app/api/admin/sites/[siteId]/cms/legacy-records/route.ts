import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

export const maxDuration = 30;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TABLE = /^[a-z_]+$/;

function identifiantEnregistrementValide(value: unknown): value is string {
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 256 &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function reponseInvalide(message: string) {
  return NextResponse.json(
    { error: message },
    { status: 400, headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) return reponseInvalide("Identifiant de site invalide.");

  const url = new URL(request.url);
  const table = url.searchParams.get("table");
  const offset = Number(url.searchParams.get("offset") ?? 0);
  if (
    (table !== null && !TABLE.test(table)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 100_000
  ) {
    return reponseInvalide("Table ou pagination invalide.");
  }
  const query = new URLSearchParams();
  if (table) query.set("table", table);
  if (offset > 0) query.set("offset", String(offset));
  const suffix = query.size ? `?${query.toString()}` : "";

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/cms/legacy-records${suffix}`,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) return reponseInvalide("Identifiant de site invalide.");

  const body = await request.json().catch(() => null) as {
    table?: unknown;
    record_id?: unknown;
    target_site_id?: unknown;
  } | null;
  if (
    !body ||
    typeof body.table !== "string" ||
    !TABLE.test(body.table) ||
    !identifiantEnregistrementValide(body.record_id) ||
    typeof body.target_site_id !== "string" ||
    !UUID.test(body.target_site_id)
  ) {
    return reponseInvalide("Table, enregistrement ou site invalide.");
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/cms/legacy-records/assign`,
    method: "POST",
    body: JSON.stringify({
      table: body.table,
      record_id: body.record_id,
      target_site_id: body.target_site_id,
    }),
  });
}
