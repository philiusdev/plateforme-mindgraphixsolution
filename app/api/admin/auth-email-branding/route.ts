import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const MARQUES = ["fasomode", "royalshop", "mgs"] as const;
const uuid = z.string().uuid();
const contenuSchema = z.object({
  brand_key: z.enum(MARQUES),
  tenant_id: z.union([z.string().uuid(), z.literal("")]).optional(),
  brand_name: z.string().trim().min(2).max(80),
  sender_name: z.string().trim().min(2).max(80).refine((value) => !/[\r\n]/.test(value)),
  reply_to_email: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
  subject: z.string().trim().min(2).max(140).refine((value) => !/[\r\n]/.test(value)),
  heading: z.string().trim().min(2).max(120),
  body_text: z.string().trim().min(2).max(800),
  footer_text: z.string().trim().min(2).max(240),
  logo_url: z.union([z.string().url().max(2048), z.literal("")]).optional(),
  primary_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  accent_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
}).superRefine((value, context) => {
  if (value.tenant_id && value.brand_key !== "mgs") {
    context.addIssue({
      code: "custom",
      path: ["brand_key"],
      message: "Un espace client utilise l’identité MGS ou sa propre personnalisation.",
    });
  }
  if (value.logo_url && new URL(value.logo_url).protocol !== "https:") {
    context.addIssue({
      code: "custom",
      path: ["logo_url"],
      message: "Le logo doit être hébergé sur une adresse HTTPS.",
    });
  }
});

function reponseErreur(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "auth_email_branding.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const prefixRaw = url.searchParams.get("tenant_prefix")?.trim().toLowerCase();
  const admin = getAdminClient();

  if (prefixRaw !== undefined) {
    const prefix = prefixRaw.normalize("NFKD").replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
    if (prefix.length < 2) return NextResponse.json({ tenants: [] });
    const { data, error } = await admin.from("tenants")
      .select("id,name,slug,status")
      .like("slug", `${prefix}%`)
      .order("slug", { ascending: true })
      .limit(20);
    if (error) {
      console.error("[mgs-email-branding] Client search failed.", error.message);
      return reponseErreur("La recherche des clients est indisponible.", 503);
    }
    return NextResponse.json({ tenants: data ?? [] }, { headers: { "cache-control": "no-store" } });
  }

  const tenantId = url.searchParams.get("tenant_id");
  const brand = url.searchParams.get("brand") ?? "mgs";
  if (tenantId && !uuid.safeParse(tenantId).success) return reponseErreur("Espace client invalide.", 400);
  if (!MARQUES.includes(brand as (typeof MARQUES)[number])) return reponseErreur("Plateforme inconnue.", 400);
  if (tenantId && brand !== "mgs") return reponseErreur("Les espaces clients utilisent l’identité MGS.", 400);

  let tenantName: string | null = null;
  if (tenantId) {
    const { data: tenant, error } = await admin.from("tenants").select("id,name").eq("id", tenantId).maybeSingle();
    if (error) {
      console.error("[mgs-email-branding] Client lookup failed.", error.message);
      return reponseErreur("L’espace client ne peut pas être chargé.", 503);
    }
    if (!tenant) return reponseErreur("Cet espace client n’existe pas.", 404);
    tenantName = tenant.name;
  }

  const scopeKey = tenantId ? `tenant:${tenantId}` : `platform:${brand}`;
  const { data: saved, error: savedError } = await admin
    .from("auth_email_branding").select("*").eq("scope_key", scopeKey).maybeSingle();
  if (savedError) {
    console.error("[mgs-email-branding] Template lookup failed.", savedError.message);
    return reponseErreur("Le modèle d’e-mail ne peut pas être chargé.", 503);
  }

  let branding = saved;
  if (!branding && tenantId) {
    const { data: fallback, error } = await admin.from("auth_email_branding")
      .select("*").eq("scope_key", "platform:mgs").single();
    if (error) {
      console.error("[mgs-email-branding] Default template lookup failed.", error.message);
      return reponseErreur("Le modèle par défaut MGS ne peut pas être chargé.", 503);
    }
    branding = fallback;
  }

  return NextResponse.json({
    branding,
    tenant: tenantId ? { id: tenantId, name: tenantName } : null,
    overridden: Boolean(saved),
  }, { headers: { "cache-control": "no-store" } });
}

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "auth_email_branding.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = contenuSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return reponseErreur(parsed.error.issues[0]?.message ?? "Vérifiez les champs du modèle.", 400);
  }
  const value = parsed.data;
  const tenantId = value.tenant_id || null;
  const admin = getAdminClient();
  if (tenantId) {
    const { data, error } = await admin.from("tenants").select("id").eq("id", tenantId).maybeSingle();
    if (error) {
      console.error("[mgs-email-branding] Client verification failed.", error.message);
      return reponseErreur("L’espace client ne peut pas être vérifié.", 503);
    }
    if (!data) return reponseErreur("Cet espace client n’existe plus.", 404);
  }

  const scopeKey = tenantId ? `tenant:${tenantId}` : `platform:${value.brand_key}`;
  const { data, error } = await admin.from("auth_email_branding").upsert({
    scope_key: scopeKey,
    brand_key: value.brand_key,
    tenant_id: tenantId,
    brand_name: value.brand_name,
    sender_name: value.sender_name,
    reply_to_email: value.reply_to_email?.toLowerCase() || null,
    subject: value.subject,
    heading: value.heading,
    body_text: value.body_text,
    footer_text: value.footer_text,
    logo_url: value.logo_url || null,
    primary_color: value.primary_color.toUpperCase(),
    accent_color: value.accent_color.toUpperCase(),
    updated_at: new Date().toISOString(),
  }, { onConflict: "scope_key" }).select("*").single();
  if (error) {
    console.error("[mgs-email-branding] Template save failed.", error.message);
    return reponseErreur("Le modèle n’a pas été enregistré.", 503);
  }

  return NextResponse.json({ branding: data, overridden: Boolean(tenantId) }, {
    headers: { "cache-control": "no-store" },
  });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "auth_email_branding.manage");
  if ("response" in authorization) return authorization.response;

  const tenantId = new URL(request.url).searchParams.get("tenant_id");
  if (!tenantId || !uuid.safeParse(tenantId).success) {
    return reponseErreur("Choisissez un espace client pour rétablir son modèle MGS.", 400);
  }

  const { error } = await getAdminClient().from("auth_email_branding")
    .delete().eq("scope_key", `tenant:${tenantId}`);
  if (error) {
    console.error("[mgs-email-branding] Client override reset failed.", error.message);
    return reponseErreur("La personnalisation du client n’a pas pu être rétablie.", 503);
  }
  return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
