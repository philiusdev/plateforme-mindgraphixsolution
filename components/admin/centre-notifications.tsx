"use client";

import { useEffect, useRef, useState } from "react";

import { displayDate } from "./affichage";
import { compterAlertes, FILTRES_ALERTES, filtrerAlertes, type FiltreAlerte } from "./alertes";
import { emettreSon } from "./son-alertes";
import type { Tab } from "./contrat";
import { fetchAvecReauthentification } from "./reauthentification";
import { Squelette } from "@/components/ui";
import styles from "./centre-notifications.module.css";

type Notification = {
  key: string;
  category: "support" | "billing" | "development" | "security";
  title: string;
  detail: string;
  occurred_at: string;
  tab: "support" | "billing" | "sites" | "registre";
  read_at: string | null;
};

type Preferences = {
  support: boolean;
  billing: boolean;
  development: boolean;
};

type Reponse = {
  notifications: Notification[];
  unread_count: number;
  preferences: Preferences;
};

const OPTIONS_PREFERENCES: { cle: keyof Preferences; libelle: string }[] = [
  { cle: "support", libelle: "Tickets urgents et prioritaires" },
  { cle: "billing", libelle: "Factures échues" },
  { cle: "development", libelle: "Sites, déploiements et domaines" },
];

/** Valide les trois interrupteurs renvoyes par l'API du centre. */
function lirePreferences(valeur: unknown): Preferences | null {
  if (!valeur || typeof valeur !== "object") return null;
  const preferences = valeur as Record<string, unknown>;
  if (
    typeof preferences.support !== "boolean"
    || typeof preferences.billing !== "boolean"
    || typeof preferences.development !== "boolean"
  ) return null;
  return {
    support: preferences.support,
    billing: preferences.billing,
    development: preferences.development,
  };
}

function memesPreferences(a: Preferences | null, b: Preferences | null): boolean {
  return Boolean(a && b
    && a.support === b.support
    && a.billing === b.billing
    && a.development === b.development);
}

/** La cloche et son panneau : un menu court, pas un ecran qui recouvre la console. */
export function CentreNotifications({
  onNavigate,
  onNonLuesChange,
}: {
  onNavigate: (tab: Tab) => void;
  /** Le compte courant, pour le titre du navigateur. */
  onNonLuesChange?: (nombre: number) => void;
}) {
  const [reponse, setReponse] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nonConfigure, setNonConfigure] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [ouvert, setOuvert] = useState(false);
  const [operation, setOperation] = useState(false);
  const [tentative, setTentative] = useState(0);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [preferencesBrouillon, setPreferencesBrouillon] = useState<Preferences | null>(null);
  const [preferencesOuvert, setPreferencesOuvert] = useState(false);
  const [confirmationPreferences, setConfirmationPreferences] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<FiltreAlerte>("toutes");
  const [nonLuesSeulement, setNonLuesSeulement] = useState(false);
  const modificationsPreferences = useRef(false);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLElement>(null);

  // Le panneau prend le focus a l'ouverture : au clavier, la suite de la
  // lecture commence dans la liste et non sur le bouton qui vient d'etre active.
  useEffect(() => {
    if (ouvert) panneau.current?.focus();
  }, [ouvert]);

  useEffect(() => {
    let controleur: AbortController | null = null;
    let premierAppel = true;
    async function charger() {
      // Une lecture abandonnee ne doit pas couper la suivante : le controleur
      // est par lecture, jamais partage entre deux interrogations.
      controleur?.abort();
      const controller = new AbortController();
      controleur = controller;
      // Le « Chargement… » n'est affiche que pour la premiere lecture : la sonde
      // d'une minute ne doit pas faire clignoter une liste deja a l'ecran.
      if (premierAppel) setChargement(true);
      premierAppel = false;
      setErreur(null);
      setNonConfigure(false);
      try {
        const response = await fetch("/api/admin/notifications", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null) as
          | (Partial<Reponse> & { code?: string; error?: string })
          | null;
        if (!response.ok) {
          if (payload?.code === "NOTIFICATIONS_NON_CONFIGUREES") {
            setReponse(null);
            setNonConfigure(true);
            return;
          }
          throw new Error(payload?.error ?? "Les notifications sont indisponibles.");
        }
        const preferencesLues = lirePreferences(payload?.preferences);
        if (
          !payload
          || !Array.isArray(payload.notifications)
          || typeof payload.unread_count !== "number"
          || !preferencesLues
        ) {
          throw new Error("La réponse du centre de notifications est invalide.");
        }
        setReponse({
          notifications: payload.notifications,
          unread_count: payload.unread_count,
          preferences: preferencesLues,
        });
        setPreferences(preferencesLues);
        if (!modificationsPreferences.current) setPreferencesBrouillon(preferencesLues);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(
          !navigator.onLine
            ? "Hors ligne : les notifications seront relues à la reconnexion."
            : cause instanceof Error
              ? cause.message
              : "Les notifications sont indisponibles.",
        );
      } finally {
        if (!controller.signal.aborted) setChargement(false);
      }
    }
    void charger();
    /*
     * Sonde d'une minute : la cloche doit signaler un ticket entre deux
     * relectures manuelles, sinon l'operateur la consulte et la referme sans
     * rien y voir. La sonde ne court que si l'onglet est visible — une
     * notification vue par personne n'est pas une notification.
     */
    const sonde = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void charger();
    }, 60_000);
    // La reconnexion relit tout de suite : attendre la minute suivante ferait
    // afficher « hors ligne » sur un poste qui vient de retrouver son reseau.
    function surLigne() {
      if (document.visibilityState === "visible") void charger();
    }
    window.addEventListener("online", surLigne);
    return () => {
      controleur?.abort();
      window.clearInterval(sonde);
      window.removeEventListener("online", surLigne);
    };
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

  function changerPreference(cle: keyof Preferences, valeur: boolean) {
    modificationsPreferences.current = true;
    setConfirmationPreferences(null);
    setPreferencesBrouillon((courantes) => courantes ? { ...courantes, [cle]: valeur } : courantes);
  }

  async function enregistrerPreferences() {
    if (!preferencesBrouillon || !preferences || operation) return;
    if (memesPreferences(preferences, preferencesBrouillon)) return;
    setOperation(true);
    setErreur(null);
    setConfirmationPreferences(null);
    try {
      const response = await fetchAvecReauthentification("/api/admin/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ preferences: preferencesBrouillon }),
      });
      const payload = await response.json().catch(() => null) as
        | { error?: string; preferences?: unknown }
        | null;
      if (!response.ok) throw new Error(payload?.error ?? "Les préférences n’ont pas pu être enregistrées.");
      const preferencesEnregistrees = lirePreferences(payload?.preferences);
      if (!preferencesEnregistrees) throw new Error("La réponse des préférences est invalide.");
      setPreferences(preferencesEnregistrees);
      setPreferencesBrouillon(preferencesEnregistrees);
      modificationsPreferences.current = false;
      setConfirmationPreferences("Préférences enregistrées.");
      setTentative((valeur) => valeur + 1);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les préférences n’ont pas pu être enregistrées.");
    } finally {
      setOperation(false);
    }
  }

  async function marquerLu(keys: string[]) {
    if (!keys.length || operation) return;
    setOperation(true);
    setErreur(null);
    try {
      const response = await fetchAvecReauthentification("/api/admin/notifications", {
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
  const alertes = reponse?.notifications ?? [];
  const alertesAffichees = filtrerAlertes(alertes, filtre, nonLuesSeulement);

  const comptePrecedent = useRef<number | null>(null);
  useEffect(() => {
    onNonLuesChange?.(unreadCount);
    if (comptePrecedent.current !== null && unreadCount > comptePrecedent.current) {
      emettreSon("alerte");
    }
    comptePrecedent.current = unreadCount;
  }, [onNonLuesChange, unreadCount]);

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
          <div className={styles.actionsEntete}>
            {nonLues.length > 0 && (
              <button
                className={styles.lienAction}
                type="button"
                disabled={operation}
                onClick={() => void marquerLu(nonLues.map((item) => item.key))}>
                Tout marquer comme lu
              </button>
            )}
            <button
              className={styles.lienAction}
              type="button"
              aria-expanded={preferencesOuvert}
              aria-controls="preferences-notifications"
              onClick={() => setPreferencesOuvert((valeur) => !valeur)}>
              {preferencesOuvert ? "Masquer les préférences" : "Préférences"}
            </button>
          </div>
        </header>

        {preferencesOuvert && preferencesBrouillon ? (
          <fieldset className={styles.preferences} id="preferences-notifications">
            <legend>Alertes à recevoir</legend>
            <div className={styles.optionsPreferences}>
              {OPTIONS_PREFERENCES.map((option) => (
                <label key={option.cle} className={styles.optionPreference}>
                  <input
                    type="checkbox"
                    checked={preferencesBrouillon[option.cle]}
                    disabled={operation}
                    onChange={(evenement) => changerPreference(option.cle, evenement.target.checked)}
                  />
                  <span>{option.libelle}</span>
                </label>
              ))}
            </div>
            <div className={styles.actionsPreferences}>
              <button
                className={styles.lienAction}
                type="button"
                disabled={operation || memesPreferences(preferences, preferencesBrouillon)}
                onClick={() => {
                  setPreferencesBrouillon(preferences);
                  modificationsPreferences.current = false;
                  setConfirmationPreferences(null);
                }}>
                Annuler
              </button>
              <button
                className={styles.lienAction}
                type="button"
                disabled={operation || memesPreferences(preferences, preferencesBrouillon)}
                onClick={() => void enregistrerPreferences()}>
                {operation ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
            {confirmationPreferences ? <p className={styles.confirmationPreferences} role="status">{confirmationPreferences}</p> : null}
          </fieldset>
        ) : null}

          {erreur && <p className="notice warning" role="alert">{erreur}</p>}

          {!chargement && alertes.length > 0 ? (
            <div className={styles.filtres} role="group" aria-label="Filtrer les notifications">
              <label className={styles.filtre}>
                <span>Catégorie</span>
                <select value={filtre} onChange={(evenement) => setFiltre(evenement.target.value as FiltreAlerte)}>
                  {FILTRES_ALERTES.map((option) => (
                    <option key={option.valeur} value={option.valeur}>
                      {option.libelle} ({compterAlertes(alertes, option.valeur, nonLuesSeulement)})
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.basculeNonLues}>
                <input
                  type="checkbox"
                  checked={nonLuesSeulement}
                  onChange={(evenement) => setNonLuesSeulement(evenement.target.checked)}
                />
                Non lues seulement
              </label>
            </div>
          ) : null}

          {chargement ? (
            <Squelette lignes={3} />
          ) : nonConfigure ? (
            <p className="muted">Le stockage des notifications n’est pas encore configuré.</p>
          ) : alertes.length && alertesAffichees.length ? (
            <ul className={styles.liste}>
              {alertesAffichees.map((notification) => (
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
          ) : alertes.length ? (
            <p className="muted">Aucune alerte ne correspond à ce filtre.</p>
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
