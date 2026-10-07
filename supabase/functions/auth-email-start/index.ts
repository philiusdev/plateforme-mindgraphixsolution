import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.117.2";
import { fasoModeAccountAction, fasoModeEmailAction, type AuthIntent } from "./fasomode-account-action.ts";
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

async function findAuthUserByEmail(admin: SupabaseClient, email: string) {
  const perPage = 1000;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const match = data.users.find((user) => user.email?.trim().toLowerCase() === email);
    if (match) return match;
    if (data.users.length < perPage) break;
  }
  return null;
}

async function ensureFasoModeCustomerProfile(
  admin: SupabaseClient,
  email: string,
): Promise<boolean> {
  const authUser = await findAuthUserByEmail(admin, email);
  let userId = authUser?.id;

  if (!authUser) {
    const { data, error: createError } = await admin.auth.admin.createUser({
      email,
      email_confirm: false,
      user_metadata: { tenant: "faso_mode", name: "Client" },
    });
    if (createError) {
      // Deux demandes simultanees peuvent tenter de creer la meme identite.
      // Si l'autre demande a gagne, on termine la creation de facon idempotente.
      const concurrentUser = await findAuthUserByEmail(admin, email);
      if (!concurrentUser) throw createError;
      userId = concurrentUser.id;
    } else {
      if (!data.user) throw new Error("La création du compte FasoMode a échoué.");
      userId = data.user.id;
    }
  }

  if (!userId) throw new Error("Identifiant du compte FasoMode manquant.");
  const { error } = await admin.schema("faso_mode").from("profiles").upsert(
    { id: userId, email, name: "Client", role: "CLIENT" },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw error;
  if (authUser) return Boolean(authUser.email_confirmed_at);
  const createdUser = await findAuthUserByEmail(admin, email);
  return Boolean(createdUser?.email_confirmed_at);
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
  const intent: AuthIntent = body.intent === "signup" ? "signup" : "login";
  if (!emailValide(email) || !["fasomode", "royalshop", "mgs"].includes(String(brand))) {
    return json({ error: "Adresse e-mail ou plateforme invalide." }, 400);
  }
  const selectedBrand = brand as Brand;
  if (intent === "signup" && selectedBrand !== "fasomode") {
    return json({ error: "La création de compte n’est pas disponible pour cette plateforme." }, 400);
  }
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
    let emailAction: "signup" | "magiclink" = "magiclink";
    if (selectedBrand === "fasomode") {
      const action = fasoModeAccountAction(intent, registered);
      if (action === "reject_existing_signup") {
        return json({ error: "Cette adresse e-mail est déjà enregistrée. Connectez-vous plutôt." }, 409);
      }
      if (action === "create_customer_then_send_link") {
        // Le compte est cree non confirme; l'action suivante demande a Auth
        // le courriel de confirmation d'inscription.
        etape = "creation_compte_client";
        const emailConfirmed = await ensureFasoModeCustomerProfile(admin, email);
        emailAction = fasoModeEmailAction(emailConfirmed);
        registered = true;
      } else {
        const authUser = await findAuthUserByEmail(admin, email);
        if (authUser && !authUser.email_confirmed_at) {
          etape = "confirmation_compte_client";
          await ensureFasoModeCustomerProfile(admin, email);
          emailAction = "signup";
        }
      }
    }

    if (!registered) {
      return json({
        error: selectedBrand === "fasomode"
          ? "Cette adresse e-mail n’est pas enregistrée dans FasoMode."
          : "Cette adresse e-mail n’est pas autorisée pour cette plateforme.",
      }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) throw new Error("Supabase Auth credentials are not configured.");
    const auth = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    etape = emailAction === "signup" ? "smtp_signup_confirmation" : "smtp_login_delivery";
    let deliveryError: { message: string; code?: string } | null = null;
    if (emailAction === "signup") {
      const result = await auth.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: redirectTo },
      });
      deliveryError = result.error;
    } else if (!clientSendsEmail) {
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
      // Les inscriptions sont envoyees ici pour les anciennes applications,
      // qui ne savent pas demander un email signup. Les connexions gardent le
      // client PKCE et son navigateur.
      if (emailAction === "signup") return json({ ok: true });
      return json({ ok: true, delivery: "supabase_auth_smtp" });
    }
    return json({ ok: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message.replaceAll(email, "[email]") : "Unknown error.";
    console.error("[auth-email-start] Sign-in email request failed.", { etape, detail });
    return json({ error: "Connexion impossible. Vérifiez votre compte et réessayez." }, 503);
  }
});
