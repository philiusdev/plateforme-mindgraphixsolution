export type AuthEmailBranding = {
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

type EmailCopy = {
  subject: (brand: string) => string;
  heading: (brand: string) => string;
  body: (brand: string) => string;
  actionLabel?: (brand: string) => string;
  codeLabel?: string;
};

const EMAIL_COPY: Record<string, EmailCopy> = {
  signup: {
    subject: (brand) => `Confirmez votre adresse e-mail · ${brand}`,
    heading: () => "Confirmez votre adresse e-mail",
    body: (brand) =>
      `Confirmez votre adresse e-mail pour terminer la création de votre compte ${brand}. Utilisez le lien ou le code ci-dessous.`,
    actionLabel: () => "Confirmer mon e-mail",
    codeLabel: "Code de confirmation",
  },
  invite: {
    subject: (brand) => `Votre invitation pour ${brand}`,
    heading: () => "Votre accès est prêt",
    body: (brand) =>
      `Vous avez été invité à rejoindre ${brand}. Utilisez le lien ou le code ci-dessous pour accepter l’invitation.`,
    actionLabel: (brand) => `Accepter l’invitation à ${brand}`,
    codeLabel: "Code d’activation",
  },
  magiclink: {
    subject: (brand) => `Votre lien de connexion à ${brand}`,
    heading: (brand) => `Connectez-vous à ${brand}`,
    body: (brand) =>
      `Vous avez demandé un lien de connexion à ${brand}. Utilisez le lien ou le code ci-dessous.`,
    actionLabel: () => "Lien de connexion",
    codeLabel: "Code de connexion",
  },
  email: {
    subject: (brand) => `Votre lien de connexion à ${brand}`,
    heading: (brand) => `Connectez-vous à ${brand}`,
    body: (brand) =>
      `Vous avez demandé un lien de connexion à ${brand}. Utilisez le lien ou le code ci-dessous.`,
    actionLabel: () => "Lien de connexion",
    codeLabel: "Code de connexion",
  },
  recovery: {
    subject: (brand) => `Réinitialisation de votre mot de passe · ${brand}`,
    heading: () => "Choisissez un nouveau mot de passe",
    body: (brand) =>
      `Vous avez demandé la réinitialisation du mot de passe de votre compte ${brand}. Utilisez le lien ou le code ci-dessous.`,
    actionLabel: () => "Lien de réinitialisation",
    codeLabel: "Code de réinitialisation",
  },
  reauthentication: {
    subject: (brand) => `Vérification de sécurité · ${brand}`,
    heading: () => "Confirmez votre identité",
    body: (brand) =>
      `Pour poursuivre votre opération dans ${brand}, confirmez qu’il s’agit bien de vous.`,
    actionLabel: () => "Confirmer mon identité",
    codeLabel: "Code de vérification",
  },
  email_change: {
    subject: (brand) => `Confirmez votre changement d’adresse · ${brand}`,
    heading: () => "Confirmez la nouvelle adresse e-mail",
    body: (brand) =>
      `Une demande de changement d’adresse a été faite pour votre compte ${brand}. Confirmez la nouvelle adresse avec le bouton ou le code ci-dessous.`,
    actionLabel: () => "Confirmer ma nouvelle adresse",
    codeLabel: "Code de confirmation",
  },
  password_changed_notification: {
    subject: (brand) => `Mot de passe modifié · ${brand}`,
    heading: () => "Votre mot de passe a été modifié",
    body: (brand) =>
      `Le mot de passe de votre compte ${brand} vient d’être modifié. Si vous n’êtes pas à l’origine de ce changement, contactez l’assistance.`,
  },
  email_changed_notification: {
    subject: (brand) => `Adresse e-mail modifiée · ${brand}`,
    heading: () => "Votre adresse e-mail a été modifiée",
    body: (brand) =>
      `L’adresse e-mail associée à votre compte ${brand} vient d’être modifiée. Si vous n’êtes pas à l’origine de cette action, contactez l’assistance.`,
  },
  phone_changed_notification: {
    subject: (brand) => `Numéro de téléphone modifié · ${brand}`,
    heading: () => "Votre numéro de téléphone a été modifié",
    body: (brand) =>
      `Le numéro de téléphone associé à votre compte ${brand} vient d’être modifié. Si vous n’êtes pas à l’origine de cette action, contactez l’assistance.`,
  },
  identity_linked_notification: {
    subject: (brand) => `Nouvelle méthode de connexion · ${brand}`,
    heading: () => "Une méthode de connexion a été ajoutée",
    body: (brand) =>
      `Une nouvelle méthode de connexion vient d’être associée à votre compte ${brand}. Si vous n’êtes pas à l’origine de cette action, contactez l’assistance.`,
  },
  identity_unlinked_notification: {
    subject: (brand) => `Méthode de connexion retirée · ${brand}`,
    heading: () => "Une méthode de connexion a été retirée",
    body: (brand) =>
      `Une méthode de connexion vient d’être dissociée de votre compte ${brand}. Si vous n’êtes pas à l’origine de cette action, contactez l’assistance.`,
  },
  mfa_factor_enrolled_notification: {
    subject: (brand) => `Double authentification activée · ${brand}`,
    heading: () => "La double authentification est activée",
    body: (brand) =>
      `Une méthode de double authentification vient d’être ajoutée à votre compte ${brand}. Si vous n’êtes pas à l’origine de cette action, contactez l’assistance.`,
  },
  mfa_factor_unenrolled_notification: {
    subject: (brand) => `Double authentification modifiée · ${brand}`,
    heading: () => "Une méthode de double authentification a été retirée",
    body: (brand) =>
      `Une méthode de double authentification vient d’être retirée de votre compte ${brand}. Si vous n’êtes pas à l’origine de cette action, contactez l’assistance.`,
  },
};

export type AuthEmailContent = {
  subject: string;
  heading: string;
  body: string;
  actionLabel: string | null;
  codeLabel: string;
};

export function authEmailIncludesOtp(
  brand: string,
  actionType: string,
): boolean {
  return !(brand === "mgs" &&
    (actionType === "magiclink" || actionType === "email"));
}

export function resolveAuthEmailContent(
  branding: AuthEmailBranding,
  actionType: string,
): AuthEmailContent {
  const copy = EMAIL_COPY[actionType];
  if (!copy) {
    return {
      subject: `Alerte de sécurité · ${branding.brand_name}`,
      heading: "Vérifiez l’activité de votre compte",
      body:
        `Une action liée à la sécurité de votre compte ${branding.brand_name} vient d’être effectuée. Si vous n’êtes pas à l’origine de cette action, contactez l’assistance.`,
      actionLabel: null,
      codeLabel: "Code de vérification",
    };
  }

  const customLogin = actionType === "magiclink" || actionType === "email";
  return {
    subject: customLogin ? branding.subject : copy.subject(branding.brand_name),
    heading: customLogin ? branding.heading : copy.heading(branding.brand_name),
    body: customLogin ? branding.body_text : copy.body(branding.brand_name),
    actionLabel: copy.actionLabel?.(branding.brand_name) ?? null,
    codeLabel: copy.codeLabel ?? "Code de vérification",
  };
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

export function buildAuthEmail(
  branding: AuthEmailBranding,
  actionType: string,
  otp: string,
  actionLink: string,
): { subject: string; text: string; html: string } {
  const content = resolveAuthEmailContent(branding, actionType);
  const primaryColor = branding.primary_color;
  const accentColor = branding.accent_color;
  const link = actionLink && content.actionLabel
    ? `<p style="margin:0 0 24px"><a href="${
      escapeHtml(actionLink)
    }" style="display:inline-block;padding:12px 18px;border-radius:8px;background:${
      escapeHtml(primaryColor)
    };color:#ffffff;text-decoration:none;font-weight:bold">${
      escapeHtml(content.actionLabel)
    }</a></p>`
    : "";
  const code = otp
    ? `<p style="margin:0 0 8px;color:#000000">${
      escapeHtml(content.codeLabel)
    }</p><p style="display:inline-block;margin:0 0 24px;padding:12px 16px;border:2px solid ${
      escapeHtml(accentColor)
    };border-radius:8px;font-size:24px;letter-spacing:4px;font-weight:bold;color:#000000">${
      escapeHtml(otp)
    }</p>`
    : "";
  const body = escapeHtml(content.body).replace(/\r?\n/g, "<br>");
  const logo = branding.logo_url
    ? `<p style="margin:0 0 20px"><img src="${
      escapeHtml(branding.logo_url)
    }" alt="${
      escapeHtml(branding.brand_name)
    }" style="max-width:180px;max-height:64px"></p>`
    : "";
  const moyenExpiration = otp && actionLink && content.actionLabel
    ? "Le lien et le code expirent après dix minutes, sont à usage unique et ne doivent pas être partagés."
    : otp
    ? "Le code expire après dix minutes, est à usage unique et ne doit pas être partagé."
    : actionLink && content.actionLabel
    ? "Le lien expire après dix minutes, est à usage unique et ne doit pas être partagé."
    : "Pour votre sécurité, ne communiquez jamais votre mot de passe ni vos codes de vérification.";
  const safetyNote = otp || (actionLink && content.actionLabel)
    ? [
      moyenExpiration,
      actionType === "signup"
        ? "Si vous n’êtes pas à l’origine de cette inscription, ignorez ce message; aucun compte ne sera activé sans confirmation."
        : "Si cette demande ne vient pas de vous, ignorez ce message.",
    ].join(" ")
    : moyenExpiration;
  const text = [
    content.heading,
    "",
    content.body,
    "",
    otp ? `${content.codeLabel} : ${otp}` : "",
    actionLink && content.actionLabel
      ? `${content.actionLabel} : ${actionLink}`
      : "",
    "",
    safetyNote,
    "",
    branding.footer_text,
  ].filter((line, index) => line !== "" || index === 1).join("\r\n");
  const html =
    `<div style="margin:0;padding:24px 16px;font-family:Arial,sans-serif;color:#000000;background:#ffffff">
  <div style="width:100%;max-width:480px;margin:0 auto;color:#000000">
    ${logo}
    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${
      escapeHtml(primaryColor)
    }">${escapeHtml(content.heading)}</h1>
    <p style="margin:0 0 20px;line-height:1.6;color:#000000">${body}</p>
    ${link}${code}
    <p style="margin:0;font-size:13px;line-height:1.6;color:#000000">${
      escapeHtml(safetyNote)
    }</p>
    <p style="margin:20px 0 0;padding-top:16px;border-top:1px solid ${
      escapeHtml(accentColor)
    };font-size:13px;line-height:1.6;color:#000000">${
      escapeHtml(branding.footer_text)
    }</p>
  </div>
</div>`;
  return { subject: content.subject, text, html };
}
