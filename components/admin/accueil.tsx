"use client";

import { useEffect, useState } from "react";

import {
  Badge,
  EtatVide,
  Squelette,
  Timeline,
  type EntreeTimeline,
  type Ton,
} from "@/components/ui";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import styles from "./accueil.module.css";
import type { Facturation } from "../admin-billing";
import { compter, nombre } from "./affichage";
import { mesuresIncompletes } from "./bandeau-mesures";
import { SantePlateforme } from "./sante-plateforme";
import {
  GrilleKpi,
  IconeConsole,
  KpiConsole,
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

const TON_BADGE: Record<TonKpi, Ton> = {
  bleu: "bleu",
  vert: "vert",
  orange: "orange",
  rouge: "rouge",
  neutre: "neutre",
};

const LIBELLE_TON: Record<TonKpi, string> = {
  bleu: "À suivre",
  vert: "Stable",
  orange: "À surveiller",
  rouge: "Critique",
  neutre: "Information",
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
  derniereLecture,
  onNaviguer,
  onReessayer,
  onFiltrerSites,
  onOuvrirSupport,
  onExporterRapport,
}: {
  destinations: { id: Tab; label: string; group: string }[];
  role: NiveauAdministration;
  mesures: Mesures | null;
  facturation: Facturation | null | undefined;
  facturationLue: boolean;
  actualisation: boolean;
  /**
   * L'heure de la derniere lecture reussie, tenue par la console.
   *
   * L'accueil la deduisait de la fin de SA lecture : remonte apres un passage
   * par un autre onglet, il n'en voyait aucune — ses sections etaient deja
   * lues — et affichait « En cours » indefiniment. La console est seule a
   * savoir quand la plateforme a ete relue.
   */
  derniereLecture: string | null;
  onNaviguer: (tab: Tab) => void;
  onReessayer: () => void;
  onFiltrerSites?: (etat: string) => void;
  /** Ouvre le support directement sur la file nommee. */
  onOuvrirSupport?: (vue: "demandes" | "tickets") => void;
  onExporterRapport?: () => void;
}) {
  const voirClients = roleAutorisePermission(role, "clients.view");
  const voirSites = roleAutorisePermission(role, "sites.view");
  const voirSupport = roleAutorisePermission(role, "support.view");
  const voirFacturation = roleAutorisePermission(role, "billing.view");
  const acces = (id: Tab) => destinations.some((destination) => destination.id === id);
  const voirJournal = acces("journal");
  const voirVitrine = acces("vitrine");
  const [entrees, setEntrees] = useState<EntreeJournal[] | null>(null);
  const [erreurJournal, setErreurJournal] = useState(false);
  const [nouvelEssai, setNouvelEssai] = useState(0);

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
  // La valeur d'un indicateur est un nombre : « Non configuré » ecrit au corps
  // du chiffre debordait sur deux lignes et se lisait comme une alerte. L'etat
  // de la facturation passe dans la note, sous un « — ».
  const facturationAbsente = facturationLue && !facturation?.disponible;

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
      ? `${compter(sitesInjoignables, "site injoignable", "sites injoignables")} à examiner.`
      : voirSupport && ((ticketsOuverts ?? 0) > 0 || (demandesOuvertes ?? 0) > 0)
        ? `Les sites répondent. ${compter(demandesOuvertes, "demande", "demandes")} et ${compter(ticketsOuverts, "ticket", "tickets")} restent ouverts.`
        : voirSites
          ? "Tous les sites mesurés répondent."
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
      texte: compter(sitesInjoignables, "site injoignable", "sites injoignables"),
      detail: sitesInjoignables > 1
        ? "Ces adresses ne répondent plus au dernier test."
        : "Une adresse ne répond plus au dernier test.",
      // La liste s'ouvre deja filtree : l'operateur arrive sur les sites a
      // examiner, pas sur la premiere page de tous les sites.
      action: {
        libelle: "Examiner les sites",
        onClick: () => (onFiltrerSites ? onFiltrerSites("injoignable") : onNaviguer("sites")),
      },
    });
  }
  if (voirSites && sitesInactifs !== null && sitesInactifs > 0) {
    lignesTraitement.push({
      id: "sites-sans-visite",
      ton: "orange",
      icone: "horloge",
      texte: `${compter(sitesInactifs, "site", "sites")} sans visite récente`,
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
      texte: compter(ticketsOuverts, "ticket ouvert", "tickets ouverts"),
      detail: "Des demandes attendent une première réponse.",
      action: {
        libelle: "Ouvrir les tickets",
        onClick: () => (onOuvrirSupport ? onOuvrirSupport("tickets") : onNaviguer("support")),
      },
    });
  }
  if (voirSupport && demandesOuvertes !== null && demandesOuvertes > 0) {
    lignesTraitement.push({
      id: "demandes-ouvertes",
      ton: "bleu",
      icone: "agence",
      texte: compter(demandesOuvertes, "demande commerciale", "demandes commerciales"),
      detail: "Des prospects attendent un suivi.",
      action: {
        libelle: "Voir les demandes",
        onClick: () => (onOuvrirSupport ? onOuvrirSupport("demandes") : onNaviguer("support")),
      },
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
      texte: compter(facturesImpayees, "facture impayée", "factures impayées"),
      detail: "Un règlement ou une relance est attendu.",
      action: { libelle: "Ouvrir la facturation", onClick: () => onNaviguer("billing") },
    });
  }

  const heureActualisation = derniereLecture
    ? new Date(derniereLecture).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <section className={`${classesConsole.conteneur} ${styles.accueil}`} aria-label="Vue d’ensemble">
      <header className={styles.hero} data-etat={etatPlateforme}>
        <div className={styles.heroContenu}>
          <div className={styles.heroTitre}>
            <span className={styles.heroSurtitre}>
              <span className={styles.heroSignal} data-etat={etatPlateforme} aria-hidden="true" />
              Pilotage
            </span>
            <h2>Vue d’ensemble</h2>
            <p>{resumePlateforme}</p>
          </div>
          <div className={styles.heroActions}>
            {onExporterRapport ? (
              <button className={classesConsole.boutonPrimaire} type="button" onClick={onExporterRapport}>
                Exporter le rapport
              </button>
            ) : null}
            {!onExporterRapport ? (
              <button
                className={classesConsole.boutonSecondaire}
                type="button"
                onClick={onReessayer}
                disabled={actualisation}
                aria-busy={actualisation}>
                {actualisation ? "Actualisation…" : "Actualiser"}
              </button>
            ) : null}
          </div>
        </div>
        <dl className={styles.heroMesures}>
          <div>
            <dt>État de la plateforme</dt>
            <dd>
              {etatPlateforme === "inconnu"
                ? "Mesures indisponibles"
                : etatPlateforme === "attention"
                  ? "Attention requise"
                  : "Services stables"}
            </dd>
          </div>
          <div>
            <dt>File d’attention</dt>
            <dd>{compter(lignesTraitement.length, "point", "points")}</dd>
          </div>
          <div>
            <dt>Dernière lecture</dt>
            <dd>{heureActualisation ? `À ${heureActualisation}` : "En cours"}</dd>
          </div>
        </dl>
      </header>

      {mesuresIncompletes(mesures, role) && (
        <p className="notice warning" role="alert">
          Certaines mesures n’ont pas pu être comptées et s’affichent « — ». C’est une lecture
          impossible, pas une plateforme vide : rechargez avant d’en tirer une conclusion.
        </p>
      )}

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
            note={sitesTotal !== null ? `sur ${compter(sitesTotal, "site suivi", "sites suivis")}` : "au dernier test"}
          />
        ) : null}
        {voirSites ? (
          <KpiConsole
            icone="alerte"
            ton={
              sitesInjoignables === null
                ? "neutre"
                : sitesInjoignables > 0
                  ? "rouge"
                  : "vert"
            }
            libelle="Sites injoignables"
            valeur={nombre(sitesInjoignables)}
            note={sitesInjoignables === null ? "mesure indisponible" : "au dernier test"}
          />
        ) : null}
        {voirSupport ? (
          <KpiConsole
            icone="ticket"
            ton={
              ticketsOuverts === null
                ? "neutre"
                : ticketsOuverts > 0
                  ? "orange"
                  : "vert"
            }
            libelle="Tickets ouverts"
            valeur={nombre(ticketsOuverts)}
            note={ticketsOuverts === null ? "mesure indisponible" : "file support"}
          />
        ) : null}
        {voirFacturation ? (
          <KpiConsole
            icone="facture"
            ton={
              facturesImpayees === null
                ? "neutre"
                : facturesImpayees > 0
                  ? "orange"
                  : "vert"
            }
            libelle="Factures impayées"
            valeur={nombre(facturesImpayees)}
            note={
              facturationAbsente
                ? "facturation non configurée"
                : !facturationLue
                  ? "lecture en cours"
                  : facturesImpayees === null
                    ? "mesure indisponible"
                    : "règlements en attente"
            }
          />
        ) : null}
      </GrilleKpi>

      <div className={styles.grillePrincipale}>
        <section className={styles.panneau} aria-labelledby="titre-priorites">
          <header className={styles.entetePanneau}>
            <div className={styles.titrePanneau}>
              <span className={styles.surtitrePanneau}>Priorités</span>
              <h3 id="titre-priorites">
                À traiter
                <span className={styles.compteurPanneau}>{lignesTraitement.length}</span>
              </h3>
              <p>Les points qui demandent une décision maintenant.</p>
            </div>
          </header>

          {lignesTraitement.length > 0 ? (
            <ul className={styles.listePriorites}>
              {lignesTraitement.map((ligne) => (
                <li className={styles.priorite} data-ton={ligne.ton} key={ligne.id}>
                  <span className={styles.iconePriorite} aria-hidden="true">
                    <IconeConsole nom={ligne.icone} />
                  </span>
                  <div className={styles.textePriorite}>
                    <Badge ton={TON_BADGE[ligne.ton]}>{LIBELLE_TON[ligne.ton]}</Badge>
                    <strong>{ligne.texte}</strong>
                    {ligne.detail ? <span>{ligne.detail}</span> : null}
                  </div>
                  {ligne.action ? (
                    <button
                      className={styles.boutonLigne}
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
            <div className={styles.corpsPanneau}>
              <EtatVide
                titre="Rien à traiter pour le moment."
                description="Aucun site injoignable, ticket ouvert ni facture impayée."
              />
            </div>
          ) : (
            <div className={styles.corpsPanneau}>
              <Squelette lignes={4} colonnes={3} />
            </div>
          )}
        </section>

        {voirJournal ? (
          <section className={styles.panneau} aria-labelledby="titre-activite">
            <header className={styles.entetePanneau}>
              <div className={styles.titrePanneau}>
                <span className={styles.surtitrePanneau}>Journal</span>
                <h3 id="titre-activite">Activité récente</h3>
                <p>Les cinq dernières actions enregistrées.</p>
              </div>
              <button className={styles.boutonLigne} type="button" onClick={() => onNaviguer("journal")}>
                Tout voir
              </button>
            </header>
            <div className={`${styles.corpsPanneau} ${styles.corpsActivite}`}>
              {erreurJournal ? (
                <div className={styles.etatErreur} role="alert">
                  <p>Le journal est momentanément indisponible.</p>
                  <button
                    className={styles.boutonLigne}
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
                <div className={styles.chargeActivite}>
                  <Squelette lignes={5} colonnes={2} />
                </div>
              ) : activite.length ? (
                <Timeline items={activite} label="Activité récente de la plateforme" />
              ) : (
                <EtatVide titre="Aucune activité enregistrée." description="Les actions récentes apparaîtront ici." />
              )}
            </div>
          </section>
        ) : null}
      </div>

      <section className={styles.panneau} aria-labelledby="titre-raccourcis">
        <header className={styles.entetePanneau}>
          <div className={styles.titrePanneau}>
            <span className={styles.surtitrePanneau}>Navigation</span>
            <h3 id="titre-raccourcis">Accès rapides</h3>
            <p>Les gestes courants, sans repasser par le menu.</p>
          </div>
        </header>
        <div className={styles.grilleRaccourcis}>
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
                <small>{compter(ticketsOuverts, "ticket en attente", "tickets en attente")}</small>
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
                <small>
                  {facturationAbsente
                    ? "Non configurée"
                    : compter(facturesImpayees, "facture impayée", "factures impayées")}
                </small>
              </span>
              <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
            </button>
          ) : null}
          {voirJournal ? (
            <button className={styles.raccourci} type="button" onClick={() => onNaviguer("journal")}>
              <span className={styles.iconeRaccourci} aria-hidden="true">
                <IconeConsole nom="journal" />
              </span>
              <span className={styles.texteRaccourci}>
                <strong>Ouvrir le journal</strong>
                <small>Actions récentes de la plateforme</small>
              </span>
              <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
            </button>
          ) : null}
          {acces("client_activity") ? (
            <button className={styles.raccourci} type="button" onClick={() => onNaviguer("client_activity")}>
              <span className={styles.iconeRaccourci} aria-hidden="true">
                <IconeConsole nom="activite" />
              </span>
              <span className={styles.texteRaccourci}>
                <strong>Activité clients</strong>
                <small>Sessions et usages récents</small>
              </span>
              <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
            </button>
          ) : null}
          {acces("security") ? (
            <button className={styles.raccourci} type="button" onClick={() => onNaviguer("security")}>
              <span className={styles.iconeRaccourci} aria-hidden="true">
                <IconeConsole nom="securite" />
              </span>
              <span className={styles.texteRaccourci}>
                <strong>Accès API</strong>
                <small>Clés, secrets et vérifications</small>
              </span>
              <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
            </button>
          ) : null}
        </div>
      </section>

      {voirSites ? <SantePlateforme onExporterRapport={onExporterRapport} /> : null}
    </section>
  );
}
