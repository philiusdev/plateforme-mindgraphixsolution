"use client";

import { useEffect, useState } from "react";

import { EtatVide, Squelette } from "@/components/ui";

import { compter, displayDate, nombre } from "./affichage";
import { contenuCsvAnalyticsSite, nomBaseFichierCsvAnalyticsSite } from "./export-analytics-site";
import { televerserCsv } from "./export-csv";
import { raisonDepuisErreur } from "./raison-erreur";
import styles from "./panneau-site-analytics.module.css";

/**
 * Analytics d'appels d'un site, dans l'onglet Santé de sa fiche.
 *
 * Lecture seule via le relais console `analytics` (permission
 * `sites.view`, fenetres 7/30/90 jours). Le graphique est un simple
 * faisceau de barres CSS : aucune bibliotheque nouvelle, et l'absence
 * de donnees se dit au lieu de dessiner du vide. Un echec du service
 * degrade en message explicite avec reessai — jamais en zeros.
 *
 * L'export CSV telecharge les donnees deja affichees (periode affichee),
 * sans nouvel appel : il est desactive tant qu'aucune donnee n'est chargee.
 */

type SerieAnalytics = { date: string; requetes: number; erreurs: number };
type EndpointAnalytics = { endpoint: string; requetes: number; erreurs: number };
type AnalyticsSite = {
  site_id: string;
  jours: number;
  series: SerieAnalytics[];
  par_endpoint: EndpointAnalytics[];
  dernier_appel: string | null;
  total_requetes: number;
  total_erreurs: number;
};

const FENETRES = [7, 30, 90] as const;

export function PanneauSiteAnalytics({ siteId }: { siteId: string }) {
  const [jours, setJours] = useState<(typeof FENETRES)[number]>(30);
  const [donnees, setDonnees] = useState<AnalyticsSite | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);

  useEffect(() => {
    const controleur = new AbortController();
    async function charger() {
      setChargement(true);
      setErreur(null);
      try {
        const reponse = await fetch(
          `/api/admin/sites/${encodeURIComponent(siteId)}/analytics?jours=${jours}`,
          { credentials: "same-origin", cache: "no-store", signal: controleur.signal },
        );
        const corps = (await reponse.json().catch(() => null)) as AnalyticsSite | { error?: unknown } | null;
        if (!reponse.ok || !corps || !("series" in corps) || !Array.isArray(corps.series)) {
          throw new Error(
            corps && "error" in corps && typeof corps.error === "string"
              ? corps.error
              : "Les analytics de ce site sont indisponibles.",
          );
        }
        setDonnees(corps);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(raisonDepuisErreur(cause, "Les analytics de ce site sont indisponibles."));
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }
    void charger();
    return () => controleur.abort();
  }, [siteId, jours, tentative]);

  const maximum = donnees?.series.reduce((max, jour) => Math.max(max, jour.requetes), 0) ?? 0;

  // Exportable seulement quand les valeurs affichees sont celles chargees
  // pour la fenetre courante : ni pendant un chargement (les anciennes
  // valeurs ne sont plus celles de la fenetre choisie), ni en erreur
  // (le panneau affiche alors le message, pas les series), ni sans ligne.
  const peutExporter =
    !chargement &&
    !erreur &&
    donnees !== null &&
    (donnees.series.length > 0 || donnees.par_endpoint.length > 0);

  function exporterCsv() {
    if (!peutExporter || !donnees) return;
    televerserCsv(
      contenuCsvAnalyticsSite(donnees),
      nomBaseFichierCsvAnalyticsSite(siteId),
    );
  }

  return (
    <section className={styles.panneau} aria-labelledby="fiche-analytics">
      <div className={styles.entete}>
        <div>
          <h4 id="fiche-analytics">Analytics d’appels</h4>
          <p className="muted">Requêtes reçues par la plateforme pour ce site, par jour.</p>
        </div>
        <div className={styles.enteteActions}>
          <button
            type="button"
            className={styles.action}
            disabled={!peutExporter}
            onClick={exporterCsv}>
            Exporter la période affichée en CSV
          </button>
          <label className={styles.fenetre}>
            <span>Fenêtre</span>
            <select
              value={jours}
              onChange={(evenement) => setJours(Number(evenement.target.value) as (typeof FENETRES)[number])}
              aria-label="Fenêtre d’analyse en jours">
              {FENETRES.map((fenetre) => (
                <option key={fenetre} value={fenetre}>
                  {fenetre} jours
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {chargement && !donnees ? <Squelette lignes={3} /> : null}

      {erreur ? (
        <div>
          <p className="notice error" role="alert">
            {erreur} Les analytics sont indisponibles pour le moment ; le reste de la fiche n’est pas affecté.
          </p>
          <button
            type="button"
            className={styles.action}
            disabled={chargement}
            onClick={() => setTentative((valeur) => valeur + 1)}>
            Réessayer
          </button>
        </div>
      ) : null}

      {!erreur && donnees ? (
        <>
          <dl className={styles.totaux}>
            <div>
              <dt>Requêtes ({donnees.jours} jours)</dt>
              <dd>{nombre(donnees.total_requetes)}</dd>
            </div>
            <div>
              <dt>Erreurs</dt>
              <dd>{nombre(donnees.total_erreurs)}</dd>
            </div>
            <div>
              <dt>Dernier appel</dt>
              <dd>{displayDate(donnees.dernier_appel)}</dd>
            </div>
          </dl>

          {donnees.series.length === 0 ? (
            <EtatVide titre="Aucun appel enregistré sur cette fenêtre." />
          ) : (
            <>
              <div className={styles.graphique} role="img" aria-label={`Requêtes par jour sur ${donnees.jours} jours, maximum ${nombre(maximum)} par jour`}>
                {donnees.series.map((jour) => (
                  <div key={jour.date} className={styles.colonne} title={`${jour.date} : ${compter(jour.requetes, "requête", "requêtes")}, ${compter(jour.erreurs, "erreur", "erreurs")}`}>
                    <div
                      className={styles.barreRequetes}
                      style={{ height: `${maximum > 0 ? Math.max(2, Math.round((jour.requetes / maximum) * 100)) : 0}%` }}
                    />
                    <div
                      className={styles.barreErreurs}
                      style={{ height: `${maximum > 0 ? Math.max(jour.erreurs > 0 ? 2 : 0, Math.round((jour.erreurs / maximum) * 100)) : 0}%` }}
                    />
                    <span className={styles.dateColonne}>{jour.date.slice(5)}</span>
                  </div>
                ))}
              </div>
              <p className="muted">
                Barre pleine : requêtes du jour. Barre fine : erreurs du jour. Survolez une colonne pour le détail.
              </p>
            </>
          )}

          {donnees.par_endpoint.length > 0 ? (
            <table className={styles.tableau}>
              <thead>
                <tr>
                  <th scope="col">Point d’accès</th>
                  <th scope="col">Requêtes</th>
                  <th scope="col">Erreurs</th>
                </tr>
              </thead>
              <tbody>
                {donnees.par_endpoint.map((ligne) => (
                  <tr key={ligne.endpoint}>
                    <td><code>{ligne.endpoint}</code></td>
                    <td>{nombre(ligne.requetes)}</td>
                    <td>{nombre(ligne.erreurs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">Aucun point d’accès appelé sur cette fenêtre.</p>
          )}
        </>
      ) : null}
    </section>
  );
}
