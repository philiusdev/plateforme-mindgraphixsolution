"use client";

import { useRef, useEffect, useState } from "react";

import { KpiCard, Squelette, Timeline, EtatVide, type EntreeTimeline } from "@/components/ui";
import { formaterMontant } from "@/lib/agency-shared-contract";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import styles from "./accueil.module.css";
import type { Facturation } from "../admin-billing";
import { nombre, ratioSitesJoignables } from "./affichage";
import { SantePlateforme } from "./sante-plateforme";
import type { Mesures, Tab } from "./contrat";

type EntreeJournal = {
  id: string;
  at: string;
  acteur: string;
  action: string;
  cible: string;
};

function humaniser(valeur: string): string {
  return valeur.replace(/[_-]+/g, " ").trim().replace(/^./, (lettre) => lettre.toLocaleUpperCase("fr-FR"));
}

function lireEntreesJournal(valeur: unknown): EntreeJournal[] {
  if (!valeur || typeof valeur !== "object" || !("entrees" in valeur) || !Array.isArray(valeur.entrees)) {
    throw new Error("Le journal a renvoyé une réponse illisible.");
  }
  return valeur.entrees.map((entree: unknown) => {
    if (!entree || typeof entree !== "object") {
      throw new Error("Le journal a renvoyé une entrée illisible.");
    }
    const ligne = entree as Record<string, unknown>;
    if (
      (typeof ligne.id !== "string" && typeof ligne.id !== "number") ||
      typeof ligne.at !== "string" ||
      typeof ligne.acteur !== "string" ||
      typeof ligne.action !== "string" ||
      typeof ligne.cible !== "string"
    ) {
      throw new Error("Le journal a renvoyé une entrée illisible.");
    }
    return {
      id: String(ligne.id),
      at: ligne.at,
      acteur: ligne.acteur,
      action: ligne.action,
      cible: ligne.cible,
    };
  });
}

export function AccueilConsole({
  destinations,
  role,
  mesures,
  facturation,
  facturationLue,
  actualisation,
  onNaviguer,
  onReessayer,
  onExporterRapport,
}: {
  destinations: { id: Tab; label: string; group: string }[];
  role: NiveauAdministration;
  mesures: Mesures | null;
  facturation: Facturation | null | undefined;
  facturationLue: boolean;
  actualisation: boolean;
  onNaviguer: (tab: Tab) => void;
  onReessayer: () => void;
  onExporterRapport?: () => void;
}) {
  const voirClients = roleAutorisePermission(role, "clients.view");
  const voirSites = roleAutorisePermission(role, "sites.view");
  const voirSupport = roleAutorisePermission(role, "support.view");
  const voirFacturation = roleAutorisePermission(role, "billing.view");
  const voirJournal = destinations.some(({ id }) => id === "journal");
  const [entrees, setEntrees] = useState<EntreeJournal[] | null>(null);
  const [erreurJournal, setErreurJournal] = useState(false);
  const [nouvelEssai, setNouvelEssai] = useState(0);
  const [derniereActualisation, setDerniereActualisation] = useState<Date | null>(null);
  const chargementPrecedent = useRef(actualisation);

  useEffect(() => {
    if (chargementPrecedent.current && !actualisation) {
      setDerniereActualisation(new Date());
    }
    chargementPrecedent.current = actualisation;
  }, [actualisation]);

  useEffect(() => {
    if (!voirJournal) return;
    const controleur = new AbortController();
    let actif = true;

    void fetch("/api/admin/journal?page=1&taille=5", { signal: controleur.signal })
      .then(async (reponse) => {
        if (!reponse.ok) throw new Error("Lecture indisponible.");
        return lireEntreesJournal(await reponse.json());
      })
      .then((lignes) => {
        if (actif) setEntrees(lignes);
      })
      .catch((erreur: unknown) => {
        if (actif && !(erreur instanceof DOMException && erreur.name === "AbortError")) {
          setErreurJournal(true);
        }
      });

    return () => {
      actif = false;
      controleur.abort();
    };
  }, [voirJournal, nouvelEssai]);

  const activite: EntreeTimeline[] = (entrees ?? []).map((entree) => ({
    id: entree.id,
    titre: humaniser(entree.action),
    date: entree.at,
    description: `${entree.acteur} · ${humaniser(entree.cible)}`,
  }));
  const raccourcis = destinations.filter(({ id }) => id !== "home");
  const ticketsOuverts = mesures?.open_tickets ?? null;
  const sitesInjoignables = voirSites ? mesures?.unreachable_sites ?? null : null;
  const facturesImpayees = facturationLue && facturation?.disponible
    ? facturation.factures_impayees_pagination.total
    : null;
  const revenuMensuel = facturationLue && facturation?.disponible
    ? formaterMontant(facturation.revenu_mensuel_cents, facturation.reglage?.default_currency)
    : facturationLue
      ? "Non configuré"
      : "—";
  const impayesLibelle = facturationLue
    ? facturation?.disponible
      ? nombre(facturesImpayees)
      : "Non configuré"
    : "—";

  // Score de santé synthétique
  let scoreSante = 100;
  if (mesures) {
    const totalSites = (mesures.live_sites ?? 0) + (mesures.unreachable_sites ?? 0);
    if (mesures.unreachable_sites && totalSites > 0) {
      scoreSante -= Math.round((mesures.unreachable_sites / totalSites) * 50);
    }
    if (mesures.open_tickets) {
      scoreSante -= Math.min(25, mesures.open_tickets * 5);
    }
  }
  scoreSante = Math.max(0, Math.min(100, scoreSante));

  return (
    <section className={styles.accueil} aria-labelledby="titre-accueil">
      <header>
        <p className="eyebrow">VUE D’ENSEMBLE</p>
        <h2 id="titre-accueil">Votre activité, au même endroit.</h2>
        <p className="muted">
          Les chiffres affichés proviennent des données accessibles à votre rôle. Les suivis non disponibles
          restent signalés comme tels.
        </p>
      </header>

      {/* Bannière de santé globale de la plateforme */}
      <div className={styles.banniereSante}>
        <div className={styles.santeScoreBox}>
          <span className={styles.santePourcentage}>{scoreSante}%</span>
          <span className={styles.santeLibelle}>Santé</span>
        </div>
        <div className={styles.santeDetails}>
          <p className={styles.santeTitre}>
            {scoreSante >= 90
              ? "Tous les systèmes opérationnels"
              : scoreSante >= 60
              ? "Attention requise sur certains services"
              : "Incident ou dégradation constatée"}
          </p>
          <p className={styles.santeDescription}>
            {sitesInjoignables && sitesInjoignables > 0
              ? `${sitesInjoignables} site(s) injoignable(s). `
              : "Tous les sites mesurés répondent. "}
            {ticketsOuverts && ticketsOuverts > 0
              ? `${ticketsOuverts} ticket(s) ouvert(s) à traiter.`
              : "Aucun ticket en attente."}
          </p>
        </div>
        {onExporterRapport && (
          <button
            className="button-secondary"
            type="button"
            onClick={onExporterRapport}
            title="Télécharger l'instantané de santé de la plateforme au format JSON">
            Rapport complet (JSON)
          </button>
        )}
      </div>

      {/* Raccourcis d'actions immédiates */}
      <section className={styles.actionsRapides} aria-label="Actions rapides">
        <div className={styles.titreActionsRapides}>
          <p className="eyebrow">ACTIONS IMMÉDIATES</p>
        </div>
        <div className={styles.grilleActionsRapides}>
          {voirSites && (
            <button
              type="button"
              className={styles.boutonActionRapide}
              onClick={() => onNaviguer("sites")}>
              <span className={styles.iconeActionRapide} aria-hidden="true">🌐</span>
              <div>
                <strong>Gérer les sites</strong>
                <small>Disponibilité, domaines, clés</small>
              </div>
            </button>
          )}
          {roleAutorisePermission(role, "platform_admins.manage") && (
            <button
              type="button"
              className={styles.boutonActionRapide}
              onClick={() => onNaviguer("registre")}>
              <span className={styles.iconeActionRapide} aria-hidden="true">👥</span>
              <div>
                <strong>Accès plateforme</strong>
                <small>Rôles et membres MGS</small>
              </div>
            </button>
          )}
          {roleAutorisePermission(role, "announcements.view") && (
            <button
              type="button"
              className={styles.boutonActionRapide}
              onClick={() => onNaviguer("announcements")}>
              <span className={styles.iconeActionRapide} aria-hidden="true">📢</span>
              <div>
                <strong>Publier une annonce</strong>
                <small>Communication aux boutiques</small>
              </div>
            </button>
          )}
          {voirSupport && (
            <button
              type="button"
              className={styles.boutonActionRapide}
              onClick={() => onNaviguer("support")}>
              <span className={styles.iconeActionRapide} aria-hidden="true">🎫</span>
              <div>
                <strong>File support</strong>
                <small>{ticketsOuverts ?? 0} ticket(s) en attente</small>
              </div>
            </button>
          )}
          {voirFacturation && (
            <button
              type="button"
              className={styles.boutonActionRapide}
              onClick={() => onNaviguer("billing")}>
              <span className={styles.iconeActionRapide} aria-hidden="true">💳</span>
              <div>
                <strong>Facturation</strong>
                <small>{impayesLibelle} impayé(s)</small>
              </div>
            </button>
          )}
        </div>
      </section>

      {derniereActualisation && (
        <p className="muted" style={{ fontSize: 12, margin: "0 0 8px" }} role="status" aria-live="polite">
          Dernière actualisation : {derniereActualisation.toLocaleTimeString("fr-FR")}
        </p>
      )}
      <section className={styles.indicateurs} aria-label="Indicateurs disponibles">
        {voirClients && (
          <KpiCard libelle="Clients actifs" valeur={nombre(mesures?.active_tenants ?? null)} />
        )}
        {voirSites && (
          <KpiCard
            libelle="Sites en service"
            valeur={nombre(mesures?.live_sites ?? null)}
            precision="au dernier test"
            action={{ libelle: "Voir les sites", declencher: () => onNaviguer("sites") }}
          />
        )}
        {voirSites && (
          <KpiCard
            libelle="Échéances des domaines"
            valeur="Suivi actif"
            precision="Dates à renseigner dans Sites · alertes à 30 jours"
            action={{ libelle: "Gérer les domaines", declencher: () => onNaviguer("sites") }}
          />
        )}
        {voirSupport && (
          <KpiCard
            libelle="Tickets ouverts"
            valeur={nombre(ticketsOuverts ?? null)}
            action={{ libelle: "Voir les tickets", declencher: () => onNaviguer("support") }}
          />
        )}
        {voirFacturation && (
          <>
            <KpiCard
              libelle="Factures impayées"
              valeur={impayesLibelle}
              precision={facturationLue && !facturation?.disponible ? "Module de facturation non disponible" : undefined}
              action={facturation?.disponible ? { libelle: "Voir les factures", declencher: () => onNaviguer("billing") } : undefined}
            />
            <KpiCard
              libelle="Revenus du mois"
              valeur={revenuMensuel}
              precision={facturationLue && !facturation?.disponible ? "Module de facturation non disponible" : undefined}
            />
          </>
        )}
      </section>

      <div className={styles.panneaux}>
        {(voirSites || voirSupport || voirFacturation) && (
          <section className={styles.panneau} aria-labelledby="titre-a-traiter">
            <div className={styles.entetePanneau}>
              <div>
                <p className="eyebrow">PRIORITÉS</p>
                <h3 id="titre-a-traiter">À traiter</h3>
              </div>
            </div>
            <ul className={styles.actions}>
              {voirSites && sitesInjoignables === null && (
                <li>
                  <span>La disponibilité des sites est indisponible.</span>
                  <button type="button" onClick={onReessayer} disabled={actualisation}>Réessayer</button>
                </li>
              )}
              {voirSites && sitesInjoignables !== null && sitesInjoignables > 0 && (
                <li>
                  <span>{nombre(sitesInjoignables)} site(s) injoignable(s)</span>
                  <button type="button" onClick={() => onNaviguer("sites")}>Examiner les sites</button>
                </li>
              )}
              {voirSites && sitesInjoignables === 0 && (
                <li><span>Aucun site n’est actuellement signalé injoignable.</span></li>
              )}
              {voirSupport && ticketsOuverts === null && (
                <li>
                  <span>La mesure des tickets est indisponible.</span>
                  <button type="button" onClick={onReessayer} disabled={actualisation}>Réessayer</button>
                </li>
              )}
              {voirSupport && ticketsOuverts !== null && ticketsOuverts > 0 && (
                <li>
                  <span>{nombre(ticketsOuverts)} ticket(s) ouvert(s)</span>
                  <button type="button" onClick={() => onNaviguer("support")}>Ouvrir les tickets</button>
                </li>
              )}
              {voirSupport && ticketsOuverts === 0 && (
                <li><span>Aucun ticket ouvert.</span></li>
              )}
              {voirFacturation && !facturationLue && (
                <li><span>Lecture des factures en cours…</span></li>
              )}
              {voirFacturation && facturationLue && !facturation?.disponible && (
                <li><span>Facturation non configurée dans la base.</span></li>
              )}
              {voirFacturation && facturation?.disponible && facturesImpayees !== null && facturesImpayees > 0 && (
                <li>
                  <span>{nombre(facturesImpayees)} facture(s) impayée(s)</span>
                  <button type="button" onClick={() => onNaviguer("billing")}>Ouvrir la facturation</button>
                </li>
              )}
              {voirFacturation && facturation?.disponible && facturesImpayees === 0 && (
                <li><span>Aucune facture impayée.</span></li>
              )}
            </ul>
          </section>
        )}

        {voirJournal && (
          <section className={styles.panneau} aria-labelledby="titre-activite">
            <div className={styles.entetePanneau}>
              <div>
                <p className="eyebrow">DERNIÈRES ACTIONS</p>
                <h3 id="titre-activite">Activité récente</h3>
              </div>
              <button type="button" onClick={() => onNaviguer("journal")}>Ouvrir le journal</button>
            </div>
            {erreurJournal ? (
              <div className={styles.etatErreur} role="alert">
                <p>Le journal est momentanément indisponible.</p>
                <button
                  type="button"
                  onClick={() => {
                    setEntrees(null);
                    setErreurJournal(false);
                    setNouvelEssai((valeur) => valeur + 1);
                  }}>
                  Réessayer
                </button>
              </div>
            ) : entrees === null ? (
              <Squelette lignes={4} colonnes={2} />
            ) : activite.length ? (
              <Timeline items={activite} label="Activité récente de la plateforme" />
            ) : (
              <EtatVide titre="Aucune activité enregistrée." description="Les actions récentes apparaîtront ici." />
            )}
          </section>
        )}
      </div>

      <nav className={styles.raccourcis} aria-label="Accès rapides aux domaines">
        {raccourcis.map(({ id, label, group }) => (
          <button
            className={styles.raccourci}
            key={id}
            type="button"
            onClick={() => onNaviguer(id)}
            aria-label={`Ouvrir ${label}`}>
            <span className={styles.domaine}>{group}</span>
            <strong>{label}</strong>
            <span className={styles.description}>{DESCRIPTIONS[id] ?? "Ouvrir cette section."}</span>
            <span className={styles.action} aria-hidden="true">Ouvrir la section →</span>
          </button>
        ))}
      </nav>

      {voirSites && <SantePlateforme />}
    </section>
  );
}

const DESCRIPTIONS: Partial<Record<Tab, string>> = {
  sites: "Consulter l’état des sites, les dépôts reliés et les déploiements.",
  support: "Traiter les tickets et demandes commerciales.",
  commerce: "Consulter les boutiques rattachées aux espaces clients.",
  admins: "Gérer les accès des membres aux espaces clients.",
  client_activity: "Consulter l’activité client actuellement collectée.",
  billing: "Consulter les abonnements et factures disponibles.",
  agency: "Gérer les prestations et les demandes de l’agence.",
  vitrine: "Mettre à jour le contenu public de l’agence.",
  announcements: "Gérer les annonces destinées aux sites.",
  journal: "Consulter les changements enregistrés dans le journal.",
  security: "Consulter les appels API acceptés et les identifiants de sites.",
  registre: "Gérer les comptes et rôles de la plateforme.",
};
