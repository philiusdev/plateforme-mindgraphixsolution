"use client";

import { useEffect, useState } from "react";

import {
  Badge,
  EtatVide,
  Squelette,
  type Ton,
} from "@/components/ui";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";
import {
  jetonsASurveiller,
  nomFournisseur,
  type JetonASurveiller,
} from "@/lib/anciennete-jetons";

import styles from "./accueil.module.css";
import type { Facturation } from "../admin-billing";
import { compter, nombre } from "./affichage";
import { mesuresIncompletes } from "./bandeau-mesures";
import {
  mesuresEtatPlateformeDisponibles,
  mesuresPrioritesLisibles,
} from "./etat-mesures";
import { SantePlateforme } from "./sante-plateforme";
import {
  GrilleKpi,
  IconeConsole,
  KpiConsole,
  classesConsole,
  type NomIcone,
  type TonKpi,
} from "./console-ui";
import { formaterMontant } from "@/lib/agency-shared-contract";

import { libelleOnglet, lireAgregatsDevis, lireCompteurAttenteReponse, lireCompteurMessagesEnAttente, tauxConversionDevis, type Mesures, type Tab } from "./contrat";
import { libelleAction, libelleCible } from "../admin-journal";

type EntreeJournal = {
  id: string;
  at: string;
  acteur: string;
  action: string;
  cible: string;
};

/** La forme minimale lue par la cloche et la vue d'ensemble pour les jetons GitHub et Vercel. */
type CompteJetonLecture = {
  provider: string;
  account_login: string;
  verified_at: string | null;
};

/**
 * Les comptes fournisseurs renvoyes par `/api/admin/development/comptes`,
 * relus avant tout usage.
 *
 * Aucun secret dans cette reponse : provider, login, verified_at et apercu.
 * Meme une reponse partielle ne plante pas l'ecran — chaque compte illisible
 * est ignore, la reponse comme tout-ou-rien reste l'enveloppe.
 */
function lireComptesJetons(valeur: unknown): CompteJetonLecture[] {
  if (!valeur || typeof valeur !== "object") {
    throw new Error("Les comptes fournisseurs ont renvoyé une réponse illisible.");
  }
  const comptes = (valeur as { comptes?: unknown }).comptes;
  if (!Array.isArray(comptes)) {
    throw new Error("Les comptes fournisseurs ont renvoyé une réponse illisible.");
  }
  const lignes: CompteJetonLecture[] = [];
  for (const compte of comptes) {
    if (!compte || typeof compte !== "object") continue;
    const ligne = compte as Record<string, unknown>;
    if (typeof ligne.provider !== "string" || typeof ligne.account_login !== "string") continue;
    lignes.push({
      provider: ligne.provider,
      account_login: ligne.account_login,
      verified_at: typeof ligne.verified_at === "string" ? ligne.verified_at : null,
    });
  }
  return lignes;
}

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

/** Horodatage relatif d'une entree du journal (« il y a 12 min »), en
 *  francais via Intl. Une date illisible retombe sur la chaine brute :
 *  jamais une duree inventee. */
const RELATIF = new Intl.RelativeTimeFormat("fr-FR", { numeric: "always", style: "long" });
function tempsRelatif(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const secondes = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(secondes);
  if (abs < 60) return RELATIF.format(secondes, "second");
  if (abs < 3600) return RELATIF.format(Math.round(secondes / 60), "minute");
  if (abs < 86400) return RELATIF.format(Math.round(secondes / 3600), "hour");
  if (abs < 2592000) return RELATIF.format(Math.round(secondes / 86400), "day");
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

const LIBELLE_TON: Record<TonKpi, string> = {
  bleu: "À suivre",
  vert: "Stable",
  orange: "À surveiller",
  rouge: "Critique",
  neutre: "Information",
};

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
  onOuvrirSupport,
  onOuvrirAttenteReponse,
  onVoirFacturesImpayees,
  onExporterRapport,
  onOuvrirFicheSite,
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
  /** Ouvre le support directement sur la file nommee. */
  onOuvrirSupport?: (vue: "demandes" | "tickets") => void;
  /** Ouvre la file agence filtree sur les clients qui attendent une reponse. */
  onOuvrirAttenteReponse?: () => void;
  /** Ouvre l'onglet Argent ancre sur le panneau des factures impayees. */
  onVoirFacturesImpayees?: () => void;
  onExporterRapport?: () => void;
  /** Epingle un site par son identifiant et ouvre sa fiche (diagnostic de sante). */
  onOuvrirFicheSite?: (siteId: string, nom?: string) => void;
}) {
  const voirClients = roleAutorisePermission(role, "clients.view");
  const voirSites = roleAutorisePermission(role, "sites.view");
  const voirSupport = roleAutorisePermission(role, "support.view");
  const voirFacturation = roleAutorisePermission(role, "billing.view");
  const acces = (id: Tab) => destinations.some((destination) => destination.id === id);
  const voirJournal = acces("journal");
  const voirVitrine = acces("vitrine");
  // La vue d'ensemble annonce l'age des jetons uniquement pour les roles qui
  // voient la page des comptes fournisseurs : le compte du bandeau et le lien
  // menent a ce que le role a le droit de lire, rien de plus.
  const voirJetons = acces("development") && roleAutorisePermission(role, "development.view");
  const [entrees, setEntrees] = useState<EntreeJournal[] | null>(null);
  const [erreurJournal, setErreurJournal] = useState(false);
  const [nouvelEssai, setNouvelEssai] = useState(0);
  const [jetonsSurveilles, setJetonsSurveilles] = useState<JetonASurveiller<CompteJetonLecture>[] | null>(null);
  const [jetonsIndisponibles, setJetonsIndisponibles] = useState(false);
  const [jetonsEssai, setJetonsEssai] = useState(0);
  // Initialisee une fois : calculee a chaque rendu, la date ne changerait
  // pas dans la session, et l'attribut ci-dessous absorbe l'ecart serveur /
  // navigateur a minuit au lieu d'un effet apres le premier rendu.
  const [dateJour] = useState(() => {
    const formatee = new Intl.DateTimeFormat("fr-FR", {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    }).format(new Date());
    return formatee.charAt(0).toUpperCase() + formatee.slice(1);
  });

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

  useEffect(() => {
    if (!voirJetons) return;
    const controleur = new AbortController();
    let actif = true;

    void fetch("/api/admin/development/comptes", { signal: controleur.signal })
      .then(async (reponse) => {
        if (!reponse.ok) throw new Error("Lecture indisponible.");
        return lireComptesJetons(await reponse.json());
      })
      .then((comptes) => {
        if (actif) {
          setJetonsSurveilles(jetonsASurveiller(comptes));
          setJetonsIndisponibles(false);
        }
      })
      .catch((erreur: unknown) => {
        if (actif && !(erreur instanceof DOMException && erreur.name === "AbortError")) {
          setJetonsSurveilles(null);
          setJetonsIndisponibles(true);
        }
      });

    return () => {
      actif = false;
      controleur.abort();
    };
  }, [voirJetons, jetonsEssai]);

  // Aucun deploiement n'est lu ici : l'activite recente reste le journal deja
  // charge ci-dessus (acteur, action, cible, horodatage). Une ligne sans
  // source n'est pas inventee.

  const clientsActifs = voirClients ? mesures?.active_tenants ?? null : null;
  const sitesEnService = voirSites ? mesures?.live_sites ?? null : null;
  const sitesTotal = voirSites ? mesures?.total_sites ?? null : null;
  const sitesInjoignables = voirSites ? mesures?.unreachable_sites ?? null : null;
  const sitesInactifs = voirSites ? mesures?.idle_sites ?? null : null;
  const operationsEchouees = voirSites ? mesures?.failed_operations ?? null : null;
  const demandesOuvertes = voirSupport ? mesures?.open_leads ?? null : null;
  const ticketsOuverts = voirSupport ? mesures?.open_tickets ?? null : null;
  // Compteur additif du backend (lot parallele) : absent ou non numerique,
  // `null` et la ligne reste masquee — jamais un zero invente. La ligne vise
  // le canal « Demandes » de l'inbox « Messages » : elle exige donc
  // `agency.view` (le canal) et l'acces a l'onglet qui le porte.
  const voirAgence = roleAutorisePermission(role, "agency.view");
  const clientsAttenteReponse = voirAgence && acces("support")
    ? lireCompteurAttenteReponse(mesures)
    : null;
  // Meme source et meme gating par role que le badge de navigation
  // (`mesuresDuRole` de `compteursOnglets`) : tickets et devis vitrine
  // seulement avec `support.view`, demandes d'agence seulement avec
  // `agency.view`. Une partie illisible ou non autorisee est exclue, jamais
  // comptee a zero.
  const mesuresDuRole = mesures
    ? {
        ...mesures,
        open_tickets: voirSupport ? mesures.open_tickets : null,
        open_leads: voirSupport ? mesures.open_leads : null,
        agency_waiting_replies: voirAgence ? mesures.agency_waiting_replies : null,
      }
    : null;
  const messagesEnAttente = lireCompteurMessagesEnAttente(mesuresDuRole);
  const facturesImpayees = facturationLue && facturation?.disponible
    ? facturation.factures_impayees_pagination.total
    : null;
  // Agregats devis et factures de prestation du lot backend parallele, lus
  // defensivement : champ absent ou null = carte en « — » avec la note
  // « mesure indisponible », jamais un zero invente ni une carte masquee.
  // Les factures de prestation echues relevent de `billing.view`,
  // les compteurs de devis de `agency.view` — les deux sont deja filtres
  // cote serveur, ces gardes sont le filet si un champ arrive malgre tout.
  const agregatsDevis = lireAgregatsDevis(voirFacturation || voirAgence ? mesures : null);
  const facturesPrestationEchues = voirFacturation ? agregatsDevis.agency_invoices_unpaid_overdue_count : null;
  const montantPrestationEchuCents = voirFacturation ? agregatsDevis.agency_invoices_unpaid_overdue_cents : null;
  const revenuPrestationsCents = voirFacturation ? agregatsDevis.agency_paid_revenue_cents : null;
  const devisEnvoyesAgregat = voirAgence ? agregatsDevis.quotes_envoye_count : null;
  const devisAcceptesAgregat = voirAgence ? agregatsDevis.quotes_accepte_count : null;
  const devisRefusesAgregat = voirAgence ? agregatsDevis.quotes_refuse_count : null;
  const tauxConversion = tauxConversionDevis(devisAcceptesAgregat, devisEnvoyesAgregat, devisRefusesAgregat);
  // Les jetons fournisseurs : echeance a 90 jours depuis la derniere verification reussie.
  const jetonsDepasses = (jetonsSurveilles ?? []).filter((jeton) => jeton.anciennete.statut === "depassee");
  const jetonsProches = (jetonsSurveilles ?? []).filter((jeton) => jeton.anciennete.statut === "proche");
  const jetonsInconnus = (jetonsSurveilles ?? []).filter((jeton) => jeton.anciennete.statut === "inconnue");
  const jetonsARenouveler = [...jetonsDepasses, ...jetonsProches];
  const nomsJetons = (liste: JetonASurveiller<CompteJetonLecture>[]) => {
    const noms = liste.slice(0, 2).map((jeton) => `@${jeton.account_login} (${nomFournisseur(jeton.provider)})`).join(", ");
    return liste.length > 2 ? `${noms} et ${liste.length - 2} autres` : noms;
  };
  // La valeur d'un indicateur est un nombre : « Non configuré » ecrit au corps
  // du chiffre debordait sur deux lignes et se lisait comme une alerte. L'etat
  // de la facturation passe dans la note, sous un « — ».
  const facturationIndisponible = facturationLue && !facturation?.disponible;

  const mesuresDisponibles = mesuresEtatPlateformeDisponibles(mesures, voirSites, voirSupport);
  // « Rien a traiter » exige des mesures lisibles : une lecture qui a echoue
  // ne prouve pas l'absence de priorite, elle la laisse inconnue.
  const prioritesLisibles = mesuresPrioritesLisibles(
    mesures,
    voirSites,
    voirSupport,
    voirFacturation,
    voirAgence && acces("support"),
  ) &&
    (!voirFacturation || (facturationLue && facturation?.disponible)) &&
    (!voirJetons || (jetonsSurveilles !== null && !jetonsIndisponibles));
  const resumePlateforme = !mesuresDisponibles
    ? mesures === null
      ? "Les mesures de la plateforme sont en cours de lecture."
      : "L’état de la plateforme ne peut pas être établi : certaines mesures nécessaires sont indisponibles."
    : sitesInjoignables !== null && sitesInjoignables > 0
      ? `${compter(sitesInjoignables, "site injoignable", "sites injoignables")} à examiner.`
      : voirJetons && jetonsDepasses.length > 0
        ? `${compter(jetonsDepasses.length, "clé d’accès fournisseur expirée", "clés d’accès fournisseurs expirées")} : remplacement nécessaire.`
        : operationsEchouees !== null && operationsEchouees > 0
          ? `${compter(operationsEchouees, "opération de site échouée", "opérations de sites échouées")} : à reprendre.`
          : voirSupport && ((ticketsOuverts ?? 0) > 0 || (demandesOuvertes ?? 0) > 0)
            ? `Les sites répondent. ${compter(demandesOuvertes, "demande", "demandes")} et ${compter(ticketsOuverts, "ticket", "tickets")} restent ouverts.`
            : voirSites
              ? "Tous les sites mesurés répondent."
              : "Aucune alerte mesurée pour le moment.";

  // Deux listes, et non une : les taches reelles (comptees dans « À traiter »)
  // et les etats de mesure indisponible ou en cours de lecture. Ces seconds
  // sont des etats, pas des taches : les compter gonflait le compteur du
  // panneau avec des « mesure indisponible » lues comme du travail a faire.
  const lignesTraitement: LigneTraitement[] = [];
  const lignesIndisponibles: LigneTraitement[] = [];
  if (voirSites && sitesInjoignables === null) {
    lignesIndisponibles.push({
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
  if (voirSites && operationsEchouees === null) {
    lignesIndisponibles.push({
      id: "operations-indisponibles",
      ton: "neutre",
      icone: "alerte",
      texte: "La mesure des opérations est indisponible.",
      detail: "Le journal des opérations des sites n’a pas pu être lu.",
      action: { libelle: "Réessayer", onClick: onReessayer, desactive: actualisation },
    });
  }
  if (voirSites && operationsEchouees !== null && operationsEchouees > 0) {
    lignesTraitement.push({
      id: "operations-echouees",
      ton: "rouge",
      icone: "alerte",
      texte: compter(operationsEchouees, "opération échouée", "opérations échouées"),
      detail:
        "Une opération de site a échoué ou n’a réussi que partiellement (30 derniers jours). "
        + "Aucune vue filtrée sur les opérations échouées : ouvrez les sites, puis la fiche concernée.",
      // Meme patron que les sites injoignables (`filtrerSitesEtOuvrir`) : la
      // recherche et la vue archives sont remises a zero avant d'ouvrir la
      // liste. Aucun etat serveur ne filtre les operations echouees — en
      // inventer un validerait un refus 400 cote mgs — donc l'ouverture
      // repartee par ce patron reste le geste borne derriere cette ligne.
      action: {
        libelle: "Examiner les sites",
        onClick: () => (onFiltrerSites ? onFiltrerSites("") : onNaviguer("sites")),
      },
    });
  }
  if (voirSites && sitesInactifs !== null && sitesInactifs > 0) {
    lignesTraitement.push({
      id: "sites-sans-visite",
      ton: "orange",
      icone: "horloge",
      texte: `${compter(sitesInactifs, "site", "sites")} sans appel authentifié récent`,
      detail: "Les sites répondent, mais aucun appel récent n’a été enregistré.",
      action: {
        libelle: "Voir ces sites",
        onClick: () => (onFiltrerSites ? onFiltrerSites("sans-visite") : onNaviguer("sites")),
      },
    });
  }
  if (voirSupport && ticketsOuverts === null) {
    lignesIndisponibles.push({
      id: "tickets-indisponibles",
      ton: "neutre",
      icone: "ticket",
      texte: "La mesure des tickets est indisponible.",
      detail: "Les tickets n’ont pas pu être comptés.",
      action: { libelle: "Réessayer", onClick: onReessayer, desactive: actualisation },
    });
  }
  if (voirSupport && ticketsOuverts !== null && ticketsOuverts > 0) {
    lignesTraitement.push({
      id: "tickets-ouverts",
      ton: "orange",
      icone: "ticket",
      texte: compter(ticketsOuverts, "ticket non traité", "tickets non traités"),
      detail: "Tickets ouverts ou en cours, lus ou non : une réponse ou un classement est attendu.",
      action: {
        libelle: "Ouvrir les tickets",
        onClick: () => (onOuvrirSupport ? onOuvrirSupport("tickets") : onNaviguer("support")),
      },
    });
  }
  if (voirSupport && demandesOuvertes === null) {
    lignesIndisponibles.push({
      id: "demandes-indisponibles",
      ton: "neutre",
      icone: "agence",
      texte: "La mesure des demandes est indisponible.",
      detail: "Les demandes n’ont pas pu être comptées.",
      action: { libelle: "Réessayer", onClick: onReessayer, desactive: actualisation },
    });
  }
  if (voirSupport && demandesOuvertes !== null && demandesOuvertes > 0) {
    lignesTraitement.push({
      id: "demandes-ouvertes",
      ton: "bleu",
      icone: "agence",
      texte: compter(demandesOuvertes, "demande non traitée", "demandes non traitées"),
      detail: "La mesure compte les demandes ouvertes, lues ou non.",
      action: {
        libelle: "Voir les demandes",
        onClick: () => (onOuvrirSupport ? onOuvrirSupport("demandes") : onNaviguer("support")),
      },
    });
  }
  if (clientsAttenteReponse !== null && clientsAttenteReponse > 0) {
    lignesTraitement.push({
      id: "clients-attente-reponse",
      ton: "orange",
      icone: "agence",
      texte: compter(clientsAttenteReponse, "client en attente de votre réponse", "clients en attente de votre réponse"),
      detail: "Ces demandes se répondent dans « Messages », canal « Demandes ».",
      action: {
        libelle: "Voir ces demandes",
        onClick: () => (onOuvrirAttenteReponse ? onOuvrirAttenteReponse() : onNaviguer("support")),
      },
    });
  }
  if (voirJetons && jetonsIndisponibles) {
    lignesIndisponibles.push({
      id: "jetons-indisponibles",
      ton: "neutre",
      icone: "securite",
      texte: "La vérification des clés d’accès GitHub et Vercel est indisponible.",
      detail: "Les comptes fournisseurs n’ont pas pu être relus.",
      action: { libelle: "Réessayer", onClick: () => setJetonsEssai((valeur) => valeur + 1) },
    });
  }
  if (voirJetons && jetonsARenouveler.length > 0) {
    lignesTraitement.push({
      id: "jetons-expirants",
      ton: jetonsDepasses.length > 0 ? "rouge" : "orange",
      icone: "securite",
      texte: compter(
        jetonsARenouveler.length,
        "clé d’accès fournisseur à renouveler",
        "clés d’accès fournisseurs à renouveler",
      ),
      detail:
        `${nomsJetons(jetonsARenouveler)}. `
        + "Échéance à 90 jours depuis la dernière vérification, avertissement dans les 7 derniers jours. "
        + "Le remplacement se fait chez le fournisseur ; reconnectez ensuite le compte ici.",
      action: {
        libelle: "Ouvrir les comptes fournisseurs",
        onClick: () => onNaviguer("development"),
      },
    });
  }
  if (voirJetons && jetonsInconnus.length > 0) {
    lignesTraitement.push({
      id: "jetons-sans-date",
      ton: "neutre",
      icone: "securite",
      texte: compter(
        jetonsInconnus.length,
        "clé d’accès fournisseur sans date de vérification",
        "clés d’accès fournisseurs sans date de vérification",
      ),
      detail: "Le Centre ne peut pas prouver leur âge : reconnectez le compte pour rétablir la date.",
      action: {
        libelle: "Ouvrir les comptes fournisseurs",
        onClick: () => onNaviguer("development"),
      },
    });
  }
  if (voirFacturation && !facturationLue) {
    lignesIndisponibles.push({
      id: "facturation-lecture",
      ton: "neutre",
      icone: "facture",
      texte: "Lecture des factures en cours…",
      detail: "Les impayés seront comptés dès la fin de la lecture.",
    });
  }
  if (voirFacturation && facturationLue && !facturation?.disponible) {
    lignesIndisponibles.push({
      id: "facturation-non-configuree",
      ton: "neutre",
      icone: "facture",
      texte: "Données de facturation indisponibles.",
      detail: "La source de facturation n’a pas pu être lue.",
      action: { libelle: "Voir les factures", onClick: () => onNaviguer("billing") },
    });
  }
  if (voirFacturation && facturation?.disponible && facturesImpayees !== null && facturesImpayees > 0) {
    lignesTraitement.push({
      id: "factures-impayees",
      ton: "orange",
      icone: "facture",
      texte: compter(facturesImpayees, "facture d’abonnement impayée", "factures d’abonnement impayées"),
      detail: "Un règlement ou une relance est attendu. Les factures de prestation se suivent dans leur devis, dans « Devis et prestations ».",
      action: {
        libelle: "Voir les factures",
        onClick: () => (onVoirFacturesImpayees ? onVoirFacturesImpayees() : onNaviguer("billing")),
      },
    });
  }
  if (voirFacturation && facturesPrestationEchues !== null && facturesPrestationEchues > 0) {
    lignesTraitement.push({
      id: "factures-prestation-echues",
      ton: "orange",
      icone: "facture",
      texte:
        `${compter(facturesPrestationEchues, "facture de prestation échue", "factures de prestation échues")}`
        + (montantPrestationEchuCents !== null && montantPrestationEchuCents > 0
          ? ` — ${formaterMontant(montantPrestationEchuCents)} dus`
          : ""),
      detail: "Des factures de prestation impayées et échues attendent un règlement. Elles ne sont pas comptées dans les factures d’abonnement impayées ci-dessus.",
      // Les factures de prestation vivent dans leur devis, dans « Mon agence » :
      // l'onglet Argent ne les liste pas (son ancre vise les abonnements).
      action: {
        libelle: "Voir dans Devis et prestations",
        onClick: () => onNaviguer("agency"),
      },
    });
  }

  // Tri par ton (rouge, orange, bleu, vert, neutre) : le bouton principal
  // tombe sur la priorite reelle, pas sur la premiere ligne inseree. Le tri
  // est stable : a ton egal, l'ordre d'insertion est conserve.
  const ORDRE_TON: Record<TonKpi, number> = { rouge: 0, orange: 1, bleu: 2, vert: 3, neutre: 4 };
  lignesTraitement.sort((a, b) => ORDRE_TON[a.ton] - ORDRE_TON[b.ton]);

  // Une ligne rendue pareil dans les deux listes : seule la premiere tache
  // reelle recoit le bouton principal, jamais une mesure indisponible.
  function rendreLigneTraitement(ligne: LigneTraitement, principale: boolean) {
    return (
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
            className={principale ? `${styles.boutonLigne} ${styles.actionPrincipale}` : styles.boutonLigne}
            type="button"
            onClick={ligne.action.onClick}
            disabled={ligne.action.desactive}>
            {ligne.action.libelle}
          </button>
        ) : null}
      </li>
    );
  }

  return (
    <section className={`${classesConsole.conteneur} ${styles.accueil}`} aria-label={libelleOnglet("home")}>
      <header className={styles.hero}>
        <div className={styles.heroContenu}>
          <div className={styles.heroTitre}>
            <p className="eyebrow">CONSOLE · {libelleOnglet("home").toUpperCase()}</p>
            <h2>{libelleOnglet("home")}</h2>
            <p className={styles.dateJour} suppressHydrationWarning>{dateJour}</p>
            <p>{resumePlateforme}</p>
          </div>
          <div className={styles.heroActions}>
            {onExporterRapport ? (
              <button className={classesConsole.boutonSecondaire} type="button" onClick={onExporterRapport}>
                Exporter le rapport
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {mesuresIncompletes(mesures, role) && (
        <p className="notice warning" role="alert">
          Certaines mesures n’ont pas pu être comptées et s’affichent « — ». C’est une lecture
          impossible, pas une plateforme vide : actualisez avant d’en tirer une conclusion.
        </p>
      )}

      <section className={styles.sectionPlate} aria-labelledby="titre-priorites">
        <header className={styles.entetePanneau}>
          <div className={styles.titrePanneau}>
            <h3 id="titre-priorites">
              À traiter
              <span
                className={styles.compteurPanneau}
                data-taches-attente={lignesTraitement.length > 0 ? "true" : undefined}>
                {lignesTraitement.length}
              </span>
            </h3>
            <p>Commencez ici : les points qui demandent une décision maintenant.</p>
          </div>
        </header>

        {lignesTraitement.length > 0 ? (
          <ul className={styles.listePriorites}>
            {lignesTraitement.map((ligne, position) => rendreLigneTraitement(ligne, position === 0))}
          </ul>
        ) : mesures === null ? (
          <div className={styles.corpsPanneau}>
            <Squelette lignes={4} colonnes={3} />
          </div>
        ) : prioritesLisibles ? (
          <div className={styles.corpsPanneau}>
            <EtatVide
              titre="Rien à traiter pour le moment."
              description="Aucune priorité détectée dans les sections accessibles. Actualisez pour relire l’état du moment."
            >
              <button
                className={styles.boutonLigne}
                type="button"
                onClick={onReessayer}
                disabled={actualisation}>
                Actualiser
              </button>
            </EtatVide>
          </div>
        ) : (
          <div className={styles.corpsPanneau}>
            <EtatVide
              titre="Aucune priorité détectée dans les sections lues."
              description="Certaines sections n’ont pas pu être lues : consultez « Mesures indisponibles » avant de conclure qu’il n’y a rien à traiter."
            >
              <button
                className={styles.boutonLigne}
                type="button"
                onClick={onReessayer}
                disabled={actualisation}>
                Réessayer la lecture
              </button>
            </EtatVide>
          </div>
        )}
      </section>

      {lignesIndisponibles.length > 0 ? (
        <section className={styles.sectionPlate} aria-labelledby="titre-mesures-indisponibles">
          <header className={styles.entetePanneau}>
            <div className={styles.titrePanneau}>
              <h3 id="titre-mesures-indisponibles">Mesures indisponibles</h3>
              <p>
                Ces lectures n’ont pas abouti : elles ne sont pas comptées comme des tâches.
                Réessayez pour connaître l’état réel.
              </p>
            </div>
          </header>
          <ul className={styles.listePriorites}>
            {lignesIndisponibles.map((ligne) => rendreLigneTraitement(ligne, false))}
          </ul>
        </section>
      ) : null}

      {voirClients || voirSites ? (
        <section className={styles.groupeKpi} aria-labelledby="titre-kpi-aujourdhui">
          <h3 id="titre-kpi-aujourdhui" className={styles.titreGroupeKpi}>Aujourd’hui</h3>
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
            {voirSites ? (
              <KpiConsole
                icone="alerte"
                ton={
                  operationsEchouees === null
                    ? "neutre"
                    : operationsEchouees > 0
                      ? "rouge"
                      : "vert"
                }
                libelle="Opérations échouées"
                valeur={nombre(operationsEchouees)}
                note={operationsEchouees === null ? "mesure indisponible" : "30 derniers jours"}
              />
            ) : null}
          </GrilleKpi>
        </section>
      ) : null}

      {voirSupport || voirAgence ? (
        <section className={styles.groupeKpi} aria-labelledby="titre-kpi-travail">
          <h3 id="titre-kpi-travail" className={styles.titreGroupeKpi}>Travail</h3>
          <GrilleKpi auto>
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
            {voirAgence ? (
              <KpiConsole
                icone="agence"
                ton={devisEnvoyesAgregat === null ? "neutre" : "bleu"}
                libelle="Devis envoyés"
                valeur={nombre(devisEnvoyesAgregat)}
                note={devisEnvoyesAgregat === null ? "mesure indisponible" : "devis de prestation"}
              />
            ) : null}
            {voirAgence ? (
              <KpiConsole
                icone="agence"
                ton={devisAcceptesAgregat === null ? "neutre" : "vert"}
                libelle="Devis acceptés"
                valeur={nombre(devisAcceptesAgregat)}
                note={devisAcceptesAgregat === null ? "mesure indisponible" : "devis de prestation"}
              />
            ) : null}
            {voirAgence ? (
              <KpiConsole
                icone="agence"
                ton="neutre"
                libelle="Devis refusés"
                valeur={nombre(devisRefusesAgregat)}
                note={devisRefusesAgregat === null ? "mesure indisponible" : "devis de prestation"}
              />
            ) : null}
            {voirAgence ? (
              <KpiConsole
                icone="agence"
                ton="neutre"
                libelle="Taux de conversion des devis"
                valeur={tauxConversion === null ? "—" : `${Math.round(tauxConversion * 100)} %`}
                note={
                  devisEnvoyesAgregat === null || devisAcceptesAgregat === null || devisRefusesAgregat === null
                    ? "mesure indisponible"
                    : "acceptés sur envoyés, acceptés et refusés"
                }
                notePrioritaire
              />
            ) : null}
          </GrilleKpi>
        </section>
      ) : null}

      {voirFacturation ? (
        <section className={styles.groupeKpi} aria-labelledby="titre-kpi-argent">
          <h3 id="titre-kpi-argent" className={styles.titreGroupeKpi}>Argent</h3>
          <GrilleKpi auto>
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
                libelle="Factures d’abonnement impayées"
                valeur={nombre(facturesImpayees)}
                note={
                  facturationIndisponible
                    ? "données indisponibles"
                    : !facturationLue
                      ? "lecture en cours"
                      : facturesImpayees === null
                        ? "mesure indisponible"
                        : "factures de prestation : « Devis et prestations »"
                }
              />
            ) : null}
            {voirFacturation ? (
              <KpiConsole
                icone="facture"
                ton={revenuPrestationsCents !== null && revenuPrestationsCents > 0 ? "vert" : "neutre"}
                libelle="Chiffre d’affaires des prestations payées"
                valeur={revenuPrestationsCents === null ? "—" : formaterMontant(revenuPrestationsCents)}
                note={revenuPrestationsCents === null ? "mesure indisponible" : "encaissé en XOF, toutes périodes"}
                notePrioritaire
              />
            ) : null}
          </GrilleKpi>
        </section>
      ) : null}

      <div className={styles.grillePrincipale} data-journal={voirJournal ? "visible" : "masque"}>
        <div className={styles.colonnePrincipale}>
          <section className={styles.sectionPlate} aria-labelledby="titre-raccourcis">
            <header className={styles.entetePanneau}>
              <div className={styles.titrePanneau}>
                <h3 id="titre-raccourcis">Accès rapides</h3>
              </div>
            </header>
            <div className={styles.grilleRaccourcis}>
              {voirSites ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("sites")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="sites" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>Voir les sites</strong>
                    <small>Adresses, état, clés d’accès</small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {roleAutorisePermission(role, "platform_admins.manage") ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("registre")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="registre" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>{libelleOnglet("registre")}</strong>
                    <small>Qui travaille sur MGS</small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {roleAutorisePermission(role, "announcements.view") ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("announcements")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="annonce" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>Écrire une annonce</strong>
                    <small>Un message pour vos clients</small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {voirVitrine ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("vitrine")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="vitrine" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>Modifier votre vitrine</strong>
                    <small>Textes et images de votre site public</small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {voirSupport || voirAgence ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("support")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="ticket" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>Messages</strong>
                    <small>
                      {messagesEnAttente === null
                        ? "Mesure indisponible"
                        : compter(messagesEnAttente, "message client en attente", "messages clients en attente")}
                    </small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {voirFacturation ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("billing")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="facture" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>{libelleOnglet("billing")}</strong>
                    <small>
                      {facturationIndisponible
                        ? "Indisponible"
                        : facturesImpayees === null
                          ? "Mesure indisponible"
                          : compter(facturesImpayees, "facture d’abonnement impayée", "factures d’abonnement impayées")}
                    </small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {voirJournal ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("journal")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="journal" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>{libelleOnglet("journal")}</strong>
                    <small>Ce que l’équipe a fait récemment</small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {acces("client_activity") ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("client_activity")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="activite" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>Activité des boutiques</strong>
                    <small>Qui s’est connecté récemment</small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
              {acces("security") ? (
                <button className={styles.raccourci} type="button" onClick={() => onNaviguer("security")}>
                  <span className={styles.iconeRaccourci} aria-hidden="true"><IconeConsole nom="securite" /></span>
                  <span className={styles.texteRaccourci}>
                    <strong>{libelleOnglet("security")}</strong>
                    <small>Clés d’accès et vérifications</small>
                  </span>
                  <span className={styles.chevronRaccourci} aria-hidden="true">→</span>
                </button>
              ) : null}
            </div>
          </section>
        </div>

        {voirJournal ? (
          <section className={styles.sectionPlate} aria-labelledby="titre-activite">
            <header className={styles.entetePanneau}>
              <div className={styles.titrePanneau}>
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
              ) : entrees.length ? (
                <ol className={styles.listeActivite} aria-label="Activité récente de la plateforme">
                  {entrees.map((entree) => (
                    <li className={styles.ligneActivite} key={entree.id}>
                      <span className={styles.pointActivite} aria-hidden="true" />
                      <div className={styles.texteActivite}>
                        <strong>{libelleAction(entree.action)}</strong>
                        <span>
                          {entree.acteur} · {libelleCible(entree.cible)}
                        </span>
                      </div>
                      <time className={styles.tempsActivite} dateTime={entree.at}>
                        {tempsRelatif(entree.at)}
                      </time>
                    </li>
                  ))}
                </ol>
              ) : (
                <EtatVide titre="Aucune activité enregistrée." description="Les actions récentes apparaîtront ici." />
              )}
            </div>
          </section>
        ) : null}
      </div>

      {voirSites ? (
        <SantePlateforme onExporterRapport={onExporterRapport} onOuvrirFicheSite={onOuvrirFicheSite} />
      ) : null}
    </section>
  );
}
