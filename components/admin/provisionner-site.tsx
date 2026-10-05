"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { nomProjetSite, slugifierSite } from "@/lib/site-naming";

type TypeSite = "boutique" | "vitrine" | "application" | "custom";
type Plan = {
  id: string;
  name: string;
  price_cents: number;
  setup_price_cents: number | null;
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
  already_configured?: boolean;
};
type ParametresDeploiement = { site_name: string; admin_email: string };
type AccesClient = { email: string; invitation_sent: boolean; existing_account: boolean };

type VerificationDeploiement = {
  github_token: boolean;
  github_owner: boolean;
  github_template: boolean;
  vercel_token: boolean;
  shared_supabase_auth: boolean;
  shared_auth_callback: boolean;
};

const LIBELLES: Record<TypeSite, string> = {
  boutique: "Boutique e-commerce",
  vitrine: "Site vitrine",
  application: "Application / mobile",
  custom: "Plateforme / site personnalisé",
};

const LIBELLES_VERIFICATION: Record<keyof VerificationDeploiement, string> = {
  github_token: "Jeton GitHub",
  github_owner: "Propriétaire GitHub",
  github_template: "Dépôt modèle GitHub",
  vercel_token: "Jeton Vercel",
  shared_supabase_auth: "Connexion au backend partagé",
  shared_auth_callback: "Relais d’authentification",
};

export function ProvisionnerSite({ onProvisioned }: { onProvisioned: () => void }) {
  const [name, setName] = useState("");
  const [siteName, setSiteName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [siteType, setSiteType] = useState<TypeSite>("custom");
  const [planId, setPlanId] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [accesClient, setAccesClient] = useState<AccesClient | null>(null);
  const [deploiement, setDeploiement] = useState<Deploiement | null>(null);
  const [deploiementAReprendre, setDeploiementAReprendre] = useState(false);
  const [parametresDeploiement, setParametresDeploiement] = useState<ParametresDeploiement | null>(null);
  const [deploiementPret, setDeploiementPret] = useState(false);
  const [deploiementVerifie, setDeploiementVerifie] = useState(false);
  const [verificationDeploiement, setVerificationDeploiement] = useState<VerificationDeploiement | null>(null);
  const [erreurVerificationDeploiement, setErreurVerificationDeploiement] = useState<string | null>(null);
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
          const checks = data?.checks;
          const cles = Object.keys(LIBELLES_VERIFICATION) as (keyof VerificationDeploiement)[];
          if (checks && cles.every((cle) => typeof checks[cle] === "boolean")) {
            setVerificationDeploiement(checks as VerificationDeploiement);
          }
        } else if (actif) {
          setErreurVerificationDeploiement("L’état de configuration GitHub/Vercel n’a pas pu être vérifié.");
        }
      })
      .catch(() => {
        if (actif) {
          setDeploiementPret(false);
          setErreurVerificationDeploiement("L’état de configuration GitHub/Vercel n’a pas pu être vérifié.");
        }
      })
      .finally(() => {
        if (actif) setDeploiementVerifie(true);
      });
    return () => { actif = false; };
  }, []);

  const plansCompatibles = useMemo(
    () => plans.filter((plan) => plan.compatible_site_types.includes(siteType)),
    [plans, siteType],
  );
  const deploiementWebAutorise = siteType !== "application";
  const nomProjet = nomProjetSite(siteName);
  const urlVercelPrevue = nomProjet ? `https://${nomProjet}.vercel.app` : null;

  async function envoyerDeploiement(
    currentCredential: Credential,
    parameters: ParametresDeploiement,
  ): Promise<Deploiement> {
    if (!currentCredential.site_id) {
      throw new Error("L’identifiant du site manque; le projet ne peut pas être relancé.");
    }
    const response = await fetch("/api/admin/sites/deploy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        site_id: currentCredential.site_id,
        site_key: currentCredential.key,
        site_secret: currentCredential.secret,
        site_name: parameters.site_name,
        admin_email: parameters.admin_email,
      }),
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(typeof data?.error === "string"
        ? data.error
        : "Le projet GitHub/Vercel n’a pas pu être configuré.");
    }
    if (
      typeof data?.github_repository !== "string" ||
      typeof data?.vercel_project !== "string" ||
      typeof data?.website_url !== "string" ||
      typeof data?.invitation_sent !== "boolean"
    ) {
      throw new Error("Le projet est peut-être créé, mais la réponse est incomplète. Vérifiez le tableau de bord avant de réessayer.");
    }
    return {
      github_repository: data.github_repository,
      vercel_project: data.vercel_project,
      website_url: data.website_url,
      invitation_sent: data.invitation_sent,
      already_configured: data.already_configured === true,
    };
  }

  async function reprendreDeploiement() {
    if (!credential || !parametresDeploiement || busy) return;
    setBusy(true);
    setError(null);
    try {
      setDeploiement(await envoyerDeploiement(credential, parametresDeploiement));
      setDeploiementAReprendre(false);
      onProvisioned();
    } catch (cause) {
      setError(cause instanceof Error
        ? `Espace créé, automatisation incomplète : ${cause.message}`
        : "Espace créé, mais le projet GitHub/Vercel n’a pas pu être configuré.");
    } finally {
      setBusy(false);
    }
  }

  function modifierNom(value: string) {
    setName(value);
    if (!siteName || siteName === name) setSiteName(value);
    if (!slug || slug === slugifierSite(name)) setSlug(slugifierSite(value));
  }

  async function provisionner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormulaireOuvert(true);
    setBusy(true);
    setError(null);
    setDeploiement(null);
    setSubscriptionLabel("");
    if (!adminEmail.trim()) {
      setError("Indiquez l’adresse e-mail du responsable client.");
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
          url: siteUrl.trim(),
          site_type: siteType,
          admin_email: adminEmail.trim().toLowerCase(),
          ...(planId ? { plan_id: planId } : {}),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Le site n’a pas pu être créé.");
      if (typeof data?.credential?.key !== "string" || typeof data?.credential?.secret !== "string") {
        throw new Error("Le site est créé, mais les identifiants n’ont pas été renvoyés. Vérifiez le journal d’administration.");
      }
      if (
        typeof data?.client_access?.email !== "string"
        || typeof data.client_access.invitation_sent !== "boolean"
        || typeof data.client_access.existing_account !== "boolean"
      ) {
        throw new Error("Le site existe, mais l’accès du client n’a pas été confirmé. Vérifiez le registre des membres avant de recommencer.");
      }
      const nouvelleCredential: Credential = {
        ...data.credential,
        site_id: data.site_id,
      };
      setAccesClient(data.client_access);
      setCredential(nouvelleCredential);
      const parametres = {
        site_name: siteName.trim(),
        admin_email: adminEmail.trim().toLowerCase(),
      };
      setParametresDeploiement(parametres);
      setSubscriptionLabel(data.subscription
        ? `Forfait associé · statut ${data.subscription.status}${data.subscription.invoice_id ? ` · facture ${data.subscription.invoice_id}` : ""}`
        : "Aucun abonnement associé.");
      setDeploiementAReprendre(creerProjet && deploiementWebAutorise);
      onProvisioned();
      if (creerProjet && deploiementWebAutorise) {
        try {
          setDeploiement(await envoyerDeploiement(nouvelleCredential, parametres));
          setDeploiementAReprendre(false);
          onProvisioned();
        } catch (cause) {
          setError(cause instanceof Error
            ? `Espace créé, automatisation incomplète : ${cause.message}`
            : "Espace créé, mais le projet GitHub/Vercel n’a pas pu être configuré.");
        }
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

  function commencerNouveauClient() {
    if (!credential || busy) return;
    if (!copied && !window.confirm("Le secret ne pourra plus être récupéré après cette action. Avez-vous enregistré les identifiants du client ?")) {
      return;
    }
    setName("");
    setSiteName("");
    setSiteUrl("");
    setSlug("");
    setSiteType("custom");
    setPlanId("");
    setCredential(null);
    setAccesClient(null);
    setDeploiement(null);
    setDeploiementAReprendre(false);
    setParametresDeploiement(null);
    setSubscriptionLabel("");
    setError(null);
    setCopied(false);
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
      {erreurVerificationDeploiement ? <p className="notice warning" role="status">{erreurVerificationDeploiement}</p> : null}
      {error ? <p className="notice warning" role="alert">{error}</p> : null}
      <form className="stack" onSubmit={(event) => void provisionner(event)}>
        <label>Nom du client
          <input required minLength={2} maxLength={120} value={name} onChange={(event) => modifierNom(event.target.value)} />
        </label>
        <label>Identifiant client
          <input
            required
            minLength={2}
            maxLength={80}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            value={slug}
            onChange={(event) => setSlug(slugifierSite(event.target.value))}
            aria-describedby="aide-identifiant-client"
          />
          <small id="aide-identifiant-client">Généré depuis le nom du client, modifiable si nécessaire. Lettres minuscules, chiffres et tirets; il doit être unique.</small>
        </label>
        <label>Nom du site
          <input required minLength={2} maxLength={120} value={siteName} onChange={(event) => setSiteName(event.target.value)} />
        </label>
        <label>Adresse publique existante (facultatif)
          <input type="url" inputMode="url" value={siteUrl} onChange={(event) => setSiteUrl(event.target.value)} placeholder="https://exemple.com" />
          <small>Indiquez uniquement une adresse HTTPS déjà en ligne. Laissez vide pour un nouveau projet ou un site encore en préparation.</small>
        </label>
        <label>Type de site
          <select value={siteType} onChange={(event) => {
            setSiteType(event.target.value as TypeSite);
            setPlanId("");
          }}>
            {Object.entries(LIBELLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {siteType === "application" ? (
          <p className="muted">Aucune adresse web n’est générée : le gabarit mobile n’est pas encore disponible.</p>
        ) : creerProjet && deploiementPret && urlVercelPrevue ? (
          <p className="muted">
            Domaine Vercel prévu : <strong>{urlVercelPrevue}</strong>.
            {slugifierSite(siteName) !== nomProjet ? " Le nom est normalisé et limité à 50 caractères pour GitHub/Vercel." : ""}
            {" "}Il ne sera attribué qu’après création réussie du projet; un domaine personnalisé pourra être ajouté ensuite.
          </p>
        ) : (
          <p className="muted">Aucun domaine n’est réservé. Activez la création GitHub/Vercel pour générer une adresse `.vercel.app` depuis le nom du site.</p>
        )}
        <label>
          <input
            type="checkbox"
            checked={creerProjet}
            disabled={!deploiementPret || !deploiementWebAutorise || busy}
            onChange={(event) => setCreerProjet(event.target.checked)}
          />
          Créer le dépôt GitHub et le projet Vercel, configurer les accès, puis lancer le déploiement générique
        </label>
        <label>Adresse e-mail du responsable client
          <input type="email" autoComplete="email" required value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} placeholder="responsable@exemple.com" />
          <small>Cette adresse est reliée à l’espace client avec le rôle administrateur. Une invitation de connexion est envoyée si aucun compte n’existe encore.</small>
        </label>
        {!deploiementPret && verificationDeploiement ? (
          <div className="notice warning" role="status">
            <strong>Prérequis du déploiement automatique</strong>
            <ul>
              {(Object.keys(LIBELLES_VERIFICATION) as (keyof VerificationDeploiement)[]).map((cle) => (
                <li key={cle}>{verificationDeploiement[cle] ? "Prêt" : "À configurer"} · {LIBELLES_VERIFICATION[cle]}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {siteType === "application" ? (
          <small>Ce parcours crée un site Next.js, pas une application mobile. Le provisionnement MGS reste possible ; le gabarit mobile devra être ajouté séparément.</small>
        ) : null}
        <label>Forfait initial (facultatif)
          <select value={planId} onChange={(event) => setPlanId(event.target.value)} disabled={busy}>
            <option value="">Ne pas associer de forfait</option>
            {plansCompatibles.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} · {plan.setup_price_cents === null
                  ? "création sur devis"
                  : plan.setup_price_cents === 0
                    ? "création incluse"
                    : `${new Intl.NumberFormat("fr-FR", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(plan.setup_price_cents / 100)} création`}
                {" · "}
                {new Intl.NumberFormat("fr-FR", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(plan.price_cents / 100)}
                {" / "}{plan.billing_interval === "month" ? "mois" : "an"}
              </option>
            ))}
          </select>
          {plans.length > 0 && plansCompatibles.length === 0 ? <small>Aucun forfait actif compatible avec ce type de site.</small> : null}
        </label>
        <button type="submit" disabled={busy || !deploiementVerifie || credential !== null}>
          {credential ? "Client déjà créé" : busy ? "Création…" : !deploiementVerifie ? "Vérification de la configuration…" : "Créer le client et le site"}
        </button>
      </form>
      {credential ? (
        <section className="notice success" aria-labelledby="site-credential-title">
          <h3 id="site-credential-title">{deploiement ? "Projet créé et déploiement lancé" : deploiementAReprendre ? "Espace créé — configuration du projet à terminer" : "Site créé — copiez ces secrets maintenant"}</h3>
          <p>{subscriptionLabel}</p>
          {accesClient ? (
            <p>
              Accès client relié à {accesClient.email}.{" "}
              {accesClient.invitation_sent
                ? "Invitation de connexion envoyée."
                : "Compte client rattaché. Le responsable pourra se connecter depuis le site avec son lien e-mail habituel."}
            </p>
          ) : null}
          {deploiementAReprendre ? (
            <p>
              Le client et son site existent déjà. Ne relancez pas le provisionnement; utilisez le bouton ci-dessous pour reprendre la création du projet avec les identifiants affichés.
            </p>
          ) : null}
          {deploiementAReprendre ? (
            <button type="button" onClick={() => void reprendreDeploiement()} disabled={busy}>
              {busy ? "Reprise du déploiement…" : "Réessayer la création du projet"}
            </button>
          ) : null}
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
            <p>
              {deploiement.already_configured
                ? "Le projet était déjà configuré."
                : "Le projet est prêt et son premier déploiement est lancé."}{" "}
              {accesClient?.invitation_sent
                ? `L’invitation de connexion a été envoyée à ${adminEmail}.`
                : `Le compte ${adminEmail} est déjà rattaché; son responsable peut se connecter avec son lien e-mail habituel.`}
            </p>
          ) : null}
          <label>Configuration privée du projet client
            <textarea readOnly rows={3} value={`MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`} onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button type="button" onClick={() => void copier()}>{copied ? "Copié" : "Copier les identifiants"}</button>
          <p>Ne placez jamais ces valeurs dans le navigateur, le dépôt Git ou des journaux publics. La clé secrète ne peut pas être récupérée après fermeture de cette page ; utilisez « Renouveler les clés » si nécessaire.</p>
          <button className="button-secondary" type="button" onClick={commencerNouveauClient}>
            Effacer ce secret et créer un autre client
          </button>
        </section>
      ) : null}
      </div>
    </article>
  );
}
