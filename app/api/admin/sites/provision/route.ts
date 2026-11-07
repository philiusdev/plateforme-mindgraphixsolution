import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { TYPES_SITE } from "@/lib/agency-shared-contract";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { getAdminClient } from "@/lib/supabase-admin";
import { journaliserAction } from "@/lib/admin-journal";
import { nomProjetSite } from "@/lib/site-naming";
import { adresseCompatibleAvecProjet } from "@/lib/site-provision-policy";
import { lireConnexionFournisseurAdmin } from "@/lib/admin-provider-connections";
import {
  configuration,
  configurationPourComptes,
  configurationGithubPrete,
  configurationPrete,
  creerProjet,
  envoyerLienConnexionClient,
  verifierConfigurationGithubProvisionnement,
  verifierConfigurationProvisionnement,
  verifierDisponibiliteNom,
  verifierDisponibiliteNomGithub,
  type ConfigurationGithubPrete,
  type ProjetCree,
} from "../deploy/route";

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  site_name: z.string().trim().min(2).max(120),
  site_type: z.enum(TYPES_SITE),
  admin_email: z.string().trim().toLowerCase().email().max(254),
  url: z.union([z.string().trim().max(2048), z.literal("")]).optional()
    .refine((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password;
      } catch {
        return false;
      }
    }, "L’adresse existante doit être une URL HTTPS valide."),
  plan_id: z.string().uuid().optional().or(z.literal("")),
  create_github: z.boolean().optional(),
  deploy_vercel: z.boolean().optional(),
  auto_deploy: z.boolean().optional(),
  programming_language: z.enum(["flutter", "react_native_expo", "kotlin", "swift", "other"]).optional(),
  programming_language_other: z.string().trim().min(2).max(60).optional(),
});

type ProvisionResult = { tenant_id?: string; site_id?: string };
type SubscriptionResult = { resultat?: string; abonnement_id?: string; statut?: string; facture_id?: string | null };

async function supprimerEspaceIncomplet(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
): Promise<boolean> {
  // `sites.tenant_id` est une clé étrangère sans `on delete cascade` : supprimer
  // l'espace avant ses sites échoue toujours en SQLSTATE 23503 et laisse les
  // lignes orphelines. On retire donc les sites d'abord ; leurs dépendances
  // (identifiants, tickets, journaux…) suivent en cascade ou sont détachées.
  const { error: erreurSites } = await admin
    .from("sites")
    .delete()
    .eq("tenant_id", tenantId);
  if (erreurSites) {
    console.error("[mgs-admin-provision] Nettoyage des sites incomplet.", {
      tenant_id: tenantId,
      code: erreurSites.code,
    });
    return false;
  }

  const { error } = await admin.from("tenants").delete().eq("id", tenantId);
  if (error) {
    console.error("[mgs-admin-provision] Nettoyage incomplet du site.", {
      tenant_id: tenantId,
      code: error.code,
    });
    return false;
  }
  return true;
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { data, error } = await getAdminClient()
    .from("billing_plans")
    .select("id,name,setup_price_cents,price_cents,currency,billing_interval,compatible_site_types")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) {
    console.error("[mgs-admin-provision] Catalogue illisible.", error.message);
    return NextResponse.json({ error: "Le catalogue des forfaits est momentanément indisponible." }, { status: 503 });
  }

  return NextResponse.json(
    {
      types: [
        { id: "boutique", label: "Boutique e-commerce" },
        { id: "vitrine", label: "Site vitrine" },
        { id: "application", label: "Application / mobile" },
        { id: "custom", label: "Plateforme / site personnalisé" },
      ],
      plans: data ?? [],
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.provision");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "secrets.manage")) {
    return NextResponse.json({ error: "Droits insuffisants pour gérer les secrets.", code: "ACCES_REFUSE" }, { status: 403 });
  }
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Informations de site invalides." }, { status: 400 });
  }

  const input = parsed.data;
  const depotGithubDemande = input.create_github ?? input.auto_deploy !== false;
  const deploiementVercelDemande = input.site_type !== "application" &&
    (input.deploy_vercel ?? input.auto_deploy !== false);
  const automatisationDemandee = depotGithubDemande || deploiementVercelDemande;
  const configGlobale = configuration();
  let connexionGithub: Awaited<ReturnType<typeof lireConnexionFournisseurAdmin>> = null;
  let connexionVercel: Awaited<ReturnType<typeof lireConnexionFournisseurAdmin>> = null;
  let configBrute = configGlobale;
  if (automatisationDemandee) {
    try {
      [connexionGithub, connexionVercel] = await Promise.all([
        depotGithubDemande ? lireConnexionFournisseurAdmin(authorization.email, "github") : null,
        deploiementVercelDemande ? lireConnexionFournisseurAdmin(authorization.email, "vercel") : null,
      ]);
      configBrute = configurationPourComptes(configGlobale, connexionGithub, connexionVercel);
    } catch (error) {
      console.error("[mgs-admin-provision] Lecture des comptes fournisseurs impossible.", error);
      return NextResponse.json({ error: "Les connexions GitHub et Vercel ne peuvent pas être lues." }, { status: 503 });
    }
  }

  if (deploiementVercelDemande && !depotGithubDemande) {
    return NextResponse.json({ error: "La création du dépôt GitHub est nécessaire pour le relier à Vercel." }, { status: 400 });
  }
  if (input.site_type === "application" && !input.programming_language) {
    return NextResponse.json({ error: "Choisissez le langage de l’application mobile." }, { status: 400 });
  }
  if (input.programming_language === "other" && !input.programming_language_other) {
    return NextResponse.json({ error: "Précisez le langage de l’application." }, { status: 400 });
  }
  if (!deploiementVercelDemande && !input.url) {
    return NextResponse.json(
      { error: "Indiquez l’adresse HTTPS du site pour envoyer l’invitation, ou activez le déploiement Vercel pour la générer automatiquement." },
      { status: 400 },
    );
  }
  const nomProjet = nomProjetSite(input.site_name);
  if (automatisationDemandee && !nomProjet) {
    return NextResponse.json(
      { error: "Le nom public du site doit contenir au moins une lettre ou un chiffre pour créer le dépôt GitHub et le projet Vercel." },
      { status: 400 },
    );
  }
  if (deploiementVercelDemande && !adresseCompatibleAvecProjet(input.url || null, input.site_name)) {
    return NextResponse.json(
      { error: "L’adresse existante doit correspondre au domaine Vercel prévu avant de créer le projet." },
      { status: 400 },
    );
  }

  if (automatisationDemandee) {
    const config = deploiementVercelDemande
      ? configurationPrete(configBrute)
      : configurationGithubPrete(configBrute);
    if (!config) {
      const manquants = [
        !configBrute.githubToken && "MGS_GITHUB_TOKEN",
        !configBrute.githubOwner && "MGS_GITHUB_OWNER",
        !(configBrute.templateOwner && configBrute.templateName) && "MGS_GITHUB_TEMPLATE_REPO",
        deploiementVercelDemande && !configBrute.vercelToken && "MGS_VERCEL_TOKEN",
        deploiementVercelDemande && !(configBrute.supabaseUrl && configBrute.supabaseAnonKey && configBrute.serviceRoleKey) && "configuration Supabase partagée",
      ].filter((valeur): valeur is string => Boolean(valeur));
      return NextResponse.json(
        { error: `Création automatique indisponible : ${manquants.join(", ")}.` },
        { status: 503 },
      );
    }
    try {
      if (deploiementVercelDemande) {
        await verifierConfigurationProvisionnement(config as NonNullable<ReturnType<typeof configurationPrete>>);
      } else {
        await verifierConfigurationGithubProvisionnement(config as ConfigurationGithubPrete);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Les accès GitHub et Vercel ne peuvent pas être vérifiés.";
      return NextResponse.json({ error: message }, { status: 503 });
    }

    // Controle avant toute ecriture : un nom deja pris creait auparavant un site
    // sans depot, signale seulement apres l'echec de la generation GitHub.
    try {
      const disponibilite = deploiementVercelDemande
        ? await verifierDisponibiliteNom(config as NonNullable<ReturnType<typeof configurationPrete>>, input.site_name)
        : await verifierDisponibiliteNomGithub(config as ConfigurationGithubPrete, input.site_name);
      if (!disponibilite.disponible) {
        return NextResponse.json(
          {
            error: disponibilite.message,
            code: "NOM_DEJA_UTILISE",
            suggestions: disponibilite.suggestions,
          },
          { status: 409 },
        );
      }
    } catch (cause) {
      const message = cause instanceof Error
        ? cause.message
        : "La disponibilité du nom du site n’a pas pu être vérifiée.";
      return NextResponse.json({ error: message }, { status: 503 });
    }
  }

  const admin = getAdminClient();
  const keyId = `mgs_${randomBytes(18).toString("base64url")}`;
  const secret = randomBytes(32).toString("base64url");
  const secretHash = createHash("sha256").update(secret).digest("hex");

  const { data, error } = await admin.rpc("provisionner_site_client", {
    p_tenant_name: input.name,
    p_tenant_slug: input.slug,
    p_site_name: input.site_name,
    p_site_url: input.url || null,
    p_site_type: input.site_type,
    p_key_id: keyId,
    p_secret_hash: secretHash,
  });
  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "Cet identifiant client existe déjà. Choisissez un autre identifiant." }, { status: 409 });
    }
    console.error("[mgs-admin-provision] Création du site refusée.", error.message);
    return NextResponse.json({ error: "Le site n’a pas pu être provisionné." }, { status: 503 });
  }

  const provision = (Array.isArray(data) ? data[0] : data) as ProvisionResult | null;
  if (!provision?.tenant_id || !provision.site_id) {
    console.error("[mgs-admin-provision] La base n’a pas confirmé la création.");
    return NextResponse.json({ error: "La création du site n’a pas été confirmée." }, { status: 503 });
  }

  if (connexionGithub?.connectionId || connexionVercel?.connectionId) {
    const { error: erreurConnexions } = await admin
      .from("sites")
      .update({
        ...(connexionGithub?.connectionId ? { github_connection_id: connexionGithub.connectionId } : {}),
        ...(connexionVercel?.connectionId ? { vercel_connection_id: connexionVercel.connectionId } : {}),
      })
      .eq("id", provision.site_id);
    if (erreurConnexions) {
      console.error("[mgs-admin-provision] Rattachement des fournisseurs impossible.", erreurConnexions.code);
      const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
      return NextResponse.json(
        { error: nettoyageReussi
          ? "Les comptes fournisseurs n’ont pas pu être liés. Aucun site n’a été conservé."
          : "Le rattachement des comptes fournisseurs a échoué et le site nécessite une vérification." },
        { status: 503 },
      );
    }
  }

  let subscription: { id: string; status: string; invoice_id: string | null } | null = null;
  if (input.plan_id) {
    const { data: started, error: startError } = await admin.rpc("demarrer_abonnement", {
      p_tenant_id: provision.tenant_id,
      p_plan_id: input.plan_id,
      p_jours_echeance: 15,
      p_site_id: provision.site_id,
    });
    const result = (Array.isArray(started) ? started[0] : started) as SubscriptionResult | null;
    if (startError || !result?.abonnement_id || !result.statut || !["cree", "existant"].includes(result.resultat ?? "")) {
      const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
      const code = (result as { resultat?: string } | null)?.resultat;
      return NextResponse.json(
        { error: !nettoyageReussi
          ? "Le provisionnement n’a pas abouti et nécessite une vérification administrateur avant tout nouvel essai."
          : code === "type_site_incompatible"
            ? "Ce forfait n’est pas compatible avec le type du site. Aucun site n’a été créé."
            : "Le provisionnement n’a pas abouti. Réessayez." },
        { status: code === "type_site_incompatible" ? 409 : 503 },
      );
    }
    subscription = { id: result.abonnement_id, status: result.statut, invoice_id: result.facture_id ?? null };
  }

  const { data: utilisateurExistant, error: erreurRecherche } = await admin.rpc("user_id_par_email", {
    p_email: input.admin_email,
  });
  if (erreurRecherche) {
    console.error("[mgs-admin-provision] Recherche du compte responsable impossible.", erreurRecherche.message);
    const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
    return NextResponse.json(
      { error: nettoyageReussi
        ? "Le compte responsable n’a pas pu être vérifié. Aucun client n’a été créé."
        : "La vérification du responsable a échoué et le site nécessite une vérification administrateur." },
      { status: 503 },
    );
  }

  let userId: string | null = typeof utilisateurExistant === "string" ? utilisateurExistant : null;
  let existingAccount = userId !== null;
  let invitationSent = false;
  const metadonneesCompte = { tenant: input.slug.replaceAll("-", "_") };
  const invitationDifferee = !userId && !input.url && deploiementVercelDemande;
  if (!userId && !invitationDifferee) {
    const invitation = input.url
      ? await admin.auth.admin.inviteUserByEmail(input.admin_email, {
          redirectTo: `https://plateforme-mindgraphixsolution.vercel.app/auth/site-callback?site_id=${encodeURIComponent(provision.site_id)}`,
          data: metadonneesCompte,
        })
      : null;
    if (!invitation || invitation.error) {
      if (invitation?.error) {
        console.error("[mgs-admin-provision] Invitation du responsable impossible.", invitation.error.message);
      }
      const { data: utilisateurConcurrent, error: erreurNouvelleRecherche } = await admin.rpc("user_id_par_email", {
        p_email: input.admin_email,
      });
      if (erreurNouvelleRecherche) {
        console.error("[mgs-admin-provision] Nouvelle recherche du compte responsable impossible.", erreurNouvelleRecherche.message);
        const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
        return NextResponse.json(
          { error: nettoyageReussi
            ? "Le compte responsable n’a pas pu être vérifié. Aucun client n’a été conservé."
            : "Le compte responsable n’a pas pu être vérifié et le site nécessite une vérification administrateur." },
          { status: 503 },
        );
      }
      if (typeof utilisateurConcurrent === "string") {
        userId = utilisateurConcurrent;
        existingAccount = true;
      } else {
        const { data: cree, error: erreurCreation } = await admin.auth.admin.createUser({
          email: input.admin_email,
          email_confirm: false,
          user_metadata: metadonneesCompte,
        });
        if (erreurCreation || !cree.user) {
          console.error("[mgs-admin-provision] Création du compte responsable impossible.", erreurCreation?.message);
          const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
          return NextResponse.json(
            { error: nettoyageReussi
              ? "Le compte responsable n’a pas pu être créé. Aucun client n’a été conservé."
              : "Le compte responsable n’a pas pu être créé et le site nécessite une vérification administrateur." },
            { status: 503 },
          );
        }
        userId = cree.user.id;
      }
    } else {
      userId = invitation.data.user?.id ?? null;
      invitationSent = userId !== null;
    }
  }

  if (!userId && invitationDifferee) {
    const { data: cree, error: erreurCreation } = await admin.auth.admin.createUser({
      email: input.admin_email,
      email_confirm: false,
      user_metadata: metadonneesCompte,
    });
    if (!erreurCreation && cree.user) {
      userId = cree.user.id;
    } else {
      const { data: utilisateurConcurrent, error: erreurNouvelleRecherche } = await admin.rpc("user_id_par_email", {
        p_email: input.admin_email,
      });
      if (!erreurNouvelleRecherche && typeof utilisateurConcurrent === "string") {
        userId = utilisateurConcurrent;
        existingAccount = true;
      } else {
        console.error("[mgs-admin-provision] Création du compte responsable impossible.", erreurCreation?.message);
        const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
        return NextResponse.json(
          { error: nettoyageReussi
            ? "Le compte responsable n’a pas pu être préparé. Aucun client n’a été conservé."
            : "Le compte responsable n’a pas pu être préparé et le site nécessite une vérification administrateur." },
          { status: 503 },
        );
      }
    }
  }

  if (!userId && !invitationDifferee) {
    console.error("[mgs-admin-provision] L’authentification n’a pas renvoyé l’identifiant du responsable.");
    const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
    return NextResponse.json(
      { error: nettoyageReussi
        ? "Le compte responsable n’a pas pu être relié. Aucun client n’a été conservé."
        : "Le compte responsable n’a pas pu être relié et le site nécessite une vérification administrateur." },
      { status: 503 },
    );
  }

  if (userId) {
    const { error: erreurRattachement } = await admin
      .from("tenant_memberships")
      .upsert(
        { tenant_id: provision.tenant_id, user_id: userId, role: "admin" },
        { onConflict: "tenant_id,user_id" },
      );
    if (erreurRattachement) {
      console.error("[mgs-admin-provision] Rattachement du responsable impossible.", erreurRattachement.message);
      const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
      return NextResponse.json(
        { error: nettoyageReussi
          ? "Le responsable n’a pas pu être relié au client. Aucun site n’a été conservé."
          : "Le responsable n’a pas pu être relié et le site nécessite une vérification administrateur." },
        { status: 503 },
      );
    }
  }

  let accesClientErreur: string | null = null;
  if (existingAccount && userId && input.url && !deploiementVercelDemande) {
    const { data: compte, error: erreurCompte } = await admin.auth.admin.getUserById(userId);
    if (erreurCompte || !compte.user) {
      console.error("[mgs-admin-provision] État du compte responsable illisible.", erreurCompte?.message);
      accesClientErreur = "Le compte client est relié, mais son lien de connexion n’a pas pu être envoyé.";
    } else if (!compte.user.email_confirmed_at) {
      const redirectTo = `https://plateforme-mindgraphixsolution.vercel.app/auth/site-callback?site_id=${encodeURIComponent(provision.site_id)}`;
      const confirmation = await admin.auth.resend({
        type: "signup",
        email: input.admin_email,
        options: { emailRedirectTo: redirectTo },
      });
      invitationSent = !confirmation.error;
      if (confirmation.error) {
        console.error("[mgs-admin-provision] Renvoi de l’invitation impossible.", confirmation.error.message);
        accesClientErreur = "Le compte client est relié, mais l’invitation n’a pas pu être renvoyée.";
      }
    } else {
      const configAuth = configuration();
      invitationSent = Boolean(
        configAuth.supabaseUrl &&
        configAuth.supabaseAnonKey &&
        await envoyerLienConnexionClient(
          { supabaseUrl: configAuth.supabaseUrl, supabaseAnonKey: configAuth.supabaseAnonKey },
          input.admin_email,
          provision.site_id,
        ),
      );
      if (!invitationSent) {
        accesClientErreur = "Le compte client est relié, mais son lien de connexion n’a pas pu être envoyé.";
      }
    }
  }

  await journaliserAction(admin, authorization.email, {
    action: "site_client_provisionne",
    cible: "sites",
    cible_id: provision.site_id,
    avant: null,
    apres: {
      tenant_id: provision.tenant_id,
      site_id: provision.site_id,
      name: input.site_name,
      site_type: input.site_type,
      url: input.url || null,
      subscription_id: subscription?.id ?? null,
      subscription_status: subscription?.status ?? null,
      programming_language: input.site_type === "application"
        ? input.programming_language === "other"
          ? input.programming_language_other
          : input.programming_language
        : null,
    },
    detail: {
      tenant_slug: input.slug,
      plan_id: input.plan_id || null,
      admin_email: input.admin_email,
      user_id: userId,
      invitation_sent: invitationSent,
      existing_account: existingAccount,
    },
  });

  let deploiement: ProjetCree | null = null;
  let deploiementErreur: string | null = null;

  if (automatisationDemandee) {
    if (deploiementVercelDemande && !adresseCompatibleAvecProjet(input.url || null, input.site_name)) {
      deploiementErreur = "L’adresse publique existante a été conservée. Modifiez-la vers l’adresse Vercel prévue avant de créer le projet.";
    } else {
      const config = deploiementVercelDemande
        ? configurationPrete(configBrute)
        : configurationGithubPrete(configBrute);
      if (config) {
        try {
          deploiement = await creerProjet(admin, config, authorization, {
            site_id: provision.site_id,
            site_name: input.site_name,
            site_type: input.site_type,
            site_key: keyId,
            site_secret: secret,
            admin_email: input.admin_email,
            inviterResponsable: invitationDifferee || (existingAccount && deploiementVercelDemande),
            deployerVercel: deploiementVercelDemande,
            programmationLangage: input.site_type === "application"
              ? input.programming_language === "other"
                ? input.programming_language_other
                : input.programming_language
              : undefined,
          });
          if (deploiement.client_user_id) {
            userId = deploiement.client_user_id;
            invitationSent = deploiement.invitation_sent;
            const { error: erreurRattachementApresInvitation } = await admin
              .from("tenant_memberships")
              .upsert(
                { tenant_id: provision.tenant_id, user_id: userId, role: "admin" },
                { onConflict: "tenant_id,user_id" },
              );
            if (erreurRattachementApresInvitation) {
              console.error("[mgs-admin-provision] Rattachement apres invitation impossible.", erreurRattachementApresInvitation.message);
              deploiement.avertissement = [
                deploiement.avertissement,
                "L’invitation a été envoyée, mais son rattachement au compte client doit être vérifié.",
              ].filter((message): message is string => Boolean(message)).join(" ");
            }
          }
          if (deploiement.avertissement) {
            deploiementErreur = deploiement.avertissement;
          }
        } catch (cause) {
          deploiementErreur = cause instanceof Error ? cause.message : "Erreur de déploiement GitHub / Vercel.";
          console.error("[mgs-admin-provision] Auto-deploy warning:", deploiementErreur);
        }
      } else {
        const manquants = [
          !configBrute.githubToken && "MGS_GITHUB_TOKEN",
          !configBrute.githubOwner && "MGS_GITHUB_OWNER",
          !(configBrute.templateOwner && configBrute.templateName) && "MGS_GITHUB_TEMPLATE_REPO",
          deploiementVercelDemande && !configBrute.vercelToken && "MGS_VERCEL_TOKEN",
          deploiementVercelDemande && !(configBrute.supabaseUrl && configBrute.supabaseAnonKey && configBrute.serviceRoleKey) && "configuration Supabase partagée",
        ].filter((valeur): valeur is string => Boolean(valeur));
        deploiementErreur = `Création GitHub${deploiementVercelDemande ? " / Vercel" : ""} non configurée : ${manquants.join(", ")}.`;
      }
    }
  }

  if (accesClientErreur) {
    deploiementErreur = [deploiementErreur, accesClientErreur].filter(Boolean).join(" ");
  }

  const deploiementPublic = deploiement
    ? (({ client_user_id: _clientUserId, ...projet }) => projet)(deploiement)
    : null;
  return NextResponse.json({
    ok: true,
    tenant_id: provision.tenant_id,
    site_id: provision.site_id,
    subscription,
    client_access: {
      email: input.admin_email,
      invitation_sent: invitationSent || deploiement?.invitation_sent === true,
      existing_account: existingAccount,
    },
    credential: { key: keyId, secret },
    deploiement: deploiementPublic,
    deploiement_erreur: deploiementErreur,
  }, { status: 201, headers: { "cache-control": "no-store, private" } });
}
