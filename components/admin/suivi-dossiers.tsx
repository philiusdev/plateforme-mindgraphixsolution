"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import {
  LIBELLE_SUIVI_INTERNE_DOSSIER,
  TITRE_SUIVI_INTERNE_DOSSIER,
} from "@/lib/espaces-libelles";

import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import styles from "./suivi-dossiers.module.css";

export type TypeDossierSuivi =
  | "lead" | "ticket" | "site" | "tenant" | "member" | "announcement"
  | "agency_request" | "quote" | "contract" | "agency_invoice"
  | "billing_invoice" | "subscription" | "offer";
export type StatutSuivi = "a_faire" | "en_cours" | "termine";

const OPTIONS: { valeur: StatutSuivi; libelle: string }[] = [
  { valeur: "a_faire", libelle: "À faire" },
  { valeur: "en_cours", libelle: "En cours" },
  { valeur: "termine", libelle: "Terminé" },
];

type ContexteSuivi = {
  etats: Record<string, StatutSuivi>;
  erreur: string | null;
  occupes: Set<string>;
  changer: (id: string, statut: StatutSuivi) => Promise<void>;
};

const Contexte = createContext<ContexteSuivi | null>(null);

export function SuiviDossiers({
  type,
  ids,
  children,
}: {
  type: TypeDossierSuivi;
  ids: string[];
  children: ReactNode;
}) {
  const cleIds = [...new Set(ids)].sort().join("|");
  const [reponse, setReponse] = useState<{ cle: string; etats: Record<string, StatutSuivi> } | null>(null);
  const [erreurLue, setErreurLue] = useState<{ cle: string; message: string } | null>(null);
  const erreur = erreurLue?.cle === cleIds ? erreurLue.message : null;
  const [occupes, setOccupes] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!cleIds) return;
    const listeIds = cleIds.split("|");
    const controller = new AbortController();
    const query = new URLSearchParams({ type });
    listeIds.forEach((id) => query.append("id", id));
    void fetch(`/api/admin/suivi?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
            ? body.error
            : "Les états de suivi n’ont pas pu être chargés.";
          throw new Error(message);
        }
        if (!body || typeof body !== "object" || !("etats" in body) || !Array.isArray(body.etats)) {
          throw new Error("La réponse des états de suivi est illisible.");
        }
        const prochains: Record<string, StatutSuivi> = {};
        for (const ligne of body.etats) {
          if (!ligne || typeof ligne !== "object" || !("cle_dossier" in ligne) || !("statut" in ligne)
            || typeof ligne.cle_dossier !== "string"
            || (ligne.statut !== "a_faire" && ligne.statut !== "en_cours" && ligne.statut !== "termine")) {
            throw new Error("Un état de suivi reçu est invalide.");
          }
          prochains[ligne.cle_dossier] = ligne.statut;
        }
        if (!controller.signal.aborted) {
          setReponse({ cle: cleIds, etats: prochains });
          setErreurLue(null);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setErreurLue({
            cle: cleIds,
            message: cause instanceof Error ? cause.message : "Les états de suivi n’ont pas pu être chargés.",
          });
        }
      });
    return () => controller.abort();
  }, [type, cleIds]);

  const changer = useCallback(async (id: string, statut: StatutSuivi) => {
    setOccupes((courants) => new Set(courants).add(id));
    setErreurLue(null);
    const libereOccupation = (courants: Set<string>) => {
      const prochains = new Set(courants);
      prochains.delete(id);
      return prochains;
    };
    try {
      const response = await fetchAvecReauthentification("/api/admin/suivi", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, id, statut }),
      });
      // Échap : aucun code saisi, l'état n'est pas enregistré.
      if (estAnnulationStepUp(response)) return;
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : "L’état de suivi n’a pas été enregistré.";
        throw new Error(message);
      }
      setReponse((courante) => ({
        cle: cleIds,
        etats: { ...(courante?.cle === cleIds ? courante.etats : {}), [id]: statut },
      }));
    } catch (cause) {
      setErreurLue({
        cle: cleIds,
        message: cause instanceof Error ? cause.message : "L’état de suivi n’a pas été enregistré.",
      });
    } finally {
      setOccupes(libereOccupation);
    }
  }, [cleIds, type]);

  const valeur = useMemo(() => ({
    etats: reponse?.cle === cleIds ? reponse.etats : {},
    erreur,
    occupes,
    changer,
  }), [reponse, cleIds, erreur, occupes, changer]);
  return (
    <Contexte.Provider value={valeur}>
      {erreur ? <p className={`notice error ${styles.erreur}`} role="alert">{erreur}</p> : null}
      {children}
    </Contexte.Provider>
  );
}

export function SelecteurSuivi({
  id,
  libelle,
  lectureSeule = false,
  aide,
}: {
  id: string;
  libelle: string;
  lectureSeule?: boolean;
  /** Aide discrete affichee sous le selecteur, quand l'ecran veut l'expliciter. */
  aide?: string;
}) {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("SelecteurSuivi doit être rendu dans SuiviDossiers.");
  const statut = contexte.etats[id] ?? "a_faire";
  return (
    <label className={styles.selecteur} title={TITRE_SUIVI_INTERNE_DOSSIER}>
      <span>{LIBELLE_SUIVI_INTERNE_DOSSIER}</span>
      <select
        aria-label={`État de suivi de ${libelle}`}
        value={statut}
        disabled={lectureSeule || contexte.occupes.has(id)}
        onChange={(event) => void contexte.changer(id, event.target.value as StatutSuivi)}>
        {OPTIONS.map((option) => (
          <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
        ))}
      </select>
      {aide ? <span className={styles.aide}>{aide}</span> : null}
    </label>
  );
}
