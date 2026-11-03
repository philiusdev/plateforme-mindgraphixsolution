"use client";

import { useEffect, useRef, useState } from "react";

import { EtatVide, Squelette, Timeline, type EntreeTimeline } from "@/components/ui";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import styles from "./accueil.module.css";
import type { Facturation } from "../admin-billing";
import { nombre } from "./affichage";
import { mesuresIncompletes } from "./bandeau-mesures";
import { SantePlateforme } from "./sante-plateforme";
import {
  EnTeteConsole,
  GrilleKpi,
  IconeConsole,
  KpiConsole,
  PanneauConsole,
  classesConsole,
  type NomIcone,
  type TonKpi,
} from "./console-ui";
import type { Mesures, Tab } from "./contrat";

type EntreeJournal = {
  id: string;
  at: string;
  acteur: string;
  action: string;
  cible: string;
};

type LigneTraitement = {
  id: string;
  ton: TonKpi;
  icone: NomIcone;
  texte: string;
  detail?: string;
  action?: { libelle: string; onClick: () => void; desactive?: boolean };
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
  onFiltrerSites,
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
  onFiltrerSites?: (etat: string) => void;
  onExporterRapport?: () => void;
}) {
  const voirClients = roleAutorisePermission(role, "clients.view");
  const voirSites = roleAutorisePermission(role, "sites.view");
  const voirSupport = roleAutorisePermission(role, "support.view");
  const voirFacturation = roleAutorisePermission(role, "billing.view");
  const voirJournal = destinations.some(({ id }) => id === "journal");
  const voirVitrine = destinations.some(({ id }) => id === "vitrine");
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

  const clientsActifs = voirClients ? mesures?.active_tenants ?? null : null;
  const sitesEnService = voirSites ? mesures?.live_sites ?? null : null;
  const sitesTotal = voirSites ? mesures?.total_sites ?? null : null;
  const sitesInjoignables = voirSites ? mesures?.unreachable_sites ?? null : null;
  const sitesInactifs = voirSites ? mesures?.idle_sites ?? null : null;
  const demandesOuvertes = voirSupport ? mesures?.open_leads ?? null : null;
  const ticketsOuverts = voirSupport ? mesures?.open_tickets ?? null : null;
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
  const enAttention =
    (voirSites && (sitesInjoignables ?? 0) > 0) ||
    (voirSupport && ((ticketsOuverts ?? 0) > 0 || (demandesOuvertes ?? 0) > 0));
  const etatPlateforme = !mesuresDisponibles ? "inconnu" : enAttention ? "attention" : "stable";
  const resumePlateforme = !mesuresDisponibles
    ? "Les mesures de la plateforme ne sont pas encore disponibles."
    : sitesInjoignables !== null && sitesInjoignables > 0
      ? `${nombre(sitesInjoignables)} site(s) injoignable(s) à examiner.`
      : voirSupport && ((ticketsOuverts ?? 0) > 0 || (demandesOuvertes ?? 0) > 0)
        ? `Les sites répondent. ${nombre(demandesOuvertes)} demande(s) et ${nombre(ticketsOuverts)} ticket(s) restent ouverts.`
        : voirSites
          ? `Tous les sites mesurés répondent.${sitesInactifs ? ` ${nombre(sitesInactifs)} sans visite récente, mais joignable(s).` : ""}`
          : "Aucune alerte mesurée pour le moment.";

  const lignesTraitement: LigneTraitement[] = [];
  if (voirSites && sitesInjoignables === null) {
    lignesTraitement.push({
      id: "sites-indisponibles",
      ton: "neutre",
      icone: "alerte",
      texte: "La disponibilité des sites est indisponible.",
      detail: "La mesure n’a pas pu être lue.",
      action: { libelle: "Réessayer", onClick: onReessayer, desactive: actualisation },
    });
  }
  if (voirSites && sitesInjoignables !== null && sitesInjoignables > 0) {
    lignesTraitement.push({
      id: "sites-injoignables",
      ton: "rouge",
      icone: "alerte",
      texte: `${nombre(sitesInjoignables)} site(s) injoignable(s)`,
      detail: "Une adresse ne répond plus au dernier test.",
      action: { libelle: "Examiner les sites", onClick: () => onNaviguer("sites") },
    });
  }
  if (voirSites && sitesInactifs !== null && sitesInactifs > 0) {
    lignesTraitement.push({
      id: "sites-sans-visite",
      ton: "orange",
      icone: "horloge",
      texte: `${nombre(sitesInactifs)} site(s) sans visite récente`,
      detail: "Les sites répondent, mais aucun appel récent n’a été enregistré.",
      action: {
        libelle: "Voir ces sites",
        onClick: () => (onFiltrerSites ? onFiltrerSites("sans-visite") : onNaviguer("sites")),
      },
    });
  }
  if (voirSupport && ticketsOuverts === null) {
    lignesTraitement.push({
      id: "tickets-indisponibles",
      ton: "neutre",
      icone: "ticket",
      texte: "La mesure des tickets est indisponible.",
      detail: "La file support n’a pas pu être comptée.",
      action: { libelle: "Réessayer", onClick: onReessayer, desactive: actualisation },
    });
  }
  if (voirSupport && ticketsOuverts !== null && ticketsOuverts > 0) {
    lignesTraitement.push({
      id: "tickets-ouverts",
      ton: "orange",
      icone: "ticket",
      texte: `${nombre(ticketsOuverts)} ticket(s) ouvert(s)`,
      detail: "Des demandes attendent une première réponse.",
      action: { libelle: "Ouvrir les tickets", onClick: () => onNaviguer("support") },
    });
  }
  if (voirSupport && demandesOuvertes !== null && demandesOuvertes > 0) {
    lignesTraitement.push({
      id: "demandes-ouvertes",
      ton: "bleu",
      icone: "agence",
      texte: `${nombre(demandesOuvertes)} demande(s) commerciale(s)`,
      detail: "Des prospects attendent un suivi.",
      action: { libelle: "Voir les demandes", onClick: () => onNaviguer("support") },
    });
  }
  if (voirFacturation && !facturationLue) {
    lignesTraitement.push({
      id: "facturation-lecture",
      ton: "neutre",
      icone: "facture",
      texte: "Lecture des factures en cours…",
      detail: "Les impayés seront comptés dès la fin de la lecture.",
    });
  }
  if (voirFacturation && facturationLue && !facturation?.disponible) {
    lignesTraitement.push({
      id: "facturation-non-configuree",
      ton: "neutre",
      icone: "facture",
      texte: "Facturation non configurée dans la base.",
      detail: "Les factures ne peuvent pas encore être suivies.",
      action: { libelle: "Ouvrir la facturation", onClick: () => onNaviguer("billing") },
    });
  }
  if (voirFacturation && facturation?.disponible && facturesImpayees !== null && facturesImpayees > 0) {
    lignesTraitement.push({
      id: "factures-impayees",
      ton: "orange",
      icone: "facture",
      texte: `${nombre(facturesImpayees)} facture(s) impayée(s)`,
      detail: "Un règlement ou une relance est attendu.",
      action: { libelle: "Ouvrir la facturation", onClick: () => onNaviguer("billing") },
    });
  }

  const heureActualisation = derniereActualisation?.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <section className={`${classesConsole.conteneur} ${styles.accueil}`} aria-label="Vue d’ensemble">
      <EnTeteConsole
        surtitre="Centre de contrôle"
        titre="Vue d’ensemble"
        description="L’état de la plateforme en un regard : ce qui fonctionne, ce qui demande une action et l’activité récente."
        actions={
          <>
            {onExporterRapport ? (
              <button className={classesConsole.boutonSecondaire} type="button" onClick={onExporterRapport}>
                Exporter le rapport
              </button>
            ) : null}
            <button
              className={classesConsole.boutonSecondaire}
              type="button"
              onClick={onReessayer}
              disabled={actualisation}
              aria-busy={actualisation}>
              {actualisation ? "Actualisation…" : "Actualiser"}
            </button>
          </>
        }
      />

      {mesuresIncompletes(mesures, role) && (
        <p className="notice warning" role="alert">
          Certaines mesures n’ont pas pu être comptées et s’affichent « — ». C’est une lecture
          impossible, pas une plateforme vide : rechargez avant d’en tirer une conclusion.
        </p>
      )}

      <section
        className={styles.bandeauEtat}
        data-etat={etatPlateforme}
        aria-label="État de la plateforme"
        role="status">
        <div className={styles.etatPrincipal}>
          <span className={styles.medaillonEtat} aria-hidden="true">
            <IconeConsole
              nom={etatPlateforme === "stable" ? "check" : etatPlateforme === "attention" ? "alerte" : "horloge"}
            />
          </span>
          <div className={styles.etatTexte}>
            <span className={styles.etatSurtitre}>État de la plateforme</span>
            <strong className={styles.etatTitre}>
              {etatPlateforme === "inconnu"
                ? "Mesures indisponibles"
                : etatPlateforme === "attention"
                  ? "Attention requise"
                  : "Services stables"}
            </strong>
            <span className={styles.etatResume}>{resumePlateforme}</span>
          </div>
        </div>

        <div className={styles.etatChiffres}>
          {voirSites ? (
            <div className={styles.chiffreEtat}>
              <span className={styles.chiffreEtatLibelle}>Sites joignables</span>
              <strong className={styles.chiffreEtatValeur}>
                {nombre(sitesEnService)}
                <small> / {nombre(sitesTotal)}</small>
              </strong>
            </div>
          ) : null}
          {voirSupport ? (
            <div className={styles.chiffreEtat}>
              <span className={styles.chiffreEtatLibelle}>Tickets ouverts</span>
              <strong className={styles.chiffreEtatValeur}>{nombre(ticketsOuverts)}</strong>
            </div>
          ) : null}
          <div className={styles.chiffreEtat}>
            <span className={styles.chiffreEtatLibelle}>Dernière actualisation</span>
            <strong className={styles.chiffreEtatValeur}>{heureActualisation ?? "—"}</strong>
          </div>
        </div>
      </section>

      <GrilleKpi auto>
        {voirClients ? (
          <KpiConsole
            icone="users"
            ton="bleu"
            libelle="Clients actifs"
            valeur={nombre(clientsActifs)}
            note="espaces clients en service"
          />
        ) : null}
        {voirSites ? (
          <KpiConsole
            icone="sites"
            ton={sitesEnService !== null && sitesEnService > 0 ? "vert" : "neutre"}
            libelle="Sites en service"
            valeur={nombre(sitesEnService)}
            note={sitesTotal !== null ? `sur ${nombre(sitesTotal)} site(s) suivis` : "au dernier test"}
          />
        ) : null}
        {voirSites ? (
          <KpiConsole
            icone="alerte"
            ton={(sitesInjoignables ?? 0) > 0 ? "rouge" : "vert"}
            libelle="Sites injoignables"
            valeur={nombre(sitesInjoignables)}
            note="au dernier test"
          />
        ) : null}
        {voirSupport ? (
          <KpiConsole
            icone="ticket"
            ton={(ticketsOuverts ?? 0) > 0 ? "orange" : "vert"}
            libelle="Tickets ouverts"
            valeur={nombre(ticketsOuverts)}
            note="file support"
          />
        ) : null}
      </GrilleKpi>

      <div className={styles.panneaux}>
        {(voirSites || voirSupport || voirFacturation) && (
          <PanneauConsole
            titre="À traiter"
            description="Les points qui demandent une décision, une relance ou un contrôle.">
            {lignesTraitement.length > 0 ? (
              <ul className={styles.listeTraitement}>
                {lignesTraitement.map((ligne) => (
                  <li key={ligne.id} className={styles.ligneTraitement} data-ton={ligne.ton}>
                    <span className={styles.iconeTraitement} aria-hidden="true">
                      <IconeConsole nom={ligne.icone} />
                    </span>
                    <div className={styles.texteTraitement}>
                      <strong>{ligne.texte}</strong>
                      {ligne.detail ? <span>{ligne.detail}</span> : null}
                    </div>
                    {ligne.action ? (
                      <button
                        className={styles.boutonTraitement}
                        type="button"
                        onClick={ligne.action.onClick}
                        disabled={ligne.action.desactive}>
                        {ligne.action.libelle}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : mesuresDisponibles ? (
              <div className={styles.videTraitement}>
                <span className={styles.iconeVide} aria-hidden="true">
                  <IconeConsole nom="check" />
                </span>
                <div>
                  <strong>Tout est sous contrôle.</strong>
                  <p>Aucune alerte ne demande votre attention pour le moment.</p>
                </div>
              </div>
            ) : (
              <Squelette lignes={3} colonnes={1} />
            )}
          </PanneauConsole>
        )}

        <PanneauConsole titre="Accès rapides" description="Les espaces de travail les plus utilisés.">
          <div className={styles.listeRaccourcis}>
            {voirSites ? (
              <button className={styles.raccourci} type="button" onClick={() => onNaviguer("sites")}>
                <span className={styles.iconeRaccourci} aria-hidden="true">
                  <IconeConsole nom="sites" />
                </span>
                <span className={styles.texteRaccourci}>
                  <strong>Gérer les sites</strong>
                  <small>Disponibilité, domaines, clés</small>
                </span>
                <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
              </button>
            ) : null}
            {roleAutorisePermission(role, "platform_admins.manage") ? (
              <button className={styles.raccourci} type="button" onClick={() => onNaviguer("registre")}>
                <span className={styles.iconeRaccourci} aria-hidden="true">
                  <IconeConsole nom="registre" />
                </span>
                <span className={styles.texteRaccourci}>
                  <strong>Accès plateforme</strong>
                  <small>Rôles et membres MGS</small>
                </span>
                <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
              </button>
            ) : null}
            {roleAutorisePermission(role, "announcements.view") ? (
              <button className={styles.raccourci} type="button" onClick={() => onNaviguer("announcements")}>
                <span className={styles.iconeRaccourci} aria-hidden="true">
                  <IconeConsole nom="annonce" />
                </span>
                <span className={styles.texteRaccourci}>
                  <strong>Publier une annonce</strong>
                  <small>Communication aux boutiques</small>
                </span>
                <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
              </button>
            ) : null}
            {voirVitrine ? (
              <button className={styles.raccourci} type="button" onClick={() => onNaviguer("vitrine")}>
                <span className={styles.iconeRaccourci} aria-hidden="true">
                  <IconeConsole nom="vitrine" />
                </span>
                <span className={styles.texteRaccourci}>
                  <strong>Éditer la vitrine</strong>
                  <small>Contenus, médias et référencement</small>
                </span>
                <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
              </button>
            ) : null}
            {voirSupport ? (
              <button className={styles.raccourci} type="button" onClick={() => onNaviguer("support")}>
                <span className={styles.iconeRaccourci} aria-hidden="true">
                  <IconeConsole nom="ticket" />
                </span>
                <span className={styles.texteRaccourci}>
                  <strong>File support</strong>
                  <small>{nombre(ticketsOuverts)} ticket(s) en attente</small>
                </span>
                <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
              </button>
            ) : null}
            {voirFacturation ? (
              <button className={styles.raccourci} type="button" onClick={() => onNaviguer("billing")}>
                <span className={styles.iconeRaccourci} aria-hidden="true">
                  <IconeConsole nom="facture" />
                </span>
                <span className={styles.texteRaccourci}>
                  <strong>Facturation</strong>
                  <small>{impayesLibelle} impayé(s)</small>
                </span>
                <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
              </button>
            ) : null}
          </div>
        </PanneauConsole>
      </div>

      {voirJournal ? (
        <PanneauConsole
          titre="Activité récente"
          description="Les cinq dernières actions enregistrées sur la plateforme."
          actions={
            <button className={classesConsole.boutonSecondaire} type="button" onClick={() => onNaviguer("journal")}>
              Ouvrir le journal
            </button>
          }>
          {erreurJournal ? (
            <div className={styles.etatErreur} role="alert">
              <p>Le journal est momentanément indisponible.</p>
              <button
                className={styles.boutonTraitement}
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
      ) : null}

      {voirSites ? <SantePlateforme onExporterRapport={onExporterRapport} /> : null}
    </section>
  );
}
