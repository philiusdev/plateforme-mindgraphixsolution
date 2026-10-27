"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Les données et l'état de chargement viennent de l'API. */

import { useEffect, useState, type FormEvent } from "react";

import { Squelette } from "@/components/ui";

import styles from "./admin-auth-email-branding.module.css";

type BrandKey = "fasomode" | "royalshop" | "mgs";

type Branding = {
  brand_key: BrandKey;
  brand_name: string;
  sender_name: string;
  reply_to_email: string | null;
  subject: string;
  heading: string;
  body_text: string;
  footer_text: string;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
};

const PLATFORMS: { value: BrandKey; label: string }[] = [
  { value: "fasomode", label: "Faso Mode" },
  { value: "royalshop", label: "Royal Shop" },
  { value: "mgs", label: "Plateforme MGS" },
];

function isBrandKey(value: string): value is BrandKey {
  return PLATFORMS.some((item) => item.value === value);
}

function isBranding(value: unknown): value is Branding {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Branding>;
  return (item.brand_key === "fasomode" || item.brand_key === "royalshop" || item.brand_key === "mgs")
    && typeof item.brand_name === "string"
    && typeof item.sender_name === "string"
    && (typeof item.reply_to_email === "string" || item.reply_to_email === null)
    && typeof item.subject === "string"
    && typeof item.heading === "string"
    && typeof item.body_text === "string"
    && typeof item.footer_text === "string"
    && (typeof item.logo_url === "string" || item.logo_url === null)
    && typeof item.primary_color === "string"
    && typeof item.accent_color === "string";
}

function messageErreur(status: number): string {
  if (status === 401) return "Votre session a expiré. Reconnectez-vous puis réessayez.";
  if (status === 403) return "Votre rôle ne permet pas de consulter ou modifier ces modèles.";
  return "Les modèles d’e-mails sont momentanément indisponibles.";
}

/**
 * Editeur des identites et modeles des courriels d'authentification.
 *
 * Les modèles sont lus et enregistrés par l'API protégée du centre de contrôle.
 * Le composant ne contient aucun secret et laisse le serveur verifier les droits.
 */
export function AdminAuthEmailBranding({ canManage }: { canManage: boolean }) {
  const [brand, setBrand] = useState<BrandKey>("fasomode");
  const [branding, setBranding] = useState<Branding | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSaved(false);
    void (async () => {
      try {
        const response = await fetch(
          `/api/admin/auth-email-branding?brand=${encodeURIComponent(brand)}`,
          { credentials: "same-origin", cache: "no-store", signal: controller.signal },
        );
        const payload = await response.json().catch(() => null) as { branding?: unknown } | null;
        if (!response.ok) {
          setError(messageErreur(response.status));
          return;
        }
        if (!payload || !isBranding(payload.branding)) {
          setError("Le modèle reçu est incomplet ou invalide.");
          return;
        }
        setBranding(payload.branding);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError("Impossible de charger le modèle. Vérifiez votre connexion puis réessayez.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [brand]);

  async function enregistrer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branding || !canManage || saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const response = await fetch("/api/admin/auth-email-branding", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...branding,
          tenant_id: "",
          reply_to_email: branding.reply_to_email ?? "",
          logo_url: branding.logo_url ?? "",
        }),
      });
      const payload = await response.json().catch(() => null) as { branding?: unknown } | null;
      if (!response.ok) {
        setError(messageErreur(response.status));
        return;
      }
      if (!payload || !isBranding(payload.branding)) {
        setError("Le serveur n’a pas confirmé l’enregistrement du modèle.");
        return;
      }
      setBranding(payload.branding);
      setSaved(true);
    } catch {
      setError("Impossible d’enregistrer le modèle. Vérifiez votre connexion puis réessayez.");
    } finally {
      setSaving(false);
    }
  }

  function modifier<K extends keyof Branding>(champ: K, valeur: Branding[K]) {
    setBranding((courant) => courant ? { ...courant, [champ]: valeur } : courant);
    setSaved(false);
  }

  const disabled = loading || saving || !branding || !canManage;

  return (
    <div className="console-page">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Modèles d’e-mails d’accès</h2>
            <p>Personnalisez les e-mails de connexion envoyés pour chaque plateforme.</p>
          </div>
          <label className={styles.plateforme}>
            Plateforme
            <select
              value={brand}
              onChange={(event) => {
                if (isBrandKey(event.target.value)) setBrand(event.target.value);
              }}
              disabled={saving}
            >
              {PLATFORMS.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
        </div>

        {loading ? <Squelette lignes={5} colonnes={2} /> : null}
        {error && <p className="notice warning" role="alert">{error}</p>}
        {saved && <p className="notice success" role="status">Modèle enregistré et utilisé pour les prochains e-mails.</p>}
        {!canManage && !loading && !error && (
          <p className="notice">Votre rôle permet de consulter les modèles, mais pas de les modifier.</p>
        )}

        {branding && (
          <form className={styles.formulaire} onSubmit={(event) => void enregistrer(event)}>
            <div className={styles.atelier}>
            <div className={styles.grille}>
              <label>
                Nom de la marque
                <input value={branding.brand_name} maxLength={80} required disabled={disabled}
                  onChange={(event) => modifier("brand_name", event.target.value)} />
              </label>
              <label>
                Nom de l’expéditeur
                <input value={branding.sender_name} maxLength={80} required disabled={disabled}
                  onChange={(event) => modifier("sender_name", event.target.value)} />
              </label>
              <label>
                E-mail de réponse (facultatif)
                <input type="email" value={branding.reply_to_email ?? ""} maxLength={254} disabled={disabled}
                  onChange={(event) => modifier("reply_to_email", event.target.value || null)} />
              </label>
              <label>
                Objet de l’e-mail
                <input value={branding.subject} maxLength={140} required disabled={disabled}
                  onChange={(event) => modifier("subject", event.target.value)} />
              </label>
              <label>
                Titre du message
                <input value={branding.heading} maxLength={120} required disabled={disabled}
                  onChange={(event) => modifier("heading", event.target.value)} />
              </label>
              <label>
                Adresse HTTPS du logo (facultatif)
                <input type="url" value={branding.logo_url ?? ""} maxLength={2048} disabled={disabled}
                  onChange={(event) => modifier("logo_url", event.target.value || null)} />
              </label>
              <label className={styles.large}>
                Texte du message
                <textarea value={branding.body_text} maxLength={800} rows={4} required disabled={disabled}
                  onChange={(event) => modifier("body_text", event.target.value)} />
              </label>
              <label className={styles.large}>
                Signature
                <input value={branding.footer_text} maxLength={240} required disabled={disabled}
                  onChange={(event) => modifier("footer_text", event.target.value)} />
              </label>
              <label>
                Couleur principale
                <input type="color" value={branding.primary_color} disabled={disabled}
                  onChange={(event) => modifier("primary_color", event.target.value.toUpperCase())} />
              </label>
              <label>
                Couleur d’accent
                <input type="color" value={branding.accent_color} disabled={disabled}
                  onChange={(event) => modifier("accent_color", event.target.value.toUpperCase())} />
              </label>
            </div>

            <aside className={styles.apercu} aria-label="Aperçu du message">
              {branding.logo_url && (
                // eslint-disable-next-line @next/next/no-img-element -- Le logo est une URL configurable par plateforme.
                <img src={branding.logo_url} alt="" />
              )}
              <p className={styles.marque}>{branding.brand_name}</p>
              <h3 style={{ color: branding.primary_color }}>{branding.heading}</h3>
              <p>{branding.body_text}</p>
              <span style={{ borderColor: branding.accent_color }}>Code OTP et lien de connexion</span>
              <small>{branding.footer_text}</small>
            </aside>
            </div>

            {canManage && (
              <div className={styles.actions}>
                <button type="submit" disabled={disabled}>
                  {saving ? "Enregistrement…" : "Enregistrer le modèle"}
                </button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
