"use client";

import { useEffect, useState } from "react";

import { Badge, EtatVide, Squelette } from "@/components/ui";

import { displayDate, nombre } from "./affichage";
import {
  appliquerAcquittement,
  etatAlerteMonitoring,
  libelleFenetreMonitoring,
  normaliserMonitoring,
  peutAcquitterAlerte,
  tauxErreursAffichage,
  type AlerteMonitoring,
  type MonitoringSite,
} from "@/lib/site-monitoring";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import styles from "./panneau-site-monitoring.module.css";

/**
 * Monitoring recent d'un site, dans l'onglet Sante de sa fiche.
 *
 * Lecture seule via le relais console `monitoring` (permission
 * `sites.view`, fenetre de 60 minutes rendue par le service), plus
 * l'acquittement des alertes via le relais `monitoring/alertes/:type`
 * (`sites.manage` + code personnel, rejeu par
 * `fetchAvecReauthentification`). Un echec degrade en message explicite
 * avec reessai — jamais en zeros. Une alerte acquittee reste affichee
 * avec son etat et sa date, miroir de l'acquittement persiste cote service.
 */
export function PanneauSiteMonitoring({
  siteId,
  peutAcquitter,
}: {
  siteId: string;
  peutAcquitter: boolean;
}) {
  const [donnees, setDonnees] = useState<MonitoringSite | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);
  const [acquittementEnCours, setAcquittementEnCours] = useState<string | null>(null);
  const [erreurAction, setErreurAction] = useState<string | null>(null);
  const [infoAction, setInfoAction] = useState<string | null>(null);

  useEffect(() => {
    const controleur = new AbortController();
    async function charger() {
      setChargement(true);
      setErreur(null);
      try {
        const reponse = await fetch(
          `/api/admin/sites/${encodeURIComponent(siteId)}/monitoring`,
          { credentials: "same-origin", cache: "no-store", signal: controleur.signal },
        );
        const corps = (await reponse.json().catch(() => null)) as unknown;
        const normalise = reponse.ok ? normaliserMonitoring(corps) : null;
        if (!normalise) {
          throw new Error(
            corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string"
              ? corps.error
              : "Le monitoring de ce site est indisponible.",
          );
        }
        setDonnees(normalise);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "Le monitoring de ce site est indisponible.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }
    void charger();
    return () => controleur.abort();
  }, [siteId, tentative]);

  async function acquitter(alerte: AlerteMonitoring) {
    if (acquittementEnCours || !peutAcquitterAlerte(alerte, peutAcquitter)) return;
    setAcquittementEnCours(alerte.type);
    setErreurAction(null);
    setInfoAction(null);
    try {
      const reponse = await fetchAvecReauthentification(
        `/api/admin/sites/${encodeURIComponent(siteId)}/monitoring/alertes/${encodeURIComponent(alerte.type)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
      );
      // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
      if (estAnnulationStepUp(reponse)) return;
      const corps = (await reponse.json().catch(() => null)) as unknown;
      if (!reponse.ok) {
        throw new Error(
          corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string"
            ? corps.error
            : "L’acquittement de l’alerte a échoué.",
        );
      }
      const maj = donnees ? appliquerAcquittement(donnees, alerte.type, corps) : null;
      if (maj) {
        setDonnees(maj);
      } else {
        // Reponse sans l'etat exploitable : le service reste seul juge.
        setTentative((valeur) => valeur + 1);
      }
      setInfoAction("Alerte acquittée.");
    } catch (cause) {
      setErreurAction(cause instanceof Error ? cause.message : "L’acquittement de l’alerte a échoué.");
    } finally {
      setAcquittementEnCours(null);
    }
  }

  const fenetre = donnees ? libelleFenetreMonitoring(donnees.fenetre_minutes) : "60 min";
  const alertesEnAttente = donnees?.alertes.some((alerte) => !alerte.acquittee) ?? false;

  return (
    <section className={styles.panneau} aria-labelledby="fiche-monitoring">
      <div>
        <h4 id="fiche-monitoring">Monitoring · {fenetre}</h4>
        <p className="muted">
          Requêtes reçues par la plateforme pour ce site sur les {fenetre} récentes, et alertes dérivées de ces appels.
        </p>
      </div>

      {chargement && !donnees ? <Squelette lignes={3} /> : null}

      {erreur ? (
        <div>
          <p className="notice error" role="alert">
            {erreur} Le monitoring est indisponible pour le moment ; le reste de la fiche n’est pas affecté.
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

      {erreurAction ? (
        <p className="notice error" role="alert">{erreurAction}</p>
      ) : null}
      {infoAction ? (
        <p className="notice success" role="status">{infoAction}</p>
      ) : null}

      {donnees ? (
        <>
          <dl className={styles.totaux}>
            <div>
              <dt>Requêtes ({fenetre})</dt>
              <dd>{nombre(donnees.requetes)}</dd>
            </div>
            <div>
              <dt>Erreurs</dt>
              <dd>{nombre(donnees.erreurs)}</dd>
            </div>
            <div>
              <dt>Taux d’erreur</dt>
              <dd>{tauxErreursAffichage(donnees.requetes, donnees.erreurs)}</dd>
            </div>
            {donnees.dernier_appel !== undefined ? (
              <div>
                <dt>Dernier appel</dt>
                <dd>{displayDate(donnees.dernier_appel)}</dd>
              </div>
            ) : null}
          </dl>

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

          <div>
            <h5>Alertes</h5>
            {donnees.alertes.length === 0 ? (
              <EtatVide titre="Aucune alerte sur cette fenêtre." />
            ) : (
              <ul className={styles.alertes}>
                {donnees.alertes.map((alerte) => {
                  const etat = etatAlerteMonitoring(alerte);
                  const enCours = acquittementEnCours === alerte.type;
                  return (
                    <li key={alerte.type} className={styles.alerte}>
                      <div className={styles.alerteTexte}>
                        <strong><code>{alerte.type}</code></strong>
                        <span>{alerte.message}</span>
                        <small>
                          {displayDate(alerte.date)}
                          {alerte.acquittee
                            ? ` · Acquittée le ${displayDate(alerte.acquittee_le)}`
                            : ""}
                        </small>
                      </div>
                      <div className={styles.alerteActions}>
                        <Badge ton={etat.ton}>{etat.libelle}</Badge>
                        {peutAcquitterAlerte(alerte, peutAcquitter) ? (
                          <button
                            type="button"
                            className={styles.action}
                            disabled={enCours || acquittementEnCours !== null}
                            onClick={() => void acquitter(alerte)}>
                            {enCours ? "Acquittement…" : "Acquitter"}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {!peutAcquitter && alertesEnAttente ? (
              <p className="muted">
                Lecture seule : l’acquittement des alertes exige le droit de gestion des sites (sites.manage), avec confirmation par code personnel.
              </p>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
