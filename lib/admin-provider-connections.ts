import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { getAdminClient } from "@/lib/supabase-admin";

export type FournisseurAdmin = "github" | "vercel";
export type ModeFournisseurAdmin = "individual" | "centralized";

export type ConnexionFournisseurAdmin = {
  id: string;
  admin_email: string;
  provider: FournisseurAdmin;
  account_name: string;
  encrypted_token: string;
  team_id: string | null;
};

export type IdentifiantsFournisseur = {
  connectionId: string | null;
  provider: FournisseurAdmin;
  accountName: string | null;
  token: string;
  teamId: string | null;
};

function cleChiffrement(): Buffer {
  const valeur = process.env.MGS_PROVIDER_ENCRYPTION_KEY?.trim();
  if (!valeur) throw new Error("La clé MGS_PROVIDER_ENCRYPTION_KEY n’est pas configurée côté serveur.");
  const cle = Buffer.from(valeur, "base64");
  if (cle.length !== 32 || cle.toString("base64") !== valeur) {
    throw new Error("La clé MGS_PROVIDER_ENCRYPTION_KEY doit être une clé Base64 de 32 octets.");
  }
  return cle;
}

export function cleFournisseursConfiguree(): boolean {
  try {
    cleChiffrement();
    return true;
  } catch {
    return false;
  }
}

export function chiffrerJetonFournisseur(
  jeton: string,
  fournisseur: FournisseurAdmin,
  emailAdmin: string,
): string {
  const iv = randomBytes(12);
  const chiffreur = createCipheriv("aes-256-gcm", cleChiffrement(), iv);
  chiffreur.setAAD(Buffer.from(`${fournisseur}:${emailAdmin.trim().toLowerCase()}`, "utf8"));
  const contenu = Buffer.concat([chiffreur.update(jeton, "utf8"), chiffreur.final()]);
  return ["v1", iv.toString("base64"), chiffreur.getAuthTag().toString("base64"), contenu.toString("base64")].join(".");
}

function dechiffrerJetonFournisseur(
  valeur: string,
  fournisseur: FournisseurAdmin,
  emailAdmin: string,
): string {
  const [version, ivEncode, tagEncode, contenuEncode, extra] = valeur.split(".");
  if (version !== "v1" || !ivEncode || !tagEncode || !contenuEncode || extra !== undefined) {
    throw new Error("Le jeton fournisseur chiffré est invalide.");
  }
  const dechiffreur = createDecipheriv(
    "aes-256-gcm",
    cleChiffrement(),
    Buffer.from(ivEncode, "base64"),
  );
  dechiffreur.setAAD(Buffer.from(`${fournisseur}:${emailAdmin.trim().toLowerCase()}`, "utf8"));
  dechiffreur.setAuthTag(Buffer.from(tagEncode, "base64"));
  return Buffer.concat([
    dechiffreur.update(Buffer.from(contenuEncode, "base64")),
    dechiffreur.final(),
  ]).toString("utf8");
}

function identifiantsConnexion(connexion: ConnexionFournisseurAdmin): IdentifiantsFournisseur {
  return {
    connectionId: connexion.id,
    provider: connexion.provider,
    accountName: connexion.account_name,
    token: dechiffrerJetonFournisseur(
      connexion.encrypted_token,
      connexion.provider,
      connexion.admin_email,
    ),
    teamId: connexion.team_id,
  };
}

export async function lireConnexionFournisseurAdmin(
  emailAdmin: string,
  fournisseur: FournisseurAdmin,
): Promise<IdentifiantsFournisseur | null> {
  const { data: parametres, error: erreurParametres } = await getAdminClient()
    .from("admin_provider_settings")
    .select("mode,central_admin_email")
    .eq("id", "global")
    .maybeSingle();
  if (erreurParametres) throw new Error("Le mode global des comptes fournisseurs est indisponible.");
  if (!parametres) throw new Error("Le mode global des comptes fournisseurs est introuvable.");
  const mode = parametres.mode;
  if (mode !== "individual" && mode !== "centralized") {
    throw new Error("Le mode global des comptes fournisseurs est invalide.");
  }
  const emailConnexion = mode === "centralized"
    ? parametres.central_admin_email
    : emailAdmin.trim().toLowerCase();
  if (typeof emailConnexion !== "string" || !emailConnexion) {
    throw new Error("Le compte fournisseur central n’est pas configuré.");
  }
  const { data, error } = await getAdminClient()
    .from("admin_provider_connections")
    .select("id,admin_email,provider,account_name,encrypted_token,team_id")
    .eq("admin_email", emailConnexion)
    .eq("provider", fournisseur)
    .maybeSingle();
  if (error) throw new Error("La connexion fournisseur de cet administrateur est indisponible.");
  if (mode === "centralized" && !data) {
    throw new Error(`Le compte central ${fournisseur === "github" ? "GitHub" : "Vercel"} du propriétaire est indisponible.`);
  }
  return data ? identifiantsConnexion(data as ConnexionFournisseurAdmin) : null;
}

export async function lireConnexionFournisseurParId(
  id: string,
  fournisseur: FournisseurAdmin,
): Promise<IdentifiantsFournisseur | null> {
  const { data, error } = await getAdminClient()
    .from("admin_provider_connections")
    .select("id,admin_email,provider,account_name,encrypted_token,team_id")
    .eq("id", id)
    .eq("provider", fournisseur)
    .maybeSingle();
  if (error) throw new Error("La connexion fournisseur associée au site est indisponible.");
  return data ? identifiantsConnexion(data as ConnexionFournisseurAdmin) : null;
}

export async function lireConnexionFournisseurParIdEtEmail(
  id: string,
  fournisseur: FournisseurAdmin,
  emailAdmin: string,
): Promise<IdentifiantsFournisseur | null> {
  const { data, error } = await getAdminClient()
    .from("admin_provider_connections")
    .select("id,admin_email,provider,account_name,encrypted_token,team_id")
    .eq("id", id)
    .eq("provider", fournisseur)
    .eq("admin_email", emailAdmin.trim().toLowerCase())
    .maybeSingle();
  if (error) throw new Error("La connexion fournisseur de cet administrateur est indisponible.");
  return data ? identifiantsConnexion(data as ConnexionFournisseurAdmin) : null;
}

export async function lireConnexionsFournisseur(
  fournisseur: FournisseurAdmin,
): Promise<IdentifiantsFournisseur[]> {
  const { data, error } = await getAdminClient()
    .from("admin_provider_connections")
    .select("id,admin_email,provider,account_name,encrypted_token,team_id")
    .eq("provider", fournisseur)
    .order("created_at", { ascending: true });
  if (error) throw new Error("Les connexions fournisseurs sont indisponibles.");
  return (data ?? []).map((ligne) => identifiantsConnexion(ligne as ConnexionFournisseurAdmin));
}

export async function lireIdentifiantsFournisseurSite(
  siteId: string,
  fournisseur: FournisseurAdmin,
): Promise<IdentifiantsFournisseur | null> {
  const colonnes = fournisseur === "github"
    ? "github_connection_id,github_repository"
    : "vercel_connection_id,vercel_project_id";
  const { data, error } = await getAdminClient()
    .from("sites")
    .select(colonnes)
    .eq("id", siteId)
    .maybeSingle();
  if (error) throw new Error("La connexion fournisseur du site ne peut pas être vérifiée.");
  if (!data) return null;
  const site = data as {
    github_connection_id?: string | null;
    vercel_connection_id?: string | null;
    github_repository?: string | null;
  } | null;
  const id = fournisseur === "github" ? site?.github_connection_id : site?.vercel_connection_id;
  if (typeof id === "string") return lireConnexionFournisseurParId(id, fournisseur);

  const connexions = await lireConnexionsFournisseur(fournisseur);
  if (fournisseur === "github" && typeof site?.github_repository === "string") {
    const owner = site.github_repository.split("/")[0]?.toLowerCase();
    const proprietaire = connexions.filter((connexion) => connexion.accountName?.toLowerCase() === owner);
    if (proprietaire.length === 1) return proprietaire[0];
  }
  if (connexions.length === 1) return connexions[0];

  const token = fournisseur === "github"
    ? process.env.MGS_GITHUB_TOKEN?.trim()
    : process.env.MGS_VERCEL_TOKEN?.trim();
  if (!token) return null;
  return {
    connectionId: null,
    provider: fournisseur,
    accountName: null,
    token,
    teamId: fournisseur === "vercel" ? process.env.MGS_VERCEL_TEAM_ID?.trim() || null : null,
  };
}

export async function lireIdentifiantsGithubPourDepot(
  repository: string,
  connectionId?: string,
): Promise<IdentifiantsFournisseur | null> {
  const { data, error } = await getAdminClient()
    .from("sites")
    .select("id")
    .eq("github_repository", repository)
    .limit(1);
  if (error) throw new Error("Le rattachement GitHub du dépôt ne peut pas être vérifié.");
  if (!data?.[0]?.id) return null;
  if (connectionId) {
    const connexion = await lireConnexionFournisseurParId(connectionId, "github");
    if (!connexion) throw new Error("La connexion GitHub ne correspond à aucun compte actif.");
    return connexion;
  }
  return lireIdentifiantsFournisseurSite(data[0].id, "github");
}

export async function lireIdentifiantsVercelPourProjet(
  projectId: string,
  connectionId?: string,
): Promise<IdentifiantsFournisseur | null> {
  const { data, error } = await getAdminClient()
    .from("sites")
    .select("id,vercel_connection_id")
    .eq("vercel_project_id", projectId)
    .limit(101);
  if (error) throw new Error("Le rattachement Vercel du projet ne peut pas être vérifié.");
  if (!data?.length) return null;
  if (data.length > 100) {
    throw new Error("Le projet Vercel est rattaché à un nombre anormal de sites.");
  }

  const lignes = data as { id: string; vercel_connection_id: string | null }[];
  const connexionsLiees = [...new Set(
    lignes.flatMap((ligne) => ligne.vercel_connection_id ? [ligne.vercel_connection_id] : []),
  )];
  if (connexionsLiees.length > 1) {
    throw new Error("Le projet Vercel est rattaché à plusieurs comptes incompatibles.");
  }
  if (connectionId && connexionsLiees[0] && connexionsLiees[0] !== connectionId) return null;
  if (connexionsLiees[0]) {
    return lireConnexionFournisseurParId(connexionsLiees[0], "vercel");
  }

  const siteSansConnexion = lignes.find((ligne) => ligne.vercel_connection_id === null);
  if (!siteSansConnexion) return null;
  const identifiants = await lireIdentifiantsFournisseurSite(siteSansConnexion.id, "vercel");
  return connectionId && identifiants?.connectionId !== connectionId ? null : identifiants;
}
