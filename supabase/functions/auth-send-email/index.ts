import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2.117.2";
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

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
type IdentiteEmail = {
  scope_key: string;
  brand_key: Marque;
  brand_name: string;
  sender_name: string;
  reply_to_email: string | null;
  subject: string;
  heading: string;
  body_text: string;
  footer_text: string;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const GMAIL_SENDER_EMAIL = Deno.env.get("GMAIL_SENDER_EMAIL");
let cachedToken: { accessToken: string; expiresAt: number } | null = null;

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

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]!);
}

function encodeBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function wrapBase64(value: string): string {
  return value.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function encodeHeader(value: string): string {
  return `=?UTF-8?B?${encodeBase64(value)}?=`;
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

function htmlMessage(
  branding: IdentiteEmail,
  otp: string,
  actionLink: string,
): string {
  const logo = branding.logo_url
    ? `<img src="${escapeHtml(branding.logo_url)}" alt="${
      escapeHtml(branding.brand_name)
    }" style="display:block;max-width:180px;max-height:64px;margin:0 auto 20px">`
    : "";
  const link = actionLink
    ? `<p style="margin:0 0 24px"><a href="${
      escapeHtml(actionLink)
    }" style="display:inline-block;padding:13px 20px;background:${branding.accent_color};border-radius:9px;color:#fff;text-decoration:none;font-weight:bold">Ouvrir mon espace</a></p>`
    : "";
  const code = otp
    ? `<p style="margin:0 0 8px;font-size:13px;color:#556174">Code de connexion à usage unique</p><p style="margin:0 0 22px;padding:14px;border:1px dashed #b9c3d2;border-radius:9px;text-align:center;font-size:28px;letter-spacing:8px;font-weight:bold">${
      escapeHtml(otp)
    }</p>`
    : "";
  const body = escapeHtml(branding.body_text).replace(/\r?\n/g, "<br>");

  return `<div style="margin:0;background:#f4f6f3;padding:32px 16px;font-family:Arial,sans-serif;color:#19352a">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dce2ec;border-radius:16px;overflow:hidden">
    <div style="padding:24px 28px;background:${branding.primary_color};color:#fff;text-align:center">${logo}<p style="margin:0;font-size:12px;letter-spacing:2px;font-weight:bold">${
    escapeHtml(branding.brand_name)
  }</p></div>
    <div style="padding:28px"><h1 style="margin:0 0 18px;font-size:23px">${
    escapeHtml(branding.heading)
  }</h1><p style="margin:0 0 18px;line-height:1.6">${body}</p>${link}${code}<p style="margin:0;font-size:12px;line-height:1.6;color:#667185">Ce lien et ce code sont personnels, à usage unique et expirent dans dix minutes. Ne les transmettez à personne.</p></div>
    <div style="padding:16px 28px;background:#f4f6f3;font-size:12px;color:#667185">${
    escapeHtml(branding.footer_text)
  }</div>
  </div>
</div>`;
}

function messagePourAction(
  branding: IdentiteEmail,
  actionType: string,
): IdentiteEmail {
  if (actionType === "magiclink" || actionType === "email") return branding;
  const copy: Record<
    string,
    { subject: string; heading: string; body: string }
  > = {
    signup: {
      subject: `Confirmez votre adresse · ${branding.brand_name}`,
      heading: `Bienvenue chez ${branding.brand_name}`,
      body:
        "Confirmez votre adresse e-mail avec le code ou le lien sécurisé ci-dessous.",
    },
    invite: {
      subject: `Votre invitation · ${branding.brand_name}`,
      heading: `Votre espace ${branding.brand_name} vous attend`,
      body:
        "Utilisez le code ou le lien ci-dessous pour ouvrir l’accès qui vous a été préparé.",
    },
    recovery: {
      subject: `Récupération de votre accès · ${branding.brand_name}`,
      heading: "Réinitialisez votre accès",
      body:
        "Une demande de récupération de compte a été effectuée. Utilisez le code ou le lien sécurisé ci-dessous.",
    },
    reauthentication: {
      subject: `Confirmez votre identité · ${branding.brand_name}`,
      heading: "Confirmez votre identité",
      body: "Utilisez ce code à usage unique pour confirmer votre identité.",
    },
    email_change: {
      subject: `Confirmez votre adresse · ${branding.brand_name}`,
      heading: "Confirmez le changement d’adresse",
      body:
        "Utilisez le code ou le lien sécurisé ci-dessous pour confirmer le changement d’adresse e-mail.",
    },
    password_changed_notification: {
      subject: `Mot de passe modifié · ${branding.brand_name}`,
      heading: "Votre mot de passe a été modifié",
      body:
        "Le mot de passe de votre compte vient d’être modifié. Si vous n’êtes pas à l’origine de cette action, contactez-nous.",
    },
    email_changed_notification: {
      subject: `Adresse e-mail modifiée · ${branding.brand_name}`,
      heading: "Votre adresse e-mail a été modifiée",
      body: "L’adresse e-mail de votre compte vient d’être modifiée.",
    },
  };
  const selected = copy[actionType] ?? {
    subject: `Notification de sécurité · ${branding.brand_name}`,
    heading: "Notification de sécurité",
    body:
      "Une action liée à la sécurité de votre compte vient d’être effectuée.",
  };
  return { ...branding, ...selected };
}

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.accessToken;
  }

  const clientId = Deno.env.get("GMAIL_CLIENT_ID");
  const clientSecret = Deno.env.get("GMAIL_CLIENT_SECRET");
  const refreshToken = Deno.env.get("GMAIL_REFRESH_TOKEN");
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Gmail API OAuth is not configured.");
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await response.json().catch(() => null) as {
    access_token?: string;
    expires_in?: number;
  } | null;
  if (!response.ok || !data?.access_token || !data.expires_in) {
    console.error(
      "[auth-send-email] Gmail OAuth token exchange failed.",
      response.status,
    );
    throw new Error("Gmail API authorization failed.");
  }
  cachedToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return data.access_token;
}

async function envoyerCourriel(
  destination: string,
  branding: IdentiteEmail,
  otp: string,
  actionLink: string,
): Promise<void> {
  if (
    !GMAIL_SENDER_EMAIL ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(GMAIL_SENDER_EMAIL)
  ) {
    throw new Error("Gmail sender is not configured.");
  }
  const boundary = `mgs_${crypto.randomUUID().replaceAll("-", "")}`;
  const plain = [
    branding.heading,
    "",
    branding.body_text,
    otp ? `Code de connexion : ${otp}` : "",
    actionLink ? `Lien sécurisé : ${actionLink}` : "",
    "",
    branding.footer_text,
  ].filter((line, index) => line !== "" || index === 1).join("\r\n");
  const html = htmlMessage(branding, otp, actionLink);
  const headers = [
    `From: ${encodeHeader(branding.sender_name)} <${GMAIL_SENDER_EMAIL}>`,
    `To: <${destination}>`,
    `Subject: ${encodeHeader(branding.subject)}`,
    ...(branding.reply_to_email
      ? [`Reply-To: <${branding.reply_to_email}>`]
      : []),
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(encodeBase64(plain)),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(encodeBase64(html)),
    `--${boundary}--`,
  ];
  const raw = encodeBase64(headers.join("\r\n")).replace(/\+/g, "-").replace(
    /\//g,
    "_",
  ).replace(/=+$/g, "");
  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${await accessToken()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ raw }),
    },
  );
  if (!response.ok) {
    console.error(
      "[auth-send-email] Gmail message send failed.",
      response.status,
    );
    throw new Error("Gmail could not send the authentication email.");
  }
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
    const branding = messagePourAction(
      await getBranding(supabase, brand, tenantId),
      actionType,
    );
    if (actionType === "email_change") {
      const newEmail = event.user?.new_email?.trim().toLowerCase() ?? "";
      if (!newEmail) {
        return reply(400, { error: "Email change recipient is missing." });
      }
      if (emailData.token_hash_new && emailData.token) {
        await envoyerCourriel(
          email,
          branding,
          emailData.token,
          linkForToken(redirectTo, emailData.token_hash_new, actionType),
        );
        const newLink = emailData.token_hash
          ? linkForToken(redirectTo, emailData.token_hash, actionType)
          : "";
        await envoyerCourriel(
          newEmail,
          branding,
          emailData.token_new ?? "",
          newLink,
        );
      } else {
        const token = emailData.token_new || emailData.token || "";
        const tokenHash = emailData.token_hash || emailData.token_hash_new ||
          "";
        await envoyerCourriel(
          newEmail,
          branding,
          token,
          tokenHash ? linkForToken(redirectTo, tokenHash, actionType) : "",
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
    await envoyerCourriel(email, branding, token, link);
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
