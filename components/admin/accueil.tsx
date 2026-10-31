"use client";

import { useRef, useEffect, useState } from "react";

import { Squelette, Timeline, EtatVide, type EntreeTimeline } from "@/components/ui";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import styles from "./accueil.module.css";
import type { Facturation } from "../admin-billing";
import { nombre } from "./affichage";
import { SantePlateforme } from "./sante-plateforme";
import { EnTeteConsole, GrilleKpi, KpiConsole } from "./console-ui";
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

function IconeAction({ type }: { type: "sites" | "registre" | "announcements" | "support" | "billing" }) {
  const trace = (() => {
    switch (type) {
      case "sites":
        return <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>;
      case "registre":
        return <><path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3z" /><path d="m9 12 2 2 4-4" /></>;
      case "announcements":
        return <><path d="m3 11 18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>;
      case "support":
        return <><path d="M20 15a3 3 0 0 1-3 3H8l-4 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v9z" /><path d="M8 9h8M8 13h5" /></>;
      case "billing":
        return <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h3" /></>;
    }
  })();
  return (
    <span className={styles.iconeActionRapide} aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">{trace}</svg>
    </span>
  );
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
  const ticketsOuverts = mesures?.open_tickets ?? null;
  const sitesInjoignables = voirSites ? mesures?.unreachable_sites ?? null : null;
  const facturesImpayees = facturationLue && facturation?.disponible
    ? facturation.factures_impayees_pagination.total
    : null;
  const impayesLibelle = facturationLue
    ? facturation?.disponible
      ? nombre(facturesImpayees)
      : "Non configuré"
    : "—";

  let scoreSante: number | null = mesures ? 100 : null;
  if (mesures && scoreSante !== null) {
    const totalSites = (mesures.live_sites ?? 0) + (mesures.unreachable_sites ?? 0);
    if (mesures.unreachable_sites && totalSites > 0) {
      scoreSante -= Math.round((mesures.unreachable_sites / totalSites) * 50);
    }
    if (mesures.open_tickets) {
      scoreSante -= Math.min(25, mesures.open_tickets * 5);
    }
    scoreSante = Math.max(0, Math.min(100, scoreSante));
  }
  const santeTitre =
    scoreSante === null
      ? "Mesures en cours"
      : scoreSante >= 90
        ? "Tous les systèmes opérationnels"
        : scoreSante >= 60
          ? "Attention requise sur certains services"
          : "Incident ou dégradation constatée";
  const santeDescription =
    scoreSante === null
      ? "Les mesures de la plateforme ne sont pas encore disponibles."
      : `${sitesInjoignables && sitesInjoignables > 0 ? `${sitesInjoignables} site(s) injoignable(s). ` : "Tous les sites mesurés répondent. "}${ticketsOuverts && ticketsOuverts > 0 ? `${ticketsOuverts} ticket(s) ouvert(s) à traiter.` : "Aucun ticket en attente."}`;

  return (
    <section className={styles.accueil} aria-label="Vue d’ensemble">
      <EnTeteConsole
        surtitre="Console · Accueil"
        titre="Vue d’ensemble"
        description="L’état de la plateforme, les priorités du jour et les raccourcis vers les espaces de travail."
      />
      <GrilleKpi auto>
        <KpiConsole
          icone="espaces"
          ton="bleu"
          libelle="Espaces actifs"
          valeur={mesures?.active_tenants === null || mesures?.active_tenants === undefined ? "—" : nombre(mesures.active_tenants)}
          note="clients en service"
        />
        <KpiConsole
          icone="sites"
          ton="vert"
          libelle="Sites en ligne"
          valeur={mesures?.live_sites === null || mesures?.live_sites === undefined ? "—" : nombre(mesures.live_sites)}
          note={mesures?.total_sites === null || mesures?.total_sites === undefined ? "total indisponible" : `sur ${nombre(mesures.total_sites)} site(s)`}
        />
        <KpiConsole
          icone="alerte"
          ton={sitesInjoignables ? "orange" : "neutre"}
          libelle="Sites injoignables"
          valeur={sitesInjoignables === null ? "—" : nombre(sitesInjoignables)}
          note="mesure de disponibilité"
        />
        <KpiConsole
          icone="ticket"
          ton={ticketsOuverts ? "orange" : "vert"}
          libelle="Tickets ouverts"
          valeur={ticketsOuverts === null ? "—" : nombre(ticketsOuverts)}
          note="file support"
        />
        <KpiConsole
          icone="facture"
          ton={facturesImpayees ? "rouge" : "neutre"}
          libelle="Factures impayées"
          valeur={impayesLibelle}
          note="sur toute la base"
        />
      </GrilleKpi>
      {/* Bannière de santé globale de la plateforme */}
      <div className={styles.banniereSante}>
        <div className={styles.santeScoreBox}>
          <span className={styles.santePourcentage}>{scoreSante === null ? "—" : `${scoreSante}%`}</span>
          <span className={styles.santeLibelle}>Santé</span>
        </div>
        <div className={styles.santeDetails}>
          <p className={styles.santeTitre}>{santeTitre}</p>
          <p className={styles.santeDescription}>{santeDescription}</p>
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
              <IconeAction type="sites" />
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
              <IconeAction type="registre" />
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
              <IconeAction type="announcements" />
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
              <IconeAction type="support" />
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
              <IconeAction type="billing" />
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

      {voirSites && <SantePlateforme />}
    </section>
  );
}
