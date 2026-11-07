import { NextResponse } from "next/server";
import { z } from "zod";

import {
  cleFournisseursConfiguree,
  chiffrerJetonFournisseur,
  type FournisseurAdmin,
  type ModeFournisseurAdmin,
} from "@/lib/admin-provider-connections";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  consommerLimiteFournisseur,
  reponseLimiteFournisseur,
  reponseLimiteFournisseurIndisponible,
} from "@/lib/admin-provider-rate-limit";

const schemaJeton = z.object({
  provider: z.enum(["github", "vercel"]),
  token: z.string().trim().min(20).max(2_048),
  team_id: z.string().trim().max(200).optional().default(""),
}).strict();

const schemaSuppression = z.object({
  provider: z.enum(["github", "vercel"]),
}).strict();
const schemaMode = z.object({
  mode: z.enum(["individual", "centralized"]),
}).strict();
const LIMITE_CORPS_REQUETE = 8_192;

type ConnexionAffichable = {
  id: string;
  admin_email: string;
  provider: FournisseurAdmin;
  account_name: string;
  team_id: string | null;
  created_at: string;
};

async function lireCorpsLimite(request: Request): Promise<unknown | null> {
  const annonce = Number(request.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > LIMITE_CORPS_REQUETE) {
    await request.body?.cancel();
    return null;
  }

  const lecteur = request.body?.getReader();
  if (!lecteur) return null;
  const decodeur = new TextDecoder("utf-8", { fatal: true });
  let contenu = "";
  let taille = 0;
  try {
    while (true) {
      const { done, value } = await lecteur.read();
      if (done) break;
      taille += value.byteLength;
      if (taille > LIMITE_CORPS_REQUETE) {
        await lecteur.cancel();
        return null;
      }
      contenu += decodeur.decode(value, { stream: true });
    }
    contenu += decodeur.decode();
    return JSON.parse(contenu) as unknown;
  } catch {
    await lecteur.cancel().catch(() => undefined);
    return null;
  }
}

async function verifierLimiteMutation(request: Request, email: string): Promise<NextResponse | null> {
  const limite = await consommerLimiteFournisseur(
    "provider_connection_mutation",
    request,
    email,
  );
  if (limite === "limitee") return reponseLimiteFournisseur();
  if (limite === "indisponible") return reponseLimiteFournisseurIndisponible();
  return null;
}

function peutGerer(role: Parameters<typeof roleAutorisePermission>[0], provider: FournisseurAdmin): boolean {
  return roleAutorisePermission(role, provider === "github" ? "github.manage" : "vercel.deploy");
}

async function verifierJeton(provider: FournisseurAdmin, token: string): Promise<string | null> {
  const url = provider === "github"
    ? "https://api.github.com/user"
    : "https://api.vercel.com/v2/user";
  const response = await fetch(url, {
    headers: provider === "github"
      ? {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        }
      : { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const resultat = await response.json().catch(() => null) as {
    login?: unknown;
    user?: { username?: unknown; name?: unknown; email?: unknown } | null;
  } | null;
  const nom = provider === "github"
    ? resultat?.login
    : resultat?.user?.username ?? resultat?.user?.name ?? resultat?.user?.email;
  return typeof nom === "string" && nom.trim() ? nom.trim().slice(0, 200) : null;
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;

  const admin = getAdminClient();
  const { data, error } = await admin
    .from("admin_provider_connections")
    .select("id,admin_email,provider,account_name,team_id,created_at")
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[mgs-provider-connections] Lecture des comptes impossible.", error.code);
    return NextResponse.json({ error: "Les connexions GitHub et Vercel sont indisponibles." }, { status: 503 });
  }
  const { data: parametres, error: erreurParametres } = await admin
    .from("admin_provider_settings")
    .select("mode,central_admin_email")
    .eq("id", "global")
    .maybeSingle();
  if (erreurParametres || !parametres) {
    console.error("[mgs-provider-connections] Lecture du mode global impossible.", erreurParametres?.code);
    return NextResponse.json({ error: "Le mode global des comptes fournisseurs est indisponible." }, { status: 503 });
  }

  const lignes = (data ?? []) as ConnexionAffichable[];
  const visibles = lignes.filter((ligne) =>
    roleAutorisePermission(authorization.role, ligne.provider === "github" ? "github.view" : "vercel.view"),
  );
  const personnelles = lignes
    .filter((ligne) => ligne.admin_email === authorization.email)
    .map(({ provider, account_name, team_id, created_at }) => ({ provider, account_name, team_id, created_at }));

  return NextResponse.json(
    {
      personal: personnelles,
      deployment_mode: parametres.mode as ModeFournisseurAdmin,
      central_accounts: {
        github: roleAutorisePermission(authorization.role, "github.view")
          ? lignes.find((ligne) =>
              ligne.provider === "github" && ligne.admin_email === parametres.central_admin_email,
            )?.account_name ?? null
          : null,
        vercel: roleAutorisePermission(authorization.role, "vercel.view")
          ? lignes.find((ligne) =>
              ligne.provider === "vercel" && ligne.admin_email === parametres.central_admin_email,
            )?.account_name ?? null
          : null,
      },
      can_manage_mode: authorization.role === "owner",
      shared: visibles.map(({ provider, account_name, admin_email, team_id }) => ({
        provider,
        account_name,
        admin_email,
        team_id,
      })),
      permissions: {
        github: roleAutorisePermission(authorization.role, "github.manage"),
        vercel: roleAutorisePermission(authorization.role, "vercel.deploy"),
      },
      encryption_configured: cleFournisseursConfiguree(),
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (authorization.role !== "owner") {
    return NextResponse.json({ error: "Seul le propriétaire peut modifier le mode global des comptes." }, { status: 403 });
  }

  const parsed = schemaMode.safeParse(await lireCorpsLimite(request));
  if (!parsed.success) {
    return NextResponse.json({ error: "Le mode des comptes fournisseurs est invalide." }, { status: 400 });
  }
  const confirmation = await exigerCodePersonnel(request, authorization.email);
  if (confirmation) return confirmation;
  const reponseLimite = await verifierLimiteMutation(request, authorization.email);
  if (reponseLimite) return reponseLimite;

  const admin = getAdminClient();
  const { data: modePrecedent, error: erreurModePrecedent } = await admin
    .from("admin_provider_settings")
    .select("mode")
    .eq("id", "global")
    .maybeSingle();
  if (erreurModePrecedent || !modePrecedent) {
    console.error("[mgs-provider-connections] Mode global avant modification illisible.", erreurModePrecedent?.code);
    return NextResponse.json({ error: "Le mode global des comptes ne peut pas être vérifié." }, { status: 503 });
  }
  let emailCentral: string | null = null;
  if (parsed.data.mode === "centralized") {
    const { data: comptes, error } = await admin
      .from("admin_provider_connections")
      .select("provider")
      .eq("admin_email", authorization.email);
    if (error) {
      console.error("[mgs-provider-connections] Vérification du compte central impossible.", error.code);
      return NextResponse.json({ error: "Les comptes centraux ne peuvent pas être vérifiés." }, { status: 503 });
    }
    const fournisseurs = new Set((comptes ?? []).map((compte) => compte.provider));
    if (!fournisseurs.has("github") || !fournisseurs.has("vercel")) {
      return NextResponse.json({
        error: "Connectez d’abord vos comptes GitHub et Vercel personnels pour activer le mode compte unique.",
      }, { status: 409 });
    }
    emailCentral = authorization.email;
  }

  const { error } = await admin
    .from("admin_provider_settings")
    .upsert({
      id: "global",
      mode: parsed.data.mode,
      central_admin_email: emailCentral,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
  if (error) {
    console.error("[mgs-provider-connections] Enregistrement du mode global impossible.", error.code);
    return NextResponse.json({ error: "Le mode global des comptes n’a pas pu être enregistré." }, { status: 503 });
  }
  await journaliserAction(admin, authorization.email, {
    action: "mode_comptes_fournisseurs_modifie",
    cible: "admin_provider_settings",
    cible_id: "global",
    avant: { mode: modePrecedent.mode },
    apres: { mode: parsed.data.mode },
  });
  return NextResponse.json(
    { ok: true, mode: parsed.data.mode },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;

  const parsed = schemaJeton.safeParse(await lireCorpsLimite(request));
  if (!parsed.success) {
    return NextResponse.json({ error: "Les informations du compte fournisseur sont invalides." }, { status: 400 });
  }
  if (!peutGerer(authorization.role, parsed.data.provider)) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de configurer ce fournisseur." }, { status: 403 });
  }
  const confirmation = await exigerCodePersonnel(request, authorization.email);
  if (confirmation) return confirmation;

  const reponseLimite = await verifierLimiteMutation(request, authorization.email);
  if (reponseLimite) return reponseLimite;

  if (!process.env.MGS_PROVIDER_ENCRYPTION_KEY?.trim()) {
    return NextResponse.json({ error: "Le chiffrement des connexions fournisseurs n’est pas configuré côté serveur." }, { status: 503 });
  }

  let compte: string | null;
  try {
    compte = await verifierJeton(parsed.data.provider, parsed.data.token);
  } catch (error) {
    console.error("[mgs-provider-connections] Vérification du compte impossible.", error);
    return NextResponse.json({ error: "Le fournisseur est momentanément indisponible." }, { status: 503 });
  }
  if (!compte) {
    return NextResponse.json({ error: "Le jeton est invalide ou n’a pas accès au compte fournisseur." }, { status: 422 });
  }

  const admin = getAdminClient();
  const { data: existante, error: erreurExistante } = await admin
    .from("admin_provider_connections")
    .select("id,account_name")
    .eq("admin_email", authorization.email)
    .eq("provider", parsed.data.provider)
    .maybeSingle();
  if (erreurExistante) {
    console.error("[mgs-provider-connections] Lecture de la connexion existante impossible.", erreurExistante.code);
    return NextResponse.json({ error: "La connexion existante ne peut pas être vérifiée." }, { status: 503 });
  }
  if (existante && existante.account_name.toLowerCase() !== compte.toLowerCase()) {
    const { data: modeActif, error: erreurMode } = await admin
      .from("admin_provider_settings")
      .select("mode,central_admin_email")
      .eq("id", "global")
      .maybeSingle();
    if (erreurMode) {
      console.error("[mgs-provider-connections] Mode global avant remplacement illisible.", erreurMode.code);
      return NextResponse.json({ error: "Le mode global des comptes ne peut pas être vérifié." }, { status: 503 });
    }
    if (
      modeActif?.mode === "centralized" &&
      modeActif.central_admin_email === authorization.email
    ) {
      return NextResponse.json({
        error: "Le compte est utilisé par le mode central. Revenez au mode individuel avant de le remplacer.",
      }, { status: 409 });
    }
    const colonne = parsed.data.provider === "github" ? "github_connection_id" : "vercel_connection_id";
    const { count, error } = await admin
      .from("sites")
      .select("id", { count: "exact", head: true })
      .eq(colonne, existante.id);
    if (error) {
      console.error("[mgs-provider-connections] Dépendances de la connexion illisibles.", error.code);
      return NextResponse.json({ error: "Les projets liés à cette connexion ne peuvent pas être vérifiés." }, { status: 503 });
    }
    if ((count ?? 0) > 0) {
      return NextResponse.json({
        error: "Cette connexion possède déjà des projets. Reconnectez le même compte ou transférez d’abord ces projets.",
      }, { status: 409 });
    }
  }

  let encryptedToken: string;
  try {
    encryptedToken = chiffrerJetonFournisseur(
      parsed.data.token,
      parsed.data.provider,
      authorization.email,
    );
  } catch (error) {
    console.error("[mgs-provider-connections] Chiffrement du jeton impossible.", error);
    return NextResponse.json({ error: "Le chiffrement du jeton fournisseur a échoué." }, { status: 503 });
  }
  const { data: enregistree, error } = await admin
    .from("admin_provider_connections")
    .upsert({
      admin_email: authorization.email,
      provider: parsed.data.provider,
      account_name: compte,
      encrypted_token: encryptedToken,
      team_id: parsed.data.provider === "vercel" ? parsed.data.team_id || null : null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "admin_email,provider" })
    .select("id")
    .maybeSingle();
  if (error || !enregistree?.id) {
    console.error("[mgs-provider-connections] Enregistrement de la connexion impossible.", error?.code);
    return NextResponse.json({ error: "La connexion fournisseur n’a pas pu être enregistrée." }, { status: 503 });
  }

  await journaliserAction(admin, authorization.email, {
    action: existante ? "connexion_fournisseur_actualisee" : "connexion_fournisseur_creee",
    cible: "admin_provider_connections",
    cible_id: enregistree.id,
    avant: existante ? { account_name: existante.account_name } : null,
    apres: { provider: parsed.data.provider, account_name: compte },
  });

  if (parsed.data.provider === "github") {
    const { data: sites, error: erreurSites } = await admin
      .from("sites")
      .select("id,github_repository")
      .is("github_connection_id", null)
      .not("github_repository", "is", null)
      .range(0, 999);
    if (erreurSites) {
      console.error("[mgs-provider-connections] Projets GitHub existants illisibles.", erreurSites.code);
      return NextResponse.json({ error: "Le compte est connecté, mais les dépôts existants n’ont pas pu être associés." }, { status: 503 });
    }
    const ids = (sites ?? []).flatMap((site) =>
      typeof site.github_repository === "string" &&
        site.github_repository.split("/")[0]?.toLowerCase() === compte.toLowerCase()
        ? [site.id]
        : [],
    );
    if (ids.length > 0) {
      const { error: erreurAssociation } = await admin
        .from("sites")
        .update({ github_connection_id: enregistree.id })
        .in("id", ids)
        .is("github_connection_id", null);
      if (erreurAssociation) {
        console.error("[mgs-provider-connections] Association des dépôts existants impossible.", erreurAssociation.code);
        return NextResponse.json({ error: "Le compte est connecté, mais certains dépôts existants ne sont pas encore reliés." }, { status: 503 });
      }
    }
  }

  return NextResponse.json(
    { ok: true, provider: parsed.data.provider, account_name: compte },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;

  const parsed = schemaSuppression.safeParse(await lireCorpsLimite(request));
  if (!parsed.success) {
    return NextResponse.json({ error: "Fournisseur invalide." }, { status: 400 });
  }
  if (!peutGerer(authorization.role, parsed.data.provider)) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de gérer ce fournisseur." }, { status: 403 });
  }
  const confirmation = await exigerCodePersonnel(request, authorization.email);
  if (confirmation) return confirmation;

  const reponseLimite = await verifierLimiteMutation(request, authorization.email);
  if (reponseLimite) return reponseLimite;

  const admin = getAdminClient();
  const { data: connexion, error: erreurLecture } = await admin
    .from("admin_provider_connections")
    .select("id,account_name")
    .eq("admin_email", authorization.email)
    .eq("provider", parsed.data.provider)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-provider-connections] Lecture avant déconnexion impossible.", erreurLecture.code);
    return NextResponse.json({ error: "La connexion ne peut pas être vérifiée." }, { status: 503 });
  }
  if (!connexion) return NextResponse.json({ ok: true });

  const { data: modeActif, error: erreurMode } = await admin
    .from("admin_provider_settings")
    .select("mode,central_admin_email")
    .eq("id", "global")
    .maybeSingle();
  if (erreurMode) {
    console.error("[mgs-provider-connections] Mode global avant déconnexion illisible.", erreurMode.code);
    return NextResponse.json({ error: "Le mode global des comptes ne peut pas être vérifié." }, { status: 503 });
  }
  if (
    modeActif?.mode === "centralized" &&
    modeActif.central_admin_email === authorization.email
  ) {
    return NextResponse.json({
      error: "Ce compte est utilisé par le mode central. Revenez au mode individuel avant de le déconnecter.",
    }, { status: 409 });
  }

  const colonne = parsed.data.provider === "github" ? "github_connection_id" : "vercel_connection_id";
  const { count, error: erreurUsage } = await admin
    .from("sites")
    .select("id", { count: "exact", head: true })
    .eq(colonne, connexion.id);
  if (erreurUsage) {
    console.error("[mgs-provider-connections] Vérification des projets liés impossible.", erreurUsage.code);
    return NextResponse.json({ error: "Les projets liés à cette connexion ne peuvent pas être vérifiés." }, { status: 503 });
  }
  if ((count ?? 0) > 0) {
    return NextResponse.json({
      error: "Cette connexion est utilisée par des projets du Centre. Transférez-les avant de la déconnecter.",
    }, { status: 409 });
  }

  const { error } = await admin
    .from("admin_provider_connections")
    .delete()
    .eq("id", connexion.id)
    .eq("admin_email", authorization.email);
  if (error) {
    console.error("[mgs-provider-connections] Déconnexion impossible.", error.code);
    return NextResponse.json({ error: "La connexion fournisseur n’a pas pu être supprimée." }, { status: 503 });
  }
  await journaliserAction(admin, authorization.email, {
    action: "connexion_fournisseur_supprimee",
    cible: "admin_provider_connections",
    cible_id: connexion.id,
    avant: { provider: parsed.data.provider, account_name: connexion.account_name },
    apres: null,
  });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
}
