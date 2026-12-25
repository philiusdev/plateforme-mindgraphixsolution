"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import {
  Badge,
  Bouton,
  Drawer,
  EtatVide,
  Pagination,
  Squelette,
  SelecteurModeAffichage,
  TableauDonnees,
  type ColonneTableau,
  type ModeAffichage,
} from "@/components/ui";

import styles from "./admin-journal.module.css";
import { Horodatage, displayRelatif } from "./admin/affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./admin/console-ui";
import { libelleOnglet, surtitreOnglet } from "./admin/contrat";
import { exporterListeCsv } from "./admin/export-csv";
import { raisonDepuisErreur } from "./admin/raison-erreur";
import { MESSAGE_SESSION_EXPIREE } from "./admin/step-up";

/**
 * Journal des actions d'administration : ce qui a ete fait, par qui, et ce que
 * cela a change.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CE COMPOSANT COMBLE
 * ---------------------------------------------------------------------------
 * Les modifications d'etat de la console se journalisent depuis la migration
 * 202610020001, mais personne ne pouvait les lire : « qui a suspendu cet espace
 * en mars ? » demandait un acces SQL. Cet ecran est la reponse, et il est
 * concu pour etre lu par quelqu'un qui n'a pas de SQL.
 *
 * ---------------------------------------------------------------------------
 * « FACTURE_PAYEE » N'EST PAS UNE INFORMATION
 * ---------------------------------------------------------------------------
 * Une trace d'action dit QUOI, pas CE QUI A CHANGE. Les deux moities de la
 * reponse — `avant` et `apres` — sont donc mises en difference, en francais,
 * avec les valeurs traduites : `status : open → paid` devient « etat : impayee →
 * payee ». Une trace qui ne montre que le verbe oblige a aller ouvrir la base
 * pour savoir si la donnee concernee a change, et c'est precisement le moment ou
 * personne ne le fera.
 *
 * ---------------------------------------------------------------------------
 * CE QUE LE COMPOSANT NE FAIT PAS
 * ---------------------------------------------------------------------------
 * Il n'ecrit rien dans le journal : la route n'expose que `GET` (les autres
 * methodes renvoient 405), et `journaliser_action()` est la seule porte
 * d'ecriture. Un ecran qui permettrait d'ajouter une trace serait une
 * fabrique d'alibis.
 *
 * ---------------------------------------------------------------------------
 * LES BORNES SONT CELLES DE LA ROUTE
 * ---------------------------------------------------------------------------
 * Vingt lignes par page, cent au maximum, page jusqu'a mille — les memes
 * bornes que `lib/admin-journal-lecture.ts`. Un filtre ne vide pas le journal :
 * il en change la page courante, sinon un filtre pose par erreur ferait croire
 * que l'historique a disparu. L'affichage est au fuseau Afrique/Ouagadougou ;
 * les bornes de la requete, elles, sont en UTC (le journal stocke `at` en UTC).
 *
 * Contrat appele, celui de `app/api/admin/journal` :
 *
 *   GET /api/admin/journal?id=&q=&acteur=&cible=&action=&depuis=&jusqua=&page=&taille=
 *      -> 400 { error }   filtre mal forme
 *      -> 503 { error }   journal illisible
 *      -> 200 { entrees, pagination: { page, taille, total, pages, tri, total_exact } }
 *      Chaque entree porte `id`, `at`, `acteur`, `action`, `cible`, `cible_id`,
 *      `avant`, `apres` et `detail`. Les lectures ne sont pas journalisees.
 *      `q` est la recherche libre sur `action`, `cible` et `acteur`, en
 *      `ilike` cote serveur avec neutralisation des jokers et des caracteres
 *      structurels d'un `or=` : rien n'est filtre dans le navigateur.
 *
 * L'export CSV porte la PAGE AFFICHEE, jamais le journal entier :
 * `journal-administration-page-N-AAAA-MM-JJ.csv`, BOM UTF-8, formules
 * neutralisees (`=`, `+`, `-`, `@`, tabulation) — voir `lib/admin-csv.ts`.
 */

const URL_JOURNAL = "/api/admin/journal";

const TAILLE_PAR_DEFAUT = 20;

/** Delai avant d'appliquer un filtre saisi, comme le reste de la console. */
const DELAI_FILTRE_MS = 300;

type Entree = {
  id: number;
  at: string;
  acteur: string;
  action: string;
  cible: string;
  cible_id: string | null;
  cible_nom: string | null;
  avant: unknown;
  apres: unknown;
  detail: unknown;
};

type PaginationJournal = {
  page: number;
  taille: number;
  total: number;
  pages: number;
  total_exact: boolean;
};

type Filtres = {
  id: string;
  q: string;
  acteur: string;
  cible: string;
  action: string;
  depuis: string;
  jusqua: string;
};

/** Les filtres a leur contenu initial : une seule definition, reutilisee partout. */
const FILTRES_VIDES: Filtres = { id: "", q: "", acteur: "", cible: "", action: "", depuis: "", jusqua: "" };

/**
 * Cibles connues, pour la liste de suggestions du filtre.
 *
 * Une aide a la saisie, PAS une liste fermee : la route accepte n'importe quelle
 * cible, et une cible absente d'ici reste filtrable en la tapant. La recopier
 * ailleurs crerait une deuxieme definition de la liste, c'est-a-dire une
 * divergence silencieuse — celle-la nuirait a un operateur qui filtre sur une
 * cible oubliee, sans qu'aucune erreur ne s'affiche.
 */
const CIBLES_CONNUES = [
  "tenants",
  "sites",
  "lead",
  "leads",
  "ticket",
  "tickets",
  "agency_requests",
  "agency_offer",
  "agency_services",
  "agency_settings",
  "announcement",
  "tenant_membership",
  "site_credentials",
  "billing_settings",
  "billing_subscription",
  "billing_invoice",
  "billing_plans",
  "agency_quotes",
  "agency_invoices",
  "agency_contracts",
  "agency_site_content",
  "storage.agency-showcase",
  "platform_admins",
];

/**
 * Libelles lisibles des verbes deja ecrits par la console.
 *
 * Le journal accepte `action: "creer une prestation"` comme
 * `facture_payee` : deux formes d'ecriture pour la meme idee, parce que les
 * ecrans ont ete ecrits a des moments differents. Ce dictionnaire couvre les
 * verbes deja en base pour les rendre lisibles ; tout ce qu'il ne connait pas
 * passe par `humaniser`, qui rend « reglement_abonnement_modifie » en
 * « Reglement abonnement modifie ». Un verbe inconnu ne disparait donc jamais,
 * et l'operateur voit toujours de quoi il s'agit.
 */
const LIBELLES_ACTION: Record<string, string> = {
  acces_donnees_personnelles: "Accès aux données personnelles",
  facture_payee: "Facture marquée payée",
  facture_creee: "Facture créée",
  facture_statut_changee: "Statut de facture modifié",
  facture_modifiee: "Facture modifiée",
  abonnement_modifie: "Abonnement modifié",
  abonnement_cree: "Abonnement créé",
  abonnement_remplace: "Abonnement remplacé",
  reglement_abonnement_modifie: "Réglage de facturation modifié",
  espace_suspendu: "Espace suspendu",
  espace_reactive: "Espace réactivé",
  site_renomme: "Site renommé",
  site_expiration_domaine_modifiee: "Échéance du domaine modifiée",
  enregistrement_modifie: "Enregistrement modifié",
  demande_statut_changee: "Statut de demande de devis modifié",
  ticket_statut_change: "Statut de ticket modifié",
  ticket_triage_modifie: "Priorité ou attribution du ticket modifiée",
  offre_creee: "Offre créée",
  offre_modifiee: "Offre modifiée",
  annonce_creee: "Annonce créée",
  membre_nomme: "Membre nommé administrateur d’espace",
  membre_nomme_avec_compte_cree: "Membre nommé, compte créé",
  membre_retire: "Membre retiré",
  administrateur_ajoute: "Administrateur ajouté au registre",
  administrateur_role_modifie: "Rôle d’administrateur rétrogradé",
  administrateur_retire: "Administrateur retiré du registre",
  administrateur_connecte: "Connexion d’un administrateur",
  administrateur_deconnecte: "Déconnexion d’un administrateur",
  compte_administrateur_verrouille: "Compte administrateur verrouillé",
  compte_administrateur_deverrouille: "Compte administrateur déverrouillé",
  pull_request_developpement_creee: "Pull request de développement créée",
  pull_request_fusionnee_production: "Pull request fusionnée en production",
  branche_developpement_creee: "Branche de développement créée",
  fichiers_developpement_commites: "Fichiers de développement enregistrés",
  fichier_developpement_modifie: "Fichier de développement modifié",
  site_client_provisionne: "Site client créé",
  depot_client_cree: "Dépôt GitHub créé",
  projet_client_deploye: "Déploiement Vercel lancé",
  site_archive: "Site archivé",
  site_restaure: "Site restauré",
  identifiants_site_renouveles: "Identifiants du site renouvelés",
  demande_vitrine_transferee: "Demande transférée à l’agence",
  media_vitrine_ajoute: "Média ajouté à la vitrine",
  devis_cree: "Devis créé",
  devis_envoye: "Devis envoyé",
  devis_accepte: "Devis accepté",
  devis_refuse: "Devis refusé",
  facture_emise: "Facture émise",
  facture_encaissee: "Facture encaissée",
  formule_creee: "Formule créée",
  formule_modifiee: "Formule modifiée",
  formule_activee: "Formule activée",
  formule_desactivee: "Formule désactivée",
  phrase_securite_configuree: "Code personnel configuré",
  phrase_securite_modifiee: "Code personnel modifié",
  phrase_securite_reinitialisee: "Code personnel réinitialisé",
  site_redeploie_production: "Site redéployé en production",
  production_retablie_sur_deploiement: "Production rétablie sur une version",
  deploiement_annule: "Déploiement annulé",
  variable_env_creee: "Variable d’environnement créée",
  variable_env_modifiee: "Variable d’environnement modifiée",
  variable_env_supprimee: "Variable d’environnement supprimée",
  domaine_projet_ajoute: "Domaine ajouté au projet Vercel",
  domaine_projet_retire: "Domaine retiré du projet Vercel",
  domaine_projet_verifie: "Domaine vérifié par Vercel",
  branche_developpement_supprimee: "Branche supprimée",
  pull_request_fermee: "Pull request fermée",
  migrations_production_lancees: "Migrations de production lancées",
  sauvegarde_production_lancee: "Sauvegarde complète lancée",
};

/** Cibles en francais, pour la colonne « cible ». */
const LIBELLES_CIBLE: Record<string, string> = {
  tenants: "espaces",
  sites: "sites",
  lead: "demande de devis",
  leads: "demandes de devis",
  ticket: "ticket",
  tickets: "tickets",
  agency_requests: "demandes d’agence",
  agency_offer: "offres de l’agence",
  agency_services: "prestations de l’agence",
  agency_settings: "réglages de l’agence",
  announcement: "annonces",
  tenant_membership: "membres d’espace",
  billing_settings: "réglages de facturation",
  billing_subscription: "abonnements",
  billing_invoice: "factures",
  billing_plans: "formules d’abonnement",
  agency_quotes: "devis",
  agency_invoices: "factures de prestation",
  site_credentials: "identifiants de site",
  agency_site_content: "contenu de la vitrine",
  "storage.agency-showcase": "médias de la vitrine",
  agency_contracts: "contrats",
  platform_admins: "administrateurs de la plateforme",
  base_de_donnees: "base de données",
};

/** Champs dont la valeur est un etat technique, traduit pour un lecteur humain. */
const LIBELLES_VALEUR: Record<string, Record<string, string>> = {
  status: {
    active: "actif",
    suspended: "suspendu",
    draft: "brouillon",
    open: "impayée",
    paid: "payée",
    void: "annulée",
    uncollectible: "irrecouvrable",
    nouveau: "nouveau",
    contacte: "contacté",
    termine: "terminé",
    ouvert: "ouvert",
    en_cours: "en cours",
    resolu: "résolu",
  },
  role: {
    superadmin: "super-administration",
    admin: "exploitation",
    lecture: "lecture seule",
  },
  priority: {
    urgent: "urgent",
    high: "élevée",
    normal: "normale",
    low: "basse",
  },
};

function humaniser(cle: string): string {
  return cle
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/^./, (lettre) => lettre.toUpperCase());
}

export function libelleAction(action: string): string {
  return LIBELLES_ACTION[action] ?? humaniser(action);
}

function libelleActionEntree(entree: Pick<Entree, "action" | "apres">): string {
  if (entree.action === "site_client_provisionne") {
    const apres = objetOuNull(entree.apres);
    return apres?.site_type === "application" ? "Application mobile créée" : "Site web créé";
  }
  return libelleAction(entree.action);
}

export function libelleCible(cible: string): string {
  return LIBELLES_CIBLE[cible] ?? humaniser(cible);
}

/**
 * Fuseau d'AFFICHAGE de tous les horodatages du journal.
 *
 * Le journal se stocke en UTC (`at` est un `timestamptz`, ecrit par Postgres),
 * mais l'operateur lit l'heure d'ici : Africa/Ouagadougou, UTC+0 toute
 * l'annee, sans heure d'ete. L'affichage et les bornes envoyees a la route
 * sont deux decisions distinctes : la route borne en UTC, l'ecran affiche
 * Africa/Ouagadougou.
 */
const FUSEAU_AFFICHAGE = "Africa/Ouagadougou";

/** Une date ISO, formatee en francais ; la chaine brute si elle ne l'est pas. */
function dateLisible(valeur: string): string {
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) return valeur;
  return new Intl.DateTimeFormat("fr-FR", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: FUSEAU_AFFICHAGE,
    timeZoneName: "short",
  }).format(date);
}

function dateUtc(valeur: string): string {
  const date = new Date(valeur);
  return Number.isNaN(date.getTime()) ? valeur : date.toISOString();
}

/** Un objet JSON, ou `null` quand la valeur n'en est pas un. */
function objetOuNull(valeur: unknown): Record<string, unknown> | null {
  return valeur && typeof valeur === "object" && !Array.isArray(valeur) ? (valeur as Record<string, unknown>) : null;
}

function egalAudit(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) &&
      a.length === b.length &&
      a.every((valeur, index) => egalAudit(valeur, b[index]));
  }
  const objetA = a as Record<string, unknown>;
  const objetB = b as Record<string, unknown>;
  const clesA = Object.keys(objetA).sort();
  const clesB = Object.keys(objetB).sort();
  return clesA.length === clesB.length &&
    clesA.every((cle, index) => cle === clesB[index] && egalAudit(objetA[cle], objetB[cle]));
}

/** Une valeur unique : objets et tableaux rendus compacts, jamais `[object Object]`. */
function valeurSimple(valeur: unknown): string {
  if (valeur === null || valeur === undefined) return "—";
  if (typeof valeur === "boolean") return valeur ? "oui" : "non";
  if (typeof valeur === "number") return valeur.toLocaleString("fr-FR");
  if (typeof valeur === "string") return valeur;
  return JSON.stringify(valeur);
}

/**
 * Une valeur de champ, lue pour un lecteur non technique.
 *
 * Le champ suffit a dire ce que kind de valeur c'est : un `status`, une date,
 * un montant en centimes. Traduire chaque valeur possible serait une copie de
 * la base dans l'ecran, et elle divergerait des qu'un statut serait ajoute.
 */
function valeurLisible(cle: string, valeur: unknown, contexte: Record<string, unknown> | null): string {
  if (valeur === null || valeur === undefined) return "—";
  if (typeof valeur === "boolean") return valeur ? "oui" : "non";
  if (typeof valeur === "string") {
    const traduit = LIBELLES_VALEUR[cle]?.[valeur];
    if (traduit) return traduit;
    if (/^\d{4}-\d{2}-\d{2}T/.test(valeur)) return dateLisible(valeur);
    if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return dateLisible(`${valeur}T00:00:00Z`);
    return valeur;
  }
  if (typeof valeur === "number") {
    // Les montants sont en centimes dans toute la base : affiches bruts, ils
    // sont incomprehensibles et trois fois trop grands. La devise vient de la
    // ligne elle-meme quand elle y est, sinon de celle du registre.
    if (cle.endsWith("_cents") || cle === "amount_cents" || cle === "price_cents" || cle === "quoted_price_cents") {
      const code = typeof contexte?.currency === "string" ? contexte.currency : "XOF";
      return `${(valeur / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ${DEVISE[code] ?? code}`;
    }
    return valeur.toLocaleString("fr-FR");
  }
  return valeurSimple(valeur);
}

/** Les devises que la plateforme Emission, en toutes lettres quand c'est possible. */
const DEVISE: Record<string, string> = { XOF: "FCFA", EUR: "€", USD: "$" };

/** Un champ d'une diff, avec ses deux valeurs rendues lisibles. */
type Champ = {
  cle: string;
  libelle: string;
  avant: string;
  apres: string;
  change: boolean;
};

/**
 * La difference entre `avant` et `apres`, en champs lisibles.
 *
 * Trois cas, parce que ce sont les trois seules formes que le journal
 * contient : une creation (`avant` vide), une suppression (`apres` vide) et une
 * modification. Une creation n'affiche pas « ajout de 14 champs » mais la
 * liste de ce qui a ete mis en place — c'est cela qu'on veut relire six mois
 * plus tard.
 */
function difference(avant: unknown, apres: unknown): Champ[] {
  const avantObjet = objetOuNull(avant);
  const apresObjet = objetOuNull(apres);
  if (!avantObjet && !apresObjet) return [];

  const cles = new Set([...Object.keys(avantObjet ?? {}), ...Object.keys(apresObjet ?? {})]);
  const champs: Champ[] = [];
  for (const cle of [...cles].sort()) {
    const avantPresent = Object.hasOwn(avantObjet ?? {}, cle);
    const apresPresent = Object.hasOwn(apresObjet ?? {}, cle);
    const valeurAvant = avantObjet?.[cle];
    const valeurApres = apresObjet?.[cle];
    champs.push({
      cle,
      libelle: humaniser(cle),
      avant: avantPresent ? valeurLisible(cle, valeurAvant, avantObjet) : "Champ absent",
      apres: apresPresent ? valeurLisible(cle, valeurApres, apresObjet) : "Champ absent",
      change: avantPresent !== apresPresent || !egalAudit(valeurAvant, valeurApres),
    });
  }
  return champs;
}

function libelleSansDifference(entree: Pick<Entree, "avant" | "apres">): string {
  if (entree.avant !== null && entree.apres === null) return "Enregistrement supprimé.";
  if (entree.avant === null && entree.apres === null) return "Aucun état avant/après n’a été enregistré.";
  if (entree.avant === null) return "Création enregistrée, sans état antérieur à comparer.";
  return "Aucun changement de valeur détecté.";
}

function nombreFr(valeur: number | null | undefined): string {
  return typeof valeur === "number" && Number.isFinite(valeur) ? valeur.toLocaleString("fr-FR") : "—";
}

function raisonDe(erreur: unknown) {
  return raisonDepuisErreur(erreur, "Le journal n’a pas abouti.");
}

/** Lecture de la reponse : `null` quand la forme n'est pas exploitable. */
function lireReponse(corps: unknown): { entrees: Entree[]; pagination: PaginationJournal } | null {
  if (!corps || typeof corps !== "object") return null;
  const enveloppe = corps as Record<string, unknown>;
  if (!Array.isArray(enveloppe.entrees) || !enveloppe.pagination || typeof enveloppe.pagination !== "object") return null;

  const entrees: Entree[] = [];
  for (const brut of enveloppe.entrees) {
    if (!brut || typeof brut !== "object") continue;
    const ligne = brut as Record<string, unknown>;
    if (typeof ligne.id !== "number" || typeof ligne.at !== "string" || typeof ligne.action !== "string") continue;
    entrees.push({
      id: ligne.id,
      at: ligne.at,
      acteur: typeof ligne.acteur === "string" ? ligne.acteur : "",
      action: ligne.action,
      cible: typeof ligne.cible === "string" ? ligne.cible : "",
      cible_id: typeof ligne.cible_id === "string" ? ligne.cible_id : null,
      cible_nom: typeof ligne.cible_nom === "string" ? ligne.cible_nom : null,
      avant: ligne.avant ?? null,
      apres: ligne.apres ?? null,
      detail: ligne.detail ?? null,
    });
  }

  const p = enveloppe.pagination as Record<string, unknown>;
  return {
    entrees,
    pagination: {
      page: typeof p.page === "number" ? p.page : 1,
      taille: typeof p.taille === "number" ? p.taille : TAILLE_PAR_DEFAUT,
      total: typeof p.total === "number" ? p.total : entrees.length,
      pages: typeof p.pages === "number" ? p.pages : 1,
      total_exact: p.total_exact === true,
    },
  };
}

export function AdminJournal({
  relecture = 0,
}: {
  /** Compteur du bouton « Actualiser » global : en dependance, il relit la route comme `tentative`. */
  relecture?: number;
} = {}) {
  const [modeAffichage, setModeAffichage] = useState<ModeAffichage>("grille");
  const [saisies, setSaisies] = useState<Filtres>(FILTRES_VIDES);
  const [filtres, setFiltres] = useState<Filtres>(FILTRES_VIDES);
  const [page, setPage] = useState(1);
  const [taille, setTaille] = useState(TAILLE_PAR_DEFAUT);
  /**
   * La derniere lecture ACCOMPLIE, avec la cle de requete qui l'a produite.
   *
   * Le drapeau « chargement » en decoule par comparaison : il ne serait pas honnete
   * de le poser avant la requete, puisque l'ecran afficherait « chargement » sur une
   * liste deja lue. La cle porte aussi la page, donc une lecture qui n'aboutit pas
   * laisse voir l'echec au lieu de faire disparaitre les entrees precedentes.
   */
  const [reponse, setReponse] = useState<{
    cle: string;
    entrees: Entree[];
    pagination: PaginationJournal;
  } | null>(null);
  /** Id de l'entree dont l'aperçu est ouvert, ou `null`. Une seule à la fois. */
  const [detailOuvert, setDetailOuvert] = useState<number | null>(null);
  const [erreurLecture, setErreurLecture] = useState<{ cle: string; texte: string } | null>(null);
  const [tentative, setTentative] = useState(0);

  const idDetail = useId();

  const sequence = useRef(0);

  /**
   * La page a lire.
   *
   * Un filtre pose ou efface renvoie a la premiere page : rester en page 12 d'un
   * journal qui n'en a que deux afficherait un vide, lu comme une perte de
   * donnees. La remise a zero se fait donc dans les gestes qui changent les
   * filtres ou la taille, et non dans un effet qui les surveillerait : cet effet
   * declencherait une seconde requete pour la meme liste.
   */
  const pageLue = page;

  /** Ce que la lecture en cours demande : sert de cle et de comparateur. */
  const cleJournal = `${pageLue}|${taille}|${Object.entries(filtres)
    .map(([cle, valeur]) => `${cle}=${valeur.trim()}`)
    .join("&")}`;
  const aJour = reponse !== null && reponse.cle === cleJournal;
  const erreurCourante = erreurLecture?.cle === cleJournal ? erreurLecture.texte : null;
  const chargement = !aJour && !erreurCourante;

  useEffect(() => {
    const maCle = cleJournal;
    const mien = ++sequence.current;
    const arret = new AbortController();

    const parametres = new URLSearchParams();
    for (const [cle, valeur] of Object.entries(filtres)) {
      const propre = valeur.trim();
      if (propre) parametres.set(cle, propre);
    }
    parametres.set("page", String(pageLue));
    parametres.set("taille", String(taille));

    fetch(`${URL_JOURNAL}?${parametres.toString()}`, { cache: "no-store", signal: arret.signal })
      .then(async (r) => {
        const corps = await r.json().catch(() => null);
        if (!r.ok) {
          const message = r.status === 401
            ? MESSAGE_SESSION_EXPIREE
            : corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
              ? ((corps as Record<string, unknown>).error as string)
              : "Le journal n’a pas abouti.";
          throw new Error(message);
        }
        const lu = lireReponse(corps);
        if (!lu) throw new Error("Le journal a renvoyé une réponse illisible.");
        return lu;
      })
      .then((lu) => {
        if (mien !== sequence.current) return;
        setErreurLecture(null);
        setReponse({ cle: maCle, entrees: lu.entrees, pagination: lu.pagination });
      })
      .catch((erreur: unknown) => {
        if (mien !== sequence.current) return;
        if (erreur instanceof DOMException && erreur.name === "AbortError") return;
        setErreurLecture({ cle: maCle, texte: raisonDe(erreur) });
      });

    return () => arret.abort();
  }, [cleJournal, filtres, pageLue, taille, tentative, relecture]);

  const poserFiltre = useCallback((cle: keyof Filtres, valeur: string) => {
    setSaisies((courantes) => ({ ...courantes, [cle]: valeur }));
  }, []);

  /** Efface la saisie ET les filtres appliques, puis repart de la premiere page. */
  const effacerFiltres = useCallback(() => {
    setSaisies(FILTRES_VIDES);
    setFiltres(FILTRES_VIDES);
    setPage(1);
  }, []);

  /** Applique les filtres apres un temps d'arret : une requete par lettre serait dix requetes. */
  useEffect(() => {
    if (JSON.stringify(saisies) === JSON.stringify(filtres)) return;
    const minuteur = setTimeout(() => {
            // Les filtres changent, donc la page demandee n'a plus de sens : on
            // repart de la premiere plutot que de lire une page 12 d'un journal
            // qui n'en a que deux.
            setFiltres(saisies);
            setPage(1);
          }, DELAI_FILTRE_MS);
    return () => clearTimeout(minuteur);
  }, [saisies, filtres]);

  const pagination = reponse?.pagination ?? { page: 1, taille: TAILLE_PAR_DEFAUT, total: 0, pages: 1, total_exact: false };
  const entrees = reponse?.entrees ?? [];

  /** Exporte tous les champs de la page, avec les valeurs deja redactees par l'API. */
  function exporterJournal() {
    if (!aJour || erreurCourante || !entrees.length) return;
    exporterListeCsv(
      `journal-administration-page-${pagination.page}`,
      [
        "ID journal",
        "Horodatage UTC exact",
        "Horodatage Ouagadougou (Afrique/Ouagadougou)",
        "Acteur",
        "Action lisible",
        "Action technique",
        "Cible lisible",
        "Cible technique",
        "Nom / référence de la cible",
        "Identifiant cible",
        "Changements",
        "État avant (JSON expurgé)",
        "État après (JSON expurgé)",
        "Détails (JSON expurgé)",
      ],
      entrees.map((entree) => {
        const changements = difference(entree.avant, entree.apres)
          .filter((champ) => champ.change)
          .map((champ) => `${champ.libelle} : ${champ.avant} → ${champ.apres}`)
          .join(" · ");
        return [
          entree.id,
          dateUtc(entree.at),
          dateLisible(entree.at),
          entree.acteur,
          libelleActionEntree(entree),
          entree.action,
          libelleCible(entree.cible),
          entree.cible,
          entree.cible_nom ?? "",
          entree.cible_id ?? "",
          changements || libelleSansDifference(entree),
          entree.avant === null ? "" : JSON.stringify(entree.avant),
          entree.apres === null ? "" : JSON.stringify(entree.apres),
          entree.detail === null ? "" : JSON.stringify(entree.detail),
        ];
      }),
    );
  }

  const filtresActifs = Object.values(filtres).some((valeur) => valeur.trim() !== "");

  // Le ton de la pastille d'action : une radiation et une inscription ne se
  // regardent pas comme un changement d'etat ordinaire.
  function tonAction(action: string) {
    if (action.includes("retire") || action.includes("supprime") || action.includes("annul")) return "rouge" as const;
    if (
      action.includes("cree") ||
      action.includes("ajoute") ||
      action.includes("paye") ||
      action.includes("nomme") ||
      action === "site_client_provisionne"
    ) return "vert" as const;
    return "neutre" as const;
  }

  const colonnes: ColonneTableau<Entree>[] = [
    {
      cle: "quand",
      titre: "Quand",
      rendu: (entree) => (
        <span className={styles.quand}>
          <Horodatage valeur={entree.at} />
          <small className={styles.cibleId}>entrée #{entree.id}</small>
        </span>
      ),
    },
    {
      cle: "acteur",
      titre: "Qui",
      rendu: (entree) => (
        <span className={styles.acteur}>
          {entree.acteur}
        </span>
      ),
    },
    {
      cle: "action",
      titre: "Quoi",
      rendu: (entree) => (
        <span className={styles.action}>
          <Badge ton={tonAction(entree.action)}>{libelleActionEntree(entree)}</Badge>
          <small className={styles.cible}>
            {libelleCible(entree.cible)}{entree.cible_nom ? ` · ${entree.cible_nom}` : ""}
          </small>
          {entree.cible_id ? <small className={styles.cibleId}>ID : {entree.cible_id}</small> : null}
        </span>
      ),
    },
    {
      cle: "changement",
      titre: "Ce qui a changé",
      rendu: (entree) => {
        const champs = difference(entree.avant, entree.apres).filter((champ) => champ.change);
        if (!champs.length) {
          return <span className={styles.rien}>{libelleSansDifference(entree)}</span>;
        }
        // Trois champs suffisent à comprendre un changement ; les suivants sont
        // dans l’aperçu. Une cellule de dix lignes ferait exploser la page et
        // cacherait les actions voisines.
        const apercu = champs.slice(0, 3);
        return (
          <ul className={styles.champs}>
            {apercu.map((champ) => (
              <li key={champ.cle}>
                <span className={styles.champLibelle}>{champ.libelle}</span>
                <span className={styles.avant}>{champ.avant}</span>
                <span aria-hidden="true" className={styles.fleche}>→</span>
                <span className={styles.apres}>{champ.apres}</span>
              </li>
            ))}
            {champs.length > apercu.length ? (
              <li className={styles.reste}>{champs.length - apercu.length} autre{champs.length - apercu.length > 1 ? "s" : ""} champ{champs.length - apercu.length > 1 ? "s" : ""}</li>
            ) : null}
          </ul>
        );
      },
    },
    {
      cle: "detail",
      titre: "Détail",
      aligne: "droite",
      rendu: (entree) => (
        <button
          type="button"
          className={styles.boutonDetail}
          aria-haspopup="dialog"
          aria-label={`Voir le détail de l’action ${libelleActionEntree(entree)} sur ${libelleCible(entree.cible)}${entree.cible_nom ? ` ${entree.cible_nom}` : ""}`}
          onClick={() => setDetailOuvert(entree.id)}>
          Voir
        </button>
      ),
    },
  ];

  const entreeDetail = detailOuvert === null
    ? null
    : entrees.find((entree) => entree.id === detailOuvert) ?? null;

  return (
    <section className={`console-page ${styles.journal}`} aria-label={libelleOnglet("journal")}>
      <EnTeteConsole
        surtitre={surtitreOnglet("journal")}
        titre={libelleOnglet("journal")}
        compteur={nombreFr(pagination.total)}
        description="Chaque ligne dit l’action, son auteur et ce qui a changé. Un filtre ne supprime jamais l’historique : il en change seulement la page."
      />
      <PanneauConsole
        titre="Filtrer le journal"
        description="Retrouvez une trace par la recherche libre (action, cible ou auteur), par son identifiant exact, son auteur, sa cible, son action ou sa période. Un filtre ne supprime jamais l’historique.">
      <form
        className="toolbar"
        noValidate
        onSubmit={(evenement) => {
          // Le filtrage est automatique, mais le formulaire reste soumettable
          // au clavier : sans `preventDefault` son action rechargerait la page.
          evenement.preventDefault();
          setFiltres(saisies);
          setPage(1);
        }}>
        <div className={styles.champFiltre}>
          <label htmlFor={`${idDetail}-q`}>Recherche libre</label>
          <input
            id={`${idDetail}-q`}
            type="search"
            value={saisies.q}
            placeholder="action, cible ou qui…"
            onChange={(evenement) => poserFiltre("q", evenement.target.value)}
          />
        </div>
        <div className={styles.champFiltre}>
          <label htmlFor={`${idDetail}-id`}>ID exact</label>
          <input
            id={`${idDetail}-id`}
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={saisies.id}
            placeholder="ex. 1842"
            onChange={(evenement) => poserFiltre("id", evenement.target.value)}
          />
        </div>
        <div className={styles.champFiltre}>
          <label htmlFor={`${idDetail}-acteur`}>Qui</label>
          <input
            id={`${idDetail}-acteur`}
            type="search"
            value={saisies.acteur}
            placeholder="adresse@exemple.com"
            onChange={(evenement) => poserFiltre("acteur", evenement.target.value)}
          />
        </div>
        <div className={styles.champFiltre}>
          <label htmlFor={`${idDetail}-cible`}>Sur quoi</label>
          <input
            id={`${idDetail}-cible`}
            type="search"
            list={`${idDetail}-cibles`}
            value={saisies.cible}
            placeholder="toutes les cibles"
            onChange={(evenement) => poserFiltre("cible", evenement.target.value)}
          />
          <datalist id={`${idDetail}-cibles`}>
            {CIBLES_CONNUES.map((cible) => (
              <option key={cible} value={cible} />
            ))}
          </datalist>
        </div>
        <div className={styles.champFiltre}>
          <label htmlFor={`${idDetail}-action`}>Action</label>
          <input
            id={`${idDetail}-action`}
            type="search"
            value={saisies.action}
            placeholder="toutes les actions"
            onChange={(evenement) => poserFiltre("action", evenement.target.value)}
          />
        </div>
        <div className={styles.champFiltre}>
          <label htmlFor={`${idDetail}-depuis`}>Depuis le</label>
          <input
            id={`${idDetail}-depuis`}
            type="date" lang="fr"
            value={saisies.depuis}
            onChange={(evenement) => poserFiltre("depuis", evenement.target.value)}
          />
        </div>
        <div className={styles.champFiltre}>
          <label htmlFor={`${idDetail}-jusqua`}>Jusqu’au</label>
          <input
            id={`${idDetail}-jusqua`}
            type="date" lang="fr"
            value={saisies.jusqua}
            onChange={(evenement) => poserFiltre("jusqua", evenement.target.value)}
          />
        </div>
        <button type="submit" className="ui-bouton" disabled={chargement}>
          {chargement ? "Filtrage…" : "Filtrer"}
        </button>
        <button
          type="button"
          className="ui-bouton-fantome"
          disabled={!filtresActifs}
          onClick={effacerFiltres}>
          Effacer
        </button>
        <Bouton
          variante="ghost"
          type="button"
          chargement={chargement}
          onClick={() => {
            setErreurLecture(null);
            setReponse(null);
            setTentative((courante) => courante + 1);
          }}>
          {chargement ? "Actualisation…" : "Actualiser"}
        </Bouton>
      </form>
      </PanneauConsole>

      {!erreurCourante && !chargement ? (
        <GrilleKpi auto>
          <KpiConsole
            icone="journal"
            ton={pagination.total_exact ? "bleu" : "orange"}
            libelle="Entrées au journal"
            valeur={nombreFr(pagination.total)}
            note={pagination.total_exact ? "comptées" : "estimation du plan de requête"}
          />
          <KpiConsole
            icone="horloge"
            ton="neutre"
            libelle="Période"
            valeur={filtres.depuis || filtres.jusqua ? "Filtrée" : "Complète"}
            note={
              filtres.depuis || filtres.jusqua
                ? `${filtres.depuis || "début"} → ${filtres.jusqua || "aujourd’hui"}`
                : "tout l’historique disponible"
            }
          />
          <KpiConsole icone="espaces" ton="vert" libelle="Entrées sur cette page" valeur={entrees.length} note={`page ${pagination.page} sur ${pagination.pages}`} />
          <KpiConsole icone="securite" ton="neutre" libelle="Filtres actifs" valeur={filtresActifs ? "Oui" : "Non"} note="la recherche ne vide jamais l’historique" />
        </GrilleKpi>
      ) : null}

      <PanneauConsole
        titre="Entrées du journal"
        description="Chaque ligne dit l’action, son auteur et ce qui a changé. Le détail complet s’ouvre dans un tiroir, sans déplacer l’historique."
        actions={
          <>
            <SelecteurModeAffichage value={modeAffichage} onChange={setModeAffichage} />
            <button
              type="button"
              className="ui-bouton-fantome"
              disabled={chargement || Boolean(erreurCourante) || !entrees.length || !aJour}
              onClick={exporterJournal}>
              Exporter en CSV ({aJour ? entrees.length : 0})
            </button>
          </>
        }>

      {erreurCourante ? (
        <div className="notice warning" role="alert">
          <p>{erreurCourante}</p>
          {erreurCourante === MESSAGE_SESSION_EXPIREE ? (
            <a className="button-secondary" href="/connexion">
              Se reconnecter
            </a>
          ) : null}
          <button
            type="button"
            className="ui-bouton-fantome"
            onClick={() => {
              setErreurLecture(null);
              setReponse(null);
              setTentative((courante) => courante + 1);
            }}>
            Réessayer
          </button>
        </div>
      ) : chargement ? (
        <Squelette lignes={6} colonnes={5} />
      ) : (
        <>
          <TableauDonnees
            colonnes={colonnes}
            lignes={entrees}
            cleLigne={(entree) => String(entree.id)}
            resume={`entrées du journal d’administration, page ${pagination.page}`}
            modeAffichage={modeAffichage}
            carteMobile={{
              titre: (entree) => `${libelleActionEntree(entree)} · ${entree.acteur}`,
              colonnes: ["quand", "changement", "detail"],
            }}>
            <EtatVide
              titre="Aucune opération"
              description={
                filtresActifs
                  ? "Aucune opération ne correspond à ces filtres. Effacez-les ou élargissez la période pour revoir l’historique."
                  : "Le journal ne contient encore aucune opération. Il se remplit dès la première modification faite depuis la console."
              }>
              {filtresActifs ? (
                <button type="button" className="ui-bouton-fantome" onClick={effacerFiltres}>
                  Effacer les filtres
                </button>
              ) : null}
            </EtatVide>
          </TableauDonnees>

          <Drawer
            open={entreeDetail !== null}
            title={entreeDetail
              ? `Entrée #${entreeDetail.id} · ${libelleActionEntree(entreeDetail)} · ${libelleCible(entreeDetail.cible)}${entreeDetail.cible_nom ? ` · ${entreeDetail.cible_nom}` : ""}${entreeDetail.cible_id ? ` (${entreeDetail.cible_id})` : ""}`
              : "Détail du journal"}
            description={entreeDetail ? `${displayRelatif(entreeDetail.at)} par ${entreeDetail.acteur}` : undefined}
            onClose={() => setDetailOuvert(null)}>
            {entreeDetail ? <DetailEntree entree={entreeDetail} /> : null}
          </Drawer>

          <div className="panel-subsection">
          <p className="muted" role="status">
            {nombreFr(entrees.length)} élément{entrees.length > 1 ? "s" : ""} affiché{entrees.length > 1 ? "s" : ""} sur cette page
            {" · "}{nombreFr(pagination.total)} au total{pagination.total_exact ? "" : " (estimation)"}
          </p>
          <Pagination
            page={pagination.page}
            pages={pagination.pages}
            total={pagination.total}
            taille={pagination.taille}
            libelle="entrées"
            totalApproximatif={!pagination.total_exact}
            onPage={setPage}
            onTaille={(demande) => {
              // Changer de taille de page impose de revenir a la premiere : la
              // page 12 d'une liste de 20 lignes n'a pas de page 12 en 50 lignes,
              // et le vide affiche se lirait comme une perte d'entrees.
              setTaille(demande);
              setPage(1);
            }}
          />
          </div>
        </>
      )}
      </PanneauConsole>
    </section>
  );
}

/**
 * Le détail d’une entrée, affiché dans un tiroir.
 *
 * Il porte tout : tous les champs de `avant` et de `apres` — y compris ceux qui
 * n'ont pas changé, parce qu'une ligne de journal qui montre une valeur figée
 * est ce qui permet de reconstituer l'état — et le champ libre `detail`, que
 * les écrans remplissent avec le numéro d'une facture, un identifiant, une
 * période.
 */
function DetailEntree({ entree }: { entree: Entree }) {
  const champs = difference(entree.avant, entree.apres);
  const avant = objetOuNull(entree.avant);
  const apres = objetOuNull(entree.apres);
  const brut = objetOuNull(entree.detail);

  return (
    <div className={styles.detail}>
      <dl className={styles.detailMeta}>
        <div><dt>Identifiant de trace</dt><dd>{entree.id}</dd></div>
        <div><dt>Horodatage UTC</dt><dd><code>{dateUtc(entree.at)}</code></dd></div>
        <div><dt>Acteur</dt><dd>{entree.acteur}</dd></div>
        <div><dt>Action</dt><dd>{libelleActionEntree(entree)} <code>{entree.action}</code></dd></div>
        <div><dt>Cible</dt><dd>{libelleCible(entree.cible)} <code>{entree.cible}</code></dd></div>
        <div>
          <dt>Nom / référence de la cible</dt>
          <dd>{entree.cible_nom ?? "Non disponible dans l’événement ou l’enregistrement"}</dd>
        </div>
        <div><dt>Identifiant cible</dt><dd>{entree.cible_id ?? "Non renseigné par l’événement"}</dd></div>
      </dl>
      {champs.length ? (
        <table className={styles.detailTableau}>
          <caption className="visually-hidden">État avant et après, champ par champ</caption>
          <thead>
            <tr>
              <th scope="col">Champ</th>
              <th scope="col">Avant</th>
              <th scope="col">Après</th>
            </tr>
          </thead>
          <tbody>
            {champs.map((champ) => (
              <tr key={champ.cle} data-change={champ.change ? "oui" : "non"}>
                <th scope="row">{champ.libelle}</th>
                <td>{champ.avant}</td>
                <td>{champ.apres}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">{libelleSansDifference(entree)}</p>
      )}

      {brut ? (
        <dl className={styles.detailLibre}>
          {Object.entries(brut).map(([cle, valeur]) => (
            <div key={cle}>
              <dt>{humaniser(cle)}</dt>
              <dd>{valeurLisible(cle, valeur, brut)}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {/* Les etats JSON restent accessibles; l'API masque les champs sensibles avant de les transmettre. */}
      {avant || apres ? (
        <details className={styles.brut}>
          <summary>États enregistrés (valeurs sensibles masquées)</summary>
          <pre>{JSON.stringify({ avant: entree.avant, apres: entree.apres }, null, 2)}</pre>
        </details>
      ) : null}
    </div>
  );
}
