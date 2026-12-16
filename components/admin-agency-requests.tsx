"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { z } from "zod";

import {
  Badge,
  ChampRecherche,
  ChargementConsole,
  Confirmation,
  Drawer,
  EtatVide,
  FileMessages,
  Pagination,
  Bouton,
  Squelette,
  type Ton,
} from "@/components/ui";
import { STATUTS_DEMANDE, decrireStatutAgent } from "@/lib/agency-shared-contract";
import { schemaFiltres } from "@/lib/agency-validation";
import {
  analyserLignes,
  construireCorpsCreationDevis,
  lirePrestationsDevis,
  MAX_LIGNES_DEVIS,
  montantLigneCents,
  nouvelleLigneSaisie,
  type LigneSaisie,
  type PrestationDevis,
} from "@/lib/agency-devis-form";

import { bornerRecherche, TAILLES_PAGE } from "./admin/contrat";
import { bornerPage } from "./admin/donnees";
import { raisonDepuisErreur } from "./admin/raison-erreur";
import { useConfirmation, useFileMessages } from "./admin/etats";
import { estAnnulationStepUp, fetchAvecReauthentification, lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";
import { montant } from "./admin-billing";
import { MessagesDemandeAdmin } from "./admin-agency-messages";
import { SelecteurSuivi, SuiviDossiers } from "./admin/suivi-dossiers";
import styles from "./admin-agency-requests.module.css";
import stylesChat from "./admin/panneau-demandes.module.css";
import { PanneauConsole } from "./admin/console-ui";

/**
 * File de traitement des demandes de prestation, cote agence.
 *
 * Cet ecran est un outil de travail, pas une vitrine : il est pense du point de
 * vue de l'agent qui doit repondre a des clients. Quatre exigences y tiennent.
 *
 *  1. Honnetete des etats. Une panne n'est jamais presentee comme une liste
 *     vide. `reponse` vaut `null` tant que la lecture n'a pas abouti, et une
 *     liste vide signifie seulement que l'API a repondu qu'il n'y avait rien.
 *     Confondre les deux ferait croire a un agent qu'aucun client n'attend, et
 *     lui ferait promettre un suivi qui n'existe pas.
 *  2. Un total qui se defend. `total_exact` dit si le compte vient de la base ou
 *     du plan de requete. Une estimation n'est jamais presentee comme un compte,
 *     et la pagination la presente deja comme telle.
 *  3. Regle de cloture expliquee avant le clic. La regle « une demande payante
 *     non reglee ne peut pas etre livree » tient dans la fonction
 *     `agency_demande_peut_etre_cloturee`, cote base. L'ecran en affiche la
 *     consequence : le bouton « Livrer » est desactive et dit pourquoi, plutot
 *     que d'echouer apres coup. Un agent qui comprend la regle ne la contourne
 *     pas.
 *  4. Aucune donnee inventee. Pas de ligne d'exemple, pas de montant de
 *     remplacement : une information absente est signalee, jamais remplie.
 *
 * ---------------------------------------------------------------------------
 * LA FILE EST PAGINEE, ET ELLE LE DIT
 * ---------------------------------------------------------------------------
 * Elle ne l'etait pas. L'ecran demandait `?taille=100` sans jamais envoyer de
 * `page` : il montrait les cent demandes les plus recentes et annoncait un total
 * que personne ne pouvait atteindre, ni en parcourant les pages, ni par le nom
 * du demandeur. Au-dela de la centieme, la demande existait sans etre trouvable.
 *
 * La pagination est donc reelle, et tout ce qui en decoule est nomme a l'ecran,
 * parce que la pagination change la portee de plusieurs affirmations :
 *
 *  - les onglets « a traiter » et « toutes » filtrent LA PAGE, pas la file. Le
 *    serveur n'accepte qu'un `statut` par requete et « a traiter » en regroupe
 *    trois ; ces deux vues restent donc des vues de la page lue, et le disent
 *    dans leurs libelles ;
 *  - l'ordre d'urgence des fiches ne porte que sur la page affichee, pour la
 *    meme raison : le serveur rend par date de reception decroissante, et son
 *    tri n'est pas parametrable ;
 *  - le total exact s'affiche comme un compte, une estimation du plan s'affiche
 *    comme une estimation, en orange, et la pagination l'ecrit aussi.
 *
 * Contrat appele, celui de `app/api/admin/agency/requests` et de sa route par
 * identifiant :
 *
 *   GET    /api/admin/agency/requests?page=&taille=&statut=&q=&depuis=&jusqua=&archive=&client_attend_reponse=true
 *          -> 200 { demandes: [ ... ], pagination: { page, taille, total, pages, total_exact } }
 *          `q` porte sur le sujet et l'e-mail du demandeur.
 *          `client_attend_reponse=true` limite la file aux demandes ou le client
 *          attend une reponse de l'agence (filtre serveur, avant pagination).
 *          `depuis` est inclus
 *          et `jusqua` exclu : le serveur ajoute lui-meme le lendemain, et cet
 *          ecran ne l'ajoute pas. `archive` vaut `actifs` par defaut, `archives`
 *          ou `tous`. `total_exact: false` signifie que `total` vient
 *          du plan de requete, donc que c'est une borne et non un compte.
 *          Chaque demande porte ses colonnes brutes, `statut_libelle`,
 *          `service_title`, `site_name`, `peut_etre_cloturee` et le tableau
 *          `evenements`. Une reponse `{ disponible: false }` est traitee comme
 *          une panne : elle dit que la base ne repond pas, pas que la file est
 *          vide.
 *
 *   POST   /api/admin/agency/devis
 *          -> 201 { devis: { id, number, total_cents, lignes, ... } }
 *          Corps : { request_id, lignes: [{ label, quantity,
 *          unit_price_cents }], jours_validite, notes }. La creation d'un
 *          devis en lignes est le seul geste de chiffrage de cet ecran : la
 *          transition `chiffrer` de la demande est ensuite enchainee avec le
 *          total renvoye par la creation, dans le meme geste.
 *
 *   PATCH  /api/admin/agency/requests
 *          -> { ids: [uuid], action, ... }
 *          `action` : chiffrer (montant_cents, echeance?), accepter,
 *          mettre_en_cours, refuser (motif), livrer, annuler (motif?), ou
 *          marquer_payee. Le serveur decide du statut et de l'evenement ecrit ;
 *          le navigateur n'en invente aucun. Une note libre se depose par
 *          l'action `note` (texte), que cet ecran enchaine quand l'action
 *          principale ne porte pas de champ de texte. `archiver` (ids, archived)
 *          range ou restaure une demande sans changer son statut ni son suivi.
 *
 *   GET    /api/admin/agency/requests/{id}
 *          -> { demande: {...}, evenements: [ ... ] }
 *          N'est appele que si la liste ne porte pas deja l'historique.
 *
 * Chaque relecture se fait par `fetch` : la page ne se recharge jamais, l'agent
 * garde la demande qu'il traite sous les yeux.
 */

const URL_DEMANDES = "/api/admin/agency/requests";

/**
 * Vingt demandes par page.
 *
 * Le serveur en accepte cent, et cent restent proposables au selecteur : la
 * borne est celle de l'API, pas la notre. Vingt est le defaut de cet ecran pour
 * une raison qui lui est propre — chaque relecture relit les evenements de
 * TOUTES les demandes de la page, donc cent fiches feraient attendre l'agent
 * apres chaque « Livrer » pour un simple rafraichissement. A vingt, la page
 * reste une file qu'on parcourt d'un regard, et l'ordre d'urgence garde un sens
 * sur vingt elements. La liste de tailles, elle, vient de la console.
 */
const TAILLE_PAR_DEFAUT = 20;

/**
 * Les filtres tels que l'API les valide, et pas un second jeu de regles.
 *
 * `schemaFiltres` est la source des bornes de page, de taille et de statut : le
 * recopier ici ferait qu'une `taille=500` parte au serveur pour en revenir en
 * `400`, refusee comme une panne alors que c'est une saisie. Les trois
 * parametres que la route ajoute — `q`, `depuis`, `jusqua` — sont declares ici
 * avec les memes bornes que dans
 * `app/api/admin/agency/requests/route.ts`, ou ils sont valides ET decoupes :
 * une date qui n'est pas en `AAAA-MM-JJ` n'a pas de lendemain a calculer.
 *
 * `depuis <= jusqua` se verifie ici plutot que de se laisser refuser : une
 * periode inversee doit se voir dans le formulaire, pas arriver comme une panne.
 *
 * Il manque la borne basse de `q` que porte la route, et c'est volontaire : elle
 * existe pour que `?q=` vide vaille absence de filtre, alors qu'ici un `q` vide
 * ou seulement blanc n'est tout simplement pas envoye.
 */
const schemaFile = schemaFiltres
  .extend({
    archive: z.enum(["actifs", "archives", "tous"]),
    q: z
      .string({ error: "Recherche invalide." })
      .trim()
      .max(120, "Recherche : 120 caractères au maximum.")
      .optional(),
    depuis: z
      .string({ error: "Date de début invalide." })
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Date de début invalide : utilisez le format AAAA-MM-JJ.")
      .optional(),
    jusqua: z
      .string({ error: "Date de fin invalide." })
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Date de fin invalide : utilisez le format AAAA-MM-JJ.")
      .optional(),
    // File « a repondre » : le serveur filtre sur toute la file avant pagination.
    client_attend_reponse: z.literal("true").optional(),
  })
  .refine((filtres) => !filtres.depuis || !filtres.jusqua || filtres.depuis <= filtres.jusqua, {
    error: "La période commence après sa fin.",
    path: ["depuis"],
  });

/** Ce que l'agent saisit. Une chaine vide est une absence de filtre, jamais une valeur. */
type Saisies = {
  archive: "actifs" | "archives" | "tous";
  q: string;
  statut: string;
  depuis: string;
  jusqua: string;
  clientAttendReponse: boolean;
  page: number;
  taille: number;
};

/** Les filtres de la file et la page demandee : la page en fait partie, sans en etre un filtre. */
type Filtres = Saisies;

const FILTRES_VIDES: Filtres = {
  archive: "actifs",
  q: "",
  statut: "",
  depuis: "",
  jusqua: "",
  clientAttendReponse: false,
  page: 1,
  taille: TAILLE_PAR_DEFAUT,
};

/**
 * Un filtre change ramene a la premiere page ; rien d'autre ne le fait.
 *
 * Meme regle que `patcherFiltres` dans `components/admin/etats.ts`, que cet
 * ecran ne peut pas reutiliser tel quel : ce type porte un tri que l'API de la
 * file ne propose pas. Sans cette remise a zero, la page 5 d'une liste filtree
 * est soit vide, soit la derniere page d'un resultat qui en compte trois — et
 * dans les deux cas l'agent lit un vide comme une perte de demandes.
 */
function patcher(filtres: Filtres, patch: Partial<Filtres>): Filtres {
  return { ...filtres, ...patch, page: patch.page ?? 1 };
}

/**
 * Ce que l'ecran demande, une fois valide.
 *
 * Les chaines vides disparaissent : le serveur les traiterait deja comme des
 * absences de filtre, et les garder ferait croire que deux saisies identiques
 * sont deux lectures differentes.
 */
function lireFiltres(saisies: Filtres) {
  const parse = schemaFile.safeParse({
    archive: saisies.archive,
    q: saisies.q.trim() || undefined,
    statut: saisies.statut || undefined,
    depuis: saisies.depuis || undefined,
    jusqua: saisies.jusqua || undefined,
    client_attend_reponse: saisies.clientAttendReponse ? "true" : undefined,
    page: saisies.page,
    taille: saisies.taille,
  });
  if (!parse.success) {
    return { demande: null as z.infer<typeof schemaFile> | null, erreur: parse.error.issues[0]?.message ?? "Filtres invalides." };
  }
  return { demande: parse.data, erreur: null as string | null };
}

/**
 * La requete, et la CLE de lecture dans le meme calcul.
 *
 * La cle contient la requete et le compteur de relecture : c'est ce qui permet
 * de distinguer « les filtres ont change » de « on a appuye sur Actualiser »,
 * donc d'afficher un squelette dans un cas et pas dans l'autre. Elle ne peut pas
 * diverger de ce qui part, puisque c'est la meme chaine.
 */
function construireRequete(filtres: z.infer<typeof schemaFile>): string {
  const parametres = new URLSearchParams();
  parametres.set("archive", filtres.archive);
  if (filtres.q) parametres.set("q", filtres.q);
  if (filtres.statut) parametres.set("statut", filtres.statut);
  if (filtres.depuis) parametres.set("depuis", filtres.depuis);
  if (filtres.jusqua) parametres.set("jusqua", filtres.jusqua);
  if (filtres.client_attend_reponse) parametres.set("client_attend_reponse", "true");
  parametres.set("page", String(filtres.page));
  parametres.set("taille", String(filtres.taille));
  return parametres.toString();
}

/**
 * Le vocabulaire des statuts n'est pas recopie ici.
 *
 * Il est dans le contrat partage, que le serveur applique deja : la liste
 * sert a reconnaitre un statut que la base ne connait pas, et le libelle a
 * l'afficher quand la reponse n'en porte pas. Les ecrire dans cet ecran
 * donnerait trois listes — celle du contrat, celle du serveur, celle-ci — dont
 * aucune n'a authority sur les deux autres.
 */
const STATUTS = STATUTS_DEMANDE;

/**
 * La couleur ne porte jamais l'information seule : le libelle du statut est
 * toujours affiche a cote. Ce qui change, c'est que la classe n'est plus ecrite
 * en dur dans le nom de la pastille : le ton est un parametre de `Badge`.
 */
const TON_STATUT: Record<string, Ton> = {
  nouvelle: "bleu",
  en_cours: "neutre",
  en_attente_client: "orange",
  livree: "vert",
  annulee: "neutre",
  refusee: "rouge",
};

const LIBELLE_EVENEMENT: Record<string, string> = {
  created: "Demande reçue",
  quoted: "Devis émis",
  accepted: "Devis accepté",
  declined: "Devis refusé",
  in_progress: "Traitement commencé",
  delivered: "Prestation livrée",
  cancelled: "Demande annulée",
  paid: "Paiement enregistré",
  note: "Note de l’agence",
};

const LIBELLE_ACTEUR: Record<string, string> = {
  client: "client",
  agent: "agent",
  systeme: "système",
};

// ----------------------------------------------------------------------------
// Mise en forme
// ----------------------------------------------------------------------------

function horodatage(valeur: string | null) {
  if (!valeur) return "—";
  const instant = Date.parse(valeur);
  if (!Number.isFinite(instant)) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(instant));
}

function jour(valeur: string | null) {
  if (!valeur) return "—";
  const instant = Date.parse(valeur);
  if (!Number.isFinite(instant)) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(instant));
}

/**
 * Anciennete en mots, pas en horodatage : c'est « depuis 3 h » qui dit a l'agent
 * si un client attend, pas « 14:02 ». Une legere derive d'horloge ne produit pas
 * « depuis -2 min » : elle ramene a « a l'instant », qui reste vrai.
 */
function anciennete(iso: string, maintenant: number) {
  const ecart = maintenant - Date.parse(iso);
  if (!Number.isFinite(ecart) || ecart < 0) return "à l’instant";
  const minutes = Math.floor(ecart / 60_000);
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `depuis ${minutes} min`;
  const heures = Math.floor(minutes / 60);
  if (heures < 24) return `depuis ${heures} h`;
  const jours = Math.floor(heures / 24);
  if (jours < 31) return `depuis ${jours} j`;
  return `depuis ${Math.floor(jours / 31)} mois`;
}

/**
 * Une date de filtre, `AAAA-MM-JJ`, en toutes lettres et forcee en UTC.
 *
 * Le serveur lit ces bornes en UTC — c'est lui qui tranche, pour que l'ecran et
 * la base ne puissent pas diverger. La rendre dans le fuseau de la machine qui
 * affiche la decalerait donc d'un jour vers l'ouest, et l'agent verrait « 30
 * septembre » pour un filtre qui, lui, commence le 1er.
 */
function jourLisible(valeur: string) {
  const instant = Date.parse(`${valeur}T00:00:00.000Z`);
  if (!Number.isFinite(instant)) return valeur;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(instant));
}

/**
 * La veille d'une date de filtre, pour RENDRE une borne exclusive.
 *
 * `jusqua` est exclu par le serveur, qui ajoute lui-meme le lendemain. Cette
 * fonction ne sert qu'a ecrire la periode en francais : « du 1er au 29 inclus »
 * est la seule formulation qui ne fait pas compter le 30 deux fois. Elle n'est
 * jamais envoyee, et le jour qu'elle retire n'a pas a etre ajoute ailleurs.
 */
function veilleDe(valeur: string): string {
  const jourUtc = new Date(`${valeur}T00:00:00.000Z`);
  jourUtc.setUTCDate(jourUtc.getUTCDate() - 1);
  return jourUtc.toISOString().slice(0, 10);
}

function nombre(valeur: number) {
  return valeur.toLocaleString("fr-FR");
}

function pluriel(compte: number, singulier: string, pluriel_: string) {
  return `${nombre(compte)} ${compte > 1 ? pluriel_ : singulier}`;
}

// ----------------------------------------------------------------------------
// Regles d'affichage, derivees des colonnes de `agency_requests`
// ----------------------------------------------------------------------------

function estClose(statut: string) {
  return statut === "livree" || statut === "annulee" || statut === "refusee";
}

/** Statuts depuis lesquels une demande peut encore avancer. */
function estOuverte(statut: string) {
  return statut === "nouvelle" || statut === "en_cours" || statut === "en_attente_client";
}

function statutConnu(statut: string) {
  return (STATUTS as readonly string[]).includes(statut);
}

/**
 * Un montant reste a encaisser quand il est chiffre et non gratuit, au
 * sens du verdict prix du backend : un 0 « inclus » reste a marquer paye
 * avant livraison (le serveur refuse de livrer un inclus non regle), une
 * prestation gratuite chiffree a un montant n'a rien a encaisser.
 */
function estPayante(demande: Demande) {
  return demande.prix.chiffre && !demande.prix.gratuite;
}

function echeanceDepassee(demande: Demande) {
  if (!demande.due_at) return false;
  const fin = Date.parse(demande.due_at);
  return Number.isFinite(fin) && fin < Date.now();
}

/**
 * Raison pour laquelle la livraison est refusee, ou `null` si elle est permise.
 *
 * C'est, a l'identique, la garde `livrer` du backend (`TRANSITIONS` +
 * controles prix dans `agency-request-actions.ts` chez mgs) : demande ouverte,
 * montant chiffre, et — sauf prestation gratuite — reglement enregistre. Le
 * verdict prix relaie par l'API fait foi sur les montants ; le flag
 * `peut_etre_cloturee` reste un garde-fou supplementaire quand il parle, mais
 * il ne suffit pas : il autorise un « inclus » non regle que `livrer` refuse.
 */
function raisonBlocage(demande: Demande): string | null {
  if (estClose(demande.status)) return "Demande close.";
  if (!demande.prix.chiffre) {
    return demande.formation_initiale_incluse
      ? "Livraison bloquée : la formation initiale est incluse, mais aucun montant n’est chiffré — le serveur refuse la livraison sans chiffrage."
      : "Livraison bloquée : cette demande n’a pas encore de devis. Chiffrez-la avant de la livrer : une prestation livrée sans devis ne serait ni facturée, ni justifiable.";
  }
  if (!demande.prix.gratuite && !demande.is_paid) {
    if (!demande.paiement_renseigne) {
      return "Paiement non indiqué par l’API : la livraison reste bloquée tant que l’encaissement n’est pas confirmé.";
    }
    const echeance = demande.due_at
      ? echeanceDepassee(demande)
        ? ` Son échéance du ${jour(demande.due_at)} est dépassée.`
        : ` Son échéance est le ${jour(demande.due_at)}.`
      : " Aucun délai de paiement n’a été fixé.";
    const libelle =
      demande.prix.libelle ??
      ((demande.quoted_price_cents ?? 0) > 0 ? montant(demande.quoted_price_cents ?? 0, demande.currency) : "le montant de cette demande");
    return `Livraison bloquée : le règlement de ${libelle} n’est pas encore enregistré.${echeance} Enregistrez l’encaissement avant de livrer.`;
  }
  if (demande.cloturable === false) return "La base refuse cette clôture pour cette demande.";
  return null;
}

function peutEtreLivree(demande: Demande) {
  return !estClose(demande.status) && raisonBlocage(demande) === null;
}

/**
 * Raison pour laquelle « Creer un devis » n'est pas propose, ou `null` quand
 * le bouton est affiche (ou la demande close, qui dit deja son etat). Meme
 * patron que `raisonBlocage` : la cause s'affiche en texte, jamais un bouton
 * absent sans explication.
 */
function raisonCreationDevis(demande: Demande): string | null {
  if (estClose(demande.status)) return null;
  if (demande.formation_initiale_incluse) {
    return "Créer un devis est indisponible : la formation initiale est incluse.";
  }
  if (demande.devis_statut === "envoye") {
    return "Créer un devis est indisponible : un devis est déjà envoyé pour cette demande. Retrouvez-le dans le panneau des devis.";
  }
  if (demande.devis_statut === "brouillon") {
    return "Créer un devis est indisponible : un brouillon existe déjà pour cette demande. Envoyez-le depuis le panneau des devis.";
  }
  if (demande.status === "en_cours") {
    return "Créer un devis est indisponible : la demande est déjà en cours. Envoyez le devis depuis le panneau des devis.";
  }
  return null;
}

/**
 * Rang dans la file. Ce n'est pas l'ordre d'insertion de la base, c'est
 * « ce qui attend l'agent, du plus bloquant au moins urgent » :
 *
 *   1  payante, non reglee, echeance depassee  — de l'argent qui tarde
 *   2  nouvelle                               — jamais vue
 *   3  en cours                               — le travail est engage
 *   4  payante, non reglee                    — un encaissement a obtenir
 *   5  en attente du client                   — la main est chez le client
 *   6  close                                  — plus rien a faire
 *
 * Une demande en attente du client passe donc apres les autres : elle n'attend
 * rien de l'agent, et la placer en tete reviendrait a cacher du travail neuf.
 *
 * Ce rang ordonne LA PAGE AFFICHEE, pas la file entiere : le serveur rend par
 * date de creation decroissante et son tri n'est pas parametrable. Pretendre le
 * contraire serait mentire, donc l'ecran le dit sous les onglets.
 */
function rang(demande: Demande) {
  if (estClose(demande.status)) return 6;
  if (estPayante(demande) && !demande.is_paid && echeanceDepassee(demande)) return 1;
  if (demande.status === "nouvelle") return 2;
  if (demande.status === "en_cours") return 3;
  if (estPayante(demande) && !demande.is_paid) return 4;
  return 5;
}

/**
 * A l'interieur d'un rang, les plus anciennes d'abord : c'est la file qui
 * vieillit. Les demandes closes sont rangees dans l'autre sens, la plus recente
 * d'abord, parce qu'on les consulte de temps en temps, pas en continu.
 */
function comparerFile(a: Demande, b: Demande) {
  const ra = rang(a);
  const rb = rang(b);
  if (ra !== rb) return ra - rb;
  const ca = Date.parse(a.created_at);
  const cb = Date.parse(b.created_at);
  if (ca !== cb) return ra === 6 ? cb - ca : ca - cb;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// ----------------------------------------------------------------------------
// Erreurs d'API
// ----------------------------------------------------------------------------

/**
 * Une panne n'est pas un echec de reseau interchangeable : ce que l'agent doit
 * en faire n'est pas le meme. Une route absente ne se reessaie pas dans la
 * minute, une session expiree demande d'abord de se reconnecter.
 */
class ErreurApi extends Error {
  constructor(_code: "route" | "session" | "forme" | "reseau" | "serveur", message: string) {
    super(message);
    this.name = "ErreurApi";
  }
}

function raisonDe(erreur: unknown) {
  return raisonDepuisErreur(erreur, "La demande n’a pas pu aboutir.");
}

/** Une reponse non-2xx, traduite en phrase que l'agent peut traiter. */
function erreurDeReponse(reponse: Response, corps: unknown) {
  if (reponse.status === 401) return new ErreurApi("session", MESSAGE_SESSION_EXPIREE);
  if (reponse.status === 404) return new ErreurApi("route", `La route ${URL_DEMANDES} n’existe pas sur ce déploiement.`);
  const message = corps && typeof corps === "object" ? (corps as Record<string, unknown>).error : null;
  const phrase = typeof message === "string" && message.trim() ? message : `Le serveur a refusé l’opération (code ${reponse.status}).`;
  return new ErreurApi("serveur", phrase);
}

// ----------------------------------------------------------------------------
// Lecture de la reponse
// ----------------------------------------------------------------------------

type Evenement = {
  cle: string;
  event_type: string;
  event_label: string;
  actor_type: string;
  actor_label: string;
  detail: string | null;
  created_at: string | null;
};

type Demande = {
  id: string;
  reference: string;
  subject: string;
  description: string | null;
  status: string;
  statut_libelle: string | null;
  requester_name: string;
  requester_email: string;
  requester_phone: string | null;
  service_title: string | null;
  site_name: string | null;
  quoted_price_cents: number | null;
  currency: string;
  /**
   * Verdict prix du backend (`prix` de `decrirePrixDemandeAdmin` chez mgs),
   * relu tel quel quand il est envoye : `chiffre` (montant pose), `gratuite`
   * (rien a encaisser, meme chiffre a un montant), `inclus` (0 chiffre au
   * titre de l'abonnement). Sans `prix` dans la reponse, repli derive des
   * colonnes : la prestation gratuite du catalogue n'y est alors pas connue.
   */
  prix: { chiffre: boolean; gratuite: boolean; inclus: boolean; libelle: string | null };
  is_paid: boolean;
  site_creation_purchase: boolean;
  formation_initiale_incluse: boolean;
  /** L'API a-t-elle reellement renvoye l'etat de paiement ? */
  paiement_renseigne: boolean;
  paid_at: string | null;
  due_at: string | null;
  archived_at: string | null;
  created_at: string;
  evenements: Evenement[] | null;
  /** Reponse de `agency_demande_peut_etre_cloturee`, telle qu'envoyee par l'API. */
  cloturable: boolean | null;
  /** Champ additif du backend : present seulement quand il l'envoie. Absent = aucun badge invente. */
  client_attend_reponse?: boolean;
  /**
   * Statut du devis formel lie (`brouillon`/`envoye`/`accepte`/`refuse`) ou
   * null sans devis formel : les boutons de decision ne se rendent que sans
   * devis (repli historique) ou sur un devis `envoye` — le backend refuse
   * toute decision sur un brouillon jamais envoye.
   */
  devis_statut: string | null;
};

function centimes(valeur: unknown): number | null {
  if (valeur === null || valeur === undefined || valeur === "") return null;
  const nombreValeur = typeof valeur === "number" ? valeur : Number(valeur);
  return Number.isFinite(nombreValeur) ? Math.round(nombreValeur) : null;
}

function texte(valeur: unknown, defaut: string) {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : defaut;
}

/**
 * Le verdict prix renvoye par le backend prime ; il est l'unique
 * implementation de « chiffre / gratuite / inclus » (`decrirePrixDemandeAdmin`
 * chez mgs, qui connait la prestation jointe). Le repli ci-dessous ne sert
 * qu'aux reponses sans `prix` : il n'y connait ni la prestation gratuite du
 * catalogue ni son plan de facturation, donc seule la formation incluse a 0
 * est retrouvee gratuite — un verdict plus strict, jamais plus permissif
 * que celui du serveur pour livrer ou marquer payee.
 */
function lirePrix(
  ligne: Record<string, unknown>,
  cents: number | null,
  formationIncluse: boolean,
): Demande["prix"] {
  const brut = ligne.prix && typeof ligne.prix === "object" ? (ligne.prix as Record<string, unknown>) : null;
  if (brut && typeof brut.chiffre === "boolean" && typeof brut.gratuite === "boolean" && typeof brut.inclus === "boolean") {
    return {
      chiffre: brut.chiffre,
      gratuite: brut.gratuite,
      inclus: brut.inclus,
      libelle: texte(brut.libelle, "") || null,
    };
  }
  const gratuite = cents === 0 && formationIncluse;
  return { chiffre: cents !== null, gratuite, inclus: cents === 0 && !gratuite, libelle: null };
}

/**
 * Un evenement sans type est inexploitable et disparait. En revanche un
 * evenement incomplet mais type reste affiche : c'est de l'historique, on ne le
 * filtre pas, on signale ce qui manque.
 */
function normaliserEvenement(brut: unknown, position: number): Evenement | null {
  if (!brut || typeof brut !== "object") return null;
  const ligne = brut as Record<string, unknown>;
  const type = texte(ligne.event_type, "");
  if (!type) return null;
  const cree = texte(ligne.created_at, "");
  return {
    // Repli sur la position : deux evenements sans identifiant ne doivent pas
    // partager la meme cle React, meme si c'est une anomalie de l'API.
    cle: texte(ligne.id, `${position}-${cree}`),
    event_type: type,
    event_label: texte(ligne.event_label, LIBELLE_EVENEMENT[type] ?? type),
    actor_type: texte(ligne.actor_type, ""),
    actor_label: texte(ligne.actor_label, "Auteur non indiqué"),
    detail: texte(ligne.detail, "") || null,
    created_at: cree || null,
  };
}

function lireEvenementsDe(brut: unknown): Evenement[] | null {
  if (!Array.isArray(brut)) return null;
  return brut
    .map((element, position) => normaliserEvenement(element, position))
    .filter((evenement): evenement is Evenement => Boolean(evenement));
}

/**
 * Une ligne sans identifiant, sans statut ou sans date de creation ne peut ni
 * etre triee, ni etre designee dans l'historique.
 *
 * Elle ne disparait pas pour autant : une demande absente de l'ecran est une
 * demande que l'agent croit inexistante. On refuse donc la reponse entiere
 * plutot que d'afficher une file amputee, et on le dit.
 */
function normaliser(ligne: Record<string, unknown>): Demande | null {
  const id = texte(ligne.id, "");
  const statut = texte(ligne.status, "");
  const creee = texte(ligne.created_at, "");
  if (!id || !statut || !Number.isFinite(Date.parse(creee))) return null;

  const paiement = ligne.paiement && typeof ligne.paiement === "object" ? (ligne.paiement as Record<string, unknown>) : null;
  // `is_paid` prime ; `paiement.reglee` prend le relais si la colonne brute
  // n'est pas renvoyee. Quand aucun des deux n'est la, on ne sait pas : l'ecran
  // bloque alors la livraison plutot que de supposer que c'est regle.
  const paye = typeof ligne.is_paid === "boolean" ? ligne.is_paid : paiement && typeof paiement.reglee === "boolean" ? paiement.reglee : null;

  return {
    id,
    reference: texte(ligne.reference, id.slice(0, 8).toUpperCase()),
    subject: texte(ligne.subject, "Objet non indiqué"),
    description: texte(ligne.description, "") || null,
    status: statut,
    statut_libelle: texte(ligne.statut_libelle, "") || null,
    requester_name: texte(ligne.requester_name, "Nom non indiqué"),
    requester_email: texte(ligne.requester_email, ""),
    requester_phone: texte(ligne.requester_phone, "") || null,
    service_title: texte(ligne.service_title, "") || null,
    site_name: texte(ligne.site_name, "") || null,
    quoted_price_cents: centimes(ligne.quoted_price_cents),
    currency: texte(ligne.currency, "XOF"),
    prix: lirePrix(ligne, centimes(ligne.quoted_price_cents), ligne.formation_initiale_incluse === true),
    is_paid: paye === true,
    site_creation_purchase: ligne.site_creation_purchase === true,
    formation_initiale_incluse: ligne.formation_initiale_incluse === true,
    paiement_renseigne: paye !== null,
    paid_at: texte(ligne.paid_at, "") || null,
    due_at: texte(ligne.due_at, "") || null,
    archived_at: texte(ligne.archived_at, "") || null,
    created_at: creee,
    evenements: lireEvenementsDe(ligne.evenements ?? ligne.events),
    cloturable:
      typeof ligne.peut_etre_cloturee === "boolean"
        ? ligne.peut_etre_cloturee
        : typeof ligne.cloturable === "boolean"
          ? ligne.cloturable
          : null,
    client_attend_reponse:
      typeof ligne.client_attend_reponse === "boolean" ? ligne.client_attend_reponse : undefined,
    devis_statut: texte(ligne.devis_statut, "") || null,
  };
}

/**
 * Ce que la reponse dit de la file.
 *
 * `total_exact` voyage avec la pagination parce qu'il ne concerne qu'elle.
 * `false` ne veut pas dire « arrondi » : le compte vient du plan de requete, qui
 * lit une borne d'index sans parcourir la table et qui majore souvent. Un agent
 * qui y verrait un compte s'attacherait a un nombre que personne n'a compte.
 */
type PaginationReponse = {
  page: number;
  taille: number;
  total: number;
  pages: number;
  total_exact: boolean;
};

type Reponse = {
  /** Requete ET compteur de relecture : « Actualiser » change la cle, les filtres non. */
  cle: string;
  /** La requete seule : c'est elle qui dit si la liste affichee tient encore. */
  cleFiltres: string;
  demandes: Demande[];
  pagination: PaginationReponse;
};

type Lecture = { demandes: Demande[]; pagination: PaginationReponse } | { erreur: ErreurApi };

/**
 * Distinguer panne et liste vide.
 *
 * Le tableau doit etre la, et chaque ligne exploitable. `{ disponible: false }`
 * comme une forme inattendue sont des pannes : la reponse ne dit pas qu'il
 * n'y a rien, elle ne dit rien du tout sur la file. La pagination se lit comme
 * elle : un `total` plus petit que la page recue est incoherent, et l'ecran
 * garde alors ce que la base a renvoye plutot que d'inventer un compte.
 */
function lireListe(corps: unknown): Lecture {
  if (!corps || typeof corps !== "object") return { erreur: new ErreurApi("forme", "Réponse vide ou illisible.") };

  const enveloppe = corps as Record<string, unknown>;
  if (enveloppe.disponible === false) {
    return {
      erreur: new ErreurApi(
        "forme",
        "L’API répond que les tables des demandes ne sont pas lisibles. Vérifiez que la migration 202609290015_demandes_prestations_agence.sql est appliquée.",
      ),
    };
  }

  const brut = enveloppe.demandes ?? enveloppe.requests ?? enveloppe.agency_requests;
  if (!Array.isArray(brut)) {
    return { erreur: new ErreurApi("forme", "La réponse de l’API ne contient pas de liste de demandes exploitable.") };
  }

  const demandes: Demande[] = [];
  for (const element of brut) {
    const ligne = element && typeof element === "object" ? normaliser(element as Record<string, unknown>) : null;
    if (!ligne) {
      return {
        erreur: new ErreurApi(
          "forme",
          "Au moins une ligne de la réponse est inexploitable (identifiant, statut ou date de création manquant). Rien n’est affiché plutôt qu’une file amputée.",
        ),
      };
    }
    demandes.push(ligne);
  }

  const brutPagination = enveloppe.pagination && typeof enveloppe.pagination === "object" ? (enveloppe.pagination as Record<string, unknown>) : null;
  const total = brutPagination && typeof brutPagination.total === "number" && brutPagination.total >= demandes.length ? brutPagination.total : demandes.length;
  const taille =
    brutPagination && typeof brutPagination.taille === "number" && brutPagination.taille > 0
      ? brutPagination.taille
      : Math.max(demandes.length, 1);
  return {
    demandes,
    pagination: {
      page: brutPagination && typeof brutPagination.page === "number" ? brutPagination.page : 1,
      taille,
      total,
      pages: brutPagination && typeof brutPagination.pages === "number" ? brutPagination.pages : 1,
      // Une reponse qui ne dit rien de la mesure ne vaut pas mieux qu'un plan de
      // requete : elle est donc traitee comme une estimation, jamais comme un compte.
      total_exact: brutPagination?.total_exact === true,
    },
  };
}

// ----------------------------------------------------------------------------
// Transitions, telles que `lib/agency-validation.ts` les definit
// ----------------------------------------------------------------------------

type Action = "accepter" | "mettre_en_cours" | "marquer_payee" | "livrer" | "annuler" | "refuser";

const LIBELLE_ACTION: Record<Action, string> = {
  accepter: "Devis accepté",
  mettre_en_cours: "Mettre en cours",
  marquer_payee: "Marquer payée",
  livrer: "Livrer",
  annuler: "Annuler",
  refuser: "Refuser",
};

/** Ce que l'agent va faire, ecrit avant qu'il ne le fasse. */
const EXPLICATION_ACTION: Record<Action, string> = {
  accepter: "Vous enregistrez que le client a accepté le devis. La demande passe en cours de traitement.",
  mettre_en_cours: "La demande passe en cours de traitement.",
  marquer_payee: "N’enregistrez un encaissement que lorsque l’argent est réellement entré. La livraison devient alors possible.",
  livrer: "La livraison clôt la demande : elle sort de la file de traitement et le client en voit la confirmation. La base la refuse si un montant reste non réglé.",
  annuler: "La demande est close sans avoir été réalisée. Le motif saisi est lu par le client dans son suivi.",
  refuser: "La demande est refusée. Le motif est obligatoire : c’est lui que le client lira s’il demande pourquoi.",
};

/** Le libelle du bouton qui valide la confirmation, une action par une. */
const LIBELLE_CONFIRMER: Record<Action, string> = {
  accepter: "Enregistrer l’acceptation",
  mettre_en_cours: "Mettre en cours",
  marquer_payee: "Enregistrer l’encaissement",
  livrer: "Livrer la demande",
  annuler: "Annuler la demande",
  refuser: "Refuser la demande",
};

/** L'ecran annonce la fermeture avant de l'ecrire : ces deux-la ne reviennent pas. */
const TON_ACTION: Record<Action, Ton> = {
  accepter: "neutre",
  mettre_en_cours: "neutre",
  marquer_payee: "neutre",
  livrer: "neutre",
  annuler: "rouge",
  refuser: "rouge",
};

/**
 * Motif obligatoire sur le refus. L'annulation l'accepte sans l'exiger : une
 * demande close sans raison lisible produit exactement le reproche que
 * l'historique existe pour eviter.
 */
const NOTE_OBLIGATOIRE = new Set<Action>(["refuser"]);

// ----------------------------------------------------------------------------
// Affichage
// ----------------------------------------------------------------------------

/**
 * Prix et paiement, en toutes lettres.
 *
 * Trois situations, jamais meleees : « pas de devis » n'est pas « inclus ». La
 * nuance n'est pas cosmetique — sans devis, la regle de cloture traite la
 * demande comme gratuite, et l'agent livre sans avoir rien encaisse.
 */
function LignePrix({ demande }: { demande: Demande }) {
  const cents = demande.quoted_price_cents;

  if (demande.formation_initiale_incluse) {
    return (
      <>
        <Badge ton="vert">Formation initiale incluse</Badge>
        <small>Achat du site payé ; droit initial consommé. Ne pas facturer cette demande.</small>
      </>
    );
  }

  if (cents === null) {
    return (
      <>
        <Badge>Pas de devis</Badge>
        <small>
          Tant qu’aucun devis n’est émis, aucun montant ne peut être encaissé et la
          demande ne peut pas être livrée : chiffrez-la d’abord.
        </small>
      </>
    );
  }

  if (cents === 0) {
    return (
      <>
        {demande.prix.gratuite ? <Badge ton="vert">Gratuit</Badge> : <Badge ton="vert">Inclus</Badge>}
        <small>
          {demande.prix.gratuite
            ? "Aucun montant à encaisser sur cette demande : la livraison est possible sans règlement."
            : "Montant nul inclus dans l’abonnement : enregistrez l’encaissement avant de livrer."}
        </small>
      </>
    );
  }

  return (
    <>
      <strong>{montant(cents, demande.currency)}</strong>
      {demande.is_paid ? (
        <Badge ton="vert">Payé</Badge>
      ) : demande.prix.gratuite ? (
        <Badge ton="vert">Gratuit</Badge>
      ) : demande.paiement_renseigne ? (
        <Badge ton="rouge">Non réglé</Badge>
      ) : (
        <Badge>Où en est le paiement ?</Badge>
      )}
      <small>
        {demande.is_paid
          ? `Encaissé le ${horodatage(demande.paid_at)}`
          : demande.prix.gratuite
            ? "Prestation gratuite : aucun encaissement à enregistrer, la livraison est possible."
            : demande.due_at
              ? echeanceDepassee(demande)
                ? `Échéance du ${jour(demande.due_at)} dépassée`
                : `À encaisser avant le ${jour(demande.due_at)}`
              : "Aucun délai de paiement fixé"}
      </small>
    </>
  );
}

/**
 * Ce que la boite de confirmation dit, ecrit avant que quoi que ce soit ne
 * parte vers le serveur.
 *
 * Trois choses, dans cet ordre. Le nombre : l'API accepte jusqu'a cinquante
 * identifiants par appel, et une confirmation qui ne dit pas combien de
 * demandes elle va ecrire est une confirmation qui laisse deviner. Cet ecran
 * n'en envoie qu'une — la fiche sur laquelle l'agent a clique — mais le compte
 * est calcule et non ecrit en dur, pour qu'une action en lot n'ait plus rien a
 * inventer. Ensuite la consequence, reprise de `EXPLICATION_ACTION` pour qu'il
 * n'y ait pas deux textes a tenir. Enfin ce que la saisie ajoute : le devis
 * nouveau, le motif que le client lira, l'encaissement qui sera declare, la note
 * qui fera une seconde ecriture.
 */
function ecrireConfirmation(
  demande: Demande,
  saisie: Saisie,
  nombreCible: number,
): { titre: string; description: string; valider: string; ton: Ton } {
  const action = saisie.action;
  const cible = pluriel(nombreCible, "demande", "demandes");
  const note = saisie.note.trim();
  const details: string[] = [];

  if (action === "refuser" || action === "annuler") {
    details.push(`Motif lu par le client : « ${note} ».`);
  }
  if (action === "marquer_payee") {
    details.push(
      `La demande sera marquée payée au ${jour(new Date().toISOString())}. C’est une déclaration d’agent, pas une preuve bancaire.`,
    );
  }
  // Les actions qui ne portent pas de texte libre enchainent une deuxieme
  // ecriture, celle de la note ; elle doit etre annoncee, sinon l'agent ignore
  // une ligne d'appel.
  if (note && action !== "refuser" && action !== "annuler") {
    details.push("Une note sera aussi inscrite dans l’historique de la demande.");
  }

  return {
    titre: `${LIBELLE_ACTION[action]} : ${cible}`,
    description: [EXPLICATION_ACTION[action], ...details].join(" "),
    valider: LIBELLE_CONFIRMER[action],
    ton: TON_ACTION[action],
  };
}

/**
 * Confirmation d'une transition, avec la note qui part dans l'historique.
 *
 * Elle vit dans la demande concernee, pas dans une boite flottante : l'agent
 * voit encore le dossier pendant qu'il la saisit. Ce formulaire ne part jamais
 * vers l'API : son bouton valide la saisie et ouvre la boite `Confirmation`,
 * qui annonce le nombre de demandes touchees et ce qui va se passer. C'est elle,
 * et non le formulaire, qui est la derniere ligne avant l'ecriture.
 */
function BlocConfirmation({
  demande,
  saisie,
  onChange,
  onValider,
  onAnnuler,
}: {
  demande: Demande;
  saisie: Saisie;
  onChange: (patch: Partial<Omit<Saisie, "demandeId" | "action">>) => void;
  onValider: () => void;
  onAnnuler: () => void;
}) {
  const action = saisie.action;
  const note = saisie.note.trim();
  const motifTexte = NOTE_OBLIGATOIRE.has(action) ? "Motif du refus (obligatoire, lu par le client)" : "Note pour l’historique (facultative ou vide)";
  const motifManquant = NOTE_OBLIGATOIRE.has(action) && note.length < 3;
  const noteTropCourte = note.length > 0 && note.length < 3;
  const noteTropLongue = note.length > 280;
  const bloque = motifManquant || noteTropCourte || noteTropLongue;

  return (
    <form
      className="stack"
      noValidate
      onSubmit={(evenement) => {
        evenement.preventDefault();
        if (!bloque) onValider();
        else document.getElementById(`note-${demande.id}`)?.focus();
      }}
    >
      <p className="muted">{EXPLICATION_ACTION[action]}</p>

      <label htmlFor={`note-${demande.id}`}>{motifTexte}</label>
      <textarea
        id={`note-${demande.id}`}
        rows={2}
        maxLength={280}
        value={saisie.note}
        placeholder={NOTE_OBLIGATOIRE.has(action) ? "Ex. : prestation non disponible au Burkina Faso." : "Ex. : rendez-vous fixé pour jeudi."}
        aria-invalid={bloque}
        aria-describedby={bloque ? `note-aide-${demande.id} note-erreur-${demande.id}` : `note-aide-${demande.id}`}
        onChange={(evenement) => onChange({ note: evenement.target.value })}
      />
      <p className="muted" id={`note-aide-${demande.id}`}>
        Entre 3 et 280 caractères. Elle apparaît dans l’historique de la demande.
      </p>
      {bloque ? (
        <p className="notice warning" role="alert" id={`note-erreur-${demande.id}`}>
          {motifManquant
            ? "Indiquez un motif d’au moins 3 caractères."
            : noteTropLongue
              ? "280 caractères maximum."
              : "Trois caractères minimum, ou videz le champ."}
        </p>
      ) : null}

      <div className="tenant-row">
        <Bouton type="submit">
          Vérifier et continuer
        </Bouton>
        <Bouton variante="text" type="button" onClick={onAnnuler}>
          Fermer
        </Bouton>
      </div>
    </form>
  );
}

/** Nombre saisi d'un champ du devis, virgule decimale comprise ; vide vaut NaN (absent). */
function nombreDevis(valeur: string): number {
  const nettoye = valeur.trim().replace(",", ".");
  return nettoye === "" ? Number.NaN : Number(nettoye);
}

/** Pourcentage facultatif d'un champ du devis : vide (absent) ou entre 0 et 100. */
function pctDevisValide(valeur: string): boolean {
  if (valeur.trim() === "") return true;
  const nombre = nombreDevis(valeur);
  return Number.isFinite(nombre) && nombre >= 0 && nombre <= 100;
}

/** La saisie du devis en lignes, rattachee a la demande qui la porte. */
type SaisieDevis = {
  demandeId: string;
  lignes: LigneSaisie[];
  joursValidite: string;
  notes: string;
  echeance: string;
  remiseGlobalePct: string;
  conditionsPaiement: string;
  delaiLivraisonJours: string;
  acomptePct: string;
};

/**
 * Creation d'un devis en lignes, dans la fiche de la demande.
 *
 * Meme discipline que `BlocConfirmation` : le formulaire ne part jamais vers
 * l'API ; son bouton valide la saisie et ouvre la boite `Confirmation`, qui
 * annonce le total calcule depuis les lignes. Le total affiche suit la regle
 * du serveur (quantite x prix unitaire par ligne) ; le total facture reste
 * celui que la creation renvoie. Une ligne se retire sauf quand il n'en reste
 * qu'une : un devis sans ligne n'existe pas cote serveur.
 */
function FormulaireDevis({
  demande,
  saisie,
  prestationsDevis = [],
  onChange,
  onValider,
  onAnnuler,
}: {
  demande: Demande;
  saisie: SaisieDevis;
  /** Prestations du catalogue si le relais a repondu ; vide = saisie libre seule, sans erreur affichee. */
  prestationsDevis?: PrestationDevis[];
  onChange: (patch: Partial<Omit<SaisieDevis, "demandeId">>) => void;
  onValider: () => void;
  onAnnuler: () => void;
}) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const analyse = analyserLignes(saisie.lignes, saisie.remiseGlobalePct);
  const jours = Number(saisie.joursValidite);
  const joursInvalides = !Number.isInteger(jours) || jours < 1 || jours > 365;
  const echeanceAnterieure = saisie.echeance !== "" && saisie.echeance <= aujourdhui;
  // Erreurs par champ reel, aux bornes du serveur : `analyserLignes` ne rend
  // qu'un message global (« Ligne 2 : la remise… »), qui ne dit ni le champ a
  // corriger ni ou poser le focus. Chaque champ fautif porte donc sa propre
  // erreur liee, et la soumission focalise le premier dans l'ordre du DOM.
  const erreursLignes = saisie.lignes.map((ligne) => {
    const quantite = nombreDevis(ligne.quantite);
    const prix = nombreDevis(ligne.prixUnitaire);
    const description = ligne.label.trim();
    return {
      label: description.length < 1 || description.length > 200,
      quantite: !Number.isFinite(quantite) || Math.round(quantite * 1000) / 1000 <= 0 || quantite > 1_000_000,
      prix: !Number.isFinite(prix) || Math.round(prix) < 0 || Math.round(prix) > 100_000_000,
      remise: !pctDevisValide(ligne.remisePct ?? ""),
      tva: !pctDevisValide(ligne.tauxTvaPct ?? ""),
    };
  });
  const aucuneErreurLigne = erreursLignes.every(
    (erreur) => !erreur.label && !erreur.quantite && !erreur.prix && !erreur.remise && !erreur.tva,
  );
  const remiseGlobaleInvalide = !pctDevisValide(saisie.remiseGlobalePct);
  const acompteInvalide = !pctDevisValide(saisie.acomptePct);
  const delaiLivraison = nombreDevis(saisie.delaiLivraisonJours);
  const delaiInvalide =
    saisie.delaiLivraisonJours.trim() !== "" &&
    (!Number.isInteger(delaiLivraison) || delaiLivraison < 1 || delaiLivraison > 3650);
  // Plafond du schema `chiffrer` cote mgs : au-dela, la creation aboutit mais
  // la transition enchainee est refusee — le blocage se joue ici, avant l'envoi.
  const totalHorsBornes = analyse.erreur === null && analyse.total_cents > 2_000_000_000;
  const bloque =
    analyse.erreur !== null ||
    totalHorsBornes ||
    joursInvalides ||
    echeanceAnterieure ||
    !aucuneErreurLigne ||
    remiseGlobaleInvalide ||
    acompteInvalide ||
    delaiInvalide;

  function changerLigne(index: number, patch: Partial<LigneSaisie>) {
    onChange({
      lignes: saisie.lignes.map((ligne, position) => (position === index ? { ...ligne, ...patch } : ligne)),
    });
  }

  return (
    <form
      className={styles.devisFormulaire}
      noValidate
      onSubmit={(evenement) => {
        evenement.preventDefault();
        if (!bloque) {
          onValider();
          return;
        }
        for (const [index, erreur] of erreursLignes.entries()) {
          const cible = erreur.label
            ? `devis-label-${demande.id}-${index}`
            : erreur.quantite
              ? `devis-quantite-${demande.id}-${index}`
              : erreur.prix
                ? `devis-prix-${demande.id}-${index}`
                : erreur.remise
                  ? `devis-remise-${demande.id}-${index}`
                  : erreur.tva
                    ? `devis-tva-${demande.id}-${index}`
                    : null;
          if (cible) {
            document.getElementById(cible)?.focus();
            return;
          }
        }
        if (joursInvalides) document.getElementById(`devis-validite-${demande.id}`)?.focus();
        else if (echeanceAnterieure) document.getElementById(`devis-echeance-${demande.id}`)?.focus();
        else if (remiseGlobaleInvalide) document.getElementById(`devis-remise-globale-${demande.id}`)?.focus();
        else if (delaiInvalide) document.getElementById(`devis-delai-${demande.id}`)?.focus();
        else if (acompteInvalide) document.getElementById(`devis-acompte-${demande.id}`)?.focus();
        else document.getElementById(`devis-label-${demande.id}-0`)?.focus();
      }}
    >
      <p className="muted">
        Décrivez chaque prestation, sa quantité et son prix unitaire en {demande.currency}. Le devis créé
        recevra un numéro de la part du serveur ; la demande passera ensuite en attente de la réponse du client.
      </p>

      {saisie.lignes.map((ligne, index) => {
        const montantLigne = montantLigneCents(ligne);
        return (
          <fieldset className={styles.devisLigne} key={index}>
            <legend>Ligne {index + 1}</legend>
            {prestationsDevis.length > 0 ? (
              <div className={styles.devisPrestation}>
                <label htmlFor={`devis-prestation-${demande.id}-${index}`}>Prestation (facultatif)</label>
                <select
                  id={`devis-prestation-${demande.id}-${index}`}
                  value={ligne.prestationId ?? ""}
                  onChange={(evenement) => {
                    const prestation = prestationsDevis.find((element) => element.id === evenement.target.value);
                    changerLigne(index, {
                      prestationId: evenement.target.value,
                      ...(prestation
                        ? {
                            label: prestation.title.slice(0, 200),
                            ...(prestation.price_cents !== null
                              ? { prixUnitaire: String(Math.round(prestation.price_cents / 100)) }
                              : {}),
                          }
                        : {}),
                    });
                  }}
                >
                  <option value="">Saisie libre</option>
                  {prestationsDevis.map((prestation) => (
                    <option key={prestation.id} value={prestation.id}>
                      {prestation.title}
                      {prestation.price_cents !== null
                        ? ` — ${montant(prestation.price_cents, prestation.currency)}`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className={styles.devisChampDescription}>
              <label htmlFor={`devis-label-${demande.id}-${index}`}>Description</label>
              <input
                id={`devis-label-${demande.id}-${index}`}
                type="text"
                required
                maxLength={200}
                aria-invalid={erreursLignes[index].label}
                aria-describedby={erreursLignes[index].label ? `devis-erreur-label-${demande.id}-${index}` : undefined}
                value={ligne.label}
                onChange={(evenement) => changerLigne(index, { label: evenement.target.value })}
              />
              {erreursLignes[index].label ? (
                <p className="notice warning" role="alert" id={`devis-erreur-label-${demande.id}-${index}`}>
                  Indiquez une description de 1 à 200 caractères.
                </p>
              ) : null}
            </div>
            <div className={styles.devisChamp}>
              <label htmlFor={`devis-quantite-${demande.id}-${index}`}>Quantité</label>
              <input
                id={`devis-quantite-${demande.id}-${index}`}
                type="number"
                required
                min={0}
                step="any"
                inputMode="decimal"
                aria-invalid={erreursLignes[index].quantite}
                aria-describedby={erreursLignes[index].quantite ? `devis-erreur-quantite-${demande.id}-${index}` : undefined}
                value={ligne.quantite}
                onChange={(evenement) => changerLigne(index, { quantite: evenement.target.value })}
              />
              {erreursLignes[index].quantite ? (
                <p className="notice warning" role="alert" id={`devis-erreur-quantite-${demande.id}-${index}`}>
                  La quantité doit être supérieure à zéro (1 000 000 au maximum).
                </p>
              ) : null}
            </div>
            <div className={styles.devisChamp}>
              <label htmlFor={`devis-prix-${demande.id}-${index}`}>Prix unitaire ({demande.currency})</label>
              <input
                id={`devis-prix-${demande.id}-${index}`}
                type="number"
                required
                min={0}
                step={1}
                inputMode="numeric"
                aria-invalid={erreursLignes[index].prix}
                aria-describedby={erreursLignes[index].prix ? `devis-erreur-prix-${demande.id}-${index}` : undefined}
                value={ligne.prixUnitaire}
                onChange={(evenement) => changerLigne(index, { prixUnitaire: evenement.target.value })}
              />
              {erreursLignes[index].prix ? (
                <p className="notice warning" role="alert" id={`devis-erreur-prix-${demande.id}-${index}`}>
                  Indiquez un prix unitaire positif ou nul, en francs.
                </p>
              ) : null}
            </div>
            <div className={styles.devisChamp}>
              <label htmlFor={`devis-remise-${demande.id}-${index}`}>Remise (%)</label>
              <input
                id={`devis-remise-${demande.id}-${index}`}
                type="number"
                min={0}
                max={100}
                step="any"
                inputMode="decimal"
                placeholder="0"
                aria-invalid={erreursLignes[index].remise}
                aria-describedby={erreursLignes[index].remise ? `devis-erreur-remise-${demande.id}-${index}` : undefined}
                value={ligne.remisePct ?? ""}
                onChange={(evenement) => changerLigne(index, { remisePct: evenement.target.value })}
              />
              {erreursLignes[index].remise ? (
                <p className="notice warning" role="alert" id={`devis-erreur-remise-${demande.id}-${index}`}>
                  La remise doit valoir entre 0 et 100 %.
                </p>
              ) : null}
            </div>
            <div className={styles.devisChamp}>
              <label htmlFor={`devis-tva-${demande.id}-${index}`}>TVA (%)</label>
              <input
                id={`devis-tva-${demande.id}-${index}`}
                type="number"
                min={0}
                max={100}
                step="any"
                inputMode="decimal"
                placeholder="0"
                aria-invalid={erreursLignes[index].tva}
                aria-describedby={erreursLignes[index].tva ? `devis-erreur-tva-${demande.id}-${index}` : undefined}
                value={ligne.tauxTvaPct ?? ""}
                onChange={(evenement) => changerLigne(index, { tauxTvaPct: evenement.target.value })}
              />
              {erreursLignes[index].tva ? (
                <p className="notice warning" role="alert" id={`devis-erreur-tva-${demande.id}-${index}`}>
                  Le taux de TVA doit valoir entre 0 et 100 %.
                </p>
              ) : null}
              <div className="actions">
                <Bouton variante="text" type="button" onClick={() => changerLigne(index, { tauxTvaPct: "0" })}>
                  {"0 %"}
                </Bouton>
                <Bouton variante="text" type="button" onClick={() => changerLigne(index, { tauxTvaPct: "18" })}>
                  {"18 %"}
                </Bouton>
              </div>
            </div>
            <p className={styles.devisMontantLigne}>
              {montantLigne === null ? "—" : montant(montantLigne, demande.currency)}
            </p>
            <Bouton
              variante="text"
              type="button"
              disabled={saisie.lignes.length <= 1}
              title={saisie.lignes.length <= 1 ? "Un devis comporte au moins une ligne." : undefined}
              aria-label={`Retirer la ligne ${index + 1}`}
              onClick={() => onChange({ lignes: saisie.lignes.filter((_, position) => position !== index) })}
            >
              Retirer
            </Bouton>
          </fieldset>
        );
      })}

      <div className="actions">
        <Bouton
          variante="text"
          type="button"
          disabled={saisie.lignes.length >= MAX_LIGNES_DEVIS}
          title={saisie.lignes.length >= MAX_LIGNES_DEVIS ? `Un devis comporte au plus ${MAX_LIGNES_DEVIS} lignes.` : undefined}
          onClick={() => onChange({ lignes: [...saisie.lignes, nouvelleLigneSaisie()] })}
        >
          Ajouter une ligne
        </Bouton>
      </div>

      <div className={styles.devisTotal} aria-live="polite">
        {analyse.erreur ? (
          <p>
            Total du devis : <strong>à compléter</strong>
          </p>
        ) : (
          <>
            <p>Sous-total : {montant(analyse.sous_total_cents, demande.currency)}</p>
            {analyse.remise_globale_cents > 0 ? (
              <p>Remise globale : −{montant(analyse.remise_globale_cents, demande.currency)}</p>
            ) : null}
            {analyse.total_tva_cents > 0 ? (
              <p>Total TVA : {montant(analyse.total_tva_cents, demande.currency)}</p>
            ) : null}
            <p>
              Total du devis (TTC) : <strong>{montant(analyse.total_ttc_cents, demande.currency)}</strong>
            </p>
          </>
        )}
      </div>
      {totalHorsBornes ? (
        <p className="notice warning" role="alert" id={`devis-erreur-${demande.id}`}>
          Le total du devis dépasse le maximum accepté par le serveur (20 000 000 {demande.currency}) : réduisez les prix ou les quantités.
        </p>
      ) : analyse.erreur && aucuneErreurLigne && !remiseGlobaleInvalide ? (
        <p className="notice warning" role="alert" id={`devis-erreur-${demande.id}`}>
          {analyse.erreur}
        </p>
      ) : null}

      <div className={styles.devisChamp}>
        <label htmlFor={`devis-validite-${demande.id}`}>Validité du devis (jours)</label>
        <input
          id={`devis-validite-${demande.id}`}
          type="number"
          required
          min={1}
          max={365}
          step={1}
          inputMode="numeric"
          aria-invalid={joursInvalides}
          aria-describedby={joursInvalides ? `devis-validite-erreur-${demande.id}` : undefined}
          value={saisie.joursValidite}
          onChange={(evenement) => onChange({ joursValidite: evenement.target.value })}
        />
      </div>
      {joursInvalides ? <p className="notice warning" role="alert" id={`devis-validite-erreur-${demande.id}`}>La validité doit valoir entre 1 et 365 jours.</p> : null}

      <div className={styles.devisChampLarge}>
        <label htmlFor={`devis-notes-${demande.id}`}>Notes du devis (facultatives)</label>
        <textarea
          id={`devis-notes-${demande.id}`}
          rows={2}
          maxLength={2000}
          value={saisie.notes}
          onChange={(evenement) => onChange({ notes: evenement.target.value })}
        />
      </div>

      <div className={styles.devisChamp}>
        <label htmlFor={`devis-echeance-${demande.id}`}>Échéance de paiement (facultative)</label>
        <input
          id={`devis-echeance-${demande.id}`}
          type="date" lang="fr"
          min={aujourdhui}
          aria-invalid={echeanceAnterieure}
          aria-describedby={echeanceAnterieure ? `devis-echeance-erreur-${demande.id}` : undefined}
          value={saisie.echeance}
          onChange={(evenement) => onChange({ echeance: evenement.target.value })}
        />
      </div>
      {echeanceAnterieure ? <p className="notice warning" role="alert" id={`devis-echeance-erreur-${demande.id}`}>L’échéance doit être postérieure à aujourd’hui.</p> : null}

      <div className={styles.devisChamp}>
        <label htmlFor={`devis-remise-globale-${demande.id}`}>Remise globale (%)</label>
        <input
          id={`devis-remise-globale-${demande.id}`}
          type="number"
          min={0}
          max={100}
          step="any"
          inputMode="decimal"
          placeholder="0"
          aria-invalid={remiseGlobaleInvalide}
          aria-describedby={remiseGlobaleInvalide ? `devis-remise-globale-erreur-${demande.id}` : undefined}
          value={saisie.remiseGlobalePct}
          onChange={(evenement) => onChange({ remiseGlobalePct: evenement.target.value })}
        />
        {remiseGlobaleInvalide ? (
          <p className="notice warning" role="alert" id={`devis-remise-globale-erreur-${demande.id}`}>
            La remise globale doit valoir entre 0 et 100 %.
          </p>
        ) : null}
      </div>

      <div className={styles.devisChampLarge}>
        <label htmlFor={`devis-conditions-${demande.id}`}>Conditions de paiement (facultatif)</label>
        <textarea
          id={`devis-conditions-${demande.id}`}
          rows={2}
          maxLength={2000}
          value={saisie.conditionsPaiement}
          onChange={(evenement) => onChange({ conditionsPaiement: evenement.target.value })}
        />
      </div>

      <div className={styles.devisChamp}>
        <label htmlFor={`devis-delai-${demande.id}`}>Délai de livraison (jours ouvrables)</label>
        <input
          id={`devis-delai-${demande.id}`}
          type="number"
          min={1}
          max={3650}
          step={1}
          inputMode="numeric"
          placeholder="Facultatif"
          aria-invalid={delaiInvalide}
          aria-describedby={delaiInvalide ? `devis-delai-erreur-${demande.id}` : undefined}
          value={saisie.delaiLivraisonJours}
          onChange={(evenement) => onChange({ delaiLivraisonJours: evenement.target.value })}
        />
        {delaiInvalide ? (
          <p className="notice warning" role="alert" id={`devis-delai-erreur-${demande.id}`}>
            Le délai de livraison doit valoir entre 1 et 3 650 jours.
          </p>
        ) : null}
      </div>

      <div className={styles.devisChamp}>
        <label htmlFor={`devis-acompte-${demande.id}`}>Acompte (%)</label>
        <input
          id={`devis-acompte-${demande.id}`}
          type="number"
          min={0}
          max={100}
          step="any"
          inputMode="decimal"
          placeholder="Facultatif"
          aria-invalid={acompteInvalide}
          aria-describedby={acompteInvalide ? `devis-acompte-erreur-${demande.id}` : undefined}
          value={saisie.acomptePct}
          onChange={(evenement) => onChange({ acomptePct: evenement.target.value })}
        />
        {acompteInvalide ? (
          <p className="notice warning" role="alert" id={`devis-acompte-erreur-${demande.id}`}>
            L’acompte doit valoir entre 0 et 100 %.
          </p>
        ) : null}
      </div>

      <div className="tenant-row">
        <Bouton type="submit">
          Vérifier et continuer
        </Bouton>
        <Bouton variante="text" type="button" onClick={onAnnuler}>
          Fermer
        </Bouton>
      </div>
    </form>
  );
}

/**
 * Historique d'une demande.
 *
 * Trois etats distincts : chargement, reponse vide, panne. Une panne n'est
 * jamais rendue comme un historique vide — « aucun événement » et « je n'ai pas
 * pu lire » ne se confondent pas.
 */
function Historique({
  evenements,
  indisponible,
  onReessayer,
}: {
  evenements: Evenement[] | null;
  indisponible: string | null;
  onReessayer: () => void;
}) {
  if (indisponible) {
    return (
      <div className="stack">
        <p className="notice warning" role="alert">
          Historique indisponible : {indisponible} Ce dossier n’est pas vide, il est
          simplement illisible depuis cet écran.
        </p>
        <div className="actions">
          <Bouton variante="text" type="button" onClick={onReessayer}>
            Réessayer de lire l’historique
          </Bouton>
        </div>
      </div>
    );
  }

  if (!evenements) {
    return (
      <ChargementConsole
        variante="ligne"
        titre="Chargement de l’historique"
        description="Lecture des événements enregistrés sur cette demande…"
      />
    );
  }

  if (evenements.length === 0) return <p className="muted">Aucun événement enregistré sur cette demande.</p>;

  return (
    <ul className="record-list">
      {evenements.map((evenement) => (
        <li className="record" key={evenement.cle}>
          <div className="record-title">
            <strong>{evenement.event_label}</strong>
            <span className="muted-badge">{horodatage(evenement.created_at)}</span>
          </div>
          <small>
            Par {evenement.actor_label}
            {LIBELLE_ACTEUR[evenement.actor_type] ? ` (${LIBELLE_ACTEUR[evenement.actor_type]})` : ""}
          </small>
          {evenement.detail ? <p>{evenement.detail}</p> : null}
        </li>
      ))}
    </ul>
  );
}

// ----------------------------------------------------------------------------
// Ecran
// ----------------------------------------------------------------------------

/** La saisie d'une transition, rattachee a la demande qui la porte. */
type Saisie = { demandeId: string; action: Action; note: string };
type Suivis = Record<string, "chargement" | "indisponible">;
type Motifs = Record<string, string>;

/**
 * Une liste jamais lue est la meme liste vide a chaque rendu.
 *
 * Le `?? []` ecrit dans le composant creerait un tableau neuf a chaque passage, et
 * les `useMemo` qui trient et repartissent la page recalculeraient sur une
 * reference qui change sans que rien de visible n'ait bouge.
 */
const DEMANDES_VIDES: Demande[] = [];

export function AdminAgencyRequests({
  peutGerer = true,
  peutGererSuivi = true,
  demandeRechercheId = null,
  clientAttendReponseNonce = 0,
  onDevisCree,
  onMessagesActualises,
}: {
  /** Faux = lecture seule : toute transition (et l'archivage) exige `agency.manage` (PATCH des routes demandes). */
  peutGerer?: boolean;
  /** Faux = suivi de dossier en lecture seule : la route de suivi exige `dossier_tracking.manage`. */
  peutGererSuivi?: boolean;
  /**
   * Devis nouvellement cree depuis cette file : le parent l'ouvre dans le
   * panneau des devis, la ou son envoi, sa decision et son emission de
   * facture vivent deja.
   */
  onDevisCree?: (devisId: string) => void;
  /**
   * Demande visee depuis la recherche globale : elle est relue par la route
   * de detail existante (`GET /api/admin/agency/requests/{id}`), epinglee
   * dans la file et ouverte, meme hors de la page affichee.
   */
  demandeRechercheId?: string | null;
  /**
   * Incremente a chaque clic sur la ligne d'accueil « clients en attente de
   * votre reponse » : la file rouvre filtree `clientAttendReponse`, meme si
   * l'operateur venait de decocher ce filtre a la main.
   */
  clientAttendReponseNonce?: number;
  /**
   * Lecture ou envoi dans un fil de messages : le parent relit les
   * metriques qui portent le compteur « clients en attente ». Cette file
   * se relit elle-meme par `setRelance`, comme apres un statut.
   */
  onMessagesActualises?: () => void;
} = {}) {
  const idFiltres = useId();
  const titreLectureSeule = peutGerer ? undefined : "Lecture seule : le droit de gestion de l’agence est requis.";

  /**
   * Les filtres, et la page demandee.
   *
   * Ils vivent au-dessus des onglets parce qu'ils decrivent la FILE, pas la vue :
   * changer d'onglet ne les efface pas, et l'onglet ne les touche pas. C'est
   * aussi tout ce que cet ecran peut faire de la portee de l'onglet du tableau
   * de bord, qui le depose et le remonte : la console garde l'etat de ses listes
   * dans le composant qui les possede, pas dans l'URL de la page, et le parent de
   * ce panneau n'a pas d'etat a lui prêter.
   */
  const [filtres, setFiltres] = useState<Filtres>(FILTRES_VIDES);
  /**
   * Ce que la lecture a ramene, avec les deux cles qui la decrivent.
   *
   * `null` signifie « on ne sait pas encore ». C'est tout le sujet : tant que la
   * valeur est `null`, l'ecran ne dit ni « rien a faire » ni « file vide ».
   */
  const [reponse, setReponse] = useState<Reponse | null>(null);
  /** Compteur de relecture a demande egale : « Actualiser » et suites d'action. */
  const [relance, setRelance] = useState(0);
  const [panne, setPanne] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<"a_traiter" | "toutes">("a_traiter");
  const [enCours, setEnCours] = useState<string | null>(null);
  const [formulaire, setFormulaire] = useState<Saisie | null>(null);
  const [formulaireDevis, setFormulaireDevis] = useState<SaisieDevis | null>(null);
  // Prestations proposees dans le formulaire de devis. Liste vide tant que le
  // relais n'a pas repondu (ou s'il a echoue) : le formulaire reste en saisie
  // libre, sans erreur affichee — un catalogue absent ne bloque pas un devis.
  const [prestationsDevis, setPrestationsDevis] = useState<PrestationDevis[]>([]);
  const [suivis, setSuivis] = useState<Suivis>({});
  const [motifs, setMotifs] = useState<Motifs>({});
  // Historiques lus separement, gardes par identifiant de demande. Ils
  // survivent ainsi a une relecture de la liste, qui ne les porte pas toujours.
  const [historiques, setHistoriques] = useState<Record<string, Evenement[]>>({});
  const [ouverts, setOuverts] = useState<Record<string, boolean>>({});
  // Conversation affichee dans le panneau de droite : la fiche complete de
  // la demande choisie y reste montee (cachee pour les autres, brouillons
  // et saisies conserves). Aucune selection au depart : etat vide sobre.
  const [selectionId, setSelectionId] = useState<string | null>(null);
  const [filMobileOuvert, setFilMobileOuvert] = useState(false);
  // Demande epinglee depuis la recherche globale, relue par id : elle reste
  // affichee meme si la page courante ne la contient pas.
  const [demandeEpinglee, setDemandeEpinglee] = useState<Demande | null>(null);
  const demandeEpingleeTraitee = useRef<string | null>(null);
  const attenteReponseTraitee = useRef(0);

  // Catalogue des prestations via le relais existant de la configuration :
  // la liste dediee du lot backend reste optionnelle, son absence retombe
  // silencieusement sur la saisie libre du formulaire.
  useEffect(() => {
    let actif = true;
    fetch("/api/admin/agency/config", { cache: "no-store" })
      .then(async (reponse) => (reponse.ok ? reponse.json().catch(() => null) : null))
      .then((corps) => {
        if (actif) setPrestationsDevis(lirePrestationsDevis(corps));
      })
      .catch(() => {
        if (actif) setPrestationsDevis([]);
      });
    return () => {
      actif = false;
    };
  }, []);

  const { messages, ajouter, retirer } = useFileMessages();
  const { demande: confirmation, enCours: confirmationEnCours, demander, fermer, confirmer } = useConfirmation();

  // L'identifiant de la lecture en cours. Deux lectures qui se suivent — une
  // frappe, puis un changement de page — s'ignorent ainsi : la plus recente
  // gagne, et l'ancienne peut aboutir sans rien casser.
  const sequence = useRef(0);
  // Le focus revient a la liste apres un changement de page demande par
  // l'agent, jamais apres un filtre : le poser dans un formulaire en cours de
  // saisie serait une faute, pas une aide.
  const focusListe = useRef(false);
  const refListe = useRef<HTMLDivElement>(null);

  // La demande a lire et sa cle, calculees une fois par rendu et non dans
  // l'effet : une saisie invalide ne part pas, et l'URL de lecture est la cle,
  // donc les deux ne peuvent pas diverger.
  const lecture = useMemo(() => lireFiltres(filtres), [filtres]);
  const requete = useMemo(() => (lecture.demande ? construireRequete(lecture.demande) : null), [lecture.demande]);
  const cle = requete === null ? null : `${requete}#${relance}`;
  const lectureInvalide = lecture.demande === null;

  useEffect(() => {
    if (requete === null) return;
    const mien = ++sequence.current;
    const arret = new AbortController();
    const cleEnvoyee = cle ?? requete;

    fetch(`${URL_DEMANDES}?${requete}`, { cache: "no-store", signal: arret.signal })
      .then(async (lu) => {
        const corps = await lu.json().catch(() => null);
        if (!lu.ok) throw erreurDeReponse(lu, corps);
        const lectureListe = lireListe(corps);
        if ("erreur" in lectureListe) throw lectureListe.erreur;
        return lectureListe;
      })
      .then((lue) => {
        if (mien !== sequence.current) return;
        setPanne(null);
        setReponse({ cle: cleEnvoyee, cleFiltres: requete, demandes: lue.demandes, pagination: lue.pagination });
        /*
         * UNE PAGE HORS DES BORNES N'EST PAS UNE ERREUR COTE SERVEUR : elle est
         * ignoree et la reponse revient vide. L'ecran la ramene donc a la
         * derniere page qui existe — une relecture de plus, puis la liste est
         * juste. Sans cela, une file qui a retreci entre deux lectures
         * afficherait un vide sous une pagination a la page 87 de 3. La regle
         * elle-meme est celle de `bornerPage`, reprise de `admin/donnees.ts` :
         * c'est le meme traitement, pas une troisieme maniere de borner.
         */
        if (lue.pagination.page > lue.pagination.pages) {
          setFiltres((actuels) => ({ ...actuels, page: bornerPage(lue.pagination.page, lue.pagination.pages) }));
        }
      })
      .catch((erreur: unknown) => {
        if (mien !== sequence.current) return;
        // Une lecture interrompue n'est pas une panne : c'est celle d'un filtre
        // plus recent, dont la reponse va la remplacer.
        if (erreur instanceof DOMException && erreur.name === "AbortError") return;
        // La file disparait : la conserver sous le nez laisserait croire que ces
        // chiffres sont encore frais.
        setReponse(null);
        setPanne(raisonDe(erreur));
      });

    return () => arret.abort();
  }, [cle, requete]);

  // Le focus est pose une fois, au moment ou la nouvelle page est montee, et le
  // drapeau se consomme aussitot : laisse en place, il volerait le focus a
  // chaque relecture silencieuse.
  useEffect(() => {
    if (!focusListe.current) return;
    focusListe.current = false;
    refListe.current?.focus();
  }, [reponse]);

  const lireSuivi = useCallback(async (id: string) => {
    setSuivis((current) => ({ ...current, [id]: "chargement" }));
    setMotifs((current) => {
      const suivant = { ...current };
      delete suivant[id];
      return suivant;
    });
    try {
      const reponse = await fetch(`${URL_DEMANDES}/${id}`, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) throw erreurDeReponse(reponse, corps);
      const enveloppe = corps && typeof corps === "object" ? (corps as Record<string, unknown>) : {};
      const demande = enveloppe.demande && typeof enveloppe.demande === "object" ? (enveloppe.demande as Record<string, unknown>) : null;
      const evenements = lireEvenementsDe(enveloppe.evenements ?? demande?.evenements);
      if (!evenements) throw new ErreurApi("forme", "La réponse ne contient pas d’historique exploitable.");
      setHistoriques((current) => ({ ...current, [id]: evenements }));
      setSuivis((current) => {
        const suivant = { ...current };
        delete suivant[id];
        return suivant;
      });
    } catch (erreur) {
      setSuivis((current) => ({ ...current, [id]: "indisponible" }));
      setMotifs((current) => ({ ...current, [id]: raisonDe(erreur) }));
    }
  }, []);

  // Ouverture exacte depuis la recherche globale ou une alerte : la route de
  // detail existante relit la demande visee, qui est epinglee dans la file et
  // ouverte sur son fil de messages, meme si la page courante ne la contient pas.
  useEffect(() => {
    if (!demandeRechercheId || demandeEpingleeTraitee.current === demandeRechercheId) return;
    demandeEpingleeTraitee.current = demandeRechercheId;
    const idDemande = demandeRechercheId;
    const arret = new AbortController();
    setOnglet("toutes");
    setFiltres((actuels) => ({
      ...actuels,
      archive: "tous",
      q: "",
      statut: "",
      depuis: "",
      jusqua: "",
      clientAttendReponse: false,
      page: 1,
    }));
    void (async () => {
      try {
        const reponseDetail = await fetch(`${URL_DEMANDES}/${encodeURIComponent(idDemande)}`, {
          cache: "no-store",
          signal: arret.signal,
        });
        const corps = await reponseDetail.json().catch(() => null);
        if (!reponseDetail.ok) throw erreurDeReponse(reponseDetail, corps);
        const enveloppe = corps && typeof corps === "object" ? (corps as Record<string, unknown>) : {};
        const brute = enveloppe.demande && typeof enveloppe.demande === "object"
          ? (enveloppe.demande as Record<string, unknown>)
          : null;
        const ligne = brute ? normaliser(brute) : null;
        if (!ligne || ligne.id !== idDemande) {
          throw new ErreurApi("forme", "Cette demande n’est plus disponible.");
        }
        const evenements = lireEvenementsDe(enveloppe.evenements ?? brute?.evenements) ?? ligne.evenements ?? [];
        if (arret.signal.aborted) return;
        setDemandeEpinglee(ligne);
        setSelectionId(idDemande);
        setFilMobileOuvert(true);
        setHistoriques((current) => ({ ...current, [idDemande]: evenements }));
        // Pas d'ouverture de l'historique ici : la ligne epinglee passe
        // `ouvertAuMontage` a son fil de messages, qui s'ouvre pret a repondre.
        // Deux tiroirs empiles diraient deux gestes differents pour une arrivee.
      } catch (erreur) {
        if (arret.signal.aborted || (erreur instanceof DOMException && erreur.name === "AbortError")) return;
        ajouter("rouge", `La demande visée n’a pas pu être ouverte : ${raisonDe(erreur)}`);
      }
    })();
    return () => arret.abort();
  }, [demandeRechercheId, ajouter]);

  // Ligne d'accueil « clients en attente de votre reponse » : meme remise a
  // zero des filtres que l'ouverture epinglee, puis le filtre serveur
  // `clientAttendReponse` existant — la file arrive filtree, sans nouvel
  // appel ni nouveau parametre.
  useEffect(() => {
    if (!clientAttendReponseNonce || attenteReponseTraitee.current === clientAttendReponseNonce) return;
    attenteReponseTraitee.current = clientAttendReponseNonce;
    setDemandeEpinglee(null);
    setFilMobileOuvert(false);
    setOnglet("toutes");
    setFiltres((actuels) => ({
      ...actuels,
      archive: "actifs",
      q: "",
      statut: "",
      depuis: "",
      jusqua: "",
      clientAttendReponse: true,
      page: 1,
    }));
  }, [clientAttendReponseNonce]);

  // Horloge figee au rendu : sans cela, l'anciennete changerait sous les yeux
  // de l'agent a chaque action.
  const maintenant = Date.now();

  const pagination = reponse?.pagination ?? { page: 1, taille: filtres.taille, total: 0, pages: 1, total_exact: false };
  const demandes = reponse?.demandes ?? DEMANDES_VIDES;
  /**
   * Trois etats, et non un seul, parce que la page affichee et la lecture
   * en cours ne sont plus la meme question.
   *
   *  - `pageAffichee` : la reponse rendue correspond aux filtres courants. Elle
   *    reste vraie pendant une relecture a demande egale — celle qui suit une
   *    action — et c'est elle qui decide de ce qui peut etre annonce : total,
   *    pagination, compteurs des onglets. Les cacher sous le doigt de l'agent qui
   *    vient d'ecrire lui ferait croire que ses chiffres ont disparu.
   *  - `lectureTerminee` : la reponse rendue est celle de la derniere lecture
   *    demandee, compteur de relance compris. C'est le moment ou le squelette
   *    peut ceder la place.
   *  - `lectureEnCours` : une lecture de la cle courante est partie et n'a pas
   *    encore repondu. Elle dit « Lecture en cours... » sur le bouton, qu'un
   *    squelette soit affiche ou non.
   */
  const pageAffichee = reponse !== null && requete !== null && reponse.cleFiltres === requete;
  const lectureTerminee = reponse !== null && cle !== null && reponse.cle === cle;
  const lectureEnCours = !panne && !lectureInvalide && !lectureTerminee;
  const totalExact = Boolean(pagination.total_exact);
  /**
   * Squelette ou liste conservee.
   *
   * Une liste jamais lue ne montre rien : un « Chargement… » n'occupe aucune
   * place et la page saute a l'arrivee des fiches. Mais une relecture a demande
   * egale — celle qui suit une action — laisse la liste en place : la retirer
   * sous les doigts de l'agent qui vient d'ecrire lui ferait perdre la demande
   * qu'il traite. Le squelette se joue sur la MEME liste, donc il disparait au
   * meme endroit, et il ne masque jamais une panne ni une saisie invalide.
   */
  const chargement = lectureEnCours && !pageAffichee;

  const triees = useMemo(() => {
    const lignes = demandeEpinglee && !demandes.some((demande) => demande.id === demandeEpinglee.id)
      ? [...demandes, demandeEpinglee]
      : demandes;
    return [...lignes].sort(comparerFile);
  }, [demandes, demandeEpinglee]);
  const aTraiter = useMemo(() => triees.filter((demande) => !estClose(demande.status)), [triees]);
  const visibles = filtres.archive === "archives" || onglet === "toutes" ? triees : aTraiter;
  const bloquees = useMemo(
    () => aTraiter.filter((demande) => estPayante(demande) && (!demande.is_paid || !demande.paiement_renseigne)),
    [aTraiter],
  );
  const jamaisVues = useMemo(() => aTraiter.filter((demande) => demande.status === "nouvelle"), [aTraiter]);
  // Un filtre est pose des qu'un champ de recherche ou d'etat porte quelque chose. La
  // recherche est jugee apres coupure : une suite d'espaces est un clic dans le
  // vide, pas une recherche, et elle ne doit pas faire crier « aucun resultat »
  // sur une lecture sans filtre.
  const filtrePose =
    filtres.archive !== "actifs" ||
    filtres.q.trim() !== "" ||
    filtres.statut !== "" ||
    filtres.depuis !== "" ||
    filtres.jusqua !== "" ||
    filtres.clientAttendReponse;
  const enAttenteReponse = useMemo(
    () => demandes.filter((demande) => demande.client_attend_reponse === true),
    [demandes],
  );
  const pageVide = demandes.length === 0;
  const aTraiterVide = filtres.archive !== "archives" && onglet === "a_traiter" && !pageVide && aTraiter.length === 0;
  // La demande affichee a droite : le choix de l'agent, sinon la demande
  // epinglee depuis la cloche ou la recherche quand elle est dans la page.
  // File filtree « client en attente » (arrivee depuis l'accueil par le
  // nonce, ou case cochee a la main) : la premiere conversation ou le
  // client attend une reponse s'ouvre d'elle-meme — son fil se charge
  // (`actif`), marque les messages comme lus et rend la main prete a
  // repondre, sans clic supplementaire. Apres l'envoi confirme, la file
  // relue n'attend plus de reponse sur cette demande : la suivante prend
  // sa place automatiquement.
  const selectionIdEffective =
    (selectionId && visibles.some((demande) => demande.id === selectionId) ? selectionId : null)
    ?? (demandeRechercheId && visibles.some((demande) => demande.id === demandeRechercheId) ? demandeRechercheId : null)
    ?? (demandeEpinglee && visibles.some((demande) => demande.id === demandeEpinglee.id) ? demandeEpinglee.id : null)
    ?? (filtres.clientAttendReponse
      ? visibles.find((demande) => demande.client_attend_reponse === true)?.id ?? null
      : null);
  // Ce qui reste ailleurs. Ce n'est plus une troncature : la pagination va
  // chercher le reste, et c'est ce qu'il faut dire.
  const autresPages = pageAffichee ? Math.max(0, pagination.total - demandes.length) : 0;

  function ouvrirFormulaire(demande: Demande, action: Action) {
    setFormulaireDevis(null);
    setFormulaire({ demandeId: demande.id, action, note: "" });
  }

  function ouvrirFormulaireDevis(demande: Demande) {
    setFormulaire(null);
    setFormulaireDevis({
      demandeId: demande.id,
      // La prestation demandee ouvre la premiere ligne : l'agent la corrige
      // plutot que de repartir d'une description vide.
      lignes: [{ ...nouvelleLigneSaisie(), label: demande.service_title ?? "" }],
      joursValidite: "14",
      notes: "",
      echeance: demande.due_at ? demande.due_at.slice(0, 10) : "",
      // Aucun defaut de conditions de paiement dans le depot : le champ part
      // vide plutot qu'avec un texte invente.
      remiseGlobalePct: "",
      conditionsPaiement: "",
      delaiLivraisonJours: "",
      acomptePct: "",
    });
  }

  /**
   * Envoi d'une action, avec son message d'echec traduit.
   *
   * Rend `false` quand le dialogue du code personnel est ferme sans code :
   * aucune ecriture n'a eu lieu, l'appelant doit se taire. `true` quand la
   * requete a abouti ; sinon une erreur est lancee.
   */
  async function envoyer(corps: Record<string, unknown>): Promise<boolean> {
    const reponse = await fetchAvecReauthentification(URL_DEMANDES, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    // Échap : aucun code saisi, aucune écriture, aucun message.
    if (estAnnulationStepUp(reponse)) return false;
    const resultat = await reponse.json().catch(() => null);
    if (!reponse.ok) throw erreurDeReponse(reponse, resultat);
    return true;
  }

  async function modifierArchive(demande: Demande, archived: boolean) {
    setEnCours(demande.id);
    try {
      if (!(await envoyer({ action: "archiver", ids: [demande.id], archived }))) return;
      setRelance((actuel) => actuel + 1);
      ajouter("vert", archived
        ? `Demande « ${demande.subject} » archivée. Elle reste consultable dans les demandes archivées.`
        : `Demande « ${demande.subject} » restaurée dans la file active.`);
    } catch (erreur) {
      const raison = raisonDe(erreur);
      const texte = raison === MESSAGE_SESSION_EXPIREE ? raison : `Échec — ${raison}`;
      ajouter("rouge", texte, lienSiSessionExpiree(texte));
    } finally {
      setEnCours(null);
    }
  }

  function demanderChangementArchive(demande: Demande) {
    const archived = !demande.archived_at;
    demander({
      titre: archived ? `Archiver « ${demande.subject} » ?` : `Restaurer « ${demande.subject} » ?`,
      description: archived
        ? "La demande sera masquée de la file active, sans modifier son statut ni son historique. Vous pourrez la restaurer depuis les archives."
        : "La demande réapparaîtra dans la file active, sans modifier son statut ni son historique.",
      libelleConfirmer: archived ? "Archiver la demande" : "Restaurer la demande",
      ton: "neutre",
      action: () => modifierArchive(demande, archived),
    });
  }

  /**
   * Une transition, de la confirmation a la relecture.
   *
   * La boite a deja annonce le nombre de demandes et la consequence ; il ne reste
   * qu'a ecrire, puis a relire la meme page pour que l'agent voie l'effet de son
   * action a la place ou elle vient d'etre faite.
   */
  async function appliquer(demande: Demande, saisie: Saisie) {
    const action = saisie.action;
    setEnCours(demande.id);

    const note = saisie.note.trim();
    // L'API accepte jusqu'a cinquante identifiants par appel ; cet ecran n'en
    // envoie qu'un, et la boite de confirmation a annonce ce compte.
    const ids = [demande.id];
    const corps: Record<string, unknown> = { ids, action };
    if (action === "refuser") corps.motif = note;
    if (action === "annuler" && note) corps.motif = note;

    try {
      // Abandon du code personnel : rien n'est ecrit, le formulaire reste
      // ouvert avec sa saisie, comme le fil de messages de la demande.
      if (!(await envoyer(corps))) {
        ajouter("orange", "Code personnel non saisi : rien n’a été enregistré, votre saisie est conservée. Vous pouvez réessayer ou fermer le formulaire.");
        return;
      }
      setFormulaire(null);
      // Les actions accepter, mettre_en_cours, marquer_payee et
      // livrer ne portent pas de texte libre. La note de l'agent part donc en
      // evenement separe, pour ne jamais etre saisie puis jetee en silence.
      let noteEchouee = "";
      if (note && action !== "refuser" && action !== "annuler") {
        try {
          if (!(await envoyer({ ids, action: "note", texte: note }))) {
            noteEchouee = "code personnel non saisi pour la note.";
          }
        } catch (erreur) {
          noteEchouee = raisonDe(erreur);
        }
      }
      // Relecture silencieuse : ni squelette, ni changement de page, l'agent ne
      // perd pas la fiche qu'il vient de traiter.
      setRelance((actuel) => actuel + 1);
      ajouter(
        "vert",
        `${LIBELLE_ACTION[action]} enregistré pour « ${demande.subject} ».${noteEchouee ? ` La note, elle, n’a pas pu être ajoutée : ${noteEchouee}` : ""}`,
      );

      // L'historique d'un dossier ouvert et lu a part est relu pour y voir
      // l'evenement qui vient d'etre ecrit.
      if (ouverts[demande.id] && demande.evenements === null) await lireSuivi(demande.id);
    } catch (erreur) {
      const raison = raisonDe(erreur);
      const texte = raison === MESSAGE_SESSION_EXPIREE ? raison : `Échec — ${raison}`;
      ajouter("rouge", texte, lienSiSessionExpiree(texte));
    } finally {
      setEnCours(null);
    }
  }

  /**
   * Creation du devis en lignes, puis transition `chiffrer` de la demande.
   *
   * Deux appels en un seul geste, dans cet ordre : d'abord la creation
   * (`POST /api/admin/agency/devis`, relais de `POST /v1/admin/agency/devis`
   * chez mgs, qui numerote le devis et calcule son total), ensuite la
   * transition `chiffrer` avec le total renvoye par la creation. Le montant
   * simple saisi a la main a disparu : le prix de la demande vient des lignes
   * du devis, jamais d'une seconde saisie. Si la creation aboutit mais que la
   * transition echoue, le devis existe deja en brouillon : le message le dit
   * avec son numero, et l'erreur du serveur s'affiche telle quelle.
   */
  async function creerDevis(demande: Demande, saisie: SaisieDevis) {
    const construit = construireCorpsCreationDevis({
      requestId: demande.id,
      saisies: saisie.lignes,
      joursValidite: Number(saisie.joursValidite),
      notes: saisie.notes,
      remiseGlobalePct: saisie.remiseGlobalePct,
      conditionsPaiement: saisie.conditionsPaiement,
      delaiLivraisonJours: saisie.delaiLivraisonJours,
      acomptePct: saisie.acomptePct,
    });
    if (construit.erreur) {
      ajouter("rouge", construit.erreur);
      return;
    }
    setEnCours(demande.id);

    let devisCree: { id: string; number: string } | null = null;
    try {
      const reponse = await fetchAvecReauthentification("/api/admin/agency/devis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(construit.corps),
      });
      // Abandon du code personnel : aucun devis cree, le formulaire reste
      // ouvert avec sa saisie, comme le fil de messages de la demande.
      if (estAnnulationStepUp(reponse)) {
        ajouter("orange", "Code personnel non saisi : aucun devis n’a été créé, votre saisie est conservée. Vous pouvez réessayer ou fermer le formulaire.");
        return;
      }
      const resultat = (await reponse.json().catch(() => null)) as Record<string, unknown> | null;
      if (!reponse.ok) {
        const messageServeur = typeof resultat?.error === "string" && resultat.error.trim() ? resultat.error : null;
        throw new ErreurApi(
          "serveur",
          messageServeur ?? `La création du devis a été refusée (code ${reponse.status}).`,
        );
      }
      const devisBrut =
        resultat?.devis && typeof resultat.devis === "object" ? (resultat.devis as Record<string, unknown>) : null;
      const id = typeof devisBrut?.id === "string" ? devisBrut.id : "";
      const numero = typeof devisBrut?.number === "string" ? devisBrut.number : "";
      if (!id) {
        throw new ErreurApi("forme", "La création a réussi sans renvoyer le devis créé : actualisez la liste des devis avant toute nouvelle action.");
      }
      devisCree = { id, number: numero || "DEV-…" };
      // Le devis existe : la saisie a abouti, le formulaire peut se fermer.
      setFormulaireDevis(null);

      // La demande porte le montant du devis cree : meme total, jamais un
      // second montant saisi. L'echeance part en AAAA-MM-JJ : c'est ce format
      // qu'exige le schema backend de `chiffrer` (une date complete y vaut
      // un refus 400), et le formulaire refuse deja le jour courant.
      const chiffre = await envoyer({
        ids: [demande.id],
        action: "chiffrer",
        montant_cents: construit.total_cents,
        ...(saisie.echeance ? { echeance: saisie.echeance } : {}),
      });
      if (!chiffre) {
        ajouter(
          "orange",
          `Devis ${devisCree.number} créé pour « ${demande.subject} », mais sa transition en attente du client a été annulée avant envoi. Le devis reste visible dans le panneau des devis.`,
        );
        onDevisCree?.(devisCree.id);
        return;
      }
      setRelance((actuel) => actuel + 1);
      ajouter(
        "vert",
        `Devis ${devisCree.number} créé pour « ${demande.subject} » (${montant(construit.total_cents, demande.currency)}). La demande est en attente de la réponse du client.`,
      );
      onDevisCree?.(devisCree.id);
    } catch (erreur) {
      const raison = raisonDe(erreur);
      const texte = devisCree
        ? `Devis ${devisCree.number} créé, mais la demande n’a pas pu passer en attente du client : ${raison} Le devis reste visible dans le panneau des devis.`
        : raison === MESSAGE_SESSION_EXPIREE ? raison : `Échec — ${raison}`;
      ajouter("rouge", texte, lienSiSessionExpiree(texte));
      if (devisCree) onDevisCree?.(devisCree.id);
    } finally {
      setEnCours(null);
    }
  }

  // Lecture (le GET marque lu) ou envoi confirme dans un fil : meme
  // relecture silencieuse qu'apres un statut, puis les metriques du parent.
  function relancerApresMessages() {
    setRelance((actuel) => actuel + 1);
    onMessagesActualises?.();
  }

  function basculerSuivi(demande: Demande, ouvert: boolean) {
    setOuverts(ouvert ? {} : { [demande.id]: true });
    if (ouvert || demande.evenements !== null || historiques[demande.id] || suivis[demande.id]) return;
    void lireSuivi(demande.id);
  }

  function changerPage(page: number) {
    focusListe.current = true;
    setFiltres((actuels) => ({ ...actuels, page: bornerPage(page, pagination.pages) }));
  }

  function changerTaille(taille: number) {
    focusListe.current = true;
    // Changer de taille change ce que designe une page : la page 5 d'une liste
    // de vingt lignes n'a pas de page 5 en cinquante, et le vide s'afficherait
    // comme une perte de demandes.
    setFiltres((actuels) => patcher(actuels, { taille }));
  }

  function changerFiltre(patch: Partial<Filtres>) {
    setFiltres((actuels) => patcher(actuels, patch));
  }

  const enTraitement = enCours !== null;
  /**
   * Ce que la region de liste annonce, toujours et dans tous les etats.
   *
   * La region est montee des le premier rendu, y compris vide : c'est la seule
   * facon qu'un lecteur d'ecran entende « page 3 sur 12 » ou « la lecture a
   * echoue » au lieu de voir la page se vider en silence.
   */
  const resume = chargement
    ? "Chargement des demandes."
    : reponse === null
      ? panne
        ? "La file des demandes est inconnue : la dernière lecture a échoué."
        : "Aucun filtre n’est envoyé tant que la saisie n’est pas valide."
      : pageAffichee
        ? `Page ${pagination.page} sur ${Math.max(1, pagination.pages)}. ${pluriel(demandes.length, "demande affichée", "demandes affichées")}, ${
            totalExact
              ? `sur ${pluriel(pagination.total, "demande enregistrée", "demandes enregistrées")} au total.`
              : `sur un total estimatif d’environ ${nombre(pagination.total)} demandes, dont le nombre de pages suit cette estimation.`
          }${lectureEnCours ? " Actualisation en cours." : ""}`
        : "";

  return (
    <PanneauConsole
      id="file-demandes"
      className={`pleine-largeur ${styles.panneau}`}
      titre="Demandes de prestation"
      description="File de traitement de l’agence, filtrée et paginée côté serveur."
      actions={
        <Bouton
          variante="secondary"
          type="button"
          chargement={lectureEnCours}
          disabled={lectureInvalide}
          onClick={() => setRelance((actuel) => actuel + 1)}
        >
          {lectureEnCours ? "Lecture en cours…" : "Actualiser"}
        </Bouton>
      }
    >

      <FileMessages messages={messages} onEffacer={retirer} />

      {!peutGerer ? (
        <p className="notice warning" role="note">
          Lecture seule : les transitions des demandes et leur archivage exigent le droit de gestion de l’agence.
        </p>
      ) : null}

      {panne ? (
        <>
          <p className="notice warning" role="alert">
            Suivi indisponible : {panne} Tant que l’API ne répond pas, cette file est
            inconnue — ce qui n’est pas la même chose qu’une file vide. Ne promettez
            pas au client un suivi que cet écran ne montre pas.
          </p>
          <div className="actions">
            {panne === MESSAGE_SESSION_EXPIREE ? (
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            ) : null}
            <Bouton variante="text" type="button" disabled={lectureEnCours} onClick={() => setRelance((actuel) => actuel + 1)}>
              Réessayer
            </Bouton>
          </div>
        </>
      ) : null}

      {/*
        LES FILTRES, ET LEUR PORTEE.

        Un formulaire, sans bouton d'envoi : le filtrage est automatique, et il
        n'en faut pas. Le `form` ne sert qu'a regrouper les controles et a
        empecher qu'Entree dans la recherche recharge la page — c'est le meme
        precautions que prend le journal, et pour la meme raison.

        La recherche interroge le serveur sur l'objet et l'adresse email du
        demandeur, jamais sur le seul nom affiche : le libelle le dit, pour que
        personne ne cherche une adresse par le nom de famille qu'elle ne porte
        pas.
      */}
      <form
        className={styles.filtres}
        noValidate
        onSubmit={(evenement) => {
          evenement.preventDefault();
        }}>
        <div className={styles.champRecherche}>
          <ChampRecherche
            valeur={filtres.q}
            // La coupe a 120 caracteres est celle de l'API : sans elle, une
            // saisie longue partirait au serveur et en reviendrait en `400`,
            // refusee comme une panne alors que c'est une saisie.
            onChange={(valeur) => changerFiltre({ q: bornerRecherche(valeur) })}
            libelle="Rechercher une demande par son objet ou l’adresse email du demandeur"
            placeholder="Objet de la demande ou adresse email"
            onClear={() => changerFiltre({ q: "" })}
          />
        </div>

        {/*
          FILTRES SECONDAIRES REPLIES.

          La recherche reste toujours visible : c'est elle qui atteint une
          demande precise. Statut, periode, archives et reponse se replient
          sous un resume d'une ligne — fermes par defaut pour que la file
          commence sous les yeux, mais signales quand un filtre est actif
          (`filtrePose`), pour qu'aucune portee cachee ne se lise comme la
          file entiere. Les controles et leurs handlers ne changent pas.
        */}
        <details className={styles.filtresReplis}>
          <summary>
            Filtres et période{filtrePose ? " — filtres actifs" : ""}
          </summary>
          <div className={styles.filtresSecondaires}>
        <div className={styles.champ}>
          <label htmlFor={`${idFiltres}-statut`}>Statut</label>
          <select id={`${idFiltres}-statut`} value={filtres.statut} onChange={(evenement) => changerFiltre({ statut: evenement.target.value })}>
            <option value="">Tous les statuts</option>
            {STATUTS.map((code) => (
              <option key={code} value={code}>
                {decrireStatutAgent(code)}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.champ}>
          <label htmlFor={`${idFiltres}-depuis`}>Reçue le ou après</label>
          <input
            id={`${idFiltres}-depuis`}
            type="date" lang="fr"
            value={filtres.depuis}
            aria-describedby={`${idFiltres}-periode`}
            onChange={(evenement) => changerFiltre({ depuis: evenement.target.value })}
          />
        </div>

        <div className={styles.champ}>
          {/*
            LE LIBELLE DIT L'EXCLUSION, PARCE QUE LE CHAMP NE LE PEUT PAS.

            Un `<input type="date" lang="fr">` affiche « 30/09/2026 » et rien d'autre ;
            l'agent ne peut pas deviner que le serveur compte cette borne comme
            exclusive et ajoutera lui-meme le lendemain. « Avant le » est donc le
            mot du libelle, l'aide en dessous donne la regle a appliquer pour
            inclure un jour, et la phrase de periode plus bas referme l'intervalle.
          */}
          <label htmlFor={`${idFiltres}-jusqua`}>Avant le — jour exclu</label>
          <input
            id={`${idFiltres}-jusqua`}
            type="date" lang="fr"
            value={filtres.jusqua}
            aria-describedby={`${idFiltres}-jusqua-aide`}
            onChange={(evenement) => changerFiltre({ jusqua: evenement.target.value })}
          />
        </div>

        <div className={styles.champ}>
          <label htmlFor={`${idFiltres}-archive`}>Archives</label>
          <select
            id={`${idFiltres}-archive`}
            value={filtres.archive}
            onChange={(evenement) => changerFiltre({ archive: evenement.target.value as Filtres["archive"] })}>
            <option value="actifs">Demandes actives</option>
            <option value="archives">Demandes archivées</option>
            <option value="tous">Toutes les demandes</option>
          </select>
        </div>

        <div className={styles.champ}>
          <label htmlFor={`${idFiltres}-client-attend`}>Réponse</label>
          <label className={styles.caseAttente}>
            <input
              id={`${idFiltres}-client-attend`}
              type="checkbox"
              checked={filtres.clientAttendReponse}
              onChange={(evenement) => changerFiltre({ clientAttendReponse: evenement.target.checked })}
            />
            Client en attente de réponse
          </label>
        </div>

        <Bouton
          type="button"
          className="ui-bouton-fantome"
          disabled={filtres.depuis === "" && filtres.jusqua === ""}
          onClick={() => setFiltres((actuels) => patcher(actuels, { depuis: "", jusqua: "" }))}>
          Effacer la période
        </Bouton>
                <p className="muted" id={`${idFiltres}-jusqua-aide`}>
                  La période est un intervalle fermé à gauche et ouvert à droite : le jour saisi
                  en fin de période n’est pas retenu. Pour l’inclure, saisissez le lendemain. Les
                  bornes sont lues en UTC, comme l’API les compte.
                </p>
                <p className={styles.periode} id={`${idFiltres}-periode`}>
                  {filtres.depuis && filtres.jusqua
                    ? `Période du ${jourLisible(filtres.depuis)} au ${jourLisible(veilleDe(filtres.jusqua))} inclus.`
                    : filtres.depuis
                      ? `Demandes reçues à partir du ${jourLisible(filtres.depuis)}.`
                      : filtres.jusqua
                        ? `Demandes reçues avant le ${jourLisible(filtres.jusqua)}.`
                        : "Aucune période : toute la file est lue."}
                </p>
          </div>
        </details>
      </form>

      {/*
        LA PERIODE, RELUE EN PHRASE.

        Les deux champs donnent une borne chacun ; cette phrase les referme en un
        intervalle, et c'est elle que l'agent compare a la demande qu'il cherche.
        `veilleDe` ne sert qu'a l'ecrire : le serveur, lui, n'a recu aucun jour
        ajoute — il l'ajoute lui-meme, ce qui est pourquoi il ne faut pas l'ajouter
        ici.
      */}

      {lectureInvalide ? (
        <p className="notice warning" role="alert">
          {lecture.erreur} Aucun filtre n’est envoyé tant que la saisie n’est pas valide, et la
          liste ci-dessous reste celle de la dernière lecture acceptée.
        </p>
      ) : null}

      {pageAffichee ? (
        /* Meme reserve qu'en cartes, une ligne au lieu de deux cartes : les
           chiffres restent au-dessus de la file sans la repousser. */
        <p className={styles.barreChiffres}>
          <strong>{nombre(pagination.total)}</strong>{" "}
          {filtrePose
            ? "demandes correspondant aux filtres"
            : "demandes enregistrées"}{" "}
          ({totalExact
            ? "comptées par la base"
            : "estimation du plan de requête, souvent majorée"}) · sur la
          page {pagination.page} :{" "}
          <strong>{nombre(demandes.length)}</strong>{" "}
          {pluriel(demandes.length, "demande affichée", "demandes affichées")}{" "}
          — les plus récentes d’abord, ordonnées ensuite par urgence.
        </p>
      ) : null}

      {/*
        LES DEUX VUES DE LA PAGE.

        « À traiter » regroupe trois statuts que l'API ne peut pas demander
        ensemble : elle n'accepte qu'un `statut` par requete. La vue reste donc
        une lecture de la page, et son libelle le dit — un compte de page sans
        la mention se lirait comme un compte de file, qui est le nombre que
        l'agent ne cherche pas.

        Les onglets n'apparaissent qu'a partir du moment ou une page existe :
        leurs compteurs decrivent la page affichee, donc « À traiter (0) » devant
        une file jamais lue affirmerait un vide que personne n'a constate. Une
        lecture en cours les laisse en place, elle : ils decrivent toujours la
        meme page.
      */}
      {(reponse !== null || pageAffichee) && filtres.archive !== "archives" ? (
      <div className={styles.barrePage}>
      {reponse !== null ? (
        <div className="tabs" role="group" aria-label="Filtrer la page de demandes affichée">
          <Bouton type="button" className={onglet === "a_traiter" ? "active" : ""} aria-pressed={onglet === "a_traiter"} onClick={() => setOnglet("a_traiter")}>
            À traiter ({nombre(aTraiter.length)} sur cette page)
          </Bouton>
          <Bouton type="button" className={onglet === "toutes" ? "active" : ""} aria-pressed={onglet === "toutes"} onClick={() => setOnglet("toutes")}>
            Toutes les demandes ({nombre(triees.length)} sur cette page)
          </Bouton>
        </div>
      ) : null}

      {pageAffichee ? (
        <div className="badges">
          <Badge ton="bleu">{pluriel(jamaisVues.length, "nouvelle", "nouvelles")} sur cette page</Badge>
          {enAttenteReponse.length ? (
            <Badge ton="orange">{pluriel(enAttenteReponse.length, "en attente de votre réponse", "en attente de votre réponse")} sur cette page</Badge>
          ) : null}
          {bloquees.length ? (
            <Badge ton="rouge">{pluriel(bloquees.length, "bloquée", "bloquées")} par le paiement sur cette page</Badge>
          ) : null}
        </div>
      ) : null}
      </div>
      ) : null}

      {pageAffichee && filtres.archive !== "archives" ? (
        <details className={styles.ordreRepli}>
          <summary>Ordre de la page</summary>
          <p className="muted">
            Ordre de la page : d’abord les impayées dont l’échéance est dépassée, puis les
            nouvelles, celles en cours, les impayées à encaisser, celles en attente du
            client, et enfin les demandes closes. Dans chaque lot, la plus ancienne passe
            devant. Cet ordre porte sur la page affichée : l’API rend les demandes par
            date de réception décroissante, et n’expose aucun autre tri.
          </p>
        </details>
      ) : null}

      {/*
        LA LISTE, ET SON ETAT ANNONCE.

        La region est montee dans tous les cas et porte le resume : c'est elle
        qu'un lecteur d'ecran entend apres un changement de page, et c'est elle
        qui recoit le focus quand l'agent en demande une. Le squelette reserve la
        hauteur des fiches a venir pour que la page ne saute pas a l'arrivee des
        donnees.
      */}
      <div className={styles.liste} ref={refListe} role="region" tabIndex={-1} aria-label="Demandes de la page affichée">
        <p className="visually-hidden" role="status">
          {resume}
        </p>

        {chargement ? (
          <Squelette lignes={Math.min(Math.max(pagination.taille, 1), 8)} colonnes={2} />
        ) : reponse === null ? (
          /*
            RIEN N'A ETE LU, ET CE N'EST PAS UN ZERO.
            Une panne et une saisie invalide.Abandonner ici l'etat vide serait le
            mensonge le plus costly de l'ecran : l'agent y conclurait qu'aucun
            client n'attend, sur une file dont il n'a recu ni la taille ni la
            premiere page.
          */
          <p className="muted">
            {panne
              ? "Aucune fiche à afficher : l’API ne répond pas. La file est inconnue, ce qui n’est pas la même chose qu’une file vide."
              : "Aucune fiche à afficher tant que la saisie des filtres n’est pas valide."}
          </p>
        ) : pageVide ? (
          <EtatVide
            titre={
              filtres.archive === "archives"
                ? "Aucune demande archivée."
                : filtrePose
                  ? "Aucune demande ne correspond à ces filtres."
                  : "Aucune demande enregistrée."
            }
            description={
              filtres.archive === "archives"
                ? "Les demandes archivées restent consultables ici et peuvent être restaurées."
                : filtrePose
                  ? "C’est la réponse de l’API pour cette recherche, ce statut et cette période — pas une file vide. Élargissez la période, changez de statut, ou effacez la recherche."
                  : "C’est la réponse de l’API, pas un écran vide : tout ce que les clients ont envoyé est bien enregistré."
            }>
            {filtres.archive !== "actifs" ? (
              <Bouton variante="text" type="button" onClick={() => changerFiltre({ archive: "actifs" })}>
                Voir les demandes actives
              </Bouton>
            ) : filtrePose ? (
              <Bouton variante="text" type="button" onClick={() => setFiltres(FILTRES_VIDES)}>
                Effacer les filtres
              </Bouton>
            ) : null}
          </EtatVide>
        ) : aTraiterVide ? (
          <EtatVide
            titre={`Aucune demande à traiter parmi les ${nombre(demandes.length)} de cette page.`}
            description="Cette vue porte sur la page affichée : une demande à traiter qui n’y figure pas se trouve sur une autre page, ou derrière une période plus large.">
            <Bouton variante="text" type="button" onClick={() => setOnglet("toutes")}>
              Voir les demandes de cette page
            </Bouton>
          </EtatVide>
        ) : (
          <SuiviDossiers
            type="agency_request"
            ids={demandeEpinglee && !demandes.some((demande) => demande.id === demandeEpinglee.id)
              ? [...demandes.map((demande) => demande.id), demandeEpinglee.id]
              : demandes.map((demande) => demande.id)}>
          <div className={`${styles.liste} ${stylesChat.split}`} data-fil-ouvert={filMobileOuvert ? "true" : "false"}>
            <div className={stylesChat.colonneListe}>
              <ul className={stylesChat.conversations} aria-label="Conversations des demandes d’agence">
                {visibles.map((demande) => (
                  <li key={demande.id}>
                    <button
                      type="button"
                      className={`${stylesChat.conversation} ${demande.id === selectionIdEffective ? stylesChat.conversationSelectionnee : ""}`}
                      aria-current={demande.id === selectionIdEffective ? "true" : undefined}
                      onClick={() => {
                        setSelectionId(demande.id);
                        setFilMobileOuvert(true);
                      }}>
                      <span className={`${stylesChat.avatar} ${stylesChat.avatarAgence}`} aria-hidden="true">
                        {demande.requester_name.trim().charAt(0).toLocaleUpperCase("fr-FR") || "?"}
                      </span>
                      <span className={stylesChat.ligneCorps}>
                        <span className={stylesChat.ligneHaut}>
                          <strong>{demande.requester_name}</strong>
                          <time>{anciennete(demande.created_at, maintenant)}</time>
                        </span>
                        <span className={stylesChat.ligneExtrait}>
                          <span className={stylesChat.extrait}>{demande.description ?? demande.subject}</span>
                          {demande.client_attend_reponse === true ? (
                            <span className={stylesChat.badgeNonLu}>
                              <span className="visually-hidden">En attente de votre réponse</span>
                            </span>
                          ) : null}
                        </span>
                        <span className={stylesChat.meta}>
                          <span className={styles.etatConversation} data-etat={demande.status}>
                            {demande.statut_libelle ?? decrireStatutAgent(demande.status)}
                          </span>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className={`${stylesChat.colonneFil} ${stylesChat.colonneFilChat} ${styles.liste}`}>
              <button
                type="button"
                className={stylesChat.retourListe}
                onClick={() => setFilMobileOuvert(false)}>
                Retour à la liste
              </button>
              {!selectionIdEffective ? (
                <div className={stylesChat.selectionVide} role="status">
                  <strong>Choisissez une conversation</strong>
                  <p>Le détail de la demande, sa conversation avec le client et ses actions apparaîtront ici.</p>
                </div>
              ) : null}
          {visibles.map((demande) => {
            const motif = raisonBlocage(demande);
            const raisonDevis = raisonCreationDevis(demande);
            const livrable = peutEtreLivree(demande);
            const close = estClose(demande.status);
            const ouverte = estOuverte(demande.status);
            const payante = estPayante(demande);
            const saisie = formulaire?.demandeId === demande.id ? formulaire : null;
            const saisieDevis = formulaireDevis?.demandeId === demande.id ? formulaireDevis : null;
            const ouvert = ouverts[demande.id] === true;
            const suivi = suivis[demande.id];
            const indisponible = ouvert && demande.evenements === null && suivi === "indisponible";
            const identifiantMotif = `motif-blocage-${demande.id}`;
            // Meme garde que `marquer_payee` chez mgs : ouverte ou livree,
            // montant chiffre non gratuit, reglement pas encore enregistre.
            // Un « inclus » a 0 y figure (le serveur y marque le reglement,
            // puis autorise la livraison) ; une gratuite chiffree non.
            const peutMarquerPayee = payante && !demande.is_paid && (ouverte || demande.status === "livree");
            const devisTranche = demande.devis_statut === "accepte" || demande.devis_statut === "refuse";
            const sansDevisPourMiseEnCours = demande.status === "nouvelle" && demande.quoted_price_cents === null && !demande.formation_initiale_incluse;
            // Une seule action primaire pleine largeur selon le statut ; les
            // autres restent secondaires, handlers inchanges.
            const primaire =
              demande.status === "nouvelle" && raisonDevis === null
                ? "creer"
                : demande.status === "en_attente_client" && demande.devis_statut === "envoye"
                  ? "accepter"
                  : peutMarquerPayee
                    ? "marquer_payee"
                    : demande.status === "en_cours" && livrable && (demande.is_paid || !payante)
                      ? "livrer"
                      : null;

            return (
              <div className={`record ${stylesChat.filChat}`} key={demande.id} hidden={demande.id !== selectionIdEffective}>
                {/* En-tete de fil sobre : avatar, nom du client, objet en
                    sous-ligne, un seul statut. La fiche complete du dossier
                    vit plus bas, repliée sous « Détails du dossier » : elle ne
                    s'interpose jamais entre l'operateur et la conversation. */}
                <div className={stylesChat.enteteFil}>
                  <span className={`${stylesChat.avatar} ${stylesChat.avatarAgence}`} aria-hidden="true">
                    {demande.requester_name.trim().charAt(0).toLocaleUpperCase("fr-FR") || "?"}
                  </span>
                  <span className={stylesChat.enteteCorps}>
                    <strong>{demande.requester_name}</strong>
                    <span className={stylesChat.enteteSous}>
                      Demande · {demande.reference} · {demande.subject}
                      {demandeRechercheId === demande.id ? " · Résultat sélectionné" : ""}
                    </span>
                  </span>
                  <Badge ton={TON_STATUT[demande.status] ?? "neutre"}>{demande.statut_libelle ?? decrireStatutAgent(demande.status)}</Badge>
                </div>

                <MessagesDemandeAdmin demandeId={demande.id} reference={demande.reference} peutGerer={peutGerer} ouvertAuMontage={demandeRechercheId === demande.id || (demande.client_attend_reponse === true && demande.id === selectionIdEffective)} actif={demande.id === selectionIdEffective} onMessagesActualises={relancerApresMessages} />

                <details className={stylesChat.detailsDossier}>
                  <summary>Détails du dossier</summary>
                  <div className={stylesChat.detailsCorps}>
                <p>
                  {demande.archived_at ? <Badge>Archivée le {jour(demande.archived_at)}</Badge> : null}{" "}
                  <span className="muted-badge">{anciennete(demande.created_at, maintenant)}</span>
                </p>
                <SelecteurSuivi id={demande.id} libelle={`la demande ${demande.subject}`} lectureSeule={!peutGererSuivi} />

                <p>
                  {demande.requester_name}
                  {demande.requester_email ? (
                    <>
                      {" · "}
                      <a href={`mailto:${demande.requester_email}`}>{demande.requester_email}</a>
                    </>
                  ) : (
                    " · email non indiqué"
                  )}
                  {demande.requester_phone ? (
                    <>
                      {" · "}
                      <a className="record-phone" href={`tel:${demande.requester_phone.replace(/[ .-]/g, "")}`}>
                        {demande.requester_phone}
                      </a>
                    </>
                  ) : null}
                </p>

                <p className="muted">
                  {[demande.service_title, demande.site_name].filter(Boolean).join(" · ") || "Prestation non précisée"}
                </p>

                {demande.description ? <p className={stylesChat.contexteMessage}>{demande.description}</p> : null}

                <div className={`badges ${styles.prixLigne}`}>
                  <LignePrix demande={demande} />
                </div>

                {motif && !close ? (
                  <p className="notice warning" id={identifiantMotif}>
                    {motif}
                  </p>
                ) : null}

                {!statutConnu(demande.status) ? (
                  <p className="notice warning">
                    Statut « {demande.status} » hors vocabulaire : aucune transition n’est
                    proposée tant qu’il n’est pas reconnu. C’est un signalement, pas une
                    fin de suivi.
                  </p>
                ) : (
                  <div className="actions">
                    {close ? <span className="muted">{peutMarquerPayee ? "Demande livrée : seul l’enregistrement du paiement reste possible." : "Demande close : plus aucune transition possible."}</span> : null}
                    {(demande.status === "nouvelle" || demande.status === "en_attente_client") && raisonDevis === null ? (
                      <Bouton variante={primaire === "creer" ? "primary" : "text"} className={primaire === "creer" ? styles.actionPrimaire : undefined} type="button" disabled={enTraitement || !peutGerer} title={titreLectureSeule} onClick={() => ouvrirFormulaireDevis(demande)}>
                        Créer un devis
                      </Bouton>
                    ) : raisonDevis ? (
                      <span className="muted">{raisonDevis}</span>
                    ) : null}
                    {demande.status === "en_attente_client" && (demande.devis_statut === "envoye" || (demande.devis_statut === null && demande.quoted_price_cents !== null)) ? (
                      <Bouton variante={primaire === "accepter" ? "primary" : "text"} className={primaire === "accepter" ? styles.actionPrimaire : undefined} type="button" disabled={enTraitement || !peutGerer} title={titreLectureSeule} onClick={() => ouvrirFormulaire(demande, "accepter")}>
                        {LIBELLE_ACTION.accepter}
                      </Bouton>
                    ) : null}
                    {demande.status === "en_attente_client" && raisonDevis === null && demande.devis_statut === null && demande.quoted_price_cents === null ? (
                      <span className="muted">Accepter le devis est indisponible : aucun devis n’a été émis pour cette demande.</span>
                    ) : null}
                    {demande.status === "nouvelle" ? (
                      <Bouton variante="text" type="button" disabled={enTraitement || !peutGerer} title={titreLectureSeule} onClick={() => ouvrirFormulaire(demande, "mettre_en_cours")}>
                        {LIBELLE_ACTION.mettre_en_cours}
                      </Bouton>
                    ) : null}
                    {peutMarquerPayee ? (
                      <Bouton variante={primaire === "marquer_payee" ? "primary" : "text"} className={primaire === "marquer_payee" ? styles.actionPrimaire : undefined} type="button" disabled={enTraitement || !peutGerer} title={titreLectureSeule} onClick={() => ouvrirFormulaire(demande, "marquer_payee")}>
                        {LIBELLE_ACTION.marquer_payee}
                      </Bouton>
                    ) : null}
                    {ouverte ? (
                      <Bouton
                        variante={primaire === "livrer" ? "primary" : "text"}
                        className={primaire === "livrer" ? styles.actionPrimaire : undefined}
                        type="button"
                        // Le blocage est annonce avant le clic, pas apres : un
                        // agent qui ne comprend pas la regle la contourne.
                        disabled={enTraitement || !peutGerer || !livrable}
                        title={!peutGerer ? titreLectureSeule : livrable ? undefined : motif ?? undefined}
                        aria-describedby={livrable ? undefined : identifiantMotif}
                        onClick={() => ouvrirFormulaire(demande, "livrer")}>
                        {LIBELLE_ACTION.livrer}
                      </Bouton>
                    ) : null}
                    <Bouton
                      variante="text"
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`Voir l’historique de la demande ${demande.reference}`}
                      onClick={() => basculerSuivi(demande, ouvert)}>
                      Voir l’historique
                    </Bouton>
                  </div>
                )}
                {sansDevisPourMiseEnCours && statutConnu(demande.status) ? (
                  <p className="notice warning">
                    Mettre en cours sans devis bloque la création d’un devis depuis cette demande : sans devis, envoyez le devis depuis le panneau des devis.
                  </p>
                ) : null}

                <div className="actions">
                  {statutConnu(demande.status) && ouverte ? (
                    <>
                      {devisTranche ? (
                        <span className="muted">Décision sur le devis indisponible : le devis de cette demande a déjà été tranché. Retrouvez-le dans le panneau des devis.</span>
                      ) : null}
                      {demande.devis_statut === null || demande.devis_statut === "envoye" ? (
                      <Bouton variante="text" danger type="button" disabled={enTraitement || !peutGerer} title={titreLectureSeule} onClick={() => ouvrirFormulaire(demande, "refuser")}>
                        {demande.devis_statut === "envoye" ? "Refuser le devis" : "Refuser la demande"}
                      </Bouton>
                      ) : null}
                      <Bouton variante="text" danger type="button" disabled={enTraitement || !peutGerer} title={titreLectureSeule} onClick={() => ouvrirFormulaire(demande, "annuler")}>
                        Annuler la demande
                      </Bouton>
                    </>
                  ) : null}
                  <Bouton
                    variante="text"
                    type="button"
                    disabled={enTraitement || !peutGerer}
                    title={titreLectureSeule}
                    onClick={() => demanderChangementArchive(demande)}>
                    {demande.archived_at ? "Restaurer dans la file active" : "Archiver la demande"}
                  </Bouton>
                </div>

                {saisie ? (
                  <BlocConfirmation
                    demande={demande}
                    saisie={saisie}
                    onChange={(patch) => setFormulaire((current) => (current ? { ...current, ...patch } : current))}
                    onValider={() => {
                      // Le formulaire ne part pas vers l'API : il ouvre la
                      // confirmation, qui annonce le compte et la consequence.
                      const ids = [demande.id];
                      const annonce = ecrireConfirmation(demande, saisie, ids.length);
                      demander({
                        titre: annonce.titre,
                        description: annonce.description,
                        libelleConfirmer: annonce.valider,
                        ton: annonce.ton,
                        action: () => appliquer(demande, saisie),
                      });
                    }}
                    onAnnuler={() => setFormulaire(null)}
                  />
                ) : null}

                {saisieDevis ? (
                  <FormulaireDevis
                    demande={demande}
                    saisie={saisieDevis}
                    prestationsDevis={prestationsDevis}
                    onChange={(patch) => setFormulaireDevis((current) => (current ? { ...current, ...patch } : current))}
                    onValider={() => {
                      const analyse = analyserLignes(saisieDevis.lignes, saisieDevis.remiseGlobalePct);
                      demander({
                        titre: `Créer un devis : ${demande.subject}`,
                        description: `Le devis comportera ${analyse.lignes.length} ligne(s) pour un total de ${montant(analyse.total_cents, demande.currency)}. Il sera créé en brouillon, puis la demande passera en attente de la réponse du client avec ce même total.${
                          saisieDevis.echeance ? ` Échéance de paiement le ${jourLisible(saisieDevis.echeance)}.` : ""
                        }`,
                        libelleConfirmer: "Créer le devis",
                        ton: "neutre",
                        action: () => creerDevis(demande, saisieDevis),
                      });
                    }}
                    onAnnuler={() => setFormulaireDevis(null)}
                  />
                ) : null}

                <Drawer
                  open={ouvert}
                  title={`Historique · ${demande.reference}`}
                  description={`${demande.subject} · ${demande.requester_name}`}
                  onClose={() => setOuverts({})}>
                  <Historique
                    evenements={demande.evenements ?? historiques[demande.id] ?? null}
                    indisponible={indisponible ? motifs[demande.id] ?? "Réponse illisible." : null}
                    onReessayer={() => void lireSuivi(demande.id)}
                  />
                </Drawer>
                  </div>
                </details>
              </div>
            );
          })}
            </div>
          </div>
          </SuiviDossiers>
        )}
      </div>

      {pageAffichee ? (
        <>
          {/*
            LE RESTE DE LA FILE.

            Ce n'est plus une troncature : le reste est atteignable, et la
            pagination est ce qui y mène. Quand le total est une estimation, le
            nombre de pages suit cette estimation, donc la pagination ne peut pas
            garantir l'existence des pages suivantes : le dire evite qu'un agent
            conclude d'un dernier page affichee que la file s'y arrete.
          */}
          {autresPages > 0 ? (
            <p className="muted">
              {totalExact
                ? `Cette page montre ${pluriel(demandes.length, "demande", "demandes")} sur ${pluriel(pagination.total, "demande enregistrée", "demandes enregistrées")}. Les autres sont accessibles par la pagination ci-dessous ; la recherche par objet ou par adresse email atteint une demande précise sans la parcourir.`
                : `Cette page montre ${pluriel(demandes.length, "demande", "demandes")} sur environ ${nombre(pagination.total)}. Le nombre de pages suit cette estimation : la pagination va jusqu’à la dernière page qu’elle annonce, et c’est la recherche ou une période plus courte qui atteint le reste de la file.`}
            </p>
          ) : null}

          {/*
            LA PAGINATION.

            Alimentee par la reponse — page, taille, total, pages — et
            `totalApproximatif` suit `total_exact` : quand la mesure vient du plan
            de requete, la primitive ecrit « environ » et « (estimation) ». Le
            nombre de pages affiche est donc celui que l'API annonce, jamais un
            arrondi fabrique ici. Changer de page ou de taille rend le focus a la
            liste, une fois la nouvelle page montee.
          */}
          <Pagination
            page={pagination.page}
            pages={pagination.pages}
            total={pagination.total}
            taille={pagination.taille}
            libelle="demandes"
            totalApproximatif={!totalExact}
            onPage={changerPage}
            onTaille={changerTaille}
            tailles={TAILLES_PAGE}
          />
        </>
      ) : null}

      <Confirmation
        ouvert={confirmation !== null}
        titre={confirmation?.titre ?? ""}
        description={confirmation?.description}
        libelleConfirmer={confirmation?.libelleConfirmer}
        ton={confirmation?.ton}
        enCours={confirmationEnCours}
        onConfirmer={() => void confirmer()}
        onAnnuler={fermer}
      />
    </PanneauConsole>
  );
}
