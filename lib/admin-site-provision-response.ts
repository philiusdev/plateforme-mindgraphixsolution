const TYPES_SITE = new Set(["boutique", "vitrine", "application", "custom"]);
const MODULES_CMS = new Set([
  "pages",
  "seo",
  "medias",
  "catalogue",
  "commandes",
  "reglages_boutique",
  "reglages_application",
]);
const LIMITES_CMS = new Set(["pages", "produits", "medias_mo"]);
const RAISONS_CMS = new Set([
  "UNKNOWN_SITE_TYPE",
  "PLAN_REQUIRED",
  "PLAN_INACTIVE",
  "INVALID_ENTITLEMENTS",
]);
const STATUTS_DEPLOIEMENT = new Set(["queued", "ready", "error"]);
const AVERTISSEMENT_SECURITAIRE =
  "Une étape du déploiement nécessite une vérification.";

type Objet = Record<string, unknown>;

function estObjet(valeur: unknown): valeur is Objet {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);
}

function texte(valeur: unknown, maximum = 200): string | null {
  if (typeof valeur !== "string") return null;
  const resultat = valeur.trim();
  return resultat && resultat.length <= maximum && !/[\u0000-\u001f]/.test(resultat)
    ? resultat
    : null;
}

function identifiant(valeur: unknown): string | null {
  const resultat = texte(valeur, 128);
  return resultat && /^[A-Za-z0-9._-]+$/.test(resultat) ? resultat : null;
}

function depotGitHub(valeur: unknown): string | null {
  const depot = texte(valeur, 250)?.replace(/^https:\/\/github\.com\//i, "").replace(/\.git$/i, "");
  return depot && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(depot) ? depot : null;
}

function urlPublique(valeur: unknown): string | null {
  const source = texte(valeur, 2048);
  if (!source) return null;
  try {
    const url = new URL(source);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password
    ) {
      return null;
    }
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function sanitiserCapacites(valeur: unknown): Objet | null {
  if (
    !estObjet(valeur) ||
    !Array.isArray(valeur.modules) ||
    !valeur.modules.every((module) => typeof module === "string" && MODULES_CMS.has(module)) ||
    !estObjet(valeur.limits) ||
    typeof valeur.reviewRequired !== "boolean"
  ) {
    return null;
  }

  const limits: Objet = {};
  for (const [cle, limite] of Object.entries(valeur.limits)) {
    if (
      !LIMITES_CMS.has(cle) ||
      typeof limite !== "number" ||
      !Number.isFinite(limite) ||
      limite < 0
    ) {
      return null;
    }
    limits[cle] = limite;
  }

  if (valeur.reason !== undefined && !RAISONS_CMS.has(String(valeur.reason))) return null;
  return {
    modules: valeur.modules,
    limits,
    reviewRequired: valeur.reviewRequired,
    ...(typeof valeur.reason === "string" ? { reason: valeur.reason } : {}),
  };
}

function sanitiserAccesClient(valeur: unknown): Objet | null {
  if (!estObjet(valeur)) return null;
  const email = texte(valeur.email, 254);
  if (
    !email ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
    typeof valeur.invitation_sent !== "boolean" ||
    typeof valeur.existing_account !== "boolean"
  ) {
    return null;
  }
  return {
    email,
    invitation_sent: valeur.invitation_sent,
    existing_account: valeur.existing_account,
  };
}

function sanitiserDeploiement(valeur: unknown): Objet | null {
  if (!estObjet(valeur)) return null;
  const status =
    typeof valeur.deployment_status === "string" && STATUTS_DEPLOIEMENT.has(valeur.deployment_status)
      ? valeur.deployment_status
      : null;
  const depot = depotGitHub(valeur.github_repository);
  const projetVercel = identifiant(valeur.vercel_project);
  const deploymentId = identifiant(valeur.deployment_id);
  const avertissement = Boolean(texte(valeur.avertissement, 2000));

  return {
    github_repository: depot,
    vercel_project: projetVercel,
    website_url: urlPublique(valeur.website_url),
    invitation_sent: valeur.invitation_sent === true,
    deployment_status: status,
    deployment_id: deploymentId,
    avertissement: avertissement ? AVERTISSEMENT_SECURITAIRE : null,
    via_projet_existant: valeur.via_projet_existant === true,
    projet: identifiant(valeur.projet),
    url: urlPublique(valeur.url),
  };
}

export function analyserTypeSiteProvisionne(valeur: unknown): {
  siteType: "boutique" | "vitrine" | "application" | "custom" | null;
  requiresReview: boolean;
} {
  const siteType = typeof valeur === "string" && TYPES_SITE.has(valeur)
    ? (valeur as "boutique" | "vitrine" | "application" | "custom")
    : null;
  return { siteType, requiresReview: siteType === null };
}

export function sanitiserReponseProvision(
  valeur: unknown,
  cms: { siteType?: unknown; capabilities?: unknown; errorCode?: unknown },
): Objet | null {
  if (
    !estObjet(valeur) ||
    typeof valeur.site_id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(valeur.site_id)
  ) {
    return null;
  }

  const typeSite = analyserTypeSiteProvisionne(cms.siteType).siteType;
  const planId =
    estObjet(valeur.subscription) ? identifiant(valeur.subscription.plan_id) : null;
  const capabilities = sanitiserCapacites(cms.capabilities);
  const clientAccess = sanitiserAccesClient(valeur.client_access);
  const repository = depotGitHub(valeur.github_repository);
  const deployment = sanitiserDeploiement(valeur.deploiement);
  const deploymentError = Boolean(texte(valeur.deploiement_erreur, 2000));
  const cmsError = cms.errorCode === "CMS_ENTITLEMENT_INDISPONIBLE"
    ? "CMS_ENTITLEMENT_INDISPONIBLE"
    : null;

  return {
    site_id: valeur.site_id,
    site_type: typeSite,
    ...(planId ? { subscription: { plan_id: planId } } : {}),
    capabilities,
    ...(cmsError ? { cms_capability_error: cmsError } : {}),
    ...(clientAccess ? { client_access: clientAccess } : {}),
    ...(repository ? { github_repository: repository } : {}),
    ...(deployment ? { deploiement: deployment } : {}),
    deploiement_erreur: deploymentError ? AVERTISSEMENT_SECURITAIRE : null,
  };
}
