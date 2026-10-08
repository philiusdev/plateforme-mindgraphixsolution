import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2.117.2";
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { type GmailSmtpConfig, sendGmailSmtp } from "./smtp.ts";
import { envoyerAvecSendGrid } from "./sendgrid.ts";
import { type AuthEmailBranding, buildAuthEmail } from "./templates.ts";

type Marque = "fasomode" | "royalshop" | "mgs";
type EvenementAuth = {
  user?: { email?: string; new_email?: string };
  email_data?: {
    token?: string;
    token_hash?: string;
    token_new?: string;
    token_hash_new?: string;
    redirect_to?: string;
    email_action_type?: string;
  };
};
type IdentiteEmail = AuthEmailBranding & {
  scope_key: string;
  brand_key: Marque;
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const DEFAULT_AUTH_EMAIL_SENDER = "mgsweb.services@gmail.com";
const AUTH_EMAIL_SENDER_NAME = "MindGraphix Solution";
const AUTH_EMAIL_PROVIDER = Deno.env.get("AUTH_EMAIL_PROVIDER")?.trim() ||
  "gmail";
const SENDGRID_API_KEY = Deno.env.get("SENDGRID_API_KEY")?.trim() ?? "";
const SMTP_CONFIG: GmailSmtpConfig = {
  username: Deno.env.get("AUTH_EMAIL_SMTP_USER")?.trim() ?? "",
  password: Deno.env.get("AUTH_EMAIL_SMTP_PASS") ?? "",
  senders: {
    fasomode: Deno.env.get("AUTH_EMAIL_FROM_FASOMODE")?.trim() ||
      DEFAULT_AUTH_EMAIL_SENDER,
    royalshop: Deno.env.get("AUTH_EMAIL_FROM_ROYALSHOP")?.trim() ||
      DEFAULT_AUTH_EMAIL_SENDER,
    mgs: Deno.env.get("AUTH_EMAIL_FROM_MGS")?.trim() ||
      DEFAULT_AUTH_EMAIL_SENDER,
  },
};

function reply(status: number, body: Record<string, string> = {}): Response {
  return Response.json(body, { status });
}

function decodeWebhookSecrets(): string[] {
  return (Deno.env.get("SEND_EMAIL_HOOK_SECRETS") ?? "")
    .split("|")
    .map((value) => value.trim().replace(/^v1,whsec_/, ""))
    .filter(Boolean);
}

function verifyPayload(
  payload: string,
  headers: Headers,
): EvenementAuth | null {
  const secrets = decodeWebhookSecrets();
  if (secrets.length === 0) {
    throw new Error("Send Email Hook signature is not configured.");
  }
  const standardHeaders = Object.fromEntries(headers.entries());
  for (const secret of secrets) {
    try {
      return new Webhook(secret).verify(
        payload,
        standardHeaders,
      ) as EvenementAuth;
    } catch {
      // Try the next active hook secret during key rotation.
    }
  }
  return null;
}

function getClient(): SupabaseClient {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error("Supabase server credentials are not configured.");
  }
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function resolutionBrand(
  redirectTo: string,
): { brand: Marque; tenantId: string | null } {
  const redirect = new URL(redirectTo);
  if (redirect.protocol === "fasomode:") {
    return { brand: "fasomode", tenantId: null };
  }
  if (redirect.hostname === "fasomodeofficielle.vercel.app") {
    return { brand: "fasomode", tenantId: null };
  }
  if (redirect.hostname === "friperie-app.vercel.app") {
    return { brand: "royalshop", tenantId: null };
  }

  const tenantId =
    redirect.hostname === "plateforme-mindgraphixsolution.vercel.app" &&
      redirect.pathname === "/auth/site-callback" &&
      [...redirect.searchParams.keys()].length === 1 &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(redirect.searchParams.get("site_id") ?? "")
      ? redirect.searchParams.get("site_id")
      : null;
  return { brand: "mgs", tenantId };
}

async function getBranding(
  supabase: SupabaseClient,
  brand: Marque,
  tenantId: string | null,
): Promise<IdentiteEmail> {
  if (tenantId) {
    const { data: tenantOverride, error } = await supabase.from(
      "auth_email_branding",
    )
      .select("*").eq("scope_key", `tenant:${tenantId}`).maybeSingle();
    if (error) {
      throw new Error("The client email branding could not be loaded.");
    }
    if (tenantOverride) return tenantOverride as IdentiteEmail;
  }

  const { data, error } = await supabase.from("auth_email_branding")
    .select("*").eq("scope_key", `platform:${brand}`).single();
  if (error || !data) {
    throw new Error("The platform email branding could not be loaded.");
  }
  return data as IdentiteEmail;
}

function linkForToken(
  redirectTo: string,
  tokenHash: string,
  actionType: string,
): string {
  if (!SUPABASE_URL) throw new Error("Supabase URL is not configured.");
  const verify = new URL("/auth/v1/verify", SUPABASE_URL);
  verify.searchParams.set("token", tokenHash);
  verify.searchParams.set("type", actionType);
  verify.searchParams.set("redirect_to", redirectTo);
  return verify.toString();
}

async function envoyerCourriel(
  destination: string,
  branding: IdentiteEmail,
  actionType: string,
  otp: string,
  actionLink: string,
  brand: Marque,
  eventId: string,
): Promise<void> {
  const from = SMTP_CONFIG.senders[brand];
  if (!from) throw new Error(`SMTP sender is not configured for ${brand}.`);
  const content = buildAuthEmail(branding, actionType, otp, actionLink);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${eventId}:${destination}`),
  );
  const messageId = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const mail = {
    from,
    fromName: AUTH_EMAIL_SENDER_NAME,
    to: destination,
    subject: content.subject,
    html: content.html,
    text: content.text,
    replyTo: branding.reply_to_email,
    messageId: `${messageId}@${from.split("@")[1]}`,
  };

  if (AUTH_EMAIL_PROVIDER === "gmail") {
    await sendGmailSmtp(SMTP_CONFIG, mail);
    return;
  }
  if (AUTH_EMAIL_PROVIDER === "sendgrid") {
    if (!SENDGRID_API_KEY) {
      throw new Error("SendGrid API key is not configured.");
    }
    await envoyerAvecSendGrid({ apiKey: SENDGRID_API_KEY }, mail);
    return;
  }
  throw new Error("Unsupported authentication email provider.");
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return reply(405, { error: "Method not allowed." });
  }

  const payload = await request.text();
  let event: EvenementAuth | null;
  try {
    event = verifyPayload(payload, request.headers);
  } catch (error) {
    console.error(
      "[auth-send-email] Hook secret is unavailable.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    return reply(503, { error: "Email delivery is not configured." });
  }
  if (!event) return reply(401, { error: "Invalid Auth hook signature." });

  const webhookId = request.headers.get("webhook-id")?.trim() ?? "";
  if (!webhookId || webhookId.length > 200 || /[\r\n]/.test(webhookId)) {
    return reply(400, { error: "Invalid Auth hook event identifier." });
  }

  const email = event.user?.email?.trim().toLowerCase() ?? "";
  const emailData = event.email_data;
  const actionType = emailData?.email_action_type ?? "";
  const redirectTo = emailData?.redirect_to ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !emailData || !actionType) {
    return reply(400, { error: "Invalid Auth email payload." });
  }

  try {
    const supabase = getClient();
    const { brand, tenantId } = resolutionBrand(redirectTo);
    const branding = await getBranding(supabase, brand, tenantId);
    if (actionType === "email_change") {
      const newEmail = event.user?.new_email?.trim().toLowerCase() ?? "";
      if (!newEmail) {
        return reply(400, { error: "Email change recipient is missing." });
      }
      if (emailData.token_hash_new && emailData.token) {
        await envoyerCourriel(
          email,
          branding,
          actionType,
          emailData.token,
          linkForToken(redirectTo, emailData.token_hash_new, actionType),
          brand,
          `${webhookId}:old-email`,
        );
        const newLink = emailData.token_hash
          ? linkForToken(redirectTo, emailData.token_hash, actionType)
          : "";
        await envoyerCourriel(
          newEmail,
          branding,
          actionType,
          emailData.token_new ?? "",
          newLink,
          brand,
          `${webhookId}:new-email`,
        );
      } else {
        const token = emailData.token_new || emailData.token || "";
        const tokenHash = emailData.token_hash || emailData.token_hash_new ||
          "";
        await envoyerCourriel(
          newEmail,
          branding,
          actionType,
          token,
          tokenHash ? linkForToken(redirectTo, tokenHash, actionType) : "",
          brand,
          `${webhookId}:new-email`,
        );
      }
      return reply(200);
    }

    const token = emailData.token ?? "";
    const tokenHash = emailData.token_hash ?? "";
    const link = tokenHash &&
        [
          "signup",
          "invite",
          "magiclink",
          "recovery",
          "email",
          "reauthentication",
        ].includes(actionType)
      ? linkForToken(redirectTo, tokenHash, actionType)
      : "";
    await envoyerCourriel(
      email,
      branding,
      actionType,
      token,
      link,
      brand,
      `${webhookId}:auth`,
    );
    return reply(200);
  } catch (error) {
    console.error(
      "[auth-send-email] Auth email delivery failed.",
      error instanceof Error ? error.message : "Unknown error.",
    );
    return reply(503, {
      error: "The authentication email could not be delivered.",
    });
  }
});
