/**
 * Inventaire explicite des variables utilisees par la plateforme.
 *
 * Seuls leur nom, leur categorie et leur etat de presence quittent le serveur.
 * La liste est volontairement explicite : enumerer `process.env` risquerait
 * d'exposer des variables ajoutees par le fournisseur ou des outils internes.
 */

export type VariableInventoriee = {
  nom: string;
  service: string;
  nature: "secret" | "configuration" | "publique";
  source: "plateforme" | "github_actions" | "inactive" | "api_mgs";
  configuree: boolean | null;
};

const VARIABLES: {
  nom: string;
  service: string;
  nature: VariableInventoriee["nature"];
  source?: VariableInventoriee["source"];
}[] = [
  { nom: "NEXT_PUBLIC_SUPABASE_URL", service: "Supabase", nature: "publique" },
  { nom: "NEXT_PUBLIC_SUPABASE_ANON_KEY", service: "Supabase", nature: "publique" },
  { nom: "SUPABASE_SERVICE_ROLE_KEY", service: "Supabase", nature: "secret" },
  { nom: "MGS_AGENCY_SHOWCASE_URL", service: "Agence", nature: "configuration" },
  { nom: "MGS_PLATFORM_VERSION", service: "Plateforme", nature: "configuration" },
  { nom: "MGS_LATEST_TEMPLATE_VERSION", service: "Modèle de site", nature: "configuration", source: "inactive" },
  { nom: "CRON_SECRET", service: "Tâches planifiées", nature: "secret" },
  { nom: "MGS_CRON_SECRET", service: "Relais cron MGS", nature: "secret" },
  { nom: "MGS_ACTIVITE_SECRET", service: "Session administrateur", nature: "secret" },
  { nom: "MGS_API_URL", service: "API MGS", nature: "configuration" },
  { nom: "MGS_API_KEY_ROTATION_GRACE_HEURES", service: "Cles API des sites", nature: "configuration" },
  { nom: "MGS_BILLING_PROVIDER", service: "Facturation", nature: "configuration" },
  { nom: "MGS_BILLING_SUCCESS_URL", service: "Facturation", nature: "configuration" },
  { nom: "MGS_BILLING_CANCEL_URL", service: "Facturation", nature: "configuration" },
  { nom: "WAVE_API_KEY", service: "Wave", nature: "secret" },
  { nom: "WAVE_WEBHOOK_SECRET", service: "Wave", nature: "secret" },
  { nom: "WAVE_API_BASE_URL", service: "Wave", nature: "configuration" },
  { nom: "WAVE_CHECKOUT_PATH", service: "Wave", nature: "configuration" },
  { nom: "WAVE_DIVISEUR_MONTANT", service: "Wave", nature: "configuration" },
  { nom: "WAVE_DELAI_MS", service: "Wave", nature: "configuration" },
  { nom: "ORANGE_MONEY_MERCHANT_KEY", service: "Orange Money", nature: "secret" },
  { nom: "ORANGE_MONEY_CLIENT_SECRET", service: "Orange Money", nature: "secret" },
  { nom: "ORANGE_MONEY_URL_NOTIFICATION", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_NOTIFICATION_SECRET", service: "Orange Money", nature: "secret" },
  { nom: "ORANGE_MONEY_API_BASE_URL", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_PAIEMENT_PATH", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_SCHEMA_SIGNATURE", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_ENTETE_SIGNATURE", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_DIVISEUR_MONTANT", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_LANGUE", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_CHECKOUT_BASE_URL", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_CHECKOUT_PATH", service: "Orange Money", nature: "configuration" },
  { nom: "ORANGE_MONEY_DELAI_MS", service: "Orange Money", nature: "configuration" },
  { nom: "RESEND_API_KEY", service: "Courriels", nature: "secret" },
  { nom: "MGS_EMAIL_FROM", service: "Courriels", nature: "configuration" },
  { nom: "SENDGRID_API_KEY", service: "GitHub Actions · courriels", nature: "secret", source: "github_actions" },
  { nom: "AUTH_EMAIL_PROVIDER", service: "GitHub Actions · courriels", nature: "configuration", source: "github_actions" },
  { nom: "MGS_GITHUB_TOKEN", service: "GitHub", nature: "secret" },
  { nom: "MGS_GITHUB_OWNER", service: "GitHub", nature: "configuration" },
  { nom: "MGS_GITHUB_TEMPLATE_REPO", service: "GitHub", nature: "configuration" },
  { nom: "MGS_VERCEL_TOKEN", service: "Vercel", nature: "secret" },
  { nom: "MGS_VERCEL_TEAM_ID", service: "Vercel", nature: "configuration" },
  { nom: "MGS_VERCEL_WEBHOOK_SECRET", service: "Vercel", nature: "secret" },
  { nom: "MGS_VERCEL_DELAI_MS", service: "Vercel", nature: "configuration" },
  { nom: "MGS_COMPTES_FOURNISSEURS_CLE", service: "Comptes GitHub/Vercel des administrateurs", nature: "secret" },
  { nom: "MGS_DOSSIERS_LOCAUX_RACINE", service: "Édition locale", nature: "configuration" },
  { nom: "MGS_SITE_RUNNER_REPOSITORY", service: "GitHub Actions", nature: "configuration" },
  { nom: "MGS_SITE_RUNNER_BRANCH", service: "GitHub Actions", nature: "configuration" },
  { nom: "MGS_SITE_RUNNER_HMAC_SECRET", service: "GitHub Actions", nature: "secret" },
  { nom: "MGS_CODE_AGENT_PROVIDER", service: "Assistant de code", nature: "configuration" },
  { nom: "MGS_CODE_AGENT_MODEL", service: "Assistant de code", nature: "configuration" },
  { nom: "MGS_CODE_AGENT_API_KEY", service: "Assistant de code", nature: "secret" },
  { nom: "MGS_SITE_SECRET_ALTERNATES", service: "Identifiants des sites", nature: "secret" },
  { nom: "MGS_SMS_PROVIDEUR", service: "SMS", nature: "configuration" },
  { nom: "ORANGE_MONEY_API_KEY", service: "Orange Money", nature: "secret" },
  { nom: "TOTP_ADMIN_POLICY", service: "Sécurité · 2FA", nature: "configuration" },
  // Variables lues par l'API MGS (`mgs-vps`), jamais par cette instance : elles
  // sont declarees pour la rotation, sans etat de presence (`configuree: null`).
  { nom: "STORAGE_BACKEND", service: "API MGS - stockage local", nature: "configuration", source: "api_mgs" },
  { nom: "STORAGE_LOCAL_DIR", service: "API MGS - stockage local", nature: "configuration", source: "api_mgs" },
  { nom: "STORAGE_LOCAL_SECRET", service: "API MGS - stockage local", nature: "secret", source: "api_mgs" },
  { nom: "STORAGE_LOCAL_API_BASE", service: "API MGS - stockage local", nature: "configuration", source: "api_mgs" },
  { nom: "STORAGE_PUBLIC_BASE_URL", service: "API MGS - stockage local", nature: "configuration", source: "api_mgs" },
  { nom: "MGS_GITHUB_DELAI_MS", service: "API MGS - GitHub", nature: "configuration", source: "api_mgs" },
  { nom: "ADMIN_OWNER_EMAIL", service: "API MGS - proprietaire", nature: "configuration", source: "api_mgs" },
] as const;

export function inventorierVariables(
  environnement: NodeJS.ProcessEnv = process.env,
): VariableInventoriee[] {
  return VARIABLES.map(({ nom, service, nature, source = "plateforme" }) => ({
    nom,
    service,
    nature,
    source,
    configuree: source === "plateforme" ? Boolean(environnement[nom]?.trim()) : null,
  }));
}
