export type AuthIntent = "login" | "signup";

export type FasoModeAccountAction =
  | "send_link"
  | "create_customer_then_send_link"
  | "let_auth_create_customer"
  | "reject_existing_signup";

/** Choisit entre le flux Auth natif et le provisionnement des anciens clients. */
export function fasoModeAccountAction(
  intent: AuthIntent,
  registered: boolean,
  clientCreatesUser: boolean,
): FasoModeAccountAction {
  if (intent === "signup" && registered) return "reject_existing_signup";
  if (!registered) {
    return clientCreatesUser
      ? "let_auth_create_customer"
      : "create_customer_then_send_link";
  }
  return "send_link";
}
