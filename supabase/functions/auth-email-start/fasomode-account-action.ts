export type AuthIntent = "login" | "signup";

export type FasoModeAccountAction =
  | "send_link"
  | "create_customer_then_send_link"
  | "reject_existing_signup";

/** Choisit si le flux FasoMode doit provisionner un profil avant l'envoi OTP. */
export function fasoModeAccountAction(
  intent: AuthIntent,
  registered: boolean,
): FasoModeAccountAction {
  if (intent === "signup" && registered) return "reject_existing_signup";
  if (!registered) return "create_customer_then_send_link";
  return "send_link";
}

export function fasoModeEmailAction(emailConfirmed: boolean): "signup" | "magiclink" {
  return emailConfirmed ? "magiclink" : "signup";
}
