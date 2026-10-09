"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Les donnees et l'etat de chargement
   proviennent de la requete reseau declenchee par les filtres, pas d'un calcul d'etat. */

import { useCallback, useEffect, useState } from "react";

import { EtatVide, Statistique } from "@/components/ui";

import styles from "./admin-securite.module.css";
import { displayDate, nombre } from "./admin/affichage";

type Acces = {
  id: number;
  endpoint: string;
  status: number;
  created_at: string;
  site_name: string;
  tenant_name: string;
};

type Reponse = {
  fenetre_jours: number;
  acces: {
    lignes: Acces[];
    pagination: { page: number; taille: number; total: number; pages: number };
  };
  identifiants: {
    actifs: number;
    revoques: number;
    historique: {
      created_at: string;
      rotated_at: string | null;
      revoked_at: string | null;
      site_name: string;
      tenant_name: string;
    }[];
  };
  portee: string;
};

export function AdminSecurite() {
  const [jours, setJours] = useState(7);
  const [page, setPage] = useState(1);
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [charge, setCharge] = useState(true);

  const charger = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/admin/securite?jours=${jours}&page=${page}&taille=25`, {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const payload = await response.json().catch(() => null) as Reponse | { error?: string } | null;
      if (!response.ok) {
        throw new Error(payload && "error" in payload ? payload.error : "La vue sécurité est indisponible.");
      }
      if (!payload || !("acces" in payload)) throw new Error("La réponse du centre de sécurité est invalide.");
      setDonnees(payload);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur(cause instanceof Error ? cause.message : "La vue sécurité est indisponible.");
    } finally {
      if (!signal.aborted) setCharge(false);
    }
  }, [jours, page]);

  useEffect(() => {
    const controller = new AbortController();
    void charger(controller.signal);
    return () => controller.abort();
  }, [charger]);

  return (
    <div className={styles.ecran}>
      <section className={styles.indicateurs} aria-label="Indicateurs de sécurité">
        <Statistique libelle={`Accès API authentifiés · ${jours} jours`} valeur={donnees ? nombre(donnees.acces.pagination.total) : "—"} />
        <Statistique libelle="Identifiants de site actifs" valeur={donnees ? nombre(donnees.identifiants.actifs) : "—"} />
        <Statistique libelle="Identifiants révoqués conservés" valeur={donnees ? nombre(donnees.identifiants.revoques) : "—"} />
      </section>

      <section className="panel">
        <h2>Cycle de vie des identifiants</h2>
        {donnees?.identifiants.historique.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Espace / site</th>
                  <th>Créé</th>
                  <th>État</th>
                  <th>Révocation / rotation</th>
                </tr>
              </thead>
              <tbody>
                {donnees.identifiants.historique.map((identifiant, index) => (
                  <tr key={`${identifiant.created_at}-${identifiant.site_name}-${index}`}>
                    <td>{identifiant.tenant_name} · {identifiant.site_name}</td>
                    <td>{displayDate(identifiant.created_at)}</td>
                    <td>{identifiant.revoked_at ? "Révoqué" : "Actif"}</td>
                    <td>{identifiant.revoked_at ? displayDate(identifiant.rotated_at ?? identifiant.revoked_at) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !charge ? (
          <EtatVide titre="Aucun identifiant de site enregistré." />
        ) : (
          <p role="status">Chargement du registre des identifiants…</p>
        )}
      </section>

      <section className="panel">
        <div className={styles.filtre}>
          <label>
            Période observée
            <select
              value={jours}
              disabled={charge}
              onChange={(event) => {
                setCharge(true);
                setErreur(null);
                setPage(1);
                setJours(Number(event.target.value));
              }}>
              <option value={1}>Dernières 24 heures</option>
              <option value={7}>7 derniers jours</option>
              <option value={30}>30 derniers jours</option>
            </select>
          </label>
        </div>
        <p className="muted">
          {donnees?.portee ?? "Les événements affichés proviennent uniquement des appels de site authentifiés."}
        </p>
        <p className="muted">Aucune clé, aucun secret, empreinte réseau ou contenu envoyé par le client n’est affiché ici.</p>
        {erreur && <p className="notice warning" role="alert">{erreur}</p>}

        {charge && !donnees ? (
          <p role="status">Chargement des événements de sécurité…</p>
        ) : donnees?.acces.lignes.length ? (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Espace / site</th>
                    <th>Endpoint</th>
                    <th>Journal</th>
                  </tr>
                </thead>
                <tbody>
                  {donnees.acces.lignes.map((ligne) => (
                    <tr key={ligne.id}>
                      <td>{displayDate(ligne.created_at)}</td>
                      <td>{ligne.tenant_name} · {ligne.site_name}</td>
                      <td className={styles.endpoint}>{ligne.endpoint}</td>
                      <td className={styles.statut}>{ligne.status === 202 ? "Authentifié · admis" : `Code ${ligne.status}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={styles.pagination}>
              <span className="muted">
                Page {donnees.acces.pagination.page} / {donnees.acces.pagination.pages} · {nombre(donnees.acces.pagination.total)} événements
              </span>
              <div>
                <button
                  type="button"
                  disabled={charge || page <= 1}
                  onClick={() => {
                    setCharge(true);
                    setErreur(null);
                    setPage((current) => Math.max(1, current - 1));
                  }}>
                  Précédent
                </button>{" "}
                <button
                  type="button"
                  disabled={charge || page >= donnees.acces.pagination.pages}
                  onClick={() => {
                    setCharge(true);
                    setErreur(null);
                    setPage((current) => Math.min(donnees.acces.pagination.pages, current + 1));
                  }}>
                  Suivant
                </button>
              </div>
            </div>
          </>
        ) : (
          !charge && <EtatVide titre="Aucun accès de site enregistré sur cette période." />
        )}
      </section>
    </div>
  );
}
