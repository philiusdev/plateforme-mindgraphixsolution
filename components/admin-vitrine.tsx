"use client";

import { useEffect, useState, type ChangeEvent } from "react";

import styles from "./admin-vitrine.module.css";

type ReponseContenu = {
  content?: unknown;
  updated_at?: unknown;
  updated_by?: unknown;
  source?: unknown;
  error?: unknown;
};

function objet(valeur: unknown): valeur is Record<string, unknown> {
  return Boolean(valeur && typeof valeur === "object" && !Array.isArray(valeur));
}

export function AdminVitrine() {
  const [json, setJson] = useState("");
  const [chargement, setChargement] = useState(true);
  const [enregistrement, setEnregistrement] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [urlImage, setUrlImage] = useState("");
  const [info, setInfo] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);

  async function relire() {
    setChargement(true);
    setErreur(null);
    try {
      const response = await fetch("/api/admin/agency/vitrine", { cache: "no-store" });
      const resultat = await response.json().catch(() => null) as ReponseContenu | null;
      if (!response.ok || !objet(resultat?.content)) {
        setErreur(typeof resultat?.error === "string"
          ? resultat.error
          : "Le contenu actuel de la vitrine n’a pas pu être chargé.");
        return;
      }
      setJson(JSON.stringify(resultat.content, null, 2));
      setSource(resultat.source === "enregistre" ? "Contenu publié enregistré" : "Valeurs actuelles du site");
      setInfo(null);
    } catch {
      setErreur("La vitrine n’a pas pu être jointe. Vérifiez la connexion puis réessayez.");
    } finally {
      setChargement(false);
    }
  }

  useEffect(() => {
    const initialisation = window.setTimeout(() => void relire(), 0);
    return () => window.clearTimeout(initialisation);
  }, []);

  async function enregistrer() {
    setEnregistrement(true);
    setErreur(null);
    setInfo(null);
    let content: unknown;
    try {
      content = JSON.parse(json);
    } catch {
      setErreur("Le document contient une erreur JSON. Corrigez-la avant de publier.");
      setEnregistrement(false);
      return;
    }
    if (!objet(content)) {
      setErreur("Le document complet doit être un objet JSON.");
      setEnregistrement(false);
      return;
    }

    try {
      const response = await fetch("/api/admin/agency/vitrine", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const resultat = await response.json().catch(() => null);
      if (!response.ok || resultat?.ok !== true) {
        setErreur(typeof resultat?.error === "string" ? resultat.error : "Le contenu n’a pas été publié.");
        return;
      }
      setSource("Contenu publié enregistré");
      setInfo("Le contenu est enregistré. Le site public le récupérera sous 30 secondes.");
    } catch {
      setErreur("L’enregistrement a échoué. Vérifiez la connexion avant de réessayer.");
    } finally {
      setEnregistrement(false);
    }
  }

  async function envoyerImage(event: ChangeEvent<HTMLInputElement>) {
    const fichier = event.target.files?.[0];
    event.target.value = "";
    if (!fichier) return;

    setEnvoi(true);
    setErreur(null);
    setInfo(null);
    const donnees = new FormData();
    donnees.set("fichier", fichier);
    try {
      const response = await fetch("/api/admin/agency/vitrine/media", { method: "POST", body: donnees });
      const resultat = await response.json().catch(() => null);
      if (!response.ok || typeof resultat?.url !== "string") {
        setErreur(typeof resultat?.error === "string" ? resultat.error : "L’image n’a pas été envoyée.");
        return;
      }
      setUrlImage(resultat.url);
      setInfo("Image envoyée. Copiez son URL dans projects[].caseStudy.cover, puis publiez le document.");
    } catch {
      setErreur("L’envoi de l’image a échoué. Vérifiez la connexion puis réessayez.");
    } finally {
      setEnvoi(false);
    }
  }

  async function copierUrl() {
    try {
      await navigator.clipboard.writeText(urlImage);
      setInfo("URL de l’image copiée.");
    } catch {
      setErreur("La copie automatique est refusée par le navigateur. Sélectionnez et copiez l’URL.");
    }
  }

  return (
    <section className={`${styles.conteneur} panel`} aria-labelledby="vitrine-titre">
      <header className="panel-heading">
        <div>
          <h2 id="vitrine-titre">Contenu de la vitrine</h2>
          <p>
            Modifiez les textes, coordonnées, services, projets, équipe, méthode, questions
            et liens. Les pages légales restent inchangées ; les tarifs viennent de l’onglet
            Facturation.
          </p>
        </div>
        <div className={styles.actions}>
          <a className="button-secondary" href="https://mindgraphixsolution.vercel.app/" target="_blank" rel="noopener noreferrer">
            Prévisualiser le site
          </a>
          <button type="button" onClick={() => void relire()} disabled={chargement || enregistrement}>
            Recharger
          </button>
        </div>
      </header>

      {source ? <p className={styles.source}>{source}</p> : null}
      {erreur ? <p className="notice error" role="alert">{erreur}</p> : null}
      {info ? <p className="notice" role="status">{info}</p> : null}

      <div className={`${styles.media} panel-subsection`}>
        <h3>Images</h3>
        <label>
          Ajouter une image
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            onChange={(event) => void envoyerImage(event)}
            disabled={envoi}
          />
          <small>JPEG, PNG, WebP ou AVIF, maximum 5 Mo. Le fichier est contrôlé et stocké dans l’espace média public.</small>
        </label>
        {envoi ? <span role="status">Envoi de l’image…</span> : null}
        {urlImage ? (
          <div className={styles.urlImage}>
            <label htmlFor="vitrine-image-url">URL de l’image envoyée</label>
            <input id="vitrine-image-url" value={urlImage} readOnly onFocus={(event) => event.currentTarget.select()} />
            <button type="button" onClick={() => void copierUrl()}>Copier l’URL</button>
          </div>
        ) : null}
      </div>

      <label className={`${styles.editeur} panel-subsection`} htmlFor="vitrine-json">
        Document de contenu (JSON)
        <textarea
          id="vitrine-json"
          rows={28}
          spellCheck={false}
          value={json}
          onChange={(event) => setJson(event.target.value)}
          disabled={chargement || enregistrement}
          aria-busy={chargement}
        />
        <small>
          Conservez toutes les sections et les champs attendus. Le bouton « Recharger » restaure le
          dernier contenu enregistré ou les valeurs actuelles du site; l’enregistrement publie
          immédiatement. Limite : 250 Ko.
        </small>
      </label>

      <div className={styles.pied}>
        <button type="button" onClick={() => void enregistrer()} disabled={chargement || enregistrement || json.length === 0}>
          {enregistrement ? "Publication…" : "Enregistrer et publier"}
        </button>
      </div>
    </section>
  );
}
