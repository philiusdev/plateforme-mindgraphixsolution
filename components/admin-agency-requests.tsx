"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  STATUTS_DEMANDE,
  decrireStatutAgent,
  type CodeStatutDemande,
} from "@/lib/agency-shared-contract";
import { montant } from "./admin-billing";

/**
 * File de traitement des demandes de prestation, cote agence.
 *
 * Cet ecran est un outil de travail, pas une vitrine : il est pense du point de
 * vue de l'agent qui doit repondre a des clients. Trois exigences y tiennent.
 *
 *  1. Honnetete des etats. Une panne n'est jamais presentee comme une liste
 *     vide. `file` vaut `null` tant que la reponse n'est pas connue, et une
 *     liste vide signifie seulement que l'API a repondu qu'il n'y avait rien.
 *     Confondre les deux ferait croire a un agent qu'aucun client n'attend, et
 *     lui ferait promettre un suivi qui n'existe pas.
 *  2. Regle de cloture expliquee avant le clic. La regle « une demande payante
 *     non reglee ne peut pas etre livree » tient dans la fonction
 *     `agency_demande_peut_etre_cloturee`, cote base. L'ecran en affiche la
 *     consequence : le bouton « Livrer » est desactive et dit pourquoi, plutot
 *     que d'echouer apres coup. Un agent qui comprend la regle ne la contourne
 *     pas.
 *  3. Aucune donnee inventee. Pas de ligne d'exemple, pas de montant de
 *     remplacement : une information absente est signalee, jamais remplie.
 *
 * Contrat appele, celui de `app/api/admin/agency/requests` et de sa route par
 * identifiant :
 *
 *   GET    /api/admin/agency/requests?taille=100
 *          -> 200 { demandes: [ ... ], pagination: { page, taille, total, pages } }
 *          Chaque demande porte ses colonnes brutes, `statut_libelle`,
 *          `service_title`, `site_name`, `peut_etre_cloturee` et le tableau
 *          `evenements`. Une reponse `{ disponible: false }` est traitee comme
 *          une panne : elle dit que la base ne repond pas, pas que la file est
 *          vide.
 *
 *   PATCH  /api/admin/agency/requests
 *          -> { ids: [uuid], action, ... }
 *          `action` : chiffrer (montant_cents, echeance?), accepter,
 *          mettre_en_cours, refuser (motif), livrer, annuler (motif?), ou
 *          marquer_payee. Le serveur decide du statut et de l'evenement ecrit ;
 *          le navigateur n'en invente aucun. Une note libre se depose par
 *          l'action `note` (texte), que cet ecran enchaine quand l'action
 *          principale ne porte pas de champ de texte.
 *
 *   GET    /api/admin/agency/requests/{id}
 *          -> { demande: {...}, evenements: [ ... ] }
 *          N'est appele que si la liste ne porte pas deja l'historique.
 *
 * Chaque relecture se fait par `fetch` : la page ne se recharge jamais, l'agent
 * garde la demande qu'il traite sous les yeux.
 */

const URL_DEMANDES = "/api/admin/agency/requests";
/** Plafond du serveur : cent demandes par page, jamais plus. */
const TAILLE_PAGE = 100;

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

export type StatutDemande = CodeStatutDemande;

/** Une couleur ne porte jamais l'information seule : le mot la porte aussi. */
const CLASSE_STATUT: Record<string, string> = {
  nouvelle: "badge",
  en_cours: "badge",
  en_attente_client: "muted-badge",
  livree: "badge good",
  annulee: "muted-badge",
  refusee: "muted-badge",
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

/** Une prestation est payante des qu'un montant strictement positif existe. */
function estPayante(demande: Demande) {
  return (demande.quoted_price_cents ?? 0) > 0;
}

function echeanceDepassee(demande: Demande) {
  if (!demande.due_at) return false;
  const fin = Date.parse(demande.due_at);
  return Number.isFinite(fin) && fin < Date.now();
}

/**
 * Raison pour laquelle la livraison est refusee, ou `null` si elle est permise.
 *
 * C'est le meme test que `agency_demande_peut_etre_cloturee`. Le flag renvoye
 * par l'API prime : la base reste la source de verite. Le calcul local ne sert
 * qu'a expliquer, et a tenir l'ecran debout si le flag manque.
 */
function raisonBlocage(demande: Demande): string | null {
  if (estClose(demande.status)) return "Demande close.";
  if (demande.cloturable === true) return null;
  if (demande.cloturable === false) return "La base refuse cette clôture pour cette demande.";
  if (!estPayante(demande)) return null;
  if (!demande.paiement_renseigne) {
    return "Paiement non indiqué par l’API : la livraison reste bloquée tant que l’encaissement n’est pas confirmé.";
  }
  if (!demande.is_paid) {
    const echeance = demande.due_at
      ? echeanceDepassee(demande)
        ? ` Son échéance du ${jour(demande.due_at)} est dépassée.`
        : ` Son échéance est le ${jour(demande.due_at)}.`
      : " Aucun délai de paiement n’a été fixé.";
    return `Livraison bloquée : ${montant(demande.quoted_price_cents ?? 0, demande.currency)} non réglé.${echeance} Enregistrez l’encaissement avant de livrer.`;
  }
  return null;
}

function peutEtreLivree(demande: Demande) {
  return !estClose(demande.status) && raisonBlocage(demande) === null;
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
  constructor(readonly code: "route" | "session" | "forme" | "reseau" | "serveur", message: string) {
    super(message);
    this.name = "ErreurApi";
  }
}

function raisonDe(erreur: unknown) {
  if (erreur instanceof Error && erreur.message) return erreur.message;
  return "La demande n’a pas pu aboutir.";
}

/** Une reponse non-2xx, traduite en phrase que l'agent peut traiter. */
function erreurDeReponse(reponse: Response, corps: unknown) {
  if (reponse.status === 401) return new ErreurApi("session", "Session expirée. Reconnectez-vous, puis réessayez.");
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
  is_paid: boolean;
  /** L'API a-t-elle reellement renvoye l'etat de paiement ? */
  paiement_renseigne: boolean;
  paid_at: string | null;
  due_at: string | null;
  created_at: string;
  evenements: Evenement[] | null;
  /** Reponse de `agency_demande_peut_etre_cloturee`, telle qu'envoyee par l'API. */
  cloturable: boolean | null;
};

function centimes(valeur: unknown): number | null {
  if (valeur === null || valeur === undefined || valeur === "") return null;
  const nombre = typeof valeur === "number" ? valeur : Number(valeur);
  return Number.isFinite(nombre) ? Math.round(nombre) : null;
}

function texte(valeur: unknown, defaut: string) {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : defaut;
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
    is_paid: paye === true,
    paiement_renseigne: paye !== null,
    paid_at: texte(ligne.paid_at, "") || null,
    due_at: texte(ligne.due_at, "") || null,
    created_at: creee,
    evenements: lireEvenementsDe(ligne.evenements ?? ligne.events),
    cloturable:
      typeof ligne.peut_etre_cloturee === "boolean"
        ? ligne.peut_etre_cloturee
        : typeof ligne.cloturable === "boolean"
          ? ligne.cloturable
          : null,
  };
}

type Lecture = { demandes: Demande[]; total: number } | { erreur: ErreurApi };

/**
 * Distinguer panne et liste vide.
 *
 * Le tableau doit etre la, et chaque ligne exploitable. `{ disponible: false }`
 * comme une forme inattendue sont des pannes : la reponse ne dit pas qu'il
 * n'y a rien, elle ne dit rien du tout sur la file. Le total de pagination est
 * conserve en plus des lignes recues : il dit ce que la page ne montre pas.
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

  const pagination = enveloppe.pagination && typeof enveloppe.pagination === "object" ? (enveloppe.pagination as Record<string, unknown>) : null;
  const total = pagination && typeof pagination.total === "number" && pagination.total >= demandes.length ? pagination.total : demandes.length;
  return { demandes, total };
}

// ----------------------------------------------------------------------------
// Transitions, telles que `lib/agency-validation.ts` les definit
// ----------------------------------------------------------------------------

type Action = "chiffrer" | "accepter" | "mettre_en_cours" | "marquer_payee" | "livrer" | "annuler" | "refuser";

const LIBELLE_ACTION: Record<Action, string> = {
  chiffrer: "Chiffrer",
  accepter: "Devis accepté",
  mettre_en_cours: "Mettre en cours",
  marquer_payee: "Marquer payée",
  livrer: "Livrer",
  annuler: "Annuler",
  refuser: "Refuser",
};

/** Ce que l'agent va faire, ecrit avant qu'il ne le fasse. */
const EXPLICATION_ACTION: Record<Action, string> = {
  chiffrer: "Le montant saisi devient le devis de cette demande et remplace le précédent. La demande passe en attente de la réponse du client.",
  accepter: "Vous enregistrez que le client a accepté le devis. La demande passe en cours de traitement.",
  mettre_en_cours: "La demande passe en cours de traitement.",
  marquer_payee: "N’enregistrez un encaissement que lorsque l’argent est réellement entré. La livraison devient alors possible.",
  livrer: "La livraison clôt la demande : elle sort de la file de traitement et le client en voit la confirmation. La base la refuse si un montant reste non réglé.",
  annuler: "La demande est close sans avoir été réalisée. Le motif saisi est lu par le client dans son suivi.",
  refuser: "La demande est refusée. Le motif est obligatoire : c’est lui que le client lira s’il demande pourquoi.",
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

  if (cents === null) {
    return (
      <>
        <span className="muted-badge">Pas de devis</span>
        <small>
          Tant qu’aucun devis n’est émis, la demande est traitée comme gratuite et la
          livraison est autorisée sans encaissement.
        </small>
      </>
    );
  }

  if (cents === 0) {
    return (
      <>
        <span className="badge good">Inclus</span>
        <small>Aucun montant à encaisser sur cette demande.</small>
      </>
    );
  }

  return (
    <>
      <strong>{montant(cents, demande.currency)}</strong>
      {demande.is_paid ? (
        <span className="badge good">Payé</span>
      ) : demande.paiement_renseigne ? (
        <span className="badge danger">Non réglé</span>
      ) : (
        <span className="muted-badge">Paiement non indiqué</span>
      )}
      <small>
        {demande.is_paid
          ? `Encaissé le ${horodatage(demande.paid_at)}`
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
 * Confirmation d'une transition, avec la note qui part dans l'historique.
 *
 * Elle vit dans la demande concernee, pas dans une boite flottante : l'agent
 * voit encore le dossier pendant qu'il confirme, et la note s'ecrit juste
 * au-dessus du bouton qui l'enregistre.
 */
function BlocConfirmation({
  demande,
  action,
  saisie,
  onChange,
  onValider,
  onAnnuler,
}: {
  demande: Demande;
  action: Action;
  saisie: Confirmation;
  onChange: (patch: Partial<Omit<Confirmation, "demandeId" | "action">>) => void;
  onValider: () => void;
  onAnnuler: () => void;
}) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const note = saisie.note.trim();
  const motifTexte = NOTE_OBLIGATOIRE.has(action) ? "Motif du refus (obligatoire, lu par le client)" : "Note pour l’historique (facultative ou vide)";
  const sansMontant = saisie.montant.trim() === "" || Number(saisie.montant) === 0;
  const montantInvalide = action === "chiffrer" && !sansMontant && !(Number(saisie.montant) > 0);
  const echeanceAnterieure = action === "chiffrer" && saisie.echeance !== "" && saisie.echeance <= aujourdhui;
  const motifManquant = NOTE_OBLIGATOIRE.has(action) && note.length < 3;
  const noteTropCourte = note.length > 0 && note.length < 3;
  const noteTropLongue = note.length > 280;
  const bloque = motifManquant || noteTropCourte || noteTropLongue || montantInvalide || echeanceAnterieure;

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (!bloque) onValider();
      }}
    >
      <p className="muted">{EXPLICATION_ACTION[action]}</p>

      {action === "chiffrer" ? (
        <>
          <label htmlFor={`devis-${demande.id}`}>
            Montant du devis en {demande.currency} — vide ou 0 pour une prestation offerte
          </label>
          <input
            id={`devis-${demande.id}`}
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={saisie.montant}
            aria-describedby={`aide-devis-${demande.id}`}
            onChange={(event) => onChange({ montant: event.target.value })}
          />
          <label htmlFor={`echeance-${demande.id}`}>Échéance de paiement (vide pour ne pas la changer)</label>
          <input
            id={`echeance-${demande.id}`}
            type="date"
            min={aujourdhui}
            value={saisie.echeance}
            onChange={(event) => onChange({ echeance: event.target.value })}
          />
          <p className="muted" id={`aide-devis-${demande.id}`}>
            {sansMontant
              ? "Aucun montant : la demande sera livrable sans encaissement."
              : `Devis de ${montant(Math.round(Number(saisie.montant)) * 100, demande.currency)}. La livraison restera bloquée tant que l’encaissement n’est pas enregistré.`}
          </p>
          {montantInvalide ? <p className="notice warning">Saisissez un montant supérieur à zéro, ou videz le champ pour une prestation offerte.</p> : null}
          {echeanceAnterieure ? <p className="notice warning">L’échéance doit être postérieure à aujourd’hui.</p> : null}
        </>
      ) : null}

      <label htmlFor={`note-${demande.id}`}>{motifTexte}</label>
      <textarea
        id={`note-${demande.id}`}
        rows={2}
        maxLength={280}
        value={saisie.note}
        placeholder={NOTE_OBLIGATOIRE.has(action) ? "Ex. : prestation non disponible au Burkina Faso." : "Ex. : rendez-vous fixé pour jeudi."}
        aria-describedby={`note-aide-${demande.id}`}
        onChange={(event) => onChange({ note: event.target.value })}
      />
      <p className="muted" id={`note-aide-${demande.id}`}>
        {note.length > 0 && note.length < 3
          ? "Trois caractères minimum, ou videz le champ."
          : "Entre 3 et 280 caractères. Elle apparaît dans l’historique de la demande."}
      </p>

      <div className="tenant-row">
        <button type="submit" disabled={bloque}>
          Confirmer : {LIBELLE_ACTION[action].toLowerCase()}
        </button>
        <button className="text-button" type="button" onClick={onAnnuler}>
          Annuler
        </button>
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
          <button className="text-button" type="button" onClick={onReessayer}>
            Réessayer de lire l’historique
          </button>
        </div>
      </div>
    );
  }

  if (!evenements) return <p className="muted" role="status">Chargement de l’historique…</p>;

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

type Confirmation = { demandeId: string; action: Action; note: string; montant: string; echeance: string };
type Suivis = Record<string, "chargement" | "indisponible">;
type Motifs = Record<string, string>;
type File = { demandes: Demande[]; total: number };

export function AdminAgencyRequests() {
  // `null` signifie « on ne sait pas encore ». C'est tout le sujet : tant que la
  // valeur est `null`, l'ecran ne dit ni « rien a faire » ni « file vide ».
  const [file, setFile] = useState<File | null>(null);
  const [chargement, setChargement] = useState(true);
  const [panne, setPanne] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<"a_traiter" | "toutes">("a_traiter");
  const [enCours, setEnCours] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [suivis, setSuivis] = useState<Suivis>({});
  const [motifs, setMotifs] = useState<Motifs>({});
  // Historiques lus separement, gardes par identifiant de demande. Ils
  // survivent ainsi a une relecture de la liste, qui ne les porte pas toujours.
  const [historiques, setHistoriques] = useState<Record<string, Evenement[]>>({});
  const [ouverts, setOuverts] = useState<Record<string, boolean>>({});
  const [retour, setRetour] = useState<{ ok: boolean; texte: string } | null>(null);

  const charger = useCallback(async () => {
    setChargement(true);
    setPanne(null);
    try {
      const reponse = await fetch(`${URL_DEMANDES}?taille=${TAILLE_PAGE}`, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) throw erreurDeReponse(reponse, corps);
      const lecture = lireListe(corps);
      if ("erreur" in lecture) throw lecture.erreur;
      setFile({ demandes: lecture.demandes, total: lecture.total });
    } catch (erreur) {
      // La file retombe a `null` : conserver la derniere lecture sous le nez
      // laisserait croire que ces chiffres sont encore frais.
      setFile(null);
      setPanne(raisonDe(erreur));
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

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

  // Horloge figee au rendu : sans cela, l'anciennete changerait sous les yeux
  // de l'agent a chaque action.
  const maintenant = Date.now();

  const triees = useMemo(() => (file ? [...file.demandes].sort(comparerFile) : []), [file]);
  const aTraiter = useMemo(() => triees.filter((demande) => !estClose(demande.status)), [triees]);
  const visibles = filtre === "a_traiter" ? aTraiter : triees;
  const bloquees = useMemo(
    () => aTraiter.filter((demande) => estPayante(demande) && (!demande.is_paid || !demande.paiement_renseigne)),
    [aTraiter],
  );
  const jamaisVues = useMemo(() => aTraiter.filter((demande) => demande.status === "nouvelle"), [aTraiter]);
  // La page ne contient que `TAILLE_PAGE` demandes. Le total de pagination dit
  // ce qui manque : sans cet ecart affiche, l'agent prendrait la page pour la
  // file entiere.
  const tronquee = file ? Math.max(0, file.total - file.demandes.length) : 0;

  function ouvrirConfirmation(demande: Demande, action: Action) {
    setConfirmation({
      demandeId: demande.id,
      action,
      note: "",
      // Le devis existant est repris tel quel : corriger un montant ne doit pas
      // partir d'une case vide que l'agent ne voit plus.
      montant: demande.quoted_price_cents === null ? "" : String(demande.quoted_price_cents / 100),
      echeance: demande.due_at ? demande.due_at.slice(0, 10) : "",
    });
    setRetour(null);
  }

  /** Envoi d'une action, avec son message d'echec traduit. */
  async function envoyer(corps: Record<string, unknown>) {
    const reponse = await fetch(URL_DEMANDES, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    const resultat = await reponse.json().catch(() => null);
    if (!reponse.ok) throw erreurDeReponse(reponse, resultat);
  }

  async function appliquer(demande: Demande, action: Action, saisie: Confirmation) {
    setEnCours(demande.id);
    setRetour(null);

    const note = saisie.note.trim();
    const corps: Record<string, unknown> = { ids: [demande.id], action };
    if (action === "chiffrer") {
      // Le franc CFA n'a pas de sous-unite : le montant est arrondi au franc
      // avant d'etre converti en centimes, comme dans le reste du projet.
      const saisieMontant = Number(saisie.montant);
      corps.montant_cents = Number.isFinite(saisieMontant) && saisieMontant > 0 ? Math.round(saisieMontant) * 100 : 0;
      // Fin de journee UTC : une echeance choisie pour demain reste posterieure
      // a maintenant, ce que le serveur exige (`echeance` > Date.now()).
      if (saisie.echeance) corps.echeance = `${saisie.echeance}T23:59:59.000Z`;
    }
    if (action === "refuser") corps.motif = note;
    if (action === "annuler" && note) corps.motif = note;

    try {
      await envoyer(corps);
      setConfirmation(null);
      // Relecture sans rechargement de page : l'agent voit l'effet de son
      // action a la place ou elle vient d'etre faite.
      await charger();

      // Les actions chiffrer, accepter, mettre_en_cours, marquer_payee et
      // livrer ne portent pas de texte libre. La note de l'agent part donc en
      // evenement separe, pour ne jamais etre saisie puis jetee en silence.
      let noteEchouee = "";
      if (note && action !== "refuser" && action !== "annuler") {
        try {
          await envoyer({ ids: [demande.id], action: "note", texte: note });
          await charger();
        } catch (erreur) {
          noteEchouee = raisonDe(erreur);
        }
      }

      const suite = noteEchouee
        ? ` L’action est enregistrée, mais la note n’a pas pu être ajoutée : ${noteEchouee}`
        : "";
      setRetour({ ok: true, texte: `${LIBELLE_ACTION[action]} enregistré pour « ${demande.subject} ».${suite}` });

      // L'historique d'un dossier ouvert et lu a part est relu pour y voir
      // l'evenement qui vient d'etre ecrit.
      if (ouverts[demande.id] && demande.evenements === null) await lireSuivi(demande.id);
    } catch (erreur) {
      setConfirmation(null);
      setRetour({ ok: false, texte: `Échec — ${raisonDe(erreur)}` });
    } finally {
      setEnCours(null);
    }
  }

  function basculerSuivi(demande: Demande, ouvert: boolean) {
    setOuverts((current) => ({ ...current, [demande.id]: !ouvert }));
    if (ouvert || demande.evenements !== null || historiques[demande.id] || suivis[demande.id]) return;
    void lireSuivi(demande.id);
  }

  const enTraitement = enCours !== null;
  const afficheListe = panne === null && file !== null;

  return (
    <article className="panel pleine-largeur" id="file-demandes">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">FILE DE TRAITEMENT</p>
          <h2>Demandes de prestation</h2>
        </div>
        <button className="button-secondary" type="button" disabled={enTraitement} onClick={() => void charger()}>
          {chargement ? "Lecture en cours…" : "Actualiser"}
        </button>
      </div>

      {/* Retour d'action. Le role `status` l'annonce sans interrompre l'agent ;
          le conteneur reste monte meme vide, sinon le premier message ne serait
          pas annonce. */}
      <p
        role="status"
        aria-live="polite"
        className={retour ? (retour.ok ? "notice" : "notice warning") : undefined}
        style={retour ? undefined : { margin: 0 }}>
        {retour?.texte ?? ""}
      </p>

      {panne ? (
        <>
          <p className="notice warning" role="alert">
            Suivi indisponible : {panne} Tant que l’API ne répond pas, cette file est
            inconnue — ce qui n’est pas la même chose qu’une file vide. Ne promettez
            pas au client un suivi que cet écran ne montre pas.
          </p>
          <div className="actions">
            <button className="text-button" type="button" disabled={chargement} onClick={() => void charger()}>
              Réessayer
            </button>
          </div>
        </>
      ) : null}

      {!afficheListe && !panne ? <p className="muted" role="status">Chargement des demandes…</p> : null}

      {afficheListe ? (
        <>
          <div className="badges">
            <span className="badge">{aTraiter.length} à traiter</span>
            <span className="badge">{jamaisVues.length} nouvelle(s)</span>
            {bloquees.length ? <span className="badge danger">{bloquees.length} bloquée(s) par le paiement</span> : null}
            <span className="muted-badge">{file.total} au total</span>
          </div>

          <div className="tabs" role="group" aria-label="Filtrer la file des demandes">
            <button type="button" className={filtre === "a_traiter" ? "active" : ""} aria-pressed={filtre === "a_traiter"} onClick={() => setFiltre("a_traiter")}>
              À traiter ({aTraiter.length})
            </button>
            <button type="button" className={filtre === "toutes" ? "active" : ""} aria-pressed={filtre === "toutes"} onClick={() => setFiltre("toutes")}>
              Toutes ({triees.length})
            </button>
          </div>

          {tronquee ? (
            <p className="notice warning" role="alert">
              {file.total} demandes existent, mais la page n’en rapporte que {file.demandes.length}.
              Les {tronquee} plus anciennes ne sont pas listées ci-dessous, et le tri par
              urgence ne porte que sur les demandes reçues. Ce n’est pas une file vide :
              c’est une file partielle.
            </p>
          ) : null}

          <p className="muted">
            Ordre de la file : d’abord les impayées dont l’échéance est dépassée, puis les
            nouvelles, celles en cours, les impayées à encaisser, celles en attente du
            client, et enfin les demandes closes. Dans chaque lot, la plus ancienne passe
            devant.
          </p>

          {visibles.length === 0 ? (
            <p className="muted">
              {aTraiter.length === 0
                ? "Aucune demande en cours. C’est la réponse de l’API, pas un écran vide : tout ce que les clients ont envoyé est bien traité."
                : "Aucune demande ne correspond à ce filtre."}
            </p>
          ) : (
            visibles.map((demande) => {
              const motif = raisonBlocage(demande);
              const livrable = peutEtreLivree(demande);
              const close = estClose(demande.status);
              const ouverte = estOuverte(demande.status);
              const payante = estPayante(demande);
              const saisie = confirmation?.demandeId === demande.id ? confirmation : null;
              const ouvert = ouverts[demande.id] === true;
              const suivi = suivis[demande.id];
              const enAttente = enCours === demande.id;
              const indisponible = ouvert && demande.evenements === null && suivi === "indisponible";
              const identifiantMotif = `motif-blocage-${demande.id}`;
              const identifiantSuivi = `suivi-${demande.id}`;
              const autreActionEnCours = enTraitement && !enAttente;

              return (
                <div className="record" key={demande.id}>
                  <div className="record-title">
                    <strong>{demande.subject}</strong>
                    <span className="badges">
                      <span className={CLASSE_STATUT[demande.status] ?? "muted-badge"}>
                        {demande.statut_libelle ?? decrireStatutAgent(demande.status)}
                      </span>
                      <span className="muted-badge">{anciennete(demande.created_at, maintenant)}</span>
                    </span>
                  </div>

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

                  {demande.description ? <p>{demande.description}</p> : null}

                  <div className="badges">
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
                      {close ? <span className="muted">Demande close : plus aucune transition possible.</span> : null}
                      {demande.status === "nouvelle" || demande.status === "en_attente_client" ? (
                        <button className="text-button" type="button" disabled={autreActionEnCours} onClick={() => ouvrirConfirmation(demande, "chiffrer")}>
                          {demande.quoted_price_cents === null ? "Chiffrer" : "Modifier le devis"}
                        </button>
                      ) : null}
                      {demande.status === "en_attente_client" && demande.quoted_price_cents !== null ? (
                        <button className="text-button" type="button" disabled={autreActionEnCours} onClick={() => ouvrirConfirmation(demande, "accepter")}>
                          {LIBELLE_ACTION.accepter}
                        </button>
                      ) : null}
                      {demande.status === "nouvelle" ? (
                        <button className="text-button" type="button" disabled={autreActionEnCours} onClick={() => ouvrirConfirmation(demande, "mettre_en_cours")}>
                          {LIBELLE_ACTION.mettre_en_cours}
                        </button>
                      ) : null}
                      {payante && !demande.is_paid && (ouverte || demande.status === "livree") ? (
                        <button className="text-button" type="button" disabled={autreActionEnCours} onClick={() => ouvrirConfirmation(demande, "marquer_payee")}>
                          {LIBELLE_ACTION.marquer_payee}
                        </button>
                      ) : null}
                      {ouverte ? (
                        <>
                          <button
                            className="text-button"
                            type="button"
                            // Le blocage est annonce avant le clic, pas apres : un
                            // agent qui ne comprend pas la regle la contourne.
                            disabled={autreActionEnCours || !livrable}
                            title={livrable ? undefined : motif ?? undefined}
                            aria-describedby={livrable ? undefined : identifiantMotif}
                            onClick={() => ouvrirConfirmation(demande, "livrer")}>
                            {LIBELLE_ACTION.livrer}
                          </button>
                          <button className="text-button danger" type="button" disabled={autreActionEnCours} onClick={() => ouvrirConfirmation(demande, "refuser")}>
                            {LIBELLE_ACTION.refuser}
                          </button>
                          <button className="text-button danger" type="button" disabled={autreActionEnCours} onClick={() => ouvrirConfirmation(demande, "annuler")}>
                            {LIBELLE_ACTION.annuler}
                          </button>
                        </>
                      ) : null}
                      <button
                        className="text-button"
                        type="button"
                        aria-expanded={ouvert}
                        aria-controls={identifiantSuivi}
                        onClick={() => basculerSuivi(demande, ouvert)}>
                        {ouvert ? "Masquer l’historique" : "Voir l’historique"}
                      </button>
                    </div>
                  )}

                  {saisie ? (
                    <BlocConfirmation
                      demande={demande}
                      action={saisie.action}
                      saisie={saisie}
                      onChange={(patch) => setConfirmation((current) => (current ? { ...current, ...patch } : current))}
                      onValider={() => void appliquer(demande, saisie.action, saisie)}
                      onAnnuler={() => setConfirmation(null)}
                    />
                  ) : null}

                  {ouvert ? (
                    <div id={identifiantSuivi}>
                      <Historique
                        evenements={demande.evenements ?? historiques[demande.id] ?? null}
                        indisponible={indisponible ? motifs[demande.id] ?? "Réponse illisible." : null}
                        onReessayer={() => void lireSuivi(demande.id)}
                      />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </>
      ) : null}
    </article>
  );
}
