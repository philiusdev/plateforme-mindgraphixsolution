import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

type EmailAction =
  | "signup"
  | "invite"
  | "magiclink"
  | "recovery"
  | "email_change"
  | "email"
  | "reauthentication"
  | "password_changed_notification"
  | "email_changed_notification"
  | "phone_changed_notification"
  | "identity_linked_notification"
  | "identity_unlinked_notification"
  | "mfa_factor_enrolled_notification"
  | "mfa_factor_unenrolled_notification";

type EmailHookPayload = {
  user?: { email?: string; new_email?: string };
  email_data?: {
    token?: string;
    token_hash?: string;
    token_new?: string;
    token_hash_new?: string;
    redirect_to?: string;
    email_action_type?: EmailAction;
  };
};

const EMAIL_ACTIONS: EmailAction[] = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
  "reauthentication",
  "password_changed_notification",
  "email_changed_notification",
  "phone_changed_notification",
  "identity_linked_notification",
  "identity_unlinked_notification",
  "mfa_factor_enrolled_notification",
  "mfa_factor_unenrolled_notification",
];

type Brand = {
  name: string;
  tagline: string;
  from: string;
  background: string;
  ink: string;
  header: string;
  accent: string;
};

const DEFAULT_HOSTS = {
  FASOMODE: ["fasomodeofficielle.vercel.app"],
  FRIPERIE: ["friperie-app.vercel.app"],
  MGS: [
    "site-vitrine-mindgraphixsolution.vercel.app",
    "plateforme-mindgraphixsolution.vercel.app",
    "mindgraphix.bf",
    "www.mindgraphix.bf",
  ],
} as const;

function hostsFor(key: keyof typeof DEFAULT_HOSTS): string[] {
  const configured = Deno.env.get(`AUTH_EMAIL_HOST_${key}`);
  return (configured ? configured.split(",") : DEFAULT_HOSTS[key])
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

function senderFor(key: "FASOMODE" | "FRIPERIE" | "MGS", brandName: string): string | null {
  const configured = Deno.env.get(`AUTH_EMAIL_FROM_${key}`)?.trim();
  if (configured) return configured;

  const shared = Deno.env.get("EMAIL_FROM")?.trim();
  const address = shared?.match(/<([^<>]+)>/)?.[1] ??
    (shared && !/[<>]/.test(shared) ? shared : "");
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) return null;
  return `${brandName} <${address}>`;
}

function brandFor(redirectTo: string): Brand | null {
  let url: URL;
  try {
    url = new URL(redirectTo);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  const scheme = url.protocol.toLowerCase();
  let key: "FASOMODE" | "FRIPERIE" | "MGS" | null = null;

  if (scheme === "fasomode:") key = "FASOMODE";
  else if (hostsFor("FASOMODE").includes(host)) key = "FASOMODE";
  else if (hostsFor("FRIPERIE").includes(host)) key = "FRIPERIE";
  // Les sites clients passent par le callback MGS fixe ; leur sous-domaine
  // client n'est donc pas utilise pour choisir la marque du courriel.
  else if (hostsFor("MGS").includes(host)) key = "MGS";
  if (!key) return null;

  const definitions: Record<typeof key, Omit<Brand, "from">> = {
    FASOMODE: {
      name: "Faso Mode",
      tagline: "La mode au quotidien",
      background: "#f4f6f3",
      ink: "#19352a",
      header: "#143d2d",
      accent: "#e9b949",
    },
    FRIPERIE: {
      name: "Royal Shop",
      tagline: "Mode & friperie",
      background: "#f5f1eb",
      ink: "#30251c",
      header: "#402c20",
      accent: "#c69b58",
    },
    MGS: {
      name: "MindGraphix Solution",
      tagline: "Espace privé",
      background: "#f2f4f8",
      ink: "#172033",
      header: "#172033",
      accent: "#d6aa57",
    },
  };
  const from = senderFor(key, definitions[key].name);
  if (!from) return null;
  return { ...definitions[key], from };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isEmailAction(value: unknown): value is EmailAction {
  return typeof value === "string" &&
    EMAIL_ACTIONS.includes(value as EmailAction);
}

function actionCopy(action: EmailAction, brandName: string) {
  switch (action) {
    case "signup":
      return {
        subject: `Confirmez votre adresse e-mail — ${brandName}`,
        heading: "Confirmez votre adresse e-mail",
        intro:
          `Utilisez le lien ou le code ci-dessous pour confirmer votre adresse et terminer la création de votre compte ${brandName}.`,
        button: "Confirmer mon adresse",
      };
    case "invite":
      return {
        subject: `Votre invitation — ${brandName}`,
        heading: `Bienvenue chez ${brandName}`,
        intro:
          "Vous avez reçu une invitation. Utilisez le lien ou le code ci-dessous pour continuer.",
        button: "Accepter l’invitation",
      };
    case "recovery":
      return {
        subject: `Réinitialisation de votre accès — ${brandName}`,
        heading: "Réinitialisez votre accès",
        intro:
          `Une demande de réinitialisation a été faite pour votre compte ${brandName}. Utilisez le lien ci-dessous.`,
        button: "Réinitialiser mon accès",
      };
    case "email_change":
      return {
        subject: `Confirmez votre adresse e-mail — ${brandName}`,
        heading: "Confirmez votre nouvelle adresse",
        intro:
          `Utilisez le lien ou le code ci-dessous pour confirmer le changement d’adresse e-mail de votre compte ${brandName}.`,
        button: "Confirmer cette adresse",
      };
    case "email":
    case "reauthentication":
      return {
        subject: `Votre code de vérification — ${brandName}`,
        heading: "Vérifiez votre identité",
        intro: `Saisissez ce code dans ${brandName} pour continuer.`,
        button: "",
      };
    case "password_changed_notification":
      return {
        subject: `Sécurité de votre compte — ${brandName}`,
        heading: "Mot de passe modifié",
        intro:
          `Le mot de passe de votre compte ${brandName} vient d’être modifié. Si vous n’êtes pas à l’origine de cette action, contactez le support.`,
        button: "",
      };
    case "email_changed_notification":
      return {
        subject: `Sécurité de votre compte — ${brandName}`,
        heading: "Adresse e-mail modifiée",
        intro:
          `L’adresse e-mail de votre compte ${brandName} vient d’être modifiée. Si vous n’êtes pas à l’origine de cette action, contactez le support.`,
        button: "",
      };
    case "phone_changed_notification":
    case "identity_linked_notification":
    case "identity_unlinked_notification":
    case "mfa_factor_enrolled_notification":
    case "mfa_factor_unenrolled_notification":
      return {
        subject: `Sécurité de votre compte — ${brandName}`,
        heading: "Mise à jour de sécurité",
        intro:
          `Un changement de sécurité a été effectué sur votre compte ${brandName}. Si vous n’êtes pas à l’origine de cette action, contactez le support.`,
        button: "",
      };
    case "magiclink":
      return {
        subject: `Votre code et lien de connexion — ${brandName}`,
        heading: `Votre accès ${brandName}`,
        intro:
          `Vous avez demandé à vous connecter à ${brandName}. Ouvrez le lien ou saisissez le code à usage unique ci-dessous.`,
        button: `Ouvrir ${brandName}`,
      };
  }
}

function renderEmail(
  brand: Brand,
  action: EmailAction,
  code: string,
  confirmationUrl?: string,
): { subject: string; html: string; text: string } {
  const copy = actionCopy(action, brand.name);
  const safeName = escapeHtml(brand.name);
  const safeCode = escapeHtml(code);
  const safeUrl = confirmationUrl ? escapeHtml(confirmationUrl) : "";
  const link = confirmationUrl && copy.button
    ? `<p style="margin:0 0 24px"><a href="${safeUrl}" style="display:inline-block;padding:13px 20px;background:${brand.accent};border-radius:9px;color:${brand.ink};text-decoration:none;font-weight:bold">${
      escapeHtml(copy.button)
    }</a></p>`
    : "";
  const otp = code
    ? `<p style="margin:0 0 8px;font-size:13px;color:#52655a">Code à usage unique</p><p style="margin:0 0 22px;padding:14px;border:1px dashed #b7c9ba;border-radius:9px;text-align:center;font-size:28px;letter-spacing:8px;font-weight:bold">${safeCode}</p>`
    : "";
  const html =
    `<div style="margin:0;background:${brand.background};padding:32px 16px;font-family:Arial,sans-serif;color:${brand.ink}"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dce2ec;border-radius:16px;overflow:hidden"><div style="padding:24px 28px;background:${brand.header};color:#fff"><p style="margin:0;font-size:12px;letter-spacing:2px;font-weight:bold">${safeName.toUpperCase()}</p><h1 style="margin:10px 0 0;font-size:23px">${
      escapeHtml(copy.heading)
    }</h1></div><div style="padding:28px"><p style="margin:0 0 18px;line-height:1.6">${
      escapeHtml(copy.intro)
    }</p>${link}${otp}<p style="margin:0;font-size:12px;line-height:1.6;color:#65776b">Ce lien et ce code sont personnels, à usage unique et expirent automatiquement. Si vous n’avez pas demandé cette action, ignorez cet e-mail.</p></div><div style="padding:16px 28px;background:${brand.background};font-size:12px;color:#65776b">${safeName} · ${
      escapeHtml(brand.tagline)
    }</div></div></div>`;
  const text = [
    copy.heading,
    "",
    copy.intro,
    confirmationUrl && copy.button ? `${copy.button}: ${confirmationUrl}` : "",
    code ? `Code à usage unique : ${code}` : "",
    "",
    "Ce lien et ce code sont personnels, à usage unique et expirent automatiquement.",
    `— ${brand.name}`,
  ].filter(Boolean).join("\n");
  return { subject: copy.subject, html, text };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const secret = Deno.env.get("SEND_EMAIL_HOOK_SECRET")?.replace(
    /^v1,whsec_/,
    "",
  );
  if (!secret) {
    return Response.json(
      { error: "Send Email Hook secret is not configured." },
      { status: 503 },
    );
  }

  const rawBody = await request.text();
  let payload: EmailHookPayload;
  try {
    const webhook = new Webhook(secret);
    payload = webhook.verify(
      rawBody,
      Object.fromEntries(request.headers),
    ) as EmailHookPayload;
  } catch {
    console.error("[auth-send-email] Hook signature verification failed.");
    return Response.json({ error: "Invalid Send Email Hook signature." }, {
      status: 401,
    });
  }

  const email = payload.user?.email?.trim().toLowerCase();
  const data = payload.email_data;
  const action = data?.email_action_type;
  const redirectTo = data?.redirect_to;
  if (!email || !isEmailAction(action) || !redirectTo) {
    return Response.json({ error: "Required email hook fields are missing." }, {
      status: 400,
    });
  }

  const brand = brandFor(redirectTo);
  if (!brand) {
    console.error(
      "[auth-send-email] No brand configured for the redirect host.",
    );
    return Response.json({
      error: "No email brand is configured for this redirect.",
    }, { status: 400 });
  }

  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  if (!apiKey) {
    return Response.json({
      error: "Authentication email provider is not configured.",
    }, { status: 503 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!supabaseUrl) {
    return Response.json({ error: "Authentication URL is not configured." }, {
      status: 503,
    });
  }
  const confirmationUrl = (tokenHash: string | undefined) => {
    if (!tokenHash) return undefined;
    const verifyUrl = new URL("/auth/v1/verify", supabaseUrl);
    verifyUrl.searchParams.set("token", tokenHash);
    verifyUrl.searchParams.set("type", action);
    verifyUrl.searchParams.set("redirect_to", redirectTo);
    return verifyUrl.toString();
  };

  const recipients =
    action === "email_change" && data.token_hash_new && payload.user?.new_email
      ? [
        { email, token: data.token, tokenHash: data.token_hash_new },
        {
          email: payload.user.new_email.trim().toLowerCase(),
          token: data.token_new,
          tokenHash: data.token_hash,
        },
      ]
      : [{
        email: action === "email_change"
          ? (payload.user?.new_email?.trim().toLowerCase() || email)
          : email,
        token: data.token ?? data.token_new,
        tokenHash: data.token_hash,
      }];

  for (const recipient of recipients) {
    if (
      !recipient.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email)
    ) {
      return Response.json({
        error: "Authentication email recipient is invalid.",
      }, { status: 400 });
    }
    const message = renderEmail(
      brand,
      action,
      recipient.token ?? "",
      confirmationUrl(recipient.tokenHash),
    );
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: brand.from,
          to: [recipient.email],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
      if (!response.ok) {
        console.error(
          "[auth-send-email] Provider rejected an auth email.",
          response.status,
        );
        return Response.json(
          { error: "Authentication email delivery failed." },
          { status: 502 },
        );
      }
    } catch (error) {
      console.error("[auth-send-email] Provider request failed.", error);
      return Response.json({ error: "Authentication email delivery failed." }, {
        status: 502,
      });
    }
  }

  return Response.json({});
});
