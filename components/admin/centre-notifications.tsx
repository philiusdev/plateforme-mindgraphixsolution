"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { compter, Horodatage } from "./affichage";
import { compterAlertes, FILTRES_ALERTES, filtrerAlertes, type FiltreAlerte } from "./alertes";
import { lireCibleAlerte, type CibleAlerte } from "./cible-alerte";
import { demanderPermissionNotification, emettreSon, notifierBureau } from "./son-alertes";
import type { Tab } from "./contrat";
import { Squelette, useToast } from "@/components/ui";
import styles from "./centre-notifications.module.css";

type Severite = "critique" | "attention" | "info";

type Notification = {
  key: string;
  category: "support" | "billing" | "development" | "security";
  severite: Severite;
  title: string;
  detail: string;
  occurred_at: string;
  tab: Tab;
  read_at: string | null;
  cible?: CibleAlerte;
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
  sources_indisponibles: string[];
};

type PermissionBureau = NotificationPermission | "indisponible";

/** Position du panneau par rapport au viewport : il suit la cloche. */
type PositionPanneau = {
  haut: number;
  droite: number;
};

const OPTIONS_PREFERENCES: { cle: keyof Preferences; libelle: string }[] = [
  { cle: "support", libelle: "Tickets urgents et prioritaires" },
  { cle: "billing", libelle: "Factures échues" },
  { cle: "development", libelle: "Développement, déploiements et domaines" },
];

/** Cadence de la sonde quand la console est visible. */
const SONDE_MS = 60_000;
/** En arriere-plan, la sonde ne court que pour les alertes du navigateur, deux fois moins souvent. */
const SONDE_ARRIERE_PLAN_MS = 120_000;
/** Au retour sur l'onglet, une liste plus vieille que cela est relue sans attendre la sonde. */
const FRAICHEUR_RETOUR_MS = 30_000;

const SEVERITES: Severite[] = ["critique", "attention", "info"];

/** Un trace par categorie : la nature de l'alerte se lit avant son titre. */
const ICONES: Record<Notification["category"], ReactElement> = {
  support: <path d="M4 5h16v11H8l-4 4V5Z" />,
  billing: <path d="M3 6h18v12H3zM3 10h18M7 15h4" />,
  development: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z" />,
  security: <path d="M12 3 5 6v5c0 4.4 2.9 8.3 7 10 4.1-1.7 7-5.6 7-10V6l-7-3Z" />,
};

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

/** Une severite inconnue se lit comme une information, jamais comme une urgence. */
function lireSeverite(valeur: unknown): Severite {
  return SEVERITES.includes(valeur as Severite) ? valeur as Severite : "info";
}

function permissionBureauActuelle(): PermissionBureau {
  return typeof window !== "undefined" && "Notification" in window ? Notification.permission : "indisponible";
}

/**
 * La cloche et son panneau : un menu court, pas un ecran qui recouvre la console.
 *
 * Trois regles tiennent la logique :
 *
 *   - une alerte est « nouvelle » par sa cle, pas par le compteur. Lire une
 *     alerte pendant qu'une autre arrive laissait le compteur inchange, et la
 *     nouvelle passait sans son ni message ;
 *   - une lecture partie avant une ecriture locale (marquer lu, preferences)
 *     est ignoree a son retour : elle remettait en « non lue » l'alerte qu'on
 *     venait de lire, jusqu'a la sonde suivante ;
 *   - une alerte nouvelle se signale la ou l'operateur regarde : dans la pile
 *     de messages si le panneau est ferme, par le navigateur si la console est
 *     en arriere-plan et qu'il l'a autorise, et nulle part si la liste est deja
 *     sous ses yeux.
 */
export function CentreNotifications({
  onNavigate,
  onNonLuesChange,
  onOuvrirCible,
}: {
  onNavigate: (tab: Tab) => void;
  /** Le compte courant, pour le titre du navigateur. */
  onNonLuesChange?: (nombre: number) => void;
  /**
   * L'element precis a ouvrir. Sans cette prop, ou pour une alerte sans
   * `cible`, le lien mene a l'onglet — l'alerte est toujours cliquable, mais
   * la profondeur passe par le parent qui seul peut cibler une fiche.
   */
  onOuvrirCible?: (cible: CibleAlerte) => void;
}) {
  const { toast } = useToast();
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
  const [permissionBureau, setPermissionBureau] = useState<PermissionBureau>(permissionBureauActuelle);
  const [sonnerie, setSonnerie] = useState(0);
  const [positionPanneau, setPositionPanneau] = useState<PositionPanneau | null>(null);
  const modificationsPreferences = useRef(false);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLElement>(null);
  /** Augmente a chaque ecriture locale : une lecture d'une generation passee est perimee. */
  const generation = useRef(0);
  /** Les cles deja vues ; `null` tant qu'aucune liste de reference n'est lue. */
  const clesConnues = useRef<Set<string> | null>(null);
  /** Empreinte de la derniere lecture reussie : la sonde d'une minute ne re-rend la liste que si elle a change. */
  const empreinteLecture = useRef<string | null>(null);
  const derniereLecture = useRef(0);
  const ouvertRef = useRef(false);
  const relire = useRef<() => void>(() => {});

  /**
   * Le panneau est rendu dans un portail sous la cloche, en `position: fixed` :
   * l'en-tete de la console change de hauteur selon la largeur (la recherche
   * passe sur sa propre ligne sous 640 px), une hauteur en dur flottante ou se
   * placerait le panneau au milieu de l'ecran. La position est donc calculee
   * sous le bouton a l'ouverture, et reevaluee sur resize/scroll.
   */
  const lirePosition = useCallback((): PositionPanneau => {
    const marge = 12;
    const rectangle = bouton.current?.getBoundingClientRect();
    const panneauRectangle = panneau.current?.getBoundingClientRect();
    const hauteurPanneau = panneauRectangle?.height ?? Math.min(420, window.innerHeight - marge * 2);
    const largeurPanneau = panneauRectangle?.width ?? Math.min(430, window.innerWidth - marge * 2);
    if (!rectangle) return { haut: marge, droite: marge };
    return {
      haut: Math.min(rectangle.bottom + 8, Math.max(marge, window.innerHeight - hauteurPanneau - marge)),
      droite: Math.min(
        Math.max(marge, window.innerWidth - rectangle.right),
        Math.max(marge, window.innerWidth - largeurPanneau - marge),
      ),
    };
  }, []);

  useEffect(() => {
    ouvertRef.current = ouvert;
  }, [ouvert]);

  // Le panneau prend le focus a l'ouverture : au clavier, la suite de la
  // lecture commence dans la liste et non sur le bouton qui vient d'etre active.
  useEffect(() => {
    if (ouvert) panneau.current?.focus();
  }, [ouvert]);

  // Le panneau suit la cloche tant qu'il est ouvert : le defilement et le
  // redimensionnement peuvent le decoller de son ancre sinon.
  useEffect(() => {
    if (!ouvert) return;
    function repositionner() {
      setPositionPanneau(lirePosition());
    }
    repositionner();
    window.addEventListener("resize", repositionner);
    window.addEventListener("scroll", repositionner, true);
    return () => {
      window.removeEventListener("resize", repositionner);
      window.removeEventListener("scroll", repositionner, true);
    };
  }, [ouvert, lirePosition]);

  useEffect(() => {
    let controleur: AbortController | null = null;

    function signalerNouvelles(nouvelles: Notification[]) {
      const critiques = nouvelles.filter((alerte) => alerte.severite === "critique").length;
      emettreSon(critiques > 0 || nouvelles.some((alerte) => alerte.severite === "attention") ? "alerte" : "info");
      setSonnerie((valeur) => valeur + 1);
      const premiere = nouvelles[0];
      const texte = nouvelles.length === 1
        ? `${premiere.title} : ${premiere.detail}`
        : `${compter(nouvelles.length, "nouvelle alerte", "nouvelles alertes")}${critiques ? `, dont ${compter(critiques, "critique", "critiques")}` : ""}. Ouvrez la cloche pour les consulter.`;
      if (document.visibilityState === "hidden") {
        notifierBureau(nouvelles.length === 1 ? premiere.title : "Centre de contrôle", {
          body: nouvelles.length === 1 ? premiere.detail : texte,
          tag: nouvelles.length === 1 ? premiere.key : "mgs-alertes",
          icon: "/icon.svg",
          badge: "/icon.svg",
        });
        return;
      }
      if (!ouvertRef.current) toast(texte, critiques > 0 ? "orange" : "bleu");
    }

    async function charger() {
      // Une lecture abandonnee ne doit pas couper la suivante : le controleur
      // est par lecture, jamais partage entre deux interrogations.
      controleur?.abort();
      const controller = new AbortController();
      controleur = controller;
      const generationDepart = generation.current;
      // Le squelette n'est affiche que tant que rien n'a ete lu : ni la sonde
      // ni l'enregistrement des preferences ne font clignoter une liste deja
      // a l'ecran.
      if (!derniereLecture.current) setChargement(true);
      try {
        const response = await fetch("/api/admin/notifications", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null) as
          | (Partial<Reponse> & { code?: string; error?: string })
          | null;
        if (generationDepart !== generation.current) return;
        if (!response.ok) {
          if (payload?.code === "NOTIFICATIONS_NON_CONFIGUREES") {
            setReponse(null);
            setErreur(null);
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
        const notifications = payload.notifications.map((alerte) => {
          const cibleLue = lireCibleAlerte(alerte.cible);
          return {
            ...alerte,
            severite: lireSeverite(alerte.severite),
            // La cible est validee ici, comme la severite : une cle d'objet
            // inventee par le serveur gagne alors un filtre, jamais une fiche.
            // Cle `deployment:...` (deploiement en echec cote mgs) : la fiche
            // du site vise s'ouvrira sur sa section developpement.
            cible: cibleLue && typeof alerte.key === "string" && alerte.key.startsWith("deployment:")
              ? { ...cibleLue, section: "development" as const }
              : cibleLue,
          };
        });
        const connues = clesConnues.current;
        if (connues) {
          const nouvelles = notifications.filter((alerte) => !alerte.read_at && !connues.has(alerte.key));
          if (nouvelles.length) signalerNouvelles(nouvelles);
        }
        clesConnues.current = new Set(notifications.map((alerte) => alerte.key));
        derniereLecture.current = Date.now();
        setErreur(null);
        setNonConfigure(false);
        // Sonde minute : une reponse identique a la precedente ne reconstruit
        // ni l'etat ni la liste — rien n'a change, aucun rendu n'est du.
        const empreinte = JSON.stringify([payload.notifications, payload.unread_count, payload.preferences]);
        if (empreinteLecture.current === empreinte) return;
        empreinteLecture.current = empreinte;
        setReponse({
          notifications,
          unread_count: payload.unread_count,
          preferences: preferencesLues,
          sources_indisponibles: Array.isArray(payload.sources_indisponibles)
            ? payload.sources_indisponibles.filter((source): source is string => typeof source === "string")
            : [],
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
    relire.current = () => void charger();
    void charger();
    /*
     * Sonde d'une minute : la cloche doit signaler un ticket entre deux
     * relectures manuelles. Onglet cache, elle ne court que si les alertes du
     * navigateur sont autorisees — sinon personne ne verrait ce qu'elle trouve —
     * et deux fois moins souvent.
     */
    const sonde = window.setInterval(() => {
      if (!navigator.onLine) return;
      if (document.visibilityState === "visible") {
        void charger();
      } else if (
        permissionBureauActuelle() === "granted"
        && Date.now() - derniereLecture.current >= SONDE_ARRIERE_PLAN_MS - 5_000
      ) {
        void charger();
      }
    }, SONDE_MS);
    // La reconnexion et le retour sur l'onglet relisent tout de suite : la
    // sonde est suspendue en arriere-plan, et attendre la minute suivante
    // montrerait une liste perimee a l'operateur qui revient la consulter.
    function surRetour() {
      if (
        document.visibilityState === "visible"
        && navigator.onLine
        && Date.now() - derniereLecture.current > FRAICHEUR_RETOUR_MS
      ) void charger();
    }
    window.addEventListener("online", surRetour);
    document.addEventListener("visibilitychange", surRetour);
    return () => {
      controleur?.abort();
      window.clearInterval(sonde);
      window.removeEventListener("online", surRetour);
      document.removeEventListener("visibilitychange", surRetour);
    };
  }, [tentative, toast]);

  // Le panneau se ferme comme tout menu : clic a l'exterieur ou Echap, et le
  // focus revient a la cloche pour ne pas laisser le clavier perdu dans le vide.
  useEffect(() => {
    if (!ouvert) return;
    function surClic(evenement: MouseEvent) {
      const cible = evenement.target as Node | null;
      const dansZone = Boolean(cible && zone.current?.contains(cible));
      // Le panneau est rendu dans un portail hors de `.zone` : un clic
      // dedans n'est pas un clic a l'exterieur.
      const dansPanneau = Boolean(cible && panneau.current?.contains(cible));
      if (!dansZone && !dansPanneau) setOuvert(false);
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
    generation.current += 1;
    setOperation(true);
    setErreur(null);
    setConfirmationPreferences(null);
    try {
      // Fetch authentifie simple, comme la lecture : la session panel et le
      // second facteur suffisent sur ces routes, aucun code personnel n'est
      // exige par le service pour les preferences de la cloche.
      const response = await fetch("/api/admin/notifications", {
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
      // Une categorie reactivee ramene des alertes deja existantes : la liste
      // qui suit sert de reference, elle ne sonne pas comme des nouveautes.
      clesConnues.current = null;
      relire.current();
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les préférences n’ont pas pu être enregistrées.");
    } finally {
      setOperation(false);
    }
  }

  async function marquerLu(keys: string[]) {
    if (!keys.length || operation) return;
    generation.current += 1;
    setOperation(true);
    setErreur(null);
    try {
      // Meme fetch authentifie simple que les preferences : marquer lu ne
      // demande aucun code personnel supplementaire cote service.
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

  /**
   * Ouvrir une alerte la marque comme lue, sans jamais bloquer la navigation :
   * meme PATCH que `marquerLu`, mais echec silencieux (aucun bandeau, aucun
   * etat d'operation) — la cloche se resorbe quand le geste est parti, et au
   * pire la sonde d'une minute ramene l'etat serveur.
   */
  async function marquerLuSilencieux(key: string) {
    generation.current += 1;
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ keys: [key] }),
      });
      if (!response.ok) return;
      const payload = await response.json().catch(() => null) as { read_at?: string | null } | null;
      const readAt = payload?.read_at ?? new Date().toISOString();
      setReponse((current) => current ? {
        ...current,
        notifications: current.notifications.map((item) =>
          item.key === key ? { ...item, read_at: readAt } : item,
        ),
        unread_count: current.notifications.filter((item) => !item.read_at && item.key !== key).length,
      } : current);
    } catch {
      // Volontaire : l'ouverture a deja navigue, un echec ne doit rien afficher.
    }
  }

  async function activerBureau() {
    const permission = await demanderPermissionNotification();
    if (permission) setPermissionBureau(permission);
  }

  const unreadCount = reponse?.unread_count ?? 0;
  const alertes = reponse?.notifications ?? [];
  const nonLues = alertes.filter((item) => !item.read_at);
  const critiqueNonLue = nonLues.some((item) => item.severite === "critique");
  const alertesAffichees = filtrerAlertes(alertes, filtre, nonLuesSeulement);
  // Les non lues d'abord : une alerte de securite d'hier, encore a traiter,
  // ne passe plus sous un ticket deja lu ce matin.
  const aTraiter = alertesAffichees.filter((item) => !item.read_at);
  const dejaLues = alertesAffichees.filter((item) => item.read_at);
  const sourcesIndisponibles = reponse?.sources_indisponibles ?? [];

  useEffect(() => {
    onNonLuesChange?.(unreadCount);
  }, [onNonLuesChange, unreadCount]);

  // L'alerte designe toujours un geste : la fiche, le dossier, le ticket ou,
  // a defaut d'element precis, l'onglet concerne. Une seule fonction pour les
  // deux chemins d'ouverture (la ligne, le lien explicite) : ils ne peuvent
  // pas diverger.
  function ouvrir(notification: Notification) {
    if (!notification.read_at) void marquerLuSilencieux(notification.key);
    setOuvert(false);
    if (notification.cible && onOuvrirCible) {
      onOuvrirCible(notification.cible);
      return;
    }
    onNavigate(notification.tab);
  }

  function ligneAlerte(notification: Notification) {
    return (
      <li
        key={notification.key}
        className={styles.alerte}
        data-severite={notification.severite}
        data-lue={notification.read_at ? "oui" : undefined}>
        <span className={styles.icone} data-categorie={notification.category} aria-hidden="true">
          <svg viewBox="0 0 24 24" focusable="false">{ICONES[notification.category]}</svg>
        </span>
        <div className={styles.corps}>
          <button
            className={styles.ligne}
            type="button"
            onClick={() => ouvrir(notification)}>
            <span className={styles.ligneHaut}>
              <span className={styles.titre}>{notification.title}</span>
              <small className={styles.quand}><Horodatage valeur={notification.occurred_at} /></small>
            </span>
            <span className={styles.detail}>{notification.detail}</span>
          </button>
          <div className={styles.actionsAlerte}>
            <button
              className={styles.lienAction}
              type="button"
              aria-label={notification.cible
                ? `Ouvrir l’élément concerné : ${notification.title}`
                : `Ouvrir la section : ${notification.title}`}
              onClick={() => ouvrir(notification)}>
              {notification.cible ? "Ouvrir l’élément" : "Ouvrir"}
            </button>
          </div>
        </div>
        <span className={styles.colonneLu}>
          {!notification.read_at ? (
            <button
              className={styles.boutonLu}
              type="button"
              disabled={operation}
              title="Marquer comme lue"
              aria-label={`Marquer « ${notification.title} » comme lue`}
              onClick={(evenement) => {
                evenement.stopPropagation();
                void marquerLu([notification.key]);
              }}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
            </button>
          ) : null}
        </span>
      </li>
    );
  }

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        data-critique={critiqueNonLue ? "oui" : undefined}
        aria-label={unreadCount ? `Notifications, ${compter(unreadCount, "non lue", "non lues")}` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        aria-controls="notifications-panneau"
        onClick={() => {
          if (!ouvert) setPositionPanneau(lirePosition());
          setOuvert((valeur) => !valeur);
        }}>
        <svg key={sonnerie} className={sonnerie ? styles.sonne : undefined} aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {unreadCount > 0 && <span className={styles.compteur}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>

      {ouvert && typeof document !== "undefined"
        ? createPortal(
          <section
            id="notifications-panneau"
            className={styles.panneau}
            role="dialog"
            aria-label="Notifications"
            tabIndex={-1}
            ref={panneau}
            style={{ top: positionPanneau?.haut ?? 64, right: positionPanneau?.droite ?? 12 }}>
          <header className={styles.entetePanneau}>
            <h2>Notifications</h2>
            <div className={styles.actionsEntete}>
              {aTraiter.length > 0 && (
                <button
                  className={styles.lienAction}
                  type="button"
                  disabled={operation}
                  onClick={(evenement) => {
                    evenement.stopPropagation();
                    void marquerLu(aTraiter.map((item) => item.key));
                  }}>
                  {filtre === "toutes" ? "Tout marquer comme lu" : "Marquer ces alertes comme lues"}
                </button>
              )}
              <button
                className={styles.boutonIcone}
                type="button"
                title="Préférences"
                aria-label="Préférences des notifications"
                aria-expanded={preferencesOuvert}
                aria-controls="preferences-notifications"
                data-actif={preferencesOuvert ? "oui" : undefined}
                onClick={() => setPreferencesOuvert((valeur) => !valeur)}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" />
                </svg>
              </button>
            </div>
          </header>
          <p className="muted">
            Alertes non lues : ce compteur suit les alertes que vous n’avez pas encore ouvertes.
            Il ne compte pas les messages clients en attente — ceux-ci s’affichent sur « Aujourd’hui »
            et dans le badge « Messages ».
          </p>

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
                    <span className={styles.optionTexte}>
                      <span>{option.libelle}</span>
                      <small>
                        {option.cle === "support" ? "Tickets et demandes" : option.cle === "billing" ? "Factures et relances" : "Déploiements et domaines"}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              <p className={styles.notePreferences}>Les verrouillages de comptes administrateurs sont toujours signalés.</p>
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
              {permissionBureau !== "indisponible" ? (
                <div className={styles.bureau}>
                  {permissionBureau === "granted" ? (
                    <p>Alertes du navigateur activées : une nouvelle alerte s’affiche aussi quand la console est en arrière-plan.</p>
                  ) : permissionBureau === "denied" ? (
                    <p>Les alertes du navigateur sont bloquées. Autorisez-les dans les réglages du site pour être prévenu en arrière-plan.</p>
                  ) : (
                    <>
                      <p>Soyez prévenu d’une nouvelle alerte même quand la console est dans un autre onglet.</p>
                      <button className={styles.lienAction} type="button" onClick={() => void activerBureau()}>
                        Activer les alertes du navigateur
                      </button>
                    </>
                  )}
                </div>
              ) : null}
            </fieldset>
          ) : null}

          {erreur && <p className="notice warning" role="alert">{erreur}</p>}
          {sourcesIndisponibles.length > 0 && !erreur ? (
            <p className={styles.avertissement} role="status">
              Liste incomplète : {sourcesIndisponibles.length > 1 ? "les sources" : "la source"}{" "}
              {sourcesIndisponibles.join(", ")} {sourcesIndisponibles.length > 1 ? "ne répondent pas" : "ne répond pas"}.
            </p>
          ) : null}

          {!chargement && alertes.length > 0 ? (
            <div className={styles.filtres} role="group" aria-label="Filtrer les notifications">
              <select
                className={styles.filtre}
                aria-label="Catégorie"
                value={filtre}
                onChange={(evenement) => setFiltre(evenement.target.value as FiltreAlerte)}>
                {FILTRES_ALERTES.map((option) => (
                  <option key={option.valeur} value={option.valeur}>
                    {option.libelle} ({compterAlertes(alertes, option.valeur, nonLuesSeulement)})
                  </option>
                ))}
              </select>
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
          ) : alertesAffichees.length ? (
            <div className={styles.listes}>
              {aTraiter.length > 0 && (
                <section aria-label="À traiter">
                  <h3 className={styles.titreGroupe}>À traiter <span>{aTraiter.length}</span></h3>
                  <ul className={styles.liste}>{aTraiter.map(ligneAlerte)}</ul>
                </section>
              )}
              {dejaLues.length > 0 && (
                <section aria-label="Déjà lues">
                  <h3 className={styles.titreGroupe}>Déjà lues <span>{dejaLues.length}</span></h3>
                  <ul className={styles.liste}>{dejaLues.map(ligneAlerte)}</ul>
                </section>
              )}
            </div>
          ) : alertes.length ? (
            <p className={styles.vide}>Aucune alerte ne correspond à ce filtre.</p>
          ) : (
            <p className={styles.vide}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              Tout est en ordre : aucune alerte pour le moment.
            </p>
          )}

          {(erreur || nonConfigure) && (
            <button className={styles.lienAction} type="button" onClick={() => setTentative((valeur) => valeur + 1)}>
              Réessayer
            </button>
          )}
          </section>,
          document.body,
        )
        : null}
    </div>
  );
}
