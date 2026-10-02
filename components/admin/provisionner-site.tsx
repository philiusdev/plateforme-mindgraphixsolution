"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

type TypeSite = "boutique" | "vitrine" | "application" | "custom";
type Plan = {
  id: string;
  name: string;
  price_cents: number;
  currency: string;
  billing_interval: "month" | "year";
  compatible_site_types: TypeSite[];
};
type Credential = {
  key: string;
  secret: string;
  site_id: string;
};
type Deploiement = {
  github_repository: string;
  vercel_project: string;
  website_url: string;
  invitation_sent: boolean;
  auth_redirect_configured: boolean;
  warning?: string;
};

const NOM_PROJET_MAX = 50;

const LIBELLES: Record<TypeSite, string> = {
  boutique: "Boutique e-commerce",
  vitrine: "Site vitrine",
  application: "Application / mobile",
  custom: "Plateforme / site personnalisé",
};

function slugifier(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

export function ProvisionnerSite({ onProvisioned }: { onProvisioned: () => void }) {
  const [name, setName] = useState("");
  const [siteName, setSiteName] = useState("");
  const [slug, setSlug] = useState("");
  const [siteType, setSiteType] = useState<TypeSite>("custom");
  const [planId, setPlanId] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [deploiement, setDeploiement] = useState<Deploiement | null>(null);
  const [deploiementPret, setDeploiementPret] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [creerProjet, setCreerProjet] = useState(false);
  const [subscriptionLabel, setSubscriptionLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formulaireOuvert, setFormulaireOuvert] = useState(false);

  useEffect(() => {
    let actif = true;
    void fetch("/api/admin/sites/provision", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Forfaits indisponibles.");
        if (actif && Array.isArray(data?.plans)) setPlans(data.plans);
      })
      .catch((cause) => {
        if (actif) setError(cause instanceof Error ? cause.message : "Forfaits indisponibles.");
      });
    void fetch("/api/admin/sites/deploy", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (actif && response.ok) {
          const pret = data?.ready === true;
          setDeploiementPret(pret);
          setCreerProjet(pret);
        }
      })
      .catch(() => {
        if (actif) setDeploiementPret(false);
      });
    return () => { actif = false; };
  }, []);

  const plansCompatibles = useMemo(
    () => plans.filter((plan) => plan.compatible_site_types.includes(siteType)),
    [plans, siteType],
  );
  const deploiementWebAutorise = siteType !== "application";
  const nomProjet = slugifier(siteName).slice(0, NOM_PROJET_MAX).replace(/-+$/g, "") || "mon-site";
  const urlVercelPrevue = `https://${nomProjet}.vercel.app`;

  function modifierNom(value: string) {
    setName(value);
    if (!siteName || siteName === name) setSiteName(value);
    if (!slug || slug === slugifier(name)) setSlug(slugifier(value));
  }

  async function provisionner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormulaireOuvert(true);
    setBusy(true);
    setError(null);
    setCredential(null);
    setDeploiement(null);
    setSubscriptionLabel("");
    if (creerProjet && !adminEmail.trim()) {
      setError("Indiquez l’adresse e-mail de l’administrateur du nouveau site.");
      setBusy(false);
      return;
    }
    try {
      const response = await fetch("/api/admin/sites/provision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim(),
          site_name: siteName.trim(),
          site_type: siteType,
          ...(planId ? { plan_id: planId } : {}),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Le site n’a pas pu être créé.");
      if (typeof data?.credential?.key !== "string" || typeof data?.credential?.secret !== "string") {
        throw new Error("Le site est créé, mais les identifiants n’ont pas été renvoyés. Vérifiez le journal d’administration.");
      }
      setCredential(data.credential);
      setSubscriptionLabel(data.subscription
        ? `Forfait associé · statut ${data.subscription.status}${data.subscription.invoice_id ? ` · facture ${data.subscription.invoice_id}` : ""}`
        : "Aucun abonnement associé.");
      onProvisioned();
      if (creerProjet && deploiementWebAutorise) {
        const deployResponse = await fetch("/api/admin/sites/deploy", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            site_id: data.site_id,
            site_key: data.credential.key,
            site_secret: data.credential.secret,
            site_name: siteName.trim(),
            admin_email: adminEmail.trim().toLowerCase(),
          }),
          cache: "no-store",
        });
        const deploymentData = await deployResponse.json().catch(() => null);
        if (!deployResponse.ok) {
          throw new Error(typeof deploymentData?.error === "string"
            ? `Espace créé, automatisation incomplète : ${deploymentData.error}`
            : "Espace créé, mais le projet GitHub/Vercel n’a pas pu être configuré.");
        }
        setDeploiement(deploymentData as Deploiement);
        setCredential({ ...data.credential, site_id: data.site_id });
        onProvisioned();
      } else {
        setCredential({ ...data.credential, site_id: data.site_id });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le site n’a pas pu être créé.");
    } finally {
      setBusy(false);
    }
  }

  async function copier() {
    if (!credential) return;
    const text = `MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("Copie automatique indisponible : sélectionnez les identifiants et copiez-les manuellement.");
    }
  }

  return (
    <article className="panel">
      <div className="panel-heading">
        <div>
          <h2>Provisionner un client et son site</h2>
          <p className="muted">
            Créer un espace client, associer un forfait et, si configuré, générer son projet web.
          </p>
        </div>
        <button
          className="button-secondary"
          type="button"
          aria-expanded={formulaireOuvert}
          aria-controls="formulaire-provisionner-site"
          onClick={() => setFormulaireOuvert((ouvert) => !ouvert)}>
          {formulaireOuvert ? "Masquer" : "Nouveau client"}
        </button>
      </div>
      <div id="formulaire-provisionner-site" hidden={!formulaireOuvert}>
        <p className="muted">
          Le secret technique sera affiché une seule fois; copiez-le avant de quitter cet écran.
        </p>
      {!deploiementPret ? (
        <p className="notice warning" role="status">
          La création automatique GitHub/Vercel n’est pas encore prête sur MGS. Le mode provisionnement crée l’espace technique ; activez les secrets indiqués dans le guide d’installation pour ajouter la création du dépôt et le déploiement.
        </p>
      ) : null}
      {error ? <p className="notice warning" role="alert">{error}</p> : null}
      <form className="stack" onSubmit={(event) => void provisionner(event)}>
        <label>Nom du client
          <input required minLength={2} maxLength={120} value={name} onChange={(event) => modifierNom(event.target.value)} />
        </label>
        <p className="muted">Identifiant client généré automatiquement : <code>{slug || "nom-du-client"}</code>. Il doit être unique dans la plateforme.</p>
        <label>Nom du site
          <input required minLength={2} maxLength={120} value={siteName} onChange={(event) => setSiteName(event.target.value)} />
        </label>
        <label>Type de site
          <select value={siteType} onChange={(event) => {
            setSiteType(event.target.value as TypeSite);
            setPlanId("");
          }}>
            {Object.entries(LIBELLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <p className="muted">Adresse créée automatiquement depuis le nom du site : <strong>{urlVercelPrevue}</strong>. Vous pourrez ajouter un domaine personnalisé dans Vercel après la création.</p>
        <label>Administrateur du nouveau site
          <input type="email" autoComplete="email" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} placeholder="admin@exemple.com" />
          <small>Une invitation Supabase sera envoyée. Cette adresse sera la seule autorisée sur l’espace agence du site.</small>
        </label>
        <label>
          <input
            type="checkbox"
            checked={creerProjet}
            disabled={!deploiementPret || !deploiementWebAutorise || busy}
            onChange={(event) => setCreerProjet(event.target.checked)}
          />
          Créer le dépôt GitHub et le projet Vercel, configurer les accès, puis lancer le déploiement générique
        </label>
        {siteType === "application" ? (
          <small>Ce parcours crée un site Next.js, pas une application mobile. Le provisionnement MGS reste possible ; le gabarit mobile devra être ajouté séparément.</small>
        ) : null}
        <label>Forfait initial (facultatif)
          <select value={planId} onChange={(event) => setPlanId(event.target.value)} disabled={busy}>
            <option value="">Ne pas associer de forfait</option>
            {plansCompatibles.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} · {new Intl.NumberFormat("fr-FR", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(plan.price_cents / 100)} / {plan.billing_interval === "month" ? "mois" : "an"}
              </option>
            ))}
          </select>
          {plans.length > 0 && plansCompatibles.length === 0 ? <small>Aucun forfait actif compatible avec ce type de site.</small> : null}
        </label>
        <button type="submit" disabled={busy}>{busy ? "Création…" : "Créer le client et le site"}</button>
      </form>
      {credential ? (
        <section className="notice success" aria-labelledby="site-credential-title">
          <h3 id="site-credential-title">{deploiement ? "Projet créé et déploiement lancé" : "Site créé — copiez ces secrets maintenant"}</h3>
          <p>{subscriptionLabel}</p>
          {deploiement ? (
            <p>
              <a href={deploiement.github_repository} target="_blank" rel="noreferrer">Dépôt GitHub</a>
              {" · "}
              <a href={deploiement.vercel_project} target="_blank" rel="noreferrer">Projet Vercel</a>
              {" · "}
              <a href={deploiement.website_url} target="_blank" rel="noreferrer">Site prévu</a>
            </p>
          ) : null}
          {deploiement ? (
            <p>{deploiement.invitation_sent
              ? `Invitation envoyée à ${adminEmail}.`
              : `Le site est prêt. Si ${adminEmail} possède déjà un compte partagé, il peut demander un code e-mail; sinon vérifiez l’invitation Supabase.`}</p>
          ) : null}
          {deploiement && !deploiement.auth_redirect_configured ? (
            <p className="notice warning" role="alert">
              Auth Supabase n’a pas accepté le domaine de retour. Le dépôt et le projet Vercel sont conservés ; corrigez l’accès Management avant d’envoyer l’invitation.
              {deploiement.warning ? ` ${deploiement.warning}` : ""}
            </p>
          ) : null}
          <label>Configuration privée du projet client
            <textarea readOnly rows={3} value={`MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`} onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button type="button" onClick={() => void copier()}>{copied ? "Copié" : "Copier les identifiants"}</button>
          <p>Ne placez jamais ces valeurs dans le navigateur, le dépôt Git ou des journaux publics. La clé secrète ne peut pas être récupérée après fermeture de cette page ; utilisez « Renouveler les clés » si nécessaire.</p>
        </section>
      ) : null}
      </div>
    </article>
  );
}
