import {
  type AuthEmailBranding,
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
  logo_url: null,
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

Deno.test("authentication email copy is brand-specific and visually restrained", () => {
  const email = buildAuthEmail(
    branding,
    "magiclink",
    "12345678",
    "https://auth.example/verify?token=safe",
  );
  if (email.subject !== "Votre lien de connexion à Boutique Faso") {
    throw new Error("The subject does not describe the sign-in action.");
  }
  if (!email.html.includes("Lien de connexion")) {
    throw new Error("The sign-in action is unclear.");
  }
  if (
    !email.html.includes("color:#000000") ||
    !email.html.includes("background:#ffffff")
  ) {
    throw new Error("The email does not use the neutral theme.");
  }
  if (
    email.html.includes(branding.primary_color) ||
    email.html.includes(branding.accent_color)
  ) {
    throw new Error("Platform colors must not override the neutral theme.");
  }
  if (email.html.includes("<img")) {
    throw new Error(
      "The authentication email must not include a decorative logo.",
    );
  }
  if (
    email.html.includes("background:#333333") ||
    email.html.includes("display:inline-block")
  ) {
    throw new Error(
      "The authentication link must not be rendered as a button.",
    );
  }
  if (!email.html.includes('style="color:#000000;text-decoration:none"')) {
    throw new Error(
      "The authentication link must be plain black text without underline.",
    );
  }
  if (!email.text.includes("Code de connexion : 12345678")) {
    throw new Error("The plain-text code is missing.");
  }
});

Deno.test("platform names personalize messages without applying tenant colors", () => {
  const brands = ["Faso Mode", "Royal Shop", "MindGraphix Solution"];
  for (const brand of brands) {
    const email = buildAuthEmail(
      {
        ...branding,
        brand_name: brand,
        primary_color: "#7A1632",
        accent_color: "#E4B04A",
      },
      "magiclink",
      "12345678",
      "https://auth.example/verify?token=safe",
    );
    if (!email.subject.includes(brand) || !email.text.includes(brand)) {
      throw new Error(`The message is not personalized for ${brand}.`);
    }
    if (email.html.includes("#7A1632") || email.html.includes("#E4B04A")) {
      throw new Error(`The message uses decorative brand colors for ${brand}.`);
    }
  }
});

Deno.test("signup confirmation link is blue and has no underline", () => {
  const email = buildAuthEmail(
    branding,
    "signup",
    "12345678",
    "https://auth.example/verify?token=safe",
  );
  if (!email.html.includes('style="color:#1a73e8;text-decoration:none"')) {
    throw new Error(
      "The confirmation link must be blue and have no underline.",
    );
  }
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
  if (
    email.html.includes("<button") || email.html.includes("background:#333333")
  ) {
    throw new Error("The confirmation link must not be a button.");
  }
});

Deno.test("authentication links explain how to handle an unrequested email", () => {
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
    { ...branding, brand_name: "<img src=x onerror=alert(1)>" },
    "magiclink",
    "<script>",
    "https://auth.example/?next=%22%3E%3Cscript%3E",
  );
  if (
    email.html.includes("<img src=x onerror=") ||
    email.html.includes("<script>")
  ) {
    throw new Error("Untrusted message data was not HTML-escaped.");
  }
});
