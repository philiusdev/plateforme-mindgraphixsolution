"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import { Bouton, EtatVide, Squelette } from "@/components/ui";

import styles from "./panneau-assistant-proprietaire.module.css";
import {
  classesConsole,
  GrilleKpi,
  KpiConsole,
  type NomIcone,
} from "./console-ui";
import { compter, Horodatage, nombre } from "./affichage";
import { libelleAction } from "../admin-journal";

/**
 * Assistant personnel du compte propriétaire.
 *
 * Ce panneau n'existe que pour le seul compte dont `admin_compte_proprietaire`
 * est vrai, et que le serveur renvoie la réponse attendue : un 404 signifie
 * « tu n'es pas le propriétaire », et la vue se retire alors complètement —
 * aucun titre, aucune carte, aucun indice de ce qui vit ici. Pour tous les
 * autres administrateurs, l'onglet Synthèse est exactement ce qu'il était.
 *
 * Les valeurs affichées proviennent exclusivement de
 * `/api/admin/assistant-personnel` : une métrique absente (`null`) se lit
 * « — », jamais un zéro de remplacement.
 */

const CLE_NOTES = "mgs.assistant.notes";
const NOTE_MAX = 500;
const NOTES_MAX = 50;
const ACTIONS_MAX = 8;
const ACTION_MAX = 120;

type Presence = {
  actifs_5min: number | null;
  actifs_60min: number | null;
  uniques_30j: number | null;
};

type Support = {
  ouverts: number | null;
  critiques: number | null;
};

type CompteEnEchec = {
  email_masque: string;
  essais: number;
  verrouille_jusqu_a: string | null;
};

type ActionRecente = {
  quand: string;
  action: string;
};

type ReponseAssistant = {
  date: string | null;
  presence: Presence;
  support: Support;
  leads_ouverts: number | null;
  comptes_en_echec: CompteEnEchec[];
  dernieres_actions: ActionRecente[];
};

function nombreOuNull(valeur: unknown): number | null {
  return typeof valeur === "number" && Number.isFinite(valeur) ? valeur : null;
}

function chaineOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() ? valeur : null;
}

/**
 * Ramène la charge utile du serveur à la forme que l'écran connaît.
 *
 * Le serveur est la seule source ; un champ absent est traité comme `null`
 * (l'écran affiche « — ») plutôt que comme zéro, et un objet illisible invalide
 * toute la réponse — mieux vaut une erreur explicite qu'un tableau composé.
 */
function normaliserReponse(corps: unknown): ReponseAssistant | null {
  if (!corps || typeof corps !== "object") return null;
  const brut = corps as Record<string, unknown>;

  const presenceBrut = (brut.presence && typeof brut.presence === "object" ? brut.presence : {}) as Record<string, unknown>;
  const supportBrut = (brut.support && typeof brut.support === "object" ? brut.support : {}) as Record<string, unknown>;

  const comptesBruts = Array.isArray(brut.comptes_en_echec) ? brut.comptes_en_echec : [];
  const comptes: CompteEnEchec[] = comptesBruts.flatMap((ligne): CompteEnEchec[] => {
    if (!ligne || typeof ligne !== "object") return [];
    const l = ligne as Record<string, unknown>;
    const email = chaineOuNull(l.email_masque);
    if (!email) return [];
    return [{
      email_masque: email,
      essais: nombreOuNull(l.essais) ?? 0,
      verrouille_jusqu_a: chaineOuNull(l.verrouille_jusqu_a),
    }];
  });

  const actionsBrutes = Array.isArray(brut.dernieres_actions) ? brut.dernieres_actions : [];
  const actions: ActionRecente[] = actionsBrutes.flatMap((ligne): ActionRecente[] => {
    if (!ligne || typeof ligne !== "object") return [];
    const l = ligne as Record<string, unknown>;
    const quand = chaineOuNull(l.quand);
    const action = chaineOuNull(l.action);
    if (!quand || !action) return [];
    return [{ quand, action: action.slice(0, ACTION_MAX) }];
  }).slice(0, ACTIONS_MAX);

  return {
    date: chaineOuNull(brut.date),
    presence: {
      actifs_5min: nombreOuNull(presenceBrut.actifs_5min),
      actifs_60min: nombreOuNull(presenceBrut.actifs_60min),
      uniques_30j: nombreOuNull(presenceBrut.uniques_30j),
    },
    support: {
      ouverts: nombreOuNull(supportBrut.ouverts),
      critiques: nombreOuNull(supportBrut.critiques),
    },
    leads_ouverts: nombreOuNull(brut.leads_ouverts),
    comptes_en_echec: comptes,
    dernieres_actions: actions,
  };
}

function messageErreur(corps: unknown, defaut: string): string {
  if (corps && typeof corps === "object" && "error" in corps) {
    const valeur = (corps as { error?: unknown }).error;
    if (typeof valeur === "string" && valeur.trim()) return valeur;
  }
  return defaut;
}

function lireNotes(): string[] {
  try {
    const brut = window.localStorage.getItem(CLE_NOTES);
    if (!brut) return [];
    const parse: unknown = JSON.parse(brut);
    if (!Array.isArray(parse)) return [];
    return parse
      .filter((note): note is string => typeof note === "string" && note.trim().length > 0)
      .map((note) => note.slice(0, NOTE_MAX))
      .slice(0, NOTES_MAX);
  } catch {
    // Une valeur corrompue repart d'une liste vide, jamais d'un écran cassé.
    return [];
  }
}

function heureVerrouillage(valeur: string | null): string | null {
  if (!valeur) return null;
  const instant = new Date(valeur).getTime();
  if (!Number.isFinite(instant)) return null;
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(new Date(instant));
}

function formaterDateAdminSure(valeur: string | null): string | null {
  if (!valeur) return null;
  const instant = new Date(valeur).getTime();
  if (!Number.isFinite(instant)) return null;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(instant));
}

type ResultatChargement =
  | { type: "ok"; donnees: ReponseAssistant }
  | { type: "absent" }
  | { type: "erreur"; message: string };

/**
 * Lit le serveur, sans toucher à l'état du composant : l'appelant décide
 * quoi en faire (et ignore la réponse si une lecture plus récente a démarré).
 */
async function chargerAssistant(): Promise<ResultatChargement> {
  try {
    const reponse = await fetch("/api/admin/assistant-personnel", { cache: "no-store" });
    if (reponse.status === 404) return { type: "absent" };
    const corps: unknown = await reponse.json().catch(() => null);
    if (!reponse.ok) {
      return { type: "erreur", message: messageErreur(corps, "L’assistant personnel est indisponible.") };
    }
    const parsed = normaliserReponse(corps);
    if (!parsed) {
      return { type: "erreur", message: "La réponse de l’assistant personnel est illisible." };
    }
    return { type: "ok", donnees: parsed };
  } catch (cause) {
    return {
      type: "erreur",
      message: cause instanceof Error ? cause.message : "L’assistant personnel est indisponible.",
    };
  }
}

function dateDuJour(): string {
  const brut = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());
  return brut.charAt(0).toUpperCase() + brut.slice(1);
}

export function PanneauAssistantProprietaire() {
  const [donnees, setDonnees] = useState<ReponseAssistant | null>(null);
  const [chargement, setChargement] = useState(true);
  // Une lecture demarre au montage : le bouton reste desarme tant qu'elle court.
  const [rafraichit, setRafraichit] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  /** 404 : le compte n'est pas le propriétaire — la vue entière se retire, sans laisser de trace. */
  const [masque, setMasque] = useState(false);
  const requeteRef = useRef(0);

  const [notes, setNotes] = useState<string[]>(() => (typeof window === "undefined" ? [] : lireNotes()));
  const [brouillon, setBrouillon] = useState("");

  const persisterNotes = useCallback((suivantes: string[]) => {
    setNotes(suivantes);
    try {
      window.localStorage.setItem(CLE_NOTES, JSON.stringify(suivantes));
    } catch {
      // Stockage plein ou indisponible (navigation privée) : la liste reste à l'écran, elle ne survit pas au rechargement.
    }
  }, []);

  function ajouterNote(evenement?: FormEvent) {
    evenement?.preventDefault();
    const texte = brouillon.trim();
    if (!texte) return;
    persisterNotes([...notes, texte.slice(0, NOTE_MAX)].slice(-NOTES_MAX));
    setBrouillon("");
  }

  function retirerNote(index: number) {
    persisterNotes(notes.filter((_, position) => position !== index));
  }

  // Un entier incrémenté par les boutons « Rafraîchir » / « Réessayer » :
  // l'effet relance alors la lecture. L'état local de la vue ne dépend pas
  // d'un setState posé depuis un gestionnaire d'événement.
  const [signalRafraichissement, setSignalRafraichissement] = useState(0);

  const appliquer = useCallback((resultat: ResultatChargement, id: number) => {
    if (id !== requeteRef.current) return;
    if (resultat.type === "absent") {
      // Le serveur dit « pas le propriétaire » : la vue se retire sans laisser de trace.
      setMasque(true);
    } else if (resultat.type === "erreur") {
      setErreur(resultat.message);
    } else {
      setDonnees(resultat.donnees);
      setErreur(null);
    }
    setChargement(false);
    setRafraichit(false);
  }, []);

  useEffect(() => {
    async function lecture() {
      const id = ++requeteRef.current;
      appliquer(await chargerAssistant(), id);
    }
    void lecture();
    // Au démontage, les lectures en vol deviennent sans objet : leur réponse est ignorée.
    return () => {
      requeteRef.current += 1;
    };
  }, [appliquer, signalRafraichissement]);

  if (masque) {
    // Le compte n'est pas le propriétaire : rien n'est rendu, aucun indice n'est laissé.
    return null;
  }

  if (chargement && !donnees) {
    return (
      <div className={styles.zone} aria-busy="true">
        <p className="muted">Chargement de l’assistant personnel…</p>
        <Squelette lignes={4} colonnes={4} />
      </div>
    );
  }

  if (erreur && !donnees) {
    return (
      <EtatVide
        titre="L’assistant personnel est indisponible."
        description={erreur}>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setChargement(true);
            setErreur(null);
            setRafraichit(true);
            setSignalRafraichissement((n) => n + 1);
          }}>
          Réessayer
        </button>
      </EtatVide>
    );
  }

  const presence = donnees?.presence ?? null;
  const support = donnees?.support ?? null;
  const comptes = donnees?.comptes_en_echec ?? [];
  const actions = donnees?.dernieres_actions ?? [];
  const releve = formaterDateAdminSure(donnees?.date ?? null);

  return (
    <div className={styles.zone}>
      <header className={classesConsole.enteteSection}>
        <div className={classesConsole.titreLigne}>
          <div className={classesConsole.titreBloc}>
            <span className={classesConsole.surtitre}>Assistant personnel · Philippe</span>
            <h2 className={styles.titreTete}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
                <path d="M12 3l1.9 5.7 5.7 1.9-5.7 1.9L12 18.2l-1.9-5.7-5.7-1.9 5.7-1.9L12 3z" />
              </svg>
              La plateforme en bref
            </h2>
            <p className="muted">{dateDuJour()}</p>
          </div>
          <div className={classesConsole.actionsEntete}>
            <Bouton
              variante="secondary"
              taille="small"
              onClick={() => {
                setRafraichit(true);
                setSignalRafraichissement((n) => n + 1);
              }}
              desactive={rafraichit}
              chargement={rafraichit}>
              Rafraîchir
            </Bouton>
          </div>
        </div>
      </header>

      {erreur ? (
        <p className="muted" role="status">La dernière lecture a échoué ({erreur}). Les valeurs affichées datent de la lecture précédente.</p>
      ) : null}

      <GrilleKpi auto>
        <KpiConsole
          icone={"activite" as NomIcone}
          ton="vert"
          libelle="Clients connectés (5 dernières min)"
          valeur={nombre(presence?.actifs_5min)}
          note="distincts, 5 dernières minutes"
        />
        <KpiConsole
          icone={"users" as NomIcone}
          ton="orange"
          libelle="Clients connectés (60 dernières min)"
          valeur={nombre(presence?.actifs_60min)}
          note="distincts, dernière heure"
        />
        <KpiConsole
          icone={"users" as NomIcone}
          ton="bleu"
          libelle="Visiteurs 30 j"
          valeur={nombre(presence?.uniques_30j)}
          note="visiteurs uniques, 30 derniers jours"
        />
        <KpiConsole
          icone={"ticket" as NomIcone}
          ton="neutre"
          libelle="Tickets ouverts"
          valeur={nombre(support?.ouverts)}
          note="tous niveaux confondus"
        />
        <KpiConsole
          icone={"alerte" as NomIcone}
          ton="rouge"
          libelle="Tickets critiques"
          valeur={nombre(support?.critiques)}
          note="ouverts, priorité critique"
        />
        <KpiConsole
          icone={"eclair" as NomIcone}
          ton="bleu"
          libelle="Leads ouverts"
          valeur={nombre(donnees?.leads_ouverts ?? null)}
          note="en attente de traitement"
        />
      </GrilleKpi>

      <div className={styles.deuxColonnes}>
        {comptes.length > 0 ? (
          <section className={styles.panneau} aria-labelledby="assistant-comptes-titre">
            <h4 id="assistant-comptes-titre">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
                <path d="M12 9v4M12 17h.01" />
                <path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
              </svg>
              Comptes en échec
            </h4>
            <ul className={styles.listeComptes}>
              {comptes.map((compte, index) => {
                const verrouillage = heureVerrouillage(compte.verrouille_jusqu_a);
                return (
                  <li key={`${compte.email_masque}-${index}`} className={styles.compte}>
                    <span className={styles.compteEmail}>{compte.email_masque}</span>
                    <span className={styles.compteDetail}>
                      {compter(compte.essais, "essai", "essais")}
                      {verrouillage ? <> — verrouillé jusqu’à {verrouillage}</> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className={styles.noteDiscrete}>
              Ces comptes sont verrouillés par les essais répétés. Leur code ne peut être remplacé que pour eux, depuis le registre.
            </p>
          </section>
        ) : null}

        <section className={`${styles.panneau}${comptes.length > 0 ? "" : ` ${styles.spanTout}`}`} aria-labelledby="assistant-actions-titre">
          <h4 id="assistant-actions-titre">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h10" />
            </svg>
            Dernières actions
          </h4>
          {actions.length > 0 ? (
            <ul className={styles.listeActions}>
              {actions.map((entree, index) => (
                <li key={`${entree.quand}-${index}`} className={styles.action}>
                  <Horodatage valeur={entree.quand} />
                  <span className={styles.actionTexte}>{libelleAction(entree.action)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Aucune action enregistrée.</p>
          )}
        </section>
      </div>

      <section className={styles.panneau} aria-labelledby="assistant-notes-titre">
        <h4 id="assistant-notes-titre">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
            <path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          Mémo privé
        </h4>
        <form className={styles.formulaireNote} onSubmit={ajouterNote}>
          <label className="visually-hidden" htmlFor="assistant-note-saisie">Nouvelle note</label>
          <input
            id="assistant-note-saisie"
            type="text"
            className={styles.champNote}
            value={brouillon}
            maxLength={NOTE_MAX}
            placeholder="Une note pour plus tard…"
            autoComplete="off"
            onChange={(evenement) => setBrouillon(evenement.target.value)}
          />
          <Bouton type="submit" variante="secondary" taille="small" desactive={!brouillon.trim()}>
            Ajouter
          </Bouton>
        </form>
        {notes.length > 0 ? (
          <ul className={styles.listeNotes}>
            {notes.map((note, index) => (
              <li key={`${index}-${note.slice(0, 24)}`} className={styles.note}>
                <span className={styles.noteTexte}>{note}</span>
                <button
                  type="button"
                  className={styles.retirerNote}
                  aria-label="Retirer la note"
                  onClick={() => retirerNote(index)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" focusable="false" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Aucune note pour l’instant.</p>
        )}
        <p className={styles.noteDiscrete}>Stocké uniquement sur ce navigateur.</p>
      </section>

      {releve ? <p className={styles.releve}>Données relevées le {releve}.</p> : null}
    </div>
  );
}
