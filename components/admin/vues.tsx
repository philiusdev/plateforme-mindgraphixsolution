"use client";

import { useEffect, useRef, useState } from "react";

import styles from "./vues.module.css";

/**
 * Une vue enregistrée pour le centre de contrôle.
 *
 * L'objectif n'est pas un favoris personnalisé par utilisateur (il n'existe pas
 * de profil etendant le cookie de session), c'est une vue locale au poste : le
 * dernier onglet ouvert par rôle d'affichage, ou une paire « onglet + filtre »
 * que l'opérateur sauve avant de changer d'écran pour revenir cinq minutes plus
 * tard. Le stockage local est suffisant et ne fuit rien vers le serveur.
 */
export type VueEnregistree = {
  id: string;
  nom: string;
  onglet: string;
  hash: string;
  filtre?: string;
  enregistreLe: string;
};

/** Cle de stockage des vues locales. */
export const CLE_VUES_CONSOLE = "mgs.centre-controle.vues";

function lireVues(): VueEnregistree[] {
  try {
    const brut = window.localStorage.getItem(CLE_VUES_CONSOLE);
    if (!brut) return [];
    const liste = JSON.parse(brut);
    if (!Array.isArray(liste)) return [];
    return liste.filter((vue): vue is VueEnregistree => {
      if (!vue || typeof vue !== "object") return false;
      return (
        typeof vue.id === "string" &&
        typeof vue.nom === "string" &&
        typeof vue.onglet === "string" &&
        typeof vue.hash === "string" &&
        typeof vue.enregistreLe === "string"
      );
    });
  } catch {
    return [];
  }
}

function ecrireVues(vues: VueEnregistree[]): void {
  try {
    window.localStorage.setItem(CLE_VUES_CONSOLE, JSON.stringify(vues));
  } catch {
    // Le navigateur refuse le stockage : on ignore, sans casser l'ecran.
    /* volontaire : best-effort */
    console.debug("[vues] Vues enregistrées non sauvegardées ; stockage indisponible.");
  }
}

/** Cle locale stable. */
function cleId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    // Rien.
    /* volontaire : best-effort */
    console.debug("[vues] randomUUID indisponible ; identifiant local de repli utilisé.");
  }
  return `vue-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Le gestionnaire de vues locales.
 *
 * Le composant vit dans l'entete de la console : il n'est pas une page, et
 * n'ajoute pas d'onglet. Il permet d'enregistrer la vue courante (onglet +
 * fragment), de l'ouvrir et de la supprimer. Une vue ne duplique pas les
 * filtres serveur : seul le fragment suffit pour partager l'onglet, et les
 * filtres restent ceux de l'ecran au moment ou l'on revient.
 */
export function GestionnaireVues({
  ongletCourant,
  nomOnglet,
  onOuvrir,
}: {
  ongletCourant: string;
  nomOnglet: string;
  onOuvrir: (onglet: string, hash: string) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [vues, setVues] = useState<VueEnregistree[]>(() =>
    typeof window === "undefined" ? [] : lireVues(),
  );
  const [nom, setNom] = useState("");
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  // Meme fermeture que tout menu (`menu-compte.tsx`) : clic a l'exterieur ou
  // Echap, avec retour du focus sur le bouton pour ne pas perdre le clavier.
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

  function enregistrer() {
    const libelle = nom.trim() || nomOnglet;
    const vue: VueEnregistree = {
      id: cleId(),
      nom: libelle.slice(0, 60),
      onglet: ongletCourant,
      hash: typeof window === "undefined" ? `#${ongletCourant}` : window.location.hash || `#${ongletCourant}`,
      enregistreLe: new Date().toISOString(),
    };
    const misesAJour = [vue, ...vues.filter((item) => item.id !== vue.id)].slice(0, 12);
    setVues(misesAJour);
    ecrireVues(misesAJour);
    setNom("");
  }

  function supprimer(id: string) {
    const misesAJour = vues.filter((vue) => vue.id !== id);
    setVues(misesAJour);
    ecrireVues(misesAJour);
  }

  function ouvrir(vue: VueEnregistree) {
    setOuvert(false);
    onOuvrir(vue.onglet, vue.hash);
  }

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        aria-label="Vues enregistrées"
        aria-expanded={ouvert}
        title="Enregistrer ou ouvrir une vue locale"
        onClick={() => setOuvert((valeur) => !valeur)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <path d="M6 4h12v16l-6-4-6 4V4z" />
        </svg>
      </button>
      {ouvert ? (
        <section className={styles.panneau} role="dialog" aria-label="Vues enregistrées">
          <header className={styles.entete}>
            <strong>Vues locales</strong>
            <button className={styles.lien} type="button" onClick={() => setOuvert(false)}>
              Fermer
            </button>
          </header>
          <div className={styles.enregistrer}>
            <input
              className={styles.input}
              value={nom}
              placeholder={`Nom (défaut : ${nomOnglet})`}
              onChange={(evenement) => setNom(evenement.target.value)}
              maxLength={60}
            />
            <button type="button" className="button-secondary" onClick={enregistrer}>
              Enregistrer cette vue
            </button>
          </div>
          <p className={styles.note}>
            Stockées sur ce poste uniquement. Elles conservent l’onglet et l’adresse du fragment.
          </p>
          {vues.length ? (
            <ul className={styles.liste}>
              {vues.map((vue) => (
                <li key={vue.id} className={styles.ligne}>
                  <button className={styles.ouvrir} type="button" onClick={() => ouvrir(vue)}>
                    <span className={styles.titreVue}>{vue.nom}</span>
                    <span className={styles.meta}>{vue.hash.replace(/^#\/?/, "#") || vue.onglet}</span>
                  </button>
                  <button className={styles.supprimer} type="button" aria-label={`Supprimer ${vue.nom}`} onClick={() => supprimer(vue.id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Aucune vue enregistrée.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
