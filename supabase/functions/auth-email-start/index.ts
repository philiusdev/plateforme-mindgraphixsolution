import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.117.2";

type Brand = "fasomode" | "royalshop" | "mgs";
type BrandStyle = {
  name: string;
  tagline: string;
  background: string;
  ink: string;
  header: string;
  accent: string;
};

const BRANDS: Record<Brand, BrandStyle> = {
  fasomode: {
    name: "Faso Mode",
    tagline: "La mode au quotidien",
    background: "#f4f6f3",
    ink: "#19352a",
    header: "#143d2d",
    accent: "#e9b949",
  },
  royalshop: {
    name: "Royal Shop",
    tagline: "Mode & friperie",
    background: "#f5f1eb",
    ink: "#30251c",
    header: "#402c20",
    accent: "#c69b58",
  },
  mgs: {
    name: "MindGraphix Solution",
    tagline: "Espace privé",
    background: "#f2f4f8",
    ink: "#172033",
    header: "#172033",
    accent: "#d6aa57",
  },
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: corsHeaders });
}

function emailValide(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function redirectAutorise(brand: Brand, redirectTo: string, siteId: string): boolean {
  let url: URL;
  try {
    url = new URL(redirectTo);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;

  if (brand === "fasomode") {
    return (url.protocol === "https:" && url.hostname === "fasomodeofficielle.vercel.app" &&
      url.pathname === "/auth/callback") ||
      (url.protocol === "fasomode:" && url.hostname === "auth" && url.pathname === "/callback") ||
      (url.protocol === "http:" && url.hostname === "localhost" &&
        ["3000", "8081", "19006"].includes(url.port) && url.pathname === "/auth/callback");
  }
  if (brand === "royalshop") {
    return (url.protocol === "https:" && url.hostname === "friperie-app.vercel.app" &&
      url.pathname === "/auth/callback") ||
      (url.protocol === "http:" && url.hostname === "localhost" && url.port === "3000" &&
        url.pathname === "/auth/callback");
  }
  if (siteId) {
    return isUuid(siteId) && url.protocol === "https:" &&
      url.hostname === "plateforme-mindgraphixsolution.vercel.app" &&
      url.pathname === "/auth/site-callback" &&
      url.searchParams.get("site_id") === siteId && [...url.searchParams.keys()].length === 1;
  }
  return url.protocol === "https:" &&
    url.hostname === "plateforme-mindgraphixsolution.vercel.app" &&
    url.pathname === "/connexion/termine" && url.search === "";
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function renderEmail(style: BrandStyle, actionLink: string, otp: string) {
  const safeName = escapeHtml(style.name);
  const safeLink = escapeHtml(actionLink);
  const safeOtp = escapeHtml(otp);
  const subject = `Votre code et lien de connexion — ${style.name}`;
  const html = `<div style="margin:0;background:${style.background};padding:32px 16px;font-family:Arial,sans-serif;color:${style.ink}"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dce2ec;border-radius:16px;overflow:hidden"><div style="padding:24px 28px;background:${style.header};color:#fff"><p style="margin:0;font-size:12px;letter-spacing:2px;font-weight:bold">${safeName.toUpperCase()}</p><h1 style="margin:10px 0 0;font-size:23px">Votre accès sécurisé</h1></div><div style="padding:28px"><p style="margin:0 0 18px;line-height:1.6">Vous avez demandé à vous connecter à ${safeName}. Ouvrez le lien ou saisissez le code à usage unique ci-dessous.</p><p style="margin:0 0 24px"><a href="${safeLink}" style="display:inline-block;padding:13px 20px;background:${style.accent};border-radius:9px;color:${style.ink};text-decoration:none;font-weight:bold">Ouvrir ${safeName}</a></p><p style="margin:0 0 8px;font-size:13px;color:#52655a">Code à usage unique</p><p style="margin:0 0 22px;padding:14px;border:1px dashed #b7c9ba;border-radius:9px;text-align:center;font-size:28px;letter-spacing:8px;font-weight:bold">${safeOtp}</p><p style="margin:0;font-size:12px;line-height:1.6;color:#65776b">Ce lien et ce code sont personnels, à usage unique et expirent dans 10 minutes. Si vous n’avez pas demandé cette connexion, ignorez cet e-mail.</p></div><div style="padding:16px 28px;background:${style.background};font-size:12px;color:#65776b">${safeName} · ${escapeHtml(style.tagline)}</div></div></div>`;
  const text = [
    `Votre accès ${style.name}`,
    "",
    `Vous avez demandé à vous connecter à ${style.name}.`,
    `Ouvrir ${style.name}: ${actionLink}`,
    `Code à usage unique : ${otp}`,
    "",
    "Ce lien et ce code sont personnels, à usage unique et expirent dans 10 minutes.",
    `— ${style.name}`,
  ].join("\n");
  return { subject, html, text };
}

function getServiceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase server credentials are not configured.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function registeredAccount(
  admin: SupabaseClient,
  brand: Brand,
  email: string,
  siteId: string,
): Promise<boolean> {
  if (brand === "fasomode" || brand === "royalshop") {
    const schema = brand === "fasomode" ? "faso_mode" : "royal_shop";
    const { data, error } = await admin.schema(schema).from("profiles")
      .select("id,email").eq("email", email).maybeSingle();
    if (error) throw error;
    if (!data?.id || data.email?.trim().toLowerCase() !== email) return false;
    const { data: user, error: userError } = await admin.auth.admin.getUserById(data.id);
    if (userError) throw userError;
    return user.user?.email?.trim().toLowerCase() === email;
  }

  if (!siteId) {
    const { data, error } = await admin.from("platform_admins")
      .select("email").eq("email", email).maybeSingle();
    if (error) throw error;
    if (!data) return false;
  } else {
    const { data: site, error: siteError } = await admin.from("sites")
      .select("tenant:tenants(status)").eq("id", siteId).maybeSingle();
    if (siteError) throw siteError;
    const tenant = Array.isArray(site?.tenant) ? site.tenant[0] : site?.tenant;
    if (!tenant || tenant.status !== "active") return false;
  }
  const { data, error } = await admin.rpc("auth_user_exists_by_email", { p_email: email });
  if (error) throw error;
  return data === true;
}

async function sendEmail(to: string, brand: Brand, actionLink: string, otp: string): Promise<void> {
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const configuredFrom = Deno.env.get("EMAIL_FROM")?.trim();
  if (!apiKey || !configuredFrom) throw new Error("Resend email delivery is not configured.");

  const address = configuredFrom.match(/<([^<>]+)>/)?.[1] ??
    (configuredFrom.includes("<") || configuredFrom.includes(">") ? "" : configuredFrom);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) {
    throw new Error("Configured email sender is invalid.");
  }
  const style = BRANDS[brand];
  const message = renderEmail(style, actionLink, otp);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${style.name} <${address}>`,
      to: [to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    }),
  });
  if (!response.ok) {
    console.error("[auth-email-start] Resend rejected a sign-in message.", response.status);
    throw new Error("Authentication email delivery failed.");
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const parsed: unknown = await request.json().catch(() => null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return json({ error: "Requête invalide." }, 400);
  }
  const body = parsed as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const redirectTo = typeof body.emailRedirectTo === "string" ? body.emailRedirectTo.trim() : "";
  const siteId = typeof body.siteId === "string" ? body.siteId.trim() : "";
  const brand = body.brand;
  if (!emailValide(email) || !["fasomode", "royalshop", "mgs"].includes(String(brand))) {
    return json({ error: "Adresse e-mail ou plateforme invalide." }, 400);
  }
  const selectedBrand = brand as Brand;
  if (!redirectAutorise(selectedBrand, redirectTo, siteId)) {
    return json({ error: "Adresse de retour non autorisée." }, 400);
  }

  let etape = "configuration";
  let admin: SupabaseClient;
  try {
    admin = getServiceClient();
    etape = "verification_compte";
    if (!(await registeredAccount(admin, selectedBrand, email, siteId))) {
      return json({
        error: selectedBrand === "fasomode"
          ? "Cette adresse e-mail n’est pas enregistrée dans FasoMode."
          : "Cette adresse e-mail n’est pas autorisée pour cette plateforme.",
      }, 401);
    }

    etape = "limite_envoi";
    const emailHash = await sha256(email);
    const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const clientIp = forwardedFor || request.headers.get("x-real-ip")?.trim() || "unknown";
    const ipHash = await sha256(clientIp);
    const { data: allowed, error: rateError } = await admin.schema("royal_shop")
      .rpc("consume_auth_rate_limit", { p_email_hash: emailHash, p_ip_hash: ipHash });
    if (rateError) {
      console.error("[auth-email-start] Rate limit check failed.", rateError.message);
      return json({ error: "Connexion momentanément indisponible. Réessayez plus tard." }, 503);
    }
    if (allowed !== true) {
      return json({ error: "Trop de demandes. Réessayez dans 15 minutes." }, 429);
    }

    etape = "generation_lien";
    const { data, error } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { redirectTo },
    });
    if (error) {
      console.error("[auth-email-start] Supabase could not generate a sign-in link.", error.message);
      return json({ error: "Impossible de générer le code et le lien de connexion." }, 503);
    }
    const tokenHash = data.properties?.hashed_token;
    const otp = data.properties?.email_otp;
    if (!tokenHash || !otp) {
      console.error("[auth-email-start] Supabase generated an incomplete sign-in link.");
      return json({ error: "Impossible de générer le code et le lien de connexion." }, 503);
    }
    const link = new URL(redirectTo);
    link.searchParams.set("token_hash", tokenHash);
    link.searchParams.set("type", "magiclink");
    const actionLink = link.toString();
    etape = "livraison_resend";
    await sendEmail(email, selectedBrand, actionLink, otp);
    return json({ ok: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message.replaceAll(email, "[email]") : "Unknown error.";
    console.error("[auth-email-start] Sign-in email request failed.", { etape, detail });
    return json({ error: "Connexion impossible. Vérifiez votre compte et réessayez." }, 503);
  }
});
