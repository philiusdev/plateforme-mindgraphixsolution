"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Les donnees et l'etat de chargement
   proviennent de la requete reseau declenchee par la relecture, pas d'un calcul d'etat. */

/**
 * Sessions actives de la console, dans l'onglet securite.
 *
 * La liste vient de `GET /api/admin/securite/sessions` (relais de
 * `/v1/admin/securite/sessions`, permission `security.view`). La revocation
 * passe par la confirmation destructive partagee de la console, puis par le
 * `DELETE` du relais : la session actuelle est protegee ici (bouton desactive
 * avec sa raison) et le serveur la refuse aussi (409). Les erreurs du serveur
 * s'affichent telles quelles, sans reformulation.
 */

import { useCallback, useEffect, useState } from "react";

import { Badge, Bouton, ChargementConsole, EtatVide } from "@/components/ui";

import { Horodatage } from "./affichage";
import {
  tronquerTexte,
  valeurTexte,
  type SessionConsole,
} from "./console-pro";
import { PanneauConsole } from "./console-ui";
import type { DemandeConfirmation } from "./etats";
import styles from "./vue-sessions.module.css";

function messageErreurServeur(corps: unknown, repli: string): string {
  if (corps && typeof corps === "object" && "error" in corps) {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
  }
  return repli;
}

function sessionsValides(corps: unknown): SessionConsole[] | null {
  if (!corps || typeof corps !== "object" || !("sessions" in corps)) return null;
  const sessions = (corps as { sessions?: unknown }).sessions;
  if (!Array.isArray(sessions)) return null;
  return sessions.filter(
    (session): session is SessionConsole =>
      Boolean(session) &&
      typeof session === "object" &&
      typeof (session as SessionConsole).id === "string",
  ) as SessionConsole[];
}

export function VueSessions({
  confirmer,
  relecture = 0,
}: {
  confirmer?: (demande: DemandeConfirmation) => void;
  relecture?: number;
}) {
  const [sessions, setSessions] = useState<SessionConsole[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [tentative, setTentative] = useState(0);
  const [revocationId, setRevocationId] = useState<string | null>(null);

  const charger = useCallback(async (signal: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/securite/sessions", {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(
          messageErreurServeur(corps, "La liste des sessions est momentanément indisponible."),
        );
        return;
      }
      const lues = sessionsValides(corps);
      if (!lues) {
        setErreur("La réponse des sessions est invalide.");
        return;
      }
      setSessions(lues);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur("La liste des sessions est momentanément indisponible.");
    } finally {
      if (!signal.aborted) setChargement(false);
    }
  }, []);

  useEffect(() => {
    const controleur = new AbortController();
    void charger(controleur.signal);
    return () => controleur.abort();
  }, [charger, relecture, tentative]);

  const revoquer = useCallback(
    (session: SessionConsole) => {
      if (!confirmer || session.actuelle) return;
      const qui = valeurTexte(session.email);
      confirmer({
        titre: `Révoquer la session de ${qui} ?`,
        description:
          "Cet appareil sera déconnecté immédiatement et devra se reconnecter. Cette action est irréversible.",
        libelleConfirmer: "Révoquer la session",
        ton: "rouge",
        action: async () => {
          setRevocationId(session.id);
          setErreur(null);
          try {
            const reponse = await fetch(
              `/api/admin/securite/sessions/${encodeURIComponent(session.id)}`,
              { method: "DELETE", credentials: "same-origin", cache: "no-store" },
            );
            const corps: unknown = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              setErreur(
                messageErreurServeur(corps, "La révocation de la session a échoué."),
              );
              return;
            }
            setTentative((valeur) => valeur + 1);
          } catch {
            setErreur("La révocation de la session a échoué.");
          } finally {
            setRevocationId(null);
          }
        },
      });
    },
    [confirmer],
  );

  return (
    <PanneauConsole
      id="vue-sessions"
      className={styles.carteSessions}
      titre="Sessions actives"
      description="Les connexions ouvertes à la console. Révoquer une session déconnecte immédiatement cet appareil ; votre session actuelle ne peut pas être révoquée depuis cette vue."
      actions={
        <Bouton
          type="button"
          variante="secondary"
          onClick={() => setTentative((valeur) => valeur + 1)}
          desactive={chargement}>
          Actualiser
        </Bouton>
      }>
      {erreur ? (
        <div className="notice warning" role="alert">
          <p>{erreur}</p>
          <Bouton
            type="button"
            variante="secondary"
            onClick={() => setTentative((valeur) => valeur + 1)}>
            Réessayer
          </Bouton>
        </div>
      ) : null}

      {chargement && !sessions ? (
        <ChargementConsole
          variante="ligne"
          titre="Lecture des sessions"
          description="Ouverture des connexions actives de la console…"
        />
      ) : null}

      {sessions && sessions.length === 0 && !chargement ? (
        <EtatVide titre="Aucune session active." />
      ) : null}

      {sessions && sessions.length > 0 ? (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Sessions actives de la console</caption>
            <thead>
              <tr>
                <th scope="col">Utilisateur</th>
                <th scope="col">Appareil</th>
                <th scope="col">Adresse IP</th>
                <th scope="col">Connectée le</th>
                <th scope="col">Expire le</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => {
                const appareil = tronquerTexte(session.user_agent, 48);
                return (
                  <tr key={session.id}>
                    <td data-label="Utilisateur">
                      <strong>{valeurTexte(session.email)}</strong>
                      {session.actuelle ? (
                        <span className={styles.badgeSession}>
                          <Badge ton="vert">Cette session</Badge>
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Appareil">
                      <span
                        className={styles.appareil}
                        title={valeurTexte(session.user_agent)}>
                        {appareil}
                      </span>
                    </td>
                    <td data-label="Adresse IP" className={styles.ip}>{valeurTexte(session.ip_address)}</td>
                    <td data-label="Connectée le">
                      {session.cree_le ? (
                        <Horodatage valeur={session.cree_le} />
                      ) : (
                        "Non renseigné"
                      )}
                    </td>
                    <td data-label="Expire le">
                      {session.expire_le ? (
                        <Horodatage valeur={session.expire_le} />
                      ) : (
                        "Non renseigné"
                      )}
                    </td>
                    <td data-label="Action">
                      <div className={styles.action}>
                        <Bouton
                          type="button"
                          variante="secondary"
                          desactive={
                            session.actuelle || !confirmer || revocationId === session.id
                          }
                          title={
                            session.actuelle
                              ? "Votre session actuelle ne peut pas être révoquée depuis cette vue"
                              : !confirmer
                                ? "La confirmation est indisponible dans cet écran"
                                : undefined
                          }
                          aria-label={
                            session.actuelle
                              ? `Révoquer la session de ${valeurTexte(session.email)} : impossible, il s'agit de votre session actuelle`
                              : `Révoquer la session de ${valeurTexte(session.email)}`
                          }
                          onClick={() => revoquer(session)}>
                          {revocationId === session.id ? "Révocation…" : "Révoquer"}
                        </Bouton>
                        {session.actuelle ? (
                          <span className={styles.raison}>
                            Impossible sur votre session actuelle.
                          </span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </PanneauConsole>
  );
}
