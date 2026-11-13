import {
  type AuthEmailBranding,
  authEmailIncludesOtp,
  buildAuthEmail,
  resolveAuthEmailContent,
} from "./templates.ts";

const branding: AuthEmailBranding = {
  brand_name: "Boutique Faso",
  sender_name: "Boutique Faso",
  reply_to_email: null,
  subject: "Sujet enregistré",
  heading: "Titre enregistré",
  body_text: "Texte enregistré",
  footer_text: "L’équipe Boutique Faso",
  logo_url: "https://fasomode.bf/logo.png",
  primary_color: "#143D2D",
  accent_color: "#E9B949",
};

Deno.test("authentication emails have precise labels for each action", () => {
  const cases = [
    ["signup", "Confirmer mon e-mail"],
    ["invite", "Accepter l’invitation à Boutique Faso"],
    ["magiclink", "Lien de connexion"],
    ["recovery", "Lien de réinitialisation"],
    ["reauthentication", "Confirmer mon identité"],
    ["email_change", "Confirmer ma nouvelle adresse"],
  ];
  for (const [action, expected] of cases) {
    const content = resolveAuthEmailContent(branding, action);
    if (content.actionLabel !== expected) {
      throw new Error(`Incorrect call to action for ${action}.`);
    }
  }
});

Deno.test("only MGS login magic links omit the email OTP", () => {
  if (
    authEmailIncludesOtp("mgs", "magiclink") ||
    authEmailIncludesOtp("mgs", "email") ||
    !authEmailIncludesOtp("mgs", "signup") ||
    !authEmailIncludesOtp("fasomode", "magiclink")
  ) {
    throw new Error(
      "OTP visibility changed outside the MGS login magic-link flow.",
    );
  }
});

Deno.test("authentication email uses the platform template and branding", () => {
  const email = buildAuthEmail(
    branding,
    "magiclink",
    "12345678",
    "https://auth.example/verify?token=safe",
  );
  if (email.subject !== branding.subject) {
    throw new Error("The saved platform subject is missing.");
  }
  if (
    !email.html.includes(branding.heading) ||
    !email.html.includes(branding.body_text)
  ) {
    throw new Error("The saved platform copy is missing.");
  }
  if (
    !email.html.includes(branding.primary_color) ||
    !email.html.includes(branding.accent_color)
  ) {
    throw new Error("The saved platform colors are missing.");
  }
  if (
    !email.html.includes('src="https://') ||
    !email.html.includes(branding.footer_text)
  ) {
    throw new Error("The logo or footer is missing.");
  }
  if (
    !email.html.includes("background:#143D2D") ||
    !email.html.includes("display:inline-block")
  ) {
    throw new Error(
      "The authentication link must use the platform call-to-action style.",
    );
  }
  if (!email.text.includes("Code de connexion : 12345678")) {
    throw new Error("The plain-text code is missing.");
  }
});

Deno.test("MGS magic-link email omits the OTP and tells the user to use the link", () => {
  const mgsBranding = {
    ...branding,
    brand_name: "MindGraphix Solution",
    body_text: "Utilisez le lien ci-dessous pour vous connecter.",
  };
  const email = buildAuthEmail(
    mgsBranding,
    "magiclink",
    "",
    "https://auth.example/verify?token=safe",
  );
  if (
    email.html.includes("Code de connexion") || email.text.includes("12345678")
  ) {
    throw new Error("The MGS magic-link email must not contain a numeric OTP.");
  }
  if (!email.html.includes("https://auth.example/verify?token=safe")) {
    throw new Error(
      "The MGS magic-link email must keep its secure action link.",
    );
  }
  if (!email.text.includes("Le lien expire après dix minutes")) {
    throw new Error(
      "The email must describe link expiration without mentioning a code.",
    );
  }
});

Deno.test("each platform can keep its own saved email copy and colors", () => {
  const brands = ["Faso Mode", "Royal Shop", "MindGraphix Solution"];
  for (const brand of brands) {
    const model = {
      ...branding,
      brand_name: brand,
      subject: `Connexion · ${brand}`,
      heading: `Retrouvez ${brand}`,
      body_text: `Voici votre accès à ${brand}.`,
      footer_text: `L’équipe ${brand}`,
      primary_color: "#7A1632",
      accent_color: "#E4B04A",
    };
    const email = buildAuthEmail(
      model,
      "magiclink",
      "12345678",
      "https://auth.example/verify?token=safe",
    );
    if (
      email.subject !== model.subject || !email.text.includes(model.body_text)
    ) {
      throw new Error(`The saved model was not used for ${brand}.`);
    }
    if (
      !email.html.includes(model.primary_color) ||
      !email.html.includes(model.accent_color)
    ) {
      throw new Error(`The email branding was not applied for ${brand}.`);
    }
  }
});

Deno.test("signup confirmation keeps its action-specific text", () => {
  const email = buildAuthEmail(
    branding,
    "signup",
    "12345678",
    "https://auth.example/verify?token=safe",
  );
  if (!email.html.includes("Confirmer mon e-mail")) {
    throw new Error("The confirmation action label is missing.");
  }
  const unsolicitedSignupNote =
    "Si vous n’êtes pas à l’origine de cette inscription, ignorez ce message; aucun compte ne sera activé sans confirmation.";
  if (
    !email.text.includes(unsolicitedSignupNote) ||
    !email.html.includes(unsolicitedSignupNote)
  ) {
    throw new Error(
      "The signup email must explain what to do if it was not requested.",
    );
  }
  if (email.html.includes("<button")) {
    throw new Error("The confirmation action must remain an email link.");
  }
});

Deno.test("unrequested auth mail says to ignore it", () => {
  const email = buildAuthEmail(
    branding,
    "magiclink",
    "12345678",
    "https://auth.example/verify?token=safe",
  );
  const note = "Si cette demande ne vient pas de vous, ignorez ce message.";
  if (!email.text.includes(note) || !email.html.includes(note)) {
    throw new Error("The email must tell unrequested recipients to ignore it.");
  }
});

Deno.test("security notifications do not show an irrelevant action button", () => {
  const email = buildAuthEmail(
    branding,
    "password_changed_notification",
    "",
    "",
  );
  if (email.html.includes("<a href=")) {
    throw new Error("A security notification must not have a fake action.");
  }
  if (!email.subject.includes("Mot de passe modifié")) {
    throw new Error("The security notification subject is unclear.");
  }
});

Deno.test("email HTML escapes branding, code, and action URL values", () => {
  const email = buildAuthEmail(
    {
      ...branding,
      body_text: "<script>alert(1)</script>",
      logo_url: "https://fasomode.bf/logo.png?label=%22%3E",
    },
    "magiclink",
    "<script>",
    "https://auth.example/?next=%22%3E%3Cscript%3E",
  );
  if (email.html.includes("<script>") || email.html.includes("onerror=")) {
    throw new Error("Untrusted message data was not HTML-escaped.");
  }
});
