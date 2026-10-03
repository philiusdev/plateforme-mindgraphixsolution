"use client";

import { useEffect, useState, type FormEvent } from "react";

type Marque = "fasomode" | "royalshop" | "mgs";
type Branding = {
  brand_key: Marque;
  tenant_id: string | null;
  brand_name: string;
  sender_name: string;
  reply_to_email: string;
  subject: string;
  heading: string;
  body_text: string;
  footer_text: string;
  logo_url: string;
  primary_color: string;
  accent_color: string;
};
type TenantOption = { id: string; name: string; slug: string; status: "active" | "suspended" };

const MARQUES: { id: Marque; name: string }[] = [
  { id: "fasomode", name: "Faso Mode" },
  { id: "royalshop", name: "Royal Shop" },
  { id: "mgs", name: "MindGraphix Solution" },
];

function viderMessageApres(setter: (value: string | null) => void, value: string) {
  setter(value);
  window.setTimeout(() => setter(null), 5000);
}

export function ConfigurationEmails({ autorise }: { autorise: boolean }) {
  const [ouverte, setOuverte] = useState(false);
  const [marque, setMarque] = useState<Marque>("fasomode");
  const [tenant, setTenant] = useState<TenantOption | null>(null);
  const [rechercheTenant, setRechercheTenant] = useState("");
  const [resultatsTenant, setResultatsTenant] = useState<TenantOption[]>([]);
  const [branding, setBranding] = useState<Branding | null>(null);
  const [scopeCharge, setScopeCharge] = useState<string | null>(null);
  const [surcouche, setSurcouche] = useState(false);
  const [sauvegarde, setSauvegarde] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const scope = tenant ? `tenant:${tenant.id}` : `platform:${marque}`;
  const lecture = scopeCharge !== scope;

  useEffect(() => {
    if (!ouverte || !autorise || rechercheTenant.trim().length < 2 || tenant) {
      return;
    }
    let actif = true;
    const delai = window.setTimeout(() => {
      void fetch(`/api/admin/auth-email-branding?tenant_prefix=${encodeURIComponent(rechercheTenant.trim())}`, { cache: "no-store" })
        .then(async (response) => {
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.error ?? "Recherche des clients indisponible.");
          if (actif) setResultatsTenant(Array.isArray(data?.tenants) ? data.tenants : []);
        })
        .catch((cause) => {
          if (actif) setErreur(cause instanceof Error ? cause.message : "Recherche des clients indisponible.");
        });
    }, 250);
    return () => {
      actif = false;
      window.clearTimeout(delai);
    };
  }, [autorise, ouverte, rechercheTenant, tenant]);

  useEffect(() => {
    if (!ouverte || !autorise) return;
    let actif = true;
    const query = tenant ? `tenant_id=${encodeURIComponent(tenant.id)}` : `brand=${marque}`;
    void fetch(`/api/admin/auth-email-branding?${query}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.branding) throw new Error(data?.error ?? "Modèle d’e-mail indisponible.");
        if (!actif) return;
        setBranding({
          ...data.branding,
          reply_to_email: data.branding.reply_to_email ?? "",
          logo_url: data.branding.logo_url ?? "",
        });
        setSurcouche(data.overridden === true);
        setScopeCharge(scope);
      })
      .catch((cause) => {
        if (actif) {
          setErreur(cause instanceof Error ? cause.message : "Modèle d’e-mail indisponible.");
          setScopeCharge(scope);
        }
      });
    return () => { actif = false; };
  }, [autorise, marque, ouverte, scope, tenant]);

  function modifier<K extends keyof Branding>(cle: K, valeur: Branding[K]) {
    setBranding((courant) => courant ? { ...courant, [cle]: valeur } : courant);
  }

  async function enregistrer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branding || sauvegarde) return;
    setSauvegarde(true);
    setErreur(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/auth-email-branding", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...branding,
          brand_key: tenant ? "mgs" : marque,
          tenant_id: tenant?.id ?? "",
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.branding) throw new Error(data?.error ?? "Le modèle n’a pas été enregistré.");
      setBranding({
        ...data.branding,
        reply_to_email: data.branding.reply_to_email ?? "",
        logo_url: data.branding.logo_url ?? "",
      });
      setSurcouche(data.overridden === true);
      viderMessageApres(setMessage, "Modèle enregistré.");
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le modèle n’a pas été enregistré.");
    } finally {
      setSauvegarde(false);
    }
  }

  async function retablirModeleMgs() {
    if (!tenant || sauvegarde) return;
    setSauvegarde(true);
    setErreur(null);
    try {
      const response = await fetch(`/api/admin/auth-email-branding?tenant_id=${encodeURIComponent(tenant.id)}`, { method: "DELETE" });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok !== true) throw new Error(data?.error ?? "Le modèle par défaut n’a pas été rétabli.");
      setMessage("Le client utilise maintenant le modèle MGS par défaut.");
      setSurcouche(false);
      const reload = await fetch(`/api/admin/auth-email-branding?tenant_id=${encodeURIComponent(tenant.id)}`, { cache: "no-store" });
      const loaded = await reload.json().catch(() => null);
      if (!reload.ok || !loaded?.branding) throw new Error(loaded?.error ?? "Le modèle MGS n’a pas pu être rechargé.");
      setBranding({
        ...loaded.branding,
        reply_to_email: loaded.branding.reply_to_email ?? "",
        logo_url: loaded.branding.logo_url ?? "",
      });
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le modèle par défaut n’a pas été rétabli.");
    } finally {
      setSauvegarde(false);
    }
  }

  function choisirTenant(value: TenantOption) {
    setScopeCharge(null);
    setBranding(null);
    setErreur(null);
    setTenant(value);
    setMarque("mgs");
    setRechercheTenant("");
    setResultatsTenant([]);
  }

  function ouvrirOuFermer() {
    if (!ouverte) {
      setScopeCharge(null);
      setBranding(null);
      setErreur(null);
      setOuverte(true);
    } else {
      setOuverte(false);
    }
  }

  return (
    <article className="panel">
      <div className="panel-heading">
        <div>
          <h2>Personnaliser les e-mails de connexion</h2>
          <p className="muted">Modèles Faso Mode, Royal Shop, MGS et dérogations par client.</p>
        </div>
        <button
          className="button-secondary"
          type="button"
          aria-expanded={ouverte}
          onClick={ouvrirOuFermer}>
          {ouverte ? "Masquer" : "Modifier les modèles"}
        </button>
      </div>
      {ouverte ? (
        autorise ? (
          <div className="stack">
            <p className="notice warning" role="status">
              Les modèles sont enregistrés sans exposer de secret. Ils prennent effet après configuration de Resend et activation du Send Email Hook; jusque-là, l’envoi conserve le modèle natif Supabase.
            </p>
            {!tenant ? (
              <label>Plateforme
                <select value={marque} onChange={(event) => {
                  setScopeCharge(null);
                  setBranding(null);
                  setErreur(null);
                  setMarque(event.target.value as Marque);
                }} disabled={lecture || sauvegarde}>
                  {MARQUES.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </label>
            ) : (
              <p>
                Personnalisation du client <strong>{tenant.name}</strong> (<code>{tenant.slug}</code>)
                {" · "}
                <button type="button" className="text-button" onClick={() => {
                  setScopeCharge(null);
                  setBranding(null);
                  setErreur(null);
                  setTenant(null);
                }}>Revenir aux plateformes</button>
              </p>
            )}
            {!tenant ? (
              <div>
                <label htmlFor="recherche-client-email">Personnaliser un espace client (facultatif)</label>
                <input
                  id="recherche-client-email"
                  value={rechercheTenant}
                  onChange={(event) => {
                    setRechercheTenant(event.target.value);
                    setResultatsTenant([]);
                  }}
                  placeholder="Début de l’identifiant client"
                  autoComplete="off"
                />
                {resultatsTenant.length ? (
                  <ul>
                    {resultatsTenant.map((resultat) => (
                      <li key={resultat.id}>
                        <button type="button" className="text-button" onClick={() => choisirTenant(resultat)}>
                          {resultat.name} · {resultat.slug}{resultat.status === "suspended" ? " · suspendu" : ""}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : rechercheTenant.trim().length >= 2 ? (
                  <small>Aucun identifiant client ne commence par cette recherche.</small>
                ) : null}
                <small>La recherche par préfixe utilise l’identifiant indexé et reste rapide même avec des milliers de clients.</small>
              </div>
            ) : null}
            {erreur ? <p className="notice warning" role="alert">{erreur}</p> : null}
            {message ? <p className="notice success" role="status">{message}</p> : null}
            {lecture ? <p className="muted" role="status">Chargement du modèle…</p> : null}
            {branding && !lecture ? (
              <form className="stack" onSubmit={(event) => void enregistrer(event)}>
                {tenant && !surcouche ? <p className="muted">Ce client hérite actuellement du modèle MGS. Enregistrer créera sa personnalisation.</p> : null}
                <label>Nom de la plateforme affiché
                  <input required minLength={2} maxLength={80} value={branding.brand_name} onChange={(event) => modifier("brand_name", event.target.value)} />
                </label>
                <label>Nom d’expéditeur
                  <input required minLength={2} maxLength={80} value={branding.sender_name} onChange={(event) => modifier("sender_name", event.target.value)} />
                  <small>L’adresse d’envoi reste celle du domaine vérifié dans Resend; le nom affiché est personnalisé.</small>
                </label>
                <label>Adresse de réponse (facultative)
                  <input type="email" maxLength={254} value={branding.reply_to_email} onChange={(event) => modifier("reply_to_email", event.target.value)} />
                </label>
                <label>Objet du courriel
                  <input required maxLength={140} value={branding.subject} onChange={(event) => modifier("subject", event.target.value)} />
                </label>
                <label>Titre du message
                  <input required maxLength={120} value={branding.heading} onChange={(event) => modifier("heading", event.target.value)} />
                </label>
                <label>Texte du message
                  <textarea required rows={4} maxLength={800} value={branding.body_text} onChange={(event) => modifier("body_text", event.target.value)} />
                </label>
                <label>Texte de bas de page
                  <input required maxLength={240} value={branding.footer_text} onChange={(event) => modifier("footer_text", event.target.value)} />
                </label>
                <label>Logo public (URL HTTPS, facultatif)
                  <input type="url" maxLength={2048} value={branding.logo_url} onChange={(event) => modifier("logo_url", event.target.value)} placeholder="https://exemple.com/logo.png" />
                </label>
                <div className="stack">
                  <label>Couleur principale
                    <input type="color" value={branding.primary_color} onChange={(event) => modifier("primary_color", event.target.value.toUpperCase())} />
                  </label>
                  <label>Couleur d’accent
                    <input type="color" value={branding.accent_color} onChange={(event) => modifier("accent_color", event.target.value.toUpperCase())} />
                  </label>
                </div>
                <div className="notice" aria-label="Aperçu du courriel">
                  <div style={{ background: branding.primary_color, color: "#fff", padding: 16, borderRadius: 8 }}>
                    {branding.logo_url && /^https:\/\//i.test(branding.logo_url) ? <p><a href={branding.logo_url} target="_blank" rel="noreferrer">Aperçu du logo</a></p> : null}
                    <strong>{branding.brand_name}</strong>
                  </div>
                  <h3>{branding.heading}</h3>
                  <p>{branding.body_text}</p>
                  <strong style={{ color: branding.accent_color }}>12345678 · Code de démonstration</strong>
                  <p className="muted">{branding.footer_text}</p>
                </div>
                <button type="submit" disabled={sauvegarde}>{sauvegarde ? "Enregistrement…" : "Enregistrer le modèle"}</button>
                {tenant && surcouche ? (
                  <button type="button" className="button-secondary" disabled={sauvegarde} onClick={() => void retablirModeleMgs()}>
                    Rétablir le modèle MGS
                  </button>
                ) : null}
              </form>
            ) : null}
          </div>
        ) : (
          <p className="notice warning" role="status">La modification des modèles est réservée aux administrateurs.</p>
        )
      ) : null}
    </article>
  );
}
