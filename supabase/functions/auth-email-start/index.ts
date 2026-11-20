import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.117.2";
import { attenteEnvoi } from "./frequence-envoi.ts";

type Brand = "fasomode" | "royalshop" | "mgs";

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
      (url.protocol === "https:" && url.hostname === "fasomode.vercel.app" &&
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

async function compteConsoleAutorise(
  admin: SupabaseClient,
  email: string,
): Promise<boolean> {
  const { data, error } = await admin.from("platform_admins")
    .select("email").eq("email", email).maybeSingle();
  if (error) throw error;
  return Boolean(data);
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
    if (!(await compteConsoleAutorise(admin, email))) return false;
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
  const clientSendsEmail = body.clientSendsEmail === true;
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

    etape = "verification_compte";
    let registered = await registeredAccount(admin, selectedBrand, email, siteId);
    if (!registered && (selectedBrand === "fasomode" || selectedBrand === "royalshop")) {
      // Inscription instantanée : la première demande de lien/code crée le
      // compte, et le lien (ou le code) confirme la propriété de l'adresse.
      // Le trigger `on_auth_user_created` crée la ligne dans le bon profil
      // (faso_mode ou royal_shop) selon `tenant`, et rattache le compte au
      // tenant de la boutique correspondante.
      const tenant = selectedBrand === "fasomode" ? "faso_mode" : "royal_shop";
      const { error: erreurCreation } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { tenant, name: "Client" },
      });
      if (erreurCreation) {
        console.error("[auth-email-start] Création du compte impossible.", erreurCreation.message);
        return json({ error: "Le compte n'a pas pu être créé. Vérifiez votre adresse et réessayez." }, 503);
      }
      registered = true;
    } else if (!registered && selectedBrand === "mgs" && !siteId && await compteConsoleAutorise(admin, email)) {
      // Administrateur de plateforme inscrit au registre mais sans compte Auth :
      // on prépare le compte pour que le lien de connexion puisse être envoyé.
      const { error: erreurCreation } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { tenant: "mgs" },
      });
      if (erreurCreation) {
        const msg = erreurCreation.message?.toLowerCase() ?? "";
        if (!msg.includes("already") && !msg.includes("exists") && !msg.includes("registered")) {
          console.error("[auth-email-start] Préparation du compte admin plateforme impossible.", erreurCreation.message);
          return json({ error: "Le compte n'a pas pu être préparé. Réessayez." }, 503);
        }
      }
      registered = true;
    } else if (!registered) {
      // Plateforme interne (console MGS) : la porte reste fermée — seule une
      // inscription au registre (ou l'accès site prévu) autorise l'envoi.
      return json({ error: "Cette adresse e-mail n’est pas autorisée pour cette plateforme." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) throw new Error("Supabase Auth credentials are not configured.");
    const auth = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    etape = "smtp_login_delivery";
    let deliveryError: { message: string; code?: string } | null = null;
    if (!clientSendsEmail) {
      const result = await auth.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
      });
      deliveryError = result.error;
    }
    if (deliveryError) {
      const detail = deliveryError.message.replaceAll(email, "[email]");
      const attente = attenteEnvoi(deliveryError);
      if (attente) {
        console.error("[auth-email-start] Email send frequency limit reached.", detail);
        return json({ error: attente }, 429);
      }
      console.error("[auth-email-start] Legacy SMTP delivery failed.", detail);
      return json({ error: "Le courriel de connexion n’a pas pu être envoyé." }, 503);
    }
    if (clientSendsEmail) {
      return json({ ok: true, delivery: "supabase_auth_smtp" });
    }
    return json({ ok: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message.replaceAll(email, "[email]") : "Unknown error.";
    console.error("[auth-email-start] Sign-in email request failed.", { etape, detail });
    return json({ error: "Connexion impossible. Vérifiez votre compte et réessayez." }, 503);
  }
});
