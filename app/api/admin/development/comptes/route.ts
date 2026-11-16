import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { lireJsonRequeteLimite, verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import {
  COLONNES_COMPTE_PUBLIC,
  FOURNISSEURS_COMPTE,
  MESSAGE_COMPTES_DESACTIVES,
  estCompteUnique,
  lireModeComptes,
  apercuJeton,
  chiffrementComptesDisponible,
  chiffrerJeton,
  lireComptesVisibles,
  verifierJetonFournisseur,
} from "@/lib/comptes-fournisseurs";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Connexion individuelle des comptes GitHub et Vercel de chaque administrateur.
 *
 * Le jeton personnel est saisi une fois, verifie chez le fournisseur, chiffre
 * par `lib/comptes-fournisseurs.ts` puis oublie : aucune reponse de cette route
 * ne le renvoie, seul un apercu de quatre caracteres reste affichable.
 *
 *   GET     ses comptes et ceux que les autres partagent (development.view)
 *   POST    connecter ou remplacer un compte (development.edit + code personnel)
 *   PATCH   partager ou retirer le partage (proprietaire, code personnel)
 *   DELETE  deconnecter un compte (proprietaire, code personnel)
 *
 * En mode compte unique (`mode/route.ts`), les comptes des autres sont
 * masques et seul un role `platform_admins.manage` peut en connecter.
 *
 * Un administrateur ne touche jamais au compte d'un autre : toutes les
 * ecritures filtrent sur l'adresse de la session.
 */

const ENTETES = { "Cache-Control": "no-store, private" };
const TAILLE_CORPS_MAX = 8 * 1024;

const connexionSchema = z.object({
  provider: z.enum(FOURNISSEURS_COMPTE),
  token: z.string().trim().min(20).max(400).regex(/^[A-Za-z0-9_\-.]+$/),
  team_id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/).optional().or(z.literal("")),
  shared: z.boolean().optional().default(false),
}).strict();

const partageSchema = z.object({
  provider: z.enum(FOURNISSEURS_COMPTE),
  shared: z.boolean(),
}).strict();

function reponseIndisponible(error: { code?: string } | null) {
  if (error?.code === "42P01") {
    return NextResponse.json(
      { error: "La migration 202611070001 des comptes personnels n’est pas encore appliquée." },
      { status: 503, headers: ENTETES },
    );
  }
  return NextResponse.json({ error: "Les comptes personnels sont momentanément indisponibles." }, { status: 503, headers: ENTETES });
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  const limite = await verifierLimiteFournisseur(
    "provider_inventory",
    request,
    authorization.email,
  );
  if (limite) return limite;

  try {
    const mode = await lireModeComptes();
    const comptes = await lireComptesVisibles(authorization.email, mode);
    const admin = getAdminClient();
    const miens = comptes.filter((compte) => compte.admin_email === authorization.email);
    const sitesLies = await Promise.all(miens.map(async (compte) => {
      const colonne = compte.provider === "github" ? "compte_github_id" : "compte_vercel_id";
      const { count } = await admin.from("sites").select("id", { count: "exact", head: true }).eq(colonne, compte.id);
      return [compte.id, count ?? 0] as const;
    }));
    const parCompte = new Map(sitesLies);
    return NextResponse.json({
      email: authorization.email,
      chiffrement_disponible: chiffrementComptesDisponible(),
      peut_connecter: roleAutorisePermission(authorization.role, "development.edit"),
      peut_modifier_depots: roleAutorisePermission(authorization.role, "development.edit") &&
        roleAutorisePermission(authorization.role, "github.manage"),
      peut_deployer: roleAutorisePermission(authorization.role, "vercel.deploy"),
      peut_gerer_mode: roleAutorisePermission(authorization.role, "platform_admins.manage"),
      mode,
      comptes: comptes.map((compte) => ({
        ...compte,
        mine: compte.admin_email === authorization.email,
        sites_lies: parCompte.get(compte.id) ?? null,
      })),
    }, { headers: ENTETES });
  } catch (error) {
    console.error("[mgs-comptes-fournisseurs] Lecture impossible.", error);
    const { error: sonde } = await getAdminClient().from("admin_provider_accounts").select("id").limit(1);
    return reponseIndisponible(sonde);
  }
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (!chiffrementComptesDisponible()) {
    return NextResponse.json(
      { error: "MGS_COMPTES_FOURNISSEURS_CLE n’est pas configurée côté serveur : aucun jeton ne peut être enregistré." },
      { status: 503, headers: ENTETES },
    );
  }
  const corps = await lireJsonRequeteLimite(request, TAILLE_CORPS_MAX);
  if (corps.tropVolumineux) {
    return NextResponse.json({ error: "La requête dépasse la taille maximale autorisée." }, { status: 413, headers: ENTETES });
  }
  const parsed = connexionSchema.safeParse(corps.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Jeton ou équipe invalide." }, { status: 400, headers: ENTETES });
  }
  // Mode unique : seul le proprietaire connecte encore un compte, pour le
  // designer comme compte de la plateforme.
  try {
    const mode = await lireModeComptes();
    if (mode.mode === "unique" && !roleAutorisePermission(authorization.role, "platform_admins.manage")) {
      return NextResponse.json({ error: MESSAGE_COMPTES_DESACTIVES }, { status: 403, headers: ENTETES });
    }
  } catch {
    return reponseIndisponible(null);
  }
  const codeRequis = await exigerCodePersonnel(request, authorization.email);
  if (codeRequis) return codeRequis;
  const limite = await verifierLimiteFournisseur(
    "provider_account_mutation",
    request,
    authorization.email,
  );
  if (limite) return limite;

  const { provider, token, shared } = parsed.data;
  const teamId = provider === "vercel" && parsed.data.team_id ? parsed.data.team_id : null;
  const identite = await verifierJetonFournisseur(provider, token, teamId);
  if ("erreur" in identite) {
    // Le refus est journalise : qui, quand, quel fournisseur, quel resultat.
    // Jamais la valeur du jeton, jamais son apercu complet. Un journal
    // indisponible ne doit jamais masquer le refus au client.
    try {
      await journaliserAction(getAdminClient(), authorization.email, {
        action: "compte_fournisseur_refuse",
        cible: "admin_provider_accounts",
        cible_id: null,
        avant: null,
        apres: {
          provider,
          resultat: identite.status === 429 ? "limite_debit_fournisseur" : "refus_fournisseur",
        },
      });
    } catch (erreurJournal) {
      console.error("[mgs-comptes-fournisseurs] Journalisation du refus impossible.", {
        nom: erreurJournal instanceof Error ? erreurJournal.name : "erreur inconnue",
      });
    }
    const entetesRefus = identite.status === 429 && identite.retryAfter !== null
      ? { ...ENTETES, "Retry-After": String(identite.retryAfter) }
      : ENTETES;
    return NextResponse.json({ error: identite.erreur }, { status: identite.status, headers: entetesRefus });
  }

  const admin = getAdminClient();
  const maintenant = new Date().toISOString();
  const { data, error } = await admin
    .from("admin_provider_accounts")
    .upsert({
      admin_email: authorization.email,
      provider,
      account_login: identite.login,
      account_name: identite.name,
      team_id: identite.team_id,
      team_slug: identite.team_slug,
      token_chiffre: chiffrerJeton(token),
      token_apercu: apercuJeton(token),
      shared,
      verified_at: maintenant,
      updated_at: maintenant,
    }, { onConflict: "admin_email,provider" })
    .select(COLONNES_COMPTE_PUBLIC)
    .single();
  if (error || !data) {
    console.error("[mgs-comptes-fournisseurs] Enregistrement impossible.", error?.code);
    return reponseIndisponible(error);
  }
  await journaliserAction(admin, authorization.email, {
    action: "compte_fournisseur_connecte",
    cible: "admin_provider_accounts",
    cible_id: data.id,
    avant: null,
    apres: { provider, account_login: identite.login, team_id: identite.team_id, shared, resultat: "verifie" },
  });
  const reponse = identite.avertissement
    ? { compte: { ...data, mine: true }, avertissement: identite.avertissement }
    : { compte: { ...data, mine: true } };
  return NextResponse.json(reponse, { status: 201, headers: ENTETES });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  const corps = await lireJsonRequeteLimite(request, TAILLE_CORPS_MAX);
  if (corps.tropVolumineux) {
    return NextResponse.json({ error: "La requête dépasse la taille maximale autorisée." }, { status: 413, headers: ENTETES });
  }
  const parsed = partageSchema.safeParse(corps.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Réglage de partage invalide." }, { status: 400, headers: ENTETES });
  }
  const codeRequis = await exigerCodePersonnel(request, authorization.email);
  if (codeRequis) return codeRequis;
  const limite = await verifierLimiteFournisseur(
    "provider_account_mutation",
    request,
    authorization.email,
  );
  if (limite) return limite;

  const admin = getAdminClient();
  const { data, error } = await admin
    .from("admin_provider_accounts")
    .update({ shared: parsed.data.shared, updated_at: new Date().toISOString() })
    .eq("admin_email", authorization.email)
    .eq("provider", parsed.data.provider)
    .select(COLONNES_COMPTE_PUBLIC)
    .maybeSingle();
  if (error) return reponseIndisponible(error);
  if (!data) return NextResponse.json({ error: "Ce compte n’est pas connecté." }, { status: 404, headers: ENTETES });
  await journaliserAction(admin, authorization.email, {
    action: parsed.data.shared ? "compte_fournisseur_partage" : "compte_fournisseur_prive",
    cible: "admin_provider_accounts",
    cible_id: data.id,
    avant: { shared: !parsed.data.shared },
    apres: { shared: parsed.data.shared },
  });
  return NextResponse.json({ compte: { ...data, mine: true } }, { headers: ENTETES });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  const provider = z.enum(FOURNISSEURS_COMPTE).safeParse(new URL(request.url).searchParams.get("provider"));
  if (!provider.success) {
    return NextResponse.json({ error: "Fournisseur inconnu." }, { status: 400, headers: ENTETES });
  }
  const codeRequis = await exigerCodePersonnel(request, authorization.email);
  if (codeRequis) return codeRequis;
  const limite = await verifierLimiteFournisseur(
    "provider_account_mutation",
    request,
    authorization.email,
  );
  if (limite) return limite;

  const admin = getAdminClient();
  const { data: cible, error: erreurCible } = await admin
    .from("admin_provider_accounts")
    .select("id")
    .eq("admin_email", authorization.email)
    .eq("provider", provider.data)
    .maybeSingle();
  if (erreurCible) return reponseIndisponible(erreurCible);
  if (!cible) return NextResponse.json({ error: "Ce compte n’est pas connecté." }, { status: 404, headers: ENTETES });

  // Le compte designe par le mode unique publie et deploie pour toute la
  // plateforme. Le deconnecter rabattrait silencieusement les nouveaux projets
  // sur les jetons serveur alors que l'ecran affiche encore un compte unique :
  // il faut d'abord en designer un autre, ou repasser en comptes individuels.
  try {
    const mode = await lireModeComptes();
    if (estCompteUnique(mode, cible.id)) {
      return NextResponse.json(
        { error: "Ce compte est le compte unique de la plateforme : désignez-en un autre ou repassez en comptes individuels avant de le déconnecter." },
        { status: 409, headers: ENTETES },
      );
    }
  } catch {
    return reponseIndisponible(null);
  }

  const { data, error } = await admin
    .from("admin_provider_accounts")
    .delete()
    .eq("id", cible.id)
    .select("id,account_login")
    .maybeSingle();
  if (error) return reponseIndisponible(error);
  if (!data) return NextResponse.json({ error: "Ce compte n’est pas connecté." }, { status: 404, headers: ENTETES });
  await journaliserAction(admin, authorization.email, {
    action: "compte_fournisseur_deconnecte",
    cible: "admin_provider_accounts",
    cible_id: data.id,
    avant: { provider: provider.data, account_login: data.account_login },
    apres: null,
  });
  return NextResponse.json({ ok: true }, { headers: ENTETES });
}
