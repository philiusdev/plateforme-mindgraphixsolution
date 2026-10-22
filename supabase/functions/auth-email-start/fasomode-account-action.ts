export type FasoModeAccountAction =
  | "send_link"
  | "reject_unregistered";

/** Refuse toute connexion FasoMode dont l'adresse n'est pas deja inscrite. */
export function fasoModeAccountAction(
  registered: boolean,
): FasoModeAccountAction {
  return registered ? "send_link" : "reject_unregistered";
}
