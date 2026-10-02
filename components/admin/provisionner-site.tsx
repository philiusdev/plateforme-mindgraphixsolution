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
};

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
  const [siteType, setSiteType] = useState<TypeSite>("boutique");
  const [url, setUrl] = useState("");
  const [planId, setPlanId] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [subscriptionLabel, setSubscriptionLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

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
    return () => { actif = false; };
  }, []);

  const plansCompatibles = useMemo(
    () => plans.filter((plan) => plan.compatible_site_types.includes(siteType)),
    [plans, siteType],
  );

  function modifierNom(value: string) {
    setName(value);
    if (!siteName || siteName === name) setSiteName(value);
    if (!slug || slug === slugifier(name)) setSlug(slugifier(value));
  }

  async function provisionner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setCredential(null);
    setSubscriptionLabel("");
    try {
      const response = await fetch("/api/admin/sites/provision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim(),
          site_name: siteName.trim(),
          site_type: siteType,
          url: url.trim(),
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
      <h2>Provisionner un client et son site</h2>
      <p className="muted">
        Crée un nouvel espace client, un site distinct et ses identifiants techniques. Le secret est affiché une fois; il ne peut pas être récupéré ensuite.
      </p>
      {error ? <p className="notice warning" role="alert">{error}</p> : null}
      <form className="stack" onSubmit={(event) => void provisionner(event)}>
        <label>Nom du client
          <input required minLength={2} maxLength={120} value={name} onChange={(event) => modifierNom(event.target.value)} />
        </label>
        <label>Identifiant client
          <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={2} maxLength={80} value={slug} onChange={(event) => setSlug(event.target.value)} />
        </label>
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
        <label>URL publique (facultative)
          <input type="url" maxLength={2048} value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://exemple.com" />
        </label>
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
          <h3 id="site-credential-title">Site créé — copiez ces secrets maintenant</h3>
          <p>{subscriptionLabel}</p>
          <label>Configuration privée du projet client
            <textarea readOnly rows={3} value={`MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`} onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button type="button" onClick={() => void copier()}>{copied ? "Copié" : "Copier les identifiants"}</button>
          <p>Ne placez jamais ces valeurs dans le navigateur, le dépôt Git ou des journaux publics.</p>
        </section>
      ) : null}
    </article>
  );
}
