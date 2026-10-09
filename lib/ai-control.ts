export type NiveauIA = "assistant" | "collaborator" | "agent_controlled";
export type EnvironnementProjet = "development" | "preview" | "production";
export type ActionIA = "read" | "plan" | "edit" | "test" | "preview" | "deploy";

export const NIVEAUX_IA = ["assistant", "collaborator", "agent_controlled"] as const satisfies readonly NiveauIA[];

const AUTORISATION_PAR_NIVEAU: Record<NiveauIA, readonly ActionIA[]> = {
  assistant: ["read", "plan"],
  collaborator: ["read", "plan", "edit", "test", "preview"],
  agent_controlled: ["read", "plan", "edit", "test", "preview"],
};

export function validationHumaineRequise(
  niveau: NiveauIA,
  action: ActionIA,
  environnement: EnvironnementProjet,
  validationExplicite = false,
): boolean {
  if (action === "deploy") {
    return environnement === "production" || !validationExplicite;
  }

  if (action === "edit") {
    return !validationExplicite;
  }

  if (niveau === "assistant") {
    return action === "test" || action === "preview";
  }

  if (niveau === "collaborator") {
    return false;
  }

  if (niveau === "agent_controlled") {
    return false;
  }

  return false;
}

export function peutExecuterAction(
  niveau: NiveauIA,
  action: ActionIA,
  environnement: EnvironnementProjet,
  validationExplicite = false,
): boolean {
  if (!NIVEAUX_IA.includes(niveau)) return false;
  if (action === "deploy" && environnement === "production" && !validationExplicite) return false;

  const autorisees = AUTORISATION_PAR_NIVEAU[niveau];
  if (!autorisees.includes(action)) return false;

  // L'IA ne peut modifier directement le code de production ; le validateur humain
  // garantit que le changement est bien passe en preview ou en development.
  if (environnement === "production" && action !== "read" && action !== "plan") {
    return false;
  }

  return !validationHumaineRequise(niveau, action, environnement, validationExplicite) || validationExplicite;
}

export function estModeIAValide(valeur: unknown): valeur is NiveauIA {
  return typeof valeur === "string" && (NIVEAUX_IA as readonly string[]).includes(valeur);
}

export function niveauIAParDefaut(action: ActionIA): NiveauIA {
  switch (action) {
    case "read":
    case "plan":
      return "assistant";
    case "edit":
    case "test":
    case "preview":
      return "collaborator";
    case "deploy":
      return "agent_controlled";
    default:
      return "assistant";
  }
}
