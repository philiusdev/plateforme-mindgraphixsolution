"use client";

import { useEffect, useRef, useState } from "react";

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
};

/** La cloche et son panneau : un menu court, pas un ecran qui recouvre la console. */
export function CentreNotifications({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const [reponse, setReponse] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nonConfigure, setNonConfigure] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [ouvert, setOuvert] = useState(false);
  const [operation, setOperation] = useState(false);
  const [tentative, setTentative] = useState(0);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLElement>(null);

  // Le panneau prend le focus a l'ouverture : au clavier, la suite de la
  // lecture commence dans la liste et non sur le bouton qui vient d'etre active.
  useEffect(() => {
    if (ouvert) panneau.current?.focus();
  }, [ouvert]);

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

  // Le panneau se ferme comme tout menu : clic a l'exterieur ou Echap, et le
  // focus revient a la cloche pour ne pas laisser le clavier perdu dans le vide.
  useEffect(() => {
    if (!ouvert) return;
    function surClic(evenement: MouseEvent) {
      if (zone.current && !zone.current.contains(evenement.target as Node)) setOuvert(false);
    }
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    }
    document.addEventListener("mousedown", surClic);
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("keydown", surTouche);
    };
  }, [ouvert]);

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

  const unreadCount = reponse?.unread_count ?? 0;
  const nonLues = reponse?.notifications.filter((item) => !item.read_at) ?? [];

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        aria-label={unreadCount ? `Notifications, ${unreadCount} non lue${unreadCount === 1 ? "" : "s"}` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        onClick={() => setOuvert((valeur) => !valeur)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {unreadCount > 0 && <span className={styles.compteur}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>

      {ouvert && (
        <section className={styles.panneau} role="dialog" aria-label="Notifications" tabIndex={-1} ref={panneau}>
          <header className={styles.entetePanneau}>
            <strong>Notifications</strong>
            {nonLues.length > 0 && (
              <button
                className={styles.lienAction}
                type="button"
                disabled={operation}
                onClick={() => void marquerLu(nonLues.map((item) => item.key))}>
                Tout marquer comme lu
              </button>
            )}
          </header>

          {erreur && <p className="notice warning" role="alert">{erreur}</p>}

          {chargement ? (
            <p className="muted">Chargement…</p>
          ) : nonConfigure ? (
            <p className="muted">Le stockage des notifications n’est pas encore configuré.</p>
          ) : reponse?.notifications.length ? (
            <ul className={styles.liste}>
              {reponse.notifications.map((notification) => (
                <li key={notification.key} className={notification.read_at ? styles.lue : styles.nonLue}>
                  <button
                    className={styles.ligne}
                    type="button"
                    onClick={() => {
                      setOuvert(false);
                      onNavigate(notification.tab);
                    }}>
                    <span className={styles.titre}>{notification.title}</span>
                    <span className={styles.detail}>{notification.detail}</span>
                    <small>{displayDate(notification.occurred_at)}</small>
                  </button>
                  {!notification.read_at && (
                    <button
                      className={styles.lienAction}
                      type="button"
                      disabled={operation}
                      onClick={() => void marquerLu([notification.key])}>
                      Marquer comme lue
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Aucune alerte pour le moment.</p>
          )}

          {(erreur || nonConfigure) && (
            <button className={styles.lienAction} type="button" onClick={() => setTentative((valeur) => valeur + 1)}>
              Réessayer
            </button>
          )}
        </section>
      )}
    </div>
  );
}
