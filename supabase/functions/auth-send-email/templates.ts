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
      `Finalisez la création de votre compte ${brand} en confirmant cette adresse. Saisissez le code ci-dessous ou utilisez le bouton pour confirmer.`,
    actionLabel: () => "Confirmer mon adresse e-mail",
    codeLabel: "Code de confirmation",
  },
  invite: {
    subject: (brand) => `Votre invitation pour ${brand}`,
    heading: () => "Votre accès est prêt",
    body: (brand) =>
      `Vous avez été invité à rejoindre ${brand}. Acceptez l’invitation avec le bouton ci-dessous ou saisissez le code pour activer votre accès.`,
    actionLabel: (brand) => `Accepter l’invitation à ${brand}`,
    codeLabel: "Code d’activation",
  },
  magiclink: {
    subject: (brand) => `Votre lien de connexion à ${brand}`,
    heading: (brand) => `Connectez-vous à ${brand}`,
    body: (brand) =>
      `Vous avez demandé un accès à ${brand}. Utilisez le bouton ci-dessous pour ouvrir une session, ou saisissez le code dans l’application.`,
    actionLabel: (brand) => `Me connecter à ${brand}`,
    codeLabel: "Code de connexion",
  },
  email: {
    subject: (brand) => `Votre lien de connexion à ${brand}`,
    heading: (brand) => `Connectez-vous à ${brand}`,
    body: (brand) =>
      `Vous avez demandé un accès à ${brand}. Utilisez le bouton ci-dessous pour ouvrir une session, ou saisissez le code dans l’application.`,
    actionLabel: (brand) => `Me connecter à ${brand}`,
    codeLabel: "Code de connexion",
  },
  recovery: {
    subject: (brand) => `Réinitialisation de votre mot de passe · ${brand}`,
    heading: () => "Choisissez un nouveau mot de passe",
    body: (brand) =>
      `Une demande de réinitialisation a été faite pour votre compte ${brand}. Utilisez le bouton ci-dessous pour définir un nouveau mot de passe.`,
    actionLabel: () => "Réinitialiser mon mot de passe",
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

  return {
    subject: copy.subject(branding.brand_name),
    heading: copy.heading(branding.brand_name),
    body: copy.body(branding.brand_name),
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
  const logo = branding.logo_url
    ? `<img src="${escapeHtml(branding.logo_url)}" alt="${escapeHtml(branding.brand_name)}" style="display:block;width:auto;max-width:180px;max-height:64px;margin:0 auto 16px">`
    : "";
  const link = actionLink && content.actionLabel
    ? `<p style="margin:0 0 24px;text-align:center"><a href="${escapeHtml(actionLink)}" style="display:inline-block;padding:14px 24px;background:${branding.accent_color};border-radius:9px;color:#fff;text-decoration:none;font-weight:bold">${escapeHtml(content.actionLabel)}</a></p>`
    : "";
  const code = otp
    ? `<div style="margin:0 auto 22px;text-align:center"><p style="margin:0 0 8px;font-size:13px;color:#556174">${escapeHtml(content.codeLabel)}</p><p style="display:inline-block;margin:0;padding:14px 20px;border:1px dashed #b9c3d2;border-radius:9px;font-size:28px;letter-spacing:8px;font-weight:bold">${escapeHtml(otp)}</p></div>`
    : "";
  const body = escapeHtml(content.body).replace(/\r?\n/g, "<br>");
  const safetyNote = otp || (actionLink && content.actionLabel)
    ? "Ce lien et ce code sont personnels, à usage unique et expirent après dix minutes. Ne les transmettez à personne."
    : "Pour votre sécurité, ne communiquez jamais votre mot de passe ni vos codes de vérification.";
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
  const html = `<div style="margin:0;background:#f4f6f3;padding:32px 16px;font-family:Arial,sans-serif;color:#19352a">
  <div style="width:100%;max-width:520px;margin:0 auto;background:#fff;border:1px solid #dce2ec;border-radius:16px;overflow:hidden">
    <div style="padding:24px 28px;background:${branding.primary_color};color:#fff;text-align:center">${logo}<p style="margin:0;font-size:12px;letter-spacing:2px;font-weight:bold">${escapeHtml(branding.brand_name)}</p></div>
    <div style="padding:28px;text-align:center"><h1 style="margin:0 0 18px;font-size:23px;line-height:1.3;text-align:center">${escapeHtml(content.heading)}</h1><p style="margin:0 0 22px;line-height:1.6;text-align:center">${body}</p>${link}${code}<p style="margin:0;font-size:12px;line-height:1.6;color:#667185;text-align:center">${safetyNote}</p></div>
    <div style="padding:16px 28px;background:#f4f6f3;font-size:12px;color:#667185;text-align:center">${escapeHtml(branding.footer_text)}</div>
  </div>
</div>`;
  return { subject: content.subject, text, html };
}
