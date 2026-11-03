"use client";

import { useRef, useEffect, useState } from "react";

import { Squelette, Timeline, EtatVide, type EntreeTimeline } from "@/components/ui";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import styles from "./accueil.module.css";
import type { Facturation } from "../admin-billing";
import { nombre } from "./affichage";
import { SantePlateforme } from "./sante-plateforme";
import { PanneauConsole, classesConsole } from "./console-ui";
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
  const sitesInactifs = voirSites ? mesures?.idle_sites ?? null : null;
  const facturesImpayees = facturationLue && facturation?.disponible
    ? facturation.factures_impayees_pagination.total
    : null;
  const impayesLibelle = facturationLue
    ? facturation?.disponible
      ? nombre(facturesImpayees)
      : "Non configuré"
    : "—";

  const mesuresDisponibles = mesures !== null &&
    (!voirSites || sitesInjoignables !== null) &&
    (!voirSupport || ticketsOuverts !== null);
  const etatPlateforme = !mesuresDisponibles
    ? "inconnu"
    : (voirSites && (sitesInjoignables ?? 0) > 0) || (voirSupport && (ticketsOuverts ?? 0) > 0)
      ? "attention"
      : "stable";
  const resumePlateforme = !mesuresDisponibles
    ? "Les mesures de la plateforme ne sont pas encore disponibles."
    : sitesInjoignables !== null && sitesInjoignables > 0
      ? `${nombre(sitesInjoignables)} site(s) injoignable(s) à examiner.`
      : `Tous les sites mesurés répondent.${sitesInactifs ? ` ${nombre(sitesInactifs)} sans visite récente, mais joignable(s).` : ""}`;

  return (
    <section className={`${classesConsole.conteneur} ${styles.accueil}`} aria-label="Vue d’ensemble">
      <div className={styles.introAccueil}>
        <div>
          <span className={styles.surtitre}>PILOTAGE</span>
          <h2>Vue opérationnelle</h2>
          <p>Un aperçu clair des services, de l’activité et des actions à suivre.</p>
        </div>
        <div className={styles.etatPlateforme} data-etat={etatPlateforme} role="status">
          <span className={styles.indicateurEtat} aria-hidden="true" />
          <div>
            <strong>
              {etatPlateforme === "inconnu"
                ? "Mesures indisponibles"
                : etatPlateforme === "attention"
                  ? "Attention requise"
                  : "Services stables"}
            </strong>
            <span>{resumePlateforme}</span>
          </div>
        </div>
      </div>

      <PanneauConsole titre="Actions rapides" description="Accès direct aux espaces de travail">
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
      </PanneauConsole>

      {derniereActualisation && (
        <p className={styles.majStatut} role="status" aria-live="polite">
          Dernière actualisation : {derniereActualisation.toLocaleTimeString("fr-FR")}
        </p>
      )}
      <div className={styles.panneaux}>
        {(voirSites || voirSupport || voirFacturation) && (
          <PanneauConsole titre="À traiter" description="Alertes et éléments nécessitant votre attention">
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
              {voirSites && sitesInactifs !== null && sitesInactifs > 0 && (
                <li>
                  <span>{nombre(sitesInactifs)} site(s) joignable(s), sans visite récente</span>
                  <button type="button" onClick={() => onNaviguer("sites")}>Voir les sites</button>
                </li>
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
            </ul>
            {(!voirSites || sitesInjoignables === 0) && (ticketsOuverts === 0 || !voirSupport) &&
              (facturesImpayees === 0 || !voirFacturation) && (!sitesInactifs || !voirSites) && (
                <EtatVide
                  titre="Rien à traiter pour le moment."
                  description="Aucun site injoignable, ticket ouvert ou facture impayée."
                />
              )}
          </PanneauConsole>
        )}

        {voirJournal && (
          <PanneauConsole
            titre="Activité récente"
            description="Dernières actions de la plateforme"
            actions={<button className={classesConsole.boutonSecondaire} type="button" onClick={() => onNaviguer("journal")}>Ouvrir le journal</button>}>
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
          </PanneauConsole>
        )}
      </div>

      {voirSites && <SantePlateforme onExporterRapport={onExporterRapport} />}
    </section>
  );
}
