"use client";

import { useEffect, useState } from "react";

import { Drawer, EtatVide } from "@/components/ui";

import { displayDate } from "./affichage";
import type { Tab } from "./contrat";
import styles from "./centre-notifications.module.css";

type Notification = {
  key: string;
  category: "support" | "billing" | "development";
  title: string;
  detail: string;
  occurred_at: string;
  tab: "support" | "billing" | "sites";
  read_at: string | null;
};

type Reponse = {
  notifications: Notification[];
  unread_count: number;
  preferences: {
    support: boolean;
    billing: boolean;
    development: boolean;
  };
};

export function CentreNotifications({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const [reponse, setReponse] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nonConfigure, setNonConfigure] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [ouvert, setOuvert] = useState(false);
  const [operation, setOperation] = useState(false);
  const [tentative, setTentative] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function charger() {
      setChargement(true);
      setErreur(null);
      setNonConfigure(false);
      try {
        const response = await fetch("/api/admin/notifications", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null) as
          | (Reponse & { code?: string; error?: string })
          | null;
        if (!response.ok) {
          if (payload?.code === "NOTIFICATIONS_NON_CONFIGUREES") {
            setNonConfigure(true);
            return;
          }
          throw new Error(payload?.error ?? "Les notifications sont indisponibles.");
        }
        if (!payload || !Array.isArray(payload.notifications)) {
          throw new Error("La réponse du centre de notifications est invalide.");
        }
        setReponse(payload);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "Les notifications sont indisponibles.");
      } finally {
        if (!controller.signal.aborted) setChargement(false);
      }
    }
    void charger();
    return () => controller.abort();
  }, [tentative]);

  async function marquerLu(keys: string[]) {
    if (!keys.length || operation) return;
    setOperation(true);
    setErreur(null);
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ keys }),
      });
      const payload = await response.json().catch(() => null) as { error?: string; read_at?: string | null } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Les notifications n’ont pas pu être mises à jour.");
      const readAt = payload?.read_at ?? new Date().toISOString();
      setReponse((current) => current ? {
        ...current,
        notifications: current.notifications.map((item) =>
          keys.includes(item.key) ? { ...item, read_at: readAt } : item,
        ),
        unread_count: current.notifications.filter((item) => !item.read_at && !keys.includes(item.key)).length,
      } : current);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les notifications n’ont pas pu être mises à jour.");
    } finally {
      setOperation(false);
    }
  }

  async function enregistrerPreferences(preferences: Reponse["preferences"]) {
    if (operation) return;
    setOperation(true);
    setErreur(null);
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ preferences }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Les préférences n’ont pas pu être enregistrées.");
      setTentative((value) => value + 1);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les préférences n’ont pas pu être enregistrées.");
    } finally {
      setOperation(false);
    }
  }

  const unreadCount = reponse?.unread_count ?? 0;

  return (
    <>
      <button
        className={styles.bouton}
        type="button"
        aria-label={unreadCount ? `Notifications, ${unreadCount} non lue${unreadCount === 1 ? "" : "s"}` : "Notifications"}
        onClick={() => setOuvert(true)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        <span>Notifications</span>
        {unreadCount > 0 && <span className={styles.compteur}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>

      <Drawer
        open={ouvert}
        title="Notifications"
        description="Alertes de tickets prioritaires, factures échues et déploiements en échec."
        onClose={() => setOuvert(false)}>
        <div className={styles.contenu}>
          <p className="muted">
            Ces alertes reflètent l’état actuel des données. Les domaines et les notifications par e-mail ne sont pas suivis ici.
          </p>

          {reponse && (
            <fieldset className={styles.preferences} disabled={operation}>
              <legend>Préférences dans la console</legend>
              {([
                ["support", "Tickets prioritaires"],
                ["billing", "Factures échues"],
                ["development", "Déploiements en échec"],
              ] as const).map(([category, label]) => (
                <label key={category}>
                  <input
                    type="checkbox"
                    checked={reponse.preferences[category]}
                    onChange={(event) => void enregistrerPreferences({
                      ...reponse.preferences,
                      [category]: event.target.checked,
                    })} />
                  <span>{label}</span>
                </label>
              ))}
              <small>Les notifications par e-mail ne sont pas configurées pour ces alertes.</small>
            </fieldset>
          )}

          {nonConfigure ? (
            <div className="notice warning" role="status">
              Le centre de notifications est non configuré. La migration de stockage des lectures doit être examinée puis appliquée à la base.
            </div>
          ) : null}

          {erreur && <p className="notice warning" role="alert">{erreur}</p>}

          {chargement ? (
            <p role="status">Chargement des notifications…</p>
          ) : nonConfigure ? null : reponse?.notifications.length ? (
            <>
              {unreadCount > 0 && (
                <button
                  className={styles.action}
                  type="button"
                  disabled={operation}
                  onClick={() => void marquerLu(reponse.notifications.filter((item) => !item.read_at).map((item) => item.key))}>
                  Tout marquer comme lu
                </button>
              )}
              <ul className={styles.liste}>
                {reponse.notifications.map((notification) => (
                  <li key={notification.key} className={notification.read_at ? styles.lue : styles.nonLue}>
                    <div className={styles.entete}>
                      <strong>{notification.title}</strong>
                      {!notification.read_at && <span className={styles.indicateur}>Non lue</span>}
                    </div>
                    <p>{notification.detail}</p>
                    <small>{displayDate(notification.occurred_at)}</small>
                    <div className={styles.actions}>
                      <button
                        className={styles.action}
                        type="button"
                        onClick={() => {
                          setOuvert(false);
                          onNavigate(notification.tab);
                        }}>
                        Ouvrir la section
                      </button>
                      {!notification.read_at && (
                        <button
                          className={styles.action}
                          type="button"
                          disabled={operation}
                          onClick={() => void marquerLu([notification.key])}>
                          Marquer comme lue
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EtatVide titre="Aucune alerte à afficher." description="Les nouvelles alertes apparaîtront ici lorsqu’une action nécessitera votre attention." />
          )}

          {(erreur || nonConfigure) && (
            <button className={styles.action} type="button" onClick={() => setTentative((value) => value + 1)}>
              Réessayer
            </button>
          )}
        </div>
      </Drawer>
    </>
  );
}
