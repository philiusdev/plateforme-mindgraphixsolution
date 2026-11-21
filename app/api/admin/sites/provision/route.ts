import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { TYPES_SITE } from "@/lib/agency-shared-contract";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { configurationPublication, jetonCompte, type ConfigurationPersonnelle } from "@/lib/comptes-fournisseurs";
import { getAdminClient } from "@/lib/supabase-admin";
import { journaliserAction } from "@/lib/admin-journal";
import { nomProjetSite } from "@/lib/site-naming";
import { adresseCompatibleAvecProjet } from "@/lib/site-provision-policy";
import {
  aliasProjetVercel,
  configuration,
  configurationGithubPrete,
  configurationPrete,
  PLATEFORME_URL,
  creerProjet,
  ecrireVariablesVercel,
  envoyerLienConnexionClient,
  projetVercelOptionnel,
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
  existing_github_repository: z.string().trim().min(3).max(201)
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).optional(),
  github_compte_id: z.string().uuid().optional(),
  // Nom d'un projet Vercel EXISTANT a relier au lieu d'en creer un nouveau
  // (ex. « mon-gadget ») : la plateforme pose/remplace les variables MGS_*
  // dessus ; le projet n'est ni recree, ni renomme. Rattache a un depot
  // GitHub existant uniquement (depot_existant).
  relier_vercel_projet: z.string().trim().min(1).max(100).optional(),
  // Vrai : depot et projet publies sur les comptes GitHub/Vercel personnels de
  // l'administrateur connecte, au lieu des comptes de la plateforme.
  compte_personnel: z.boolean().optional(),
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

/** Proposés prêts à copier pendant un refus de nom : ceux encore libres. */
async function slugsLibres(admin: ReturnType<typeof getAdminClient>, slug: string, limite = 5): Promise<string[]> {
  const suggestions: string[] = [];
  for (let n = 2; n <= 9 && suggestions.length < limite; n++) {
    const candidat = `${slug}-${n}`;
    const { data } = await admin.from("tenants").select("id").eq("slug", candidat);
    if (!data || data.length === 0) suggestions.push(candidat);
  }
  return suggestions;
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
  const depotExistantDemande = Boolean(input.existing_github_repository);
  if (depotExistantDemande !== Boolean(input.github_compte_id)) {
    return NextResponse.json({ error: "Sélectionnez un connecteur GitHub pour ce dépôt." }, { status: 400 });
  }
  if (
    depotExistantDemande &&
    (input.create_github === true || input.deploy_vercel === true || input.auto_deploy === true)
  ) {
    return NextResponse.json(
      { error: "Un dépôt existant ne peut pas être combiné avec la création d’un dépôt ou d’un déploiement." },
      { status: 400 },
    );
  }
  if (depotExistantDemande && !roleAutorisePermission(authorization.role, "github.manage")) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de rattacher un dépôt GitHub." }, { status: 403 });
  }
  const depotGithubDemande = depotExistantDemande ? false : input.create_github ?? input.auto_deploy !== false;
  const deploiementVercelDemande = !depotExistantDemande && input.site_type !== "application" &&
    (input.deploy_vercel ?? input.auto_deploy !== false);
  if (deploiementVercelDemande && !depotGithubDemande) {
    return NextResponse.json({ error: "La création du dépôt GitHub est nécessaire pour le relier à Vercel." }, { status: 400 });
  }
  if (input.site_type === "application" && !depotExistantDemande && !input.programming_language) {
    return NextResponse.json({ error: "Choisissez le langage de l’application mobile." }, { status: 400 });
  }
  if (!depotExistantDemande && input.programming_language === "other" && !input.programming_language_other) {
    return NextResponse.json({ error: "Précisez le langage de l’application." }, { status: 400 });
  }
  const automatisationDemandee = depotGithubDemande || deploiementVercelDemande;
  if (!deploiementVercelDemande && !input.url && !depotExistantDemande) {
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

  const admin = getAdminClient();
  let depotExistant: { github_repository: string; compte_id: string } | null = null;
  if (depotExistantDemande && input.existing_github_repository && input.github_compte_id) {
    const compte = await jetonCompte(input.github_compte_id, authorization.email, "github");
    if ("erreur" in compte) {
      return NextResponse.json({ error: compte.erreur }, { status: compte.status });
    }
    const limite = await verifierLimiteFournisseur("provider_repository_write", request, authorization.email);
    if (limite) return limite;

    const [owner, repo] = input.existing_github_repository.split("/");
    try {
      const response = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${compte.token}`,
            "X-GitHub-Api-Version": "2022-11-28",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (response.status === 404) {
        await response.body?.cancel();
        return NextResponse.json({ error: "Dépôt introuvable ou inaccessible avec ce connecteur." }, { status: 404 });
      }
      if (!response.ok) {
        await response.body?.cancel();
        console.error("[mgs-admin-provision] GitHub refuse le dépôt existant.", response.status);
        return NextResponse.json({ error: "GitHub ne peut pas vérifier ce dépôt pour le moment." }, { status: 502 });
      }
      const tailleAnnoncee = Number(response.headers.get("content-length"));
      if (Number.isFinite(tailleAnnoncee) && tailleAnnoncee > 1_048_576) {
        await response.body?.cancel();
        return NextResponse.json({ error: "La réponse GitHub dépasse la taille autorisée." }, { status: 502 });
      }
      const repository = await response.json() as { full_name?: unknown };
      if (
        typeof repository.full_name !== "string" ||
        repository.full_name.toLowerCase() !== input.existing_github_repository.toLowerCase()
      ) {
        return NextResponse.json({ error: "GitHub a renvoyé un dépôt différent de celui demandé." }, { status: 502 });
      }
      const nomDepotRecherche = repository.full_name.replace(/[\\%_]/g, "\\$&");
      const { data: depotLie, error: erreurDepotLie } = await admin
        .from("sites")
        .select("id")
        .ilike("github_repository", nomDepotRecherche)
        .maybeSingle();
      if (erreurDepotLie) {
        console.error("[mgs-admin-provision] Vérification du rattachement du dépôt impossible.", erreurDepotLie.code);
        return NextResponse.json({ error: "Le rattachement actuel du dépôt ne peut pas être vérifié." }, { status: 503 });
      }
      if (depotLie) {
        return NextResponse.json(
          { code: "REPOS_ASSEZ_SITE", error: "Ce dépôt GitHub est déjà associé à un site.", site_id: depotLie.id },
          { status: 409 },
        );
      }
      depotExistant = { github_repository: repository.full_name, compte_id: input.github_compte_id };
    } catch (cause) {
      console.error("[mgs-admin-provision] Vérification du dépôt GitHub impossible.", cause);
      return NextResponse.json({ error: "GitHub est momentanément indisponible pour ce dépôt." }, { status: 503 });
    }
  }

  // Mode unique : le compte designe par le proprietaire, quel que soit le choix
  // de l'administrateur. Mode individuel : ses comptes s'il les demande.
  let personnelle: ConfigurationPersonnelle | null = null;
  let modeUnique = false;
  if (automatisationDemandee) {
    try {
      const publication = await configurationPublication(authorization.email, input.compte_personnel === true);
      personnelle = publication.personnelle;
      modeUnique = publication.mode.mode === "unique";
    } catch (cause) {
      return NextResponse.json(
        { error: cause instanceof Error ? cause.message : "Vos comptes personnels sont illisibles." },
        { status: 503 },
      );
    }
  }
  if (automatisationDemandee && input.compte_personnel && !modeUnique) {
    if (!personnelle) {
      return NextResponse.json(
        { error: "Connectez d’abord votre compte GitHub personnel dans Développement › Mes comptes." },
        { status: 409 },
      );
    }
    if (deploiementVercelDemande && !personnelle.vercel) {
      return NextResponse.json(
        { error: "Connectez aussi votre compte Vercel personnel pour déployer ce site sur vos comptes." },
        { status: 409 },
      );
    }
  }
  if (modeUnique && personnelle && deploiementVercelDemande && !personnelle.vercel) {
    return NextResponse.json(
      { error: "Le compte unique de la plateforme n’a pas de compte Vercel désigné : le déploiement est impossible." },
      { status: 409 },
    );
  }

  if (automatisationDemandee) {
    const configBrute = configuration(personnelle);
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

  // Liaison a un projet Vercel existant : tout se verifie AVANT la moindre
  // ecriture. Jeton absent, projet introuvable ou projet relie a un autre
  // depot : la demande est refusee ici et aucun client n'est cree a la place.
  // La plateforme ne sait rien du projet avant verification, donc on n'y
  // ecrit rien ; chaque refus est net et documente.
  type CandidatVercel = { vercelToken: string; vercelTeamId?: string; compteVercelId?: string };
  let liaisonVercel: (CandidatVercel & { projetId: string; projetNom: string; alias: string | null }) | null = null;
  if (input.relier_vercel_projet) {
    if (!depotExistant) {
      return NextResponse.json(
        { error: "La liaison à un projet Vercel existant s’accompagne du rattachement d’un dépôt GitHub existant." },
        { status: 400 },
      );
    }
    const candidats: CandidatVercel[] = [];
    if (input.compte_personnel === true) {
      try {
        const publication = await configurationPublication(authorization.email, true);
        const vercelPersonnelle = publication.personnelle?.vercel;
        if (vercelPersonnelle) {
          candidats.push({
            vercelToken: vercelPersonnelle.token,
            vercelTeamId: vercelPersonnelle.compte.team_id ?? undefined,
            compteVercelId: vercelPersonnelle.compte.id,
          });
        }
      } catch (cause) {
        return NextResponse.json(
          { error: cause instanceof Error ? cause.message : "Vos comptes personnels sont illisibles." },
          { status: 503 },
        );
      }
    }
    const jetonPlateforme = process.env.MGS_VERCEL_TOKEN?.trim();
    if (jetonPlateforme) {
      candidats.push({
        vercelToken: jetonPlateforme,
        vercelTeamId: process.env.MGS_VERCEL_TEAM_ID?.trim() || undefined,
      });
    }
    if (candidats.length === 0) {
      return NextResponse.json(
        { error: "La liaison au projet Vercel existant nécessite un jeton Vercel configuré côté serveur (MGS_VERCEL_TOKEN)." },
        { status: 400 },
      );
    }
    const depotDuProjet = (projet: { link?: { repo?: string; org?: string; type?: string } } | null) => {
      const lien = projet?.link;
      return lien?.type === "github" && lien.org && lien.repo
        ? `${lien.org}/${lien.repo}`.toLowerCase()
        : null;
    };
    let projetNonRelie = false;
    let projetIntrouvable = false;
    let vercelIndisponible = true;
    for (const candidat of candidats) {
      let projet: Awaited<ReturnType<typeof projetVercelOptionnel>>;
      try {
        projet = await projetVercelOptionnel(candidat, input.relier_vercel_projet);
      } catch (cause) {
        console.error("[mgs-admin-provision] Projet Vercel à relier illisible.", cause);
        continue;
      }
      vercelIndisponible = false;
      if (!projet || typeof projet.id !== "string" || projet.id.length === 0) {
        projetIntrouvable = true;
        continue;
      }
      if (depotDuProjet(projet) !== depotExistant.github_repository.toLowerCase()) {
        projetNonRelie = true;
        continue;
      }
      liaisonVercel = {
        ...candidat,
        projetId: projet.id,
        projetNom: typeof projet.name === "string" && projet.name ? projet.name : input.relier_vercel_projet,
        alias: aliasProjetVercel(projet),
      };
      break;
    }
    if (!liaisonVercel) {
      if (projetNonRelie) {
        return NextResponse.json(
          { error: `Le projet Vercel « ${input.relier_vercel_projet} » n’est pas relié au dépôt ${depotExistant.github_repository} ; aucune variable n’a été modifiée.` },
          { status: 400 },
        );
      }
      if (projetIntrouvable) {
        return NextResponse.json(
          { error: `Le projet Vercel « ${input.relier_vercel_projet} » est introuvable ou inaccessible avec les jetons configurés ; aucune variable n’a été modifiée.` },
          { status: 400 },
        );
      }
      if (vercelIndisponible) {
        return NextResponse.json(
          { error: "Le projet Vercel à relier ne peut pas être vérifié pour le moment." },
          { status: 503 },
        );
      }
      return NextResponse.json(
        { error: `Le projet Vercel « ${input.relier_vercel_projet} » est introuvable ou inaccessible avec les jetons configurés ; aucune variable n’a été modifiée.` },
        { status: 400 },
      );
    }
  }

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
      // Proposer des identifiants prêts à copier dès le refus : l'essai de
      // reprise sur un identifiant pris est la cause fréquente de retour ici
      // « changer un truc, réessayer ».
      const suggestions = await slugsLibres(admin, input.slug);
      const restante = suggestions.length ? ` voici des identifiants libres : ${suggestions.join(", ")}.` : "";
      return NextResponse.json(
        { code: "CLIENT_EXISTE", error: `Cet identifiant client existe déjà.${restante}`, suggestions },
        { status: 409 },
      );
    }
    console.error("[mgs-admin-provision] Création du site refusée.", error.message);
    return NextResponse.json({ error: "Le site n’a pas pu être provisionné." }, { status: 503 });
  }

  const provision = (Array.isArray(data) ? data[0] : data) as ProvisionResult | null;
  if (!provision?.tenant_id || !provision.site_id) {
    console.error("[mgs-admin-provision] La base n’a pas confirmé la création.");
    return NextResponse.json({ error: "La création du site n’a pas été confirmée." }, { status: 503 });
  }

  if (depotExistant) {
    const { data: depotEnregistre, error: erreurDepot } = await admin
      .from("sites")
      .update({
        github_repository: depotExistant.github_repository,
        compte_github_id: depotExistant.compte_id,
      })
      .eq("id", provision.site_id)
      .is("github_repository", null)
      .select("id")
      .maybeSingle();
    if (erreurDepot || !depotEnregistre) {
      console.error("[mgs-admin-provision] Rattachement du dépôt au nouveau site impossible.", erreurDepot?.code);
      const nettoyageReussi = await supprimerEspaceIncomplet(admin, provision.tenant_id);
      const status = nettoyageReussi && erreurDepot?.code === "23505" ? 409 : 503;
      return NextResponse.json(
        {
          error: nettoyageReussi
            ? erreurDepot?.code === "23505"
              ? "Ce dépôt GitHub vient d’être associé à un autre site. Aucun nouveau client n’a été conservé."
              : "Le dépôt n’a pas pu être associé. Aucun nouveau client n’a été conservé."
            : "Le rattachement a échoué et le nouveau site nécessite une vérification administrateur.",
        },
        { status },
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
    const invitation = input.url || depotExistant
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
  if (existingAccount && userId && (input.url || depotExistant) && !deploiementVercelDemande) {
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
      github_repository: depotExistant?.github_repository ?? null,
      compte_github_id: depotExistant?.compte_id ?? null,
      vercel_project_lie: liaisonVercel?.projetNom ?? null,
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
  // Réponse propre au cas « projet Vercel existant » : rendue uniquement si
  // les variables ont été posées et l’association enregistrée (ACTIF) ; sinon null.
  let deploiementExistant: { via_projet_existant: true; projet: string; url: string | null } | null = null;

  if (liaisonVercel) {
    // Le projet existant n'est NI recree, NI renomme, NI redéployé : seules
    // les variables MGS_* y sont posées/mises à jour. Le reste du flux
    // (espace, site, identifiants, annonce) est déjà passé et inchangé.
    try {
      const cibles = ["production", "preview", "development"];
      await ecrireVariablesVercel(liaisonVercel, liaisonVercel.projetId, [
        { key: "MGS_PLATFORM_URL", value: PLATEFORME_URL, type: "plain", target: cibles },
        // Comme la creation : les identifiants du site ne vont qu'en production,
        // jamais dans les builds de previsualisation.
        { key: "MGS_SITE_KEY", value: keyId, type: "encrypted", target: ["production"] },
        { key: "MGS_SITE_SECRET", value: secret, type: "encrypted", target: ["production"] },
      ]);
      const { data: projetEnregistre, error: erreurProjet } = await admin
        .from("sites")
        .update({
          vercel_project_id: liaisonVercel.projetId,
          ...(liaisonVercel.compteVercelId ? { compte_vercel_id: liaisonVercel.compteVercelId } : {}),
        })
        .eq("id", provision.site_id)
        .is("vercel_project_id", null)
        .select("id")
        .maybeSingle();
      if (erreurProjet || !projetEnregistre) {
        throw new Error("Les variables sont posées sur le projet Vercel, mais leur association au site n’a pas pu être enregistrée.");
      }
      deploiementExistant = {
        via_projet_existant: true,
        projet: liaisonVercel.projetNom,
        url: liaisonVercel.alias,
      };
    } catch (cause) {
      deploiementErreur = cause instanceof Error
        ? cause.message
        : "Les variables d’environnement n’ont pas pu être posées sur le projet Vercel existant.";
      console.error("[mgs-admin-provision] Liaison au projet Vercel existant incomplete.", deploiementErreur);
    }
  } else if (automatisationDemandee) {
    if (deploiementVercelDemande && !adresseCompatibleAvecProjet(input.url || null, input.site_name)) {
      deploiementErreur = "L’adresse publique existante a été conservée. Modifiez-la vers l’adresse Vercel prévue avant de créer le projet.";
    } else {
      const configBrute = configuration(personnelle);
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
    : deploiementExistant;
  return NextResponse.json({
    ok: true,
    tenant_id: provision.tenant_id,
    site_id: provision.site_id,
    github_repository: depotExistant?.github_repository ?? null,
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
