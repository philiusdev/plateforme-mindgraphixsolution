export type ConfigurationAgentCode = {
  fournisseur: string;
  modele: string;
  cle: string;
  endpoint: string;
};

export function configurationAgentCode(
  env?: Record<string, string | undefined>,
): ConfigurationAgentCode | null;

export function extrairePropositionCode(
  value: unknown,
  expectedPaths: string[],
): {
  summary: string;
  changes: Array<{ path: string; content: string }>;
} | null;

export function creerMessagesAgentCode(input: {
  task: string;
  files: Array<{ path: string; content: string }>;
}): Array<{ role: "system" | "user"; content: string }>;
