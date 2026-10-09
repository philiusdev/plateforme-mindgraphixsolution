/**
 * Contrat de securite a imposer avant l'execution d'un site client.
 *
 * Ce contrat valide les contraintes minimales du worker prive. Une
 * configuration inconnue ou sensible active un refus ferme.
 */

export type TypeSandbox = "worker_isole" | "container" | "vm_ephemere";
export type NiveauAccesSecrets = "none" | "site_scoped";
export type PolitiqueReseau = "none" | "preview_only" | "restricted";

export type PolitiqueRuntimeSite = {
  site_id: string;
  tenant_id: string;
  sandbox: TypeSandbox;
  isolation: "strict";
  cpu_cores: number;
  memory_mb: number;
  max_processes: number;
  timeout_ms: number;
  network: PolitiqueReseau;
  secrets_access: "none";
  allow_main_server_access: false;
  allow_mgs_database_access: false;
  allow_tenant_data_access: false;
  cleanup_on_exit: true;
  project_scoped_env: true;
  working_directory: string;
  allowed_commands: readonly string[];
};

export function politiqueRuntimeParDefaut(siteId: string, tenantId: string): PolitiqueRuntimeSite {
  return {
    site_id: siteId,
    tenant_id: tenantId,
    sandbox: "worker_isole",
    isolation: "strict",
    cpu_cores: 1,
    memory_mb: 512,
    max_processes: 25,
    timeout_ms: 300000,
    network: "none",
    secrets_access: "none",
    allow_main_server_access: false,
    allow_mgs_database_access: false,
    allow_tenant_data_access: false,
    cleanup_on_exit: true,
    project_scoped_env: true,
    working_directory: `/workspace/${siteId}`,
    allowed_commands: [...COMMANDES_TERMINAL_AUTORISEES],
  };
}

export function estPolitiqueRuntimeValide(valeur: unknown): boolean {
  return validerPolitiqueRuntime(valeur).ok;
}

export function validerPolitiqueRuntime(valeur: unknown): { ok: boolean; erreurs: string[]; politique?: PolitiqueRuntimeSite } {
  const erreurs: string[] = [];

  if (!valeur || typeof valeur !== "object") {
    return { ok: false, erreurs: ["Une politique de runtime est requise."], politique: undefined };
  }

  const runtime = valeur as Partial<PolitiqueRuntimeSite> & Record<string, unknown>;
  const siteId = typeof runtime.site_id === "string" ? runtime.site_id.trim() : "";
  const tenantId = typeof runtime.tenant_id === "string" ? runtime.tenant_id.trim() : "";
  const workingDirectory = typeof runtime.working_directory === "string" ? runtime.working_directory.trim() : "";

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(siteId)) {
    erreurs.push("L'identifiant du site doit etre un UUID valide.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
    erreurs.push("L'identifiant du client doit etre un UUID valide.");
  }
  if (
    !workingDirectory.startsWith("/workspace/") ||
    workingDirectory.split("/").some((segment) => segment === "." || segment === "..") ||
    workingDirectory.includes("//")
  ) {
    erreurs.push("Le repertoire de travail doit etre project-scoped et exclu du serveur principal MGS.");
  }

  if (runtime.sandbox !== "worker_isole" && runtime.sandbox !== "container" && runtime.sandbox !== "vm_ephemere") {
    erreurs.push("Le mode de sandbox doit etre un type d'environnement isole connu.");
  }
  if (runtime.isolation !== "strict") erreurs.push("L'isolation du site doit etre strictement isolee.");
  if (typeof runtime.cpu_cores !== "number" || runtime.cpu_cores < 1 || runtime.cpu_cores > 4) {
    erreurs.push("Le quota CPU doit etre compris entre 1 et 4 coeurs.");
  }
  if (typeof runtime.memory_mb !== "number" || runtime.memory_mb < 256 || runtime.memory_mb > 2048) {
    erreurs.push("La memoire allouee doit rester entre 256 Mo et 2 Go.");
  }
  if (typeof runtime.max_processes !== "number" || runtime.max_processes < 1 || runtime.max_processes > 200) {
    erreurs.push("Le nombre de processus doit etre limite pour eviter l'usure de l'environnement.");
  }
  if (typeof runtime.timeout_ms !== "number" || runtime.timeout_ms < 30_000 || runtime.timeout_ms > 900_000) {
    erreurs.push("Le timeout doit etre comprise entre 30 s et 15 min.");
  }

  const reseauxAutorises = new Set(["none", "preview_only", "restricted"]);
  if (!reseauxAutorises.has(String(runtime.network ?? ""))) {
    erreurs.push("Le reseau doit etre reduit a un mode preview ou strictement restreint.");
  }
  if (runtime.network === "none" && runtime.project_scoped_env !== true) {
    erreurs.push("Un reseau nul exige un environnement project-scoped propre, sans mineurs de MGS.");
  }

  if (runtime.secrets_access !== "none") {
    erreurs.push("Le worker Docker ne recoit aucun secret de projet.");
  }
  if (runtime.allow_main_server_access !== false) {
    erreurs.push("Aucun acces au serveur principal MGS n'est autorise.");
  }
  if (runtime.allow_mgs_database_access !== false) {
    erreurs.push("Aucun acces a la base MGS n'est autorise depuis le runtime du site.");
  }
  if (runtime.allow_tenant_data_access !== false) {
    erreurs.push("Aucun partage de donnees entre tenants n'est autorise.");
  }
  if (runtime.cleanup_on_exit !== true) {
    erreurs.push("Le nettoyage automatique au terme doit etre actif.");
  }
  if (runtime.project_scoped_env !== true) {
    erreurs.push("Le runtime doit recevoir uniquement des variables project-scoped.");
  }

  if (
    !Array.isArray(runtime.allowed_commands) ||
    runtime.allowed_commands.length === 0 ||
    !runtime.allowed_commands.every((commande) =>
      typeof commande === "string" &&
      (COMMANDES_TERMINAL_AUTORISEES as readonly string[]).includes(commande),
    )
  ) {
    erreurs.push("La liste des commandes autorisees ne doit pas etre vide.");
  }

  if (erreurs.length > 0) {
    return { ok: false, erreurs };
  }

  return {
    ok: true,
    erreurs: [],
    politique: {
      site_id: siteId,
      tenant_id: tenantId,
      sandbox: runtime.sandbox as TypeSandbox,
      isolation: "strict",
      cpu_cores: runtime.cpu_cores as number,
      memory_mb: runtime.memory_mb as number,
      max_processes: runtime.max_processes as number,
      timeout_ms: runtime.timeout_ms as number,
      network: runtime.network as PolitiqueReseau,
      secrets_access: "none",
      allow_main_server_access: false,
      allow_mgs_database_access: false,
      allow_tenant_data_access: false,
      cleanup_on_exit: true,
      project_scoped_env: true,
      working_directory: workingDirectory,
      allowed_commands: [...new Set(runtime.allowed_commands as readonly string[])],
    },
  };
}

export const COMMANDES_TERMINAL_AUTORISEES = ["npm", "node"] as const;

export function validerCommandeTerminal(commande: string, politique: PolitiqueRuntimeSite): { ok: boolean; erreur?: string } {
  if (!validerPolitiqueRuntime(politique).ok) {
    return { ok: false, erreur: "Une politique de runtime valide est requise avant toute commande." };
  }

  if (!commande || typeof commande !== "string") {
    return { ok: false, erreur: "Une commande terminale est requise." };
  }

  const valeur = commande.trim();
  if (!valeur) {
    return { ok: false, erreur: "La commande terminale est vide." };
  }

  const interdit = /(?:;|&&|\|\||\||`|\$\(|<|>|\n|\r|\\)/;
  if (interdit.test(valeur)) {
    return { ok: false, erreur: "Les operateurs shell et la redirection sont interdits dans ce terminal isole." };
  }

  const commandeBase = valeur.split(/\s+/)[0]?.toLowerCase();
  if (
    !commandeBase ||
    !(COMMANDES_TERMINAL_AUTORISEES as readonly string[]).includes(commandeBase) ||
    !politique.allowed_commands.includes(commandeBase)
  ) {
    return { ok: false, erreur: "Commande terminale non autorisee dans le runtime du site." };
  }

  if (/\/(?:etc|home|opt|proc|root|run|srv|sys|var)(?:\/|\s|$)/i.test(valeur)) {
    return { ok: false, erreur: "Les chemins du serveur principal MGS sont interdits dans le terminal du site." };
  }

  if (/mgs.*database|database.*mgs/i.test(valeur)) {
    return { ok: false, erreur: "Aucun accès a la base MGS n'est autorise." };
  }

  return { ok: true };
}
