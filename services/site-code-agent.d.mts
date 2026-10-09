export type ConfigurationAgentCode = {
  fournisseur: string;
  modele: string;
  cle: string;
  endpoint: string;
};

export function configurationAgentCode(
  env?: Record<string, string | undefined>,
): ConfigurationAgentCode | null;

export function extrairePropositionCode(value: unknown): {
  summary: string;
  content: string;
} | null;

export function creerMessagesAgentCode(input: {
  path: string;
  task: string;
  content: string;
}): Array<{ role: "system" | "user"; content: string }>;
