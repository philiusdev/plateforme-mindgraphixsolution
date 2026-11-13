import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { getAdminClient } from "@/lib/supabase-admin";
import { formaterMontant } from "@/lib/agency-shared-contract";

const paramsSchema = z.object({ siteId: z.string().uuid() });

type SiteFiche = {
  id: string;
  name: string;
  tenant_id: string;
  url: string | null;
  archived_at: string | null;
  archive_vercel_protection_saved: boolean;
  suspended_at: string | null;
  suspension_reason: string | null;
  suspension_method: string | null;
  suspension_verified_at: string | null;
  suspension_verification_detail: unknown;
  suspension_vercel_paused: boolean;
  site_type: string;
  last_seen_at: string | null;
  probed_at: string | null;
  reachable: boolean | null;
  template_version: string;
  github_repository: string | null;
  vercel_project_id: string | null;
  deployment_status: string | null;
  deployment_id: string | null;
  deployment_updated_at: string | null;
  tenant: { name: string; slug: string; status: string } | { name: string; slug: string; status: string }[] | null;
};

function joindre<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function domaineDe(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  const admin = getAdminClient();
  const { data, error: siteError } = await admin
    .from("sites")
    .select(
      "id,name,tenant_id,url,site_type,last_seen_at,probed_at,reachable,template_version," +
      "archived_at,archive_vercel_protection_saved," +
      "suspended_at,suspension_reason,suspension_method,suspension_verified_at,suspension_verification_detail,suspension_vercel_paused," +
      "github_repository,vercel_project_id,deployment_status,deployment_id,deployment_updated_at," +
      "tenant:tenants(name,slug,status)",
    )
    .eq("id", parsed.data.siteId)
    .maybeSingle();
  if (siteError) {
    console.error("[mgs-site-dossier] Site illisible.", { code: siteError.code });
    return NextResponse.json({ error: "La fiche du site est momentanément indisponible." }, { status: 503 });
  }
  const site = data as unknown as SiteFiche | null;
  if (!site) return NextResponse.json({ error: "Site introuvable." }, { status: 404 });

  const autorisations = {
    support: roleAutorisePermission(authorization.role, "support.view"),
    billing: roleAutorisePermission(authorization.role, "billing.view"),
    security: roleAutorisePermission(authorization.role, "security.view"),
    development: roleAutorisePermission(authorization.role, "development.view"),
    development_edit: roleAutorisePermission(authorization.role, "development.edit") &&
      roleAutorisePermission(authorization.role, "github.manage"),
    production_deploy: roleAutorisePermission(authorization.role, "production.deploy"),
  };

  const [ticketsResult, invoicesResult, credentialsResult] = await Promise.all([
    autorisations.support
      ? admin
          .from("tickets")
          .select("id,subject,status,priority,assigned_to,created_at")
          .eq("site_id", site.id)
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: null, error: null }),
    autorisations.billing
      ? admin
          .from("billing_invoices")
          .select("id,number,status,amount_cents,currency,issued_at,due_at,paid_at")
          .eq("tenant_id", site.tenant_id)
          .order("issued_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: null, error: null }),
    autorisations.security
      ? admin
          .from("site_credentials")
          .select("created_at,rotated_at,revoked_at")
          .eq("site_id", site.id)
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (ticketsResult.error || invoicesResult.error || credentialsResult.error) {
    console.error("[mgs-site-dossier] Une section de la fiche est illisible.", {
      tickets: ticketsResult.error?.code,
      factures: invoicesResult.error?.code,
      identifiants: credentialsResult.error?.code,
    });
    return NextResponse.json({ error: "Une section de la fiche est momentanément indisponible." }, { status: 503 });
  }

  const host = domaineDe(site.url);
  const tenant = joindre(site.tenant);
  const credentials = (credentialsResult.data ?? []).map((credential) => ({
    created_at: credential.created_at,
    rotated_at: credential.rotated_at,
    revoked_at: credential.revoked_at,
  }));

  return NextResponse.json({
    site: {
      id: site.id,
      name: site.name,
      archived_at: site.archived_at,
      public_access_disabled: Boolean(site.archived_at && site.archive_vercel_protection_saved),
      suspended_at: site.suspended_at,
      suspension_reason: site.suspension_reason,
      suspension_method: site.suspension_method,
      suspension_verified_at: site.suspension_verified_at,
      suspension_verification_detail: site.suspension_verification_detail,
      suspension_vercel_paused: site.suspension_vercel_paused,
      tenant: tenant ? { name: tenant.name, slug: tenant.slug, status: tenant.status } : null,
      url: site.url,
      domain: host,
      expiration_tracked: false,
      site_type: site.site_type,
      template_version: site.template_version,
      health: {
        reachable: site.reachable,
        probed_at: site.probed_at,
        last_seen_at: site.last_seen_at,
      },
      development: autorisations.development ? {
        github_repository: site.github_repository,
        vercel_project_id: site.vercel_project_id,
        deployment_status: site.deployment_status,
        deployment_id: site.deployment_id,
        deployment_updated_at: site.deployment_updated_at,
      } : null,
    },
    permissions: autorisations,
    tickets: autorisations.support ? ticketsResult.data ?? [] : null,
    invoices: autorisations.billing
      ? (invoicesResult.data ?? []).map((invoice) => ({
          ...invoice,
          amount: formaterMontant(invoice.amount_cents, invoice.currency),
        }))
      : null,
    credentials: autorisations.security ? credentials : null,
  }, { headers: { "cache-control": "no-store, private" } });
}
