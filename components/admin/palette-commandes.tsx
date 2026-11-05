"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import styles from "./palette-commandes.module.css";

const suivreHydratation = () => () => {};
const hydratationCoteClient = () => true;
const hydratationCoteServeur = () => false;

export type Commande = {
  id: string;
  label: string;
  groupe: string;
  raccourci?: string;
  executer: () => void;
};

type Props = {
  commandes: Commande[];
  ouvert: boolean;
  onFermer: () => void;
};

function normaliser(s: string): string {
  return s
    .toLocaleLowerCase("fr-FR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const CLE_RECENTS = "mgs:palette:recents";

export function PaletteCommandes({ commandes, ouvert, onFermer }: Props) {
  const portailDisponible = useSyncExternalStore(
    suivreHydratation,
    hydratationCoteClient,
    hydratationCoteServeur,
  );
  const [recherche, setRecherche] = useState("");
  const [index, setIndex] = useState(0);
  const [recents, setRecents] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const brut = window.localStorage.getItem(CLE_RECENTS);
      return brut ? (JSON.parse(brut) as string[]) : [];
    } catch {
      return [];
    }
  });
  const champRef = useRef<HTMLInputElement>(null);
  const listeRef = useRef<HTMLUListElement>(null);
  const boiteRef = useRef<HTMLDivElement>(null);
  const declencheurRef = useRef<HTMLElement | null>(null);

  const ajouterRecent = (id: string) => {
    setRecents((precedents) => {
      const suivants = [id, ...precedents.filter((x) => x !== id)].slice(0, 5);
      try {
        window.localStorage.setItem(CLE_RECENTS, JSON.stringify(suivants));
      } catch {
        // ignore
      }
      return suivants;
    });
  };

  const resultats = useMemo(() => {
    const q = normaliser(recherche.trim());
    let base = commandes;
    if (!q) {
      const idsRecents = new Set(recents);
      const commandesRecentes = recents
        .map((id) => commandes.find((c) => c.id === id))
        .filter((c): c is Commande => Boolean(c))
        .map((c) => ({ ...c, groupe: "Récents" }));
      const reste = commandes.filter((c) => !idsRecents.has(c.id));
      base = [...commandesRecentes, ...reste];
    }
    if (!q) return base;
    return base.filter((c) => normaliser(c.label + " " + c.groupe).includes(q));
  }, [commandes, recherche, recents]);

  useEffect(() => {
    if (!ouvert || !portailDisponible) return;
    declencheurRef.current = document.activeElement as HTMLElement | null;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setRecherche("");
      setIndex(0);
      requestAnimationFrame(() => champRef.current?.focus());
    });
    const precedent = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      active = false;
      document.body.style.overflow = precedent;
      declencheurRef.current?.focus?.();
    };
  }, [ouvert, portailDisponible]);

  useEffect(() => {
    queueMicrotask(() => setIndex(0));
  }, [recherche]);

  useEffect(() => {
    if (!ouvert || !portailDisponible) return;
    const element = document.querySelector(`[data-palette-index="${index}"]`);
    element?.scrollIntoView({ block: "nearest" });
  }, [index, ouvert, portailDisponible]);

  useEffect(() => {
    if (!ouvert || !portailDisponible) return;
    function surTouche(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onFermer();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setIndex((i) => Math.min(i + 1, Math.max(0, resultats.length - 1)));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        // Ignorer si une composition IME est en cours (saisie CJK).
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        const c = resultats[index];
        if (c) {
          ajouterRecent(c.id);
          c.executer();
          onFermer();
        }
      } else if (e.key === "Tab") {
        // Pieger le focus dans la boite de dialogue.
        const boite = boiteRef.current;
        if (!boite) return;
        const focusables = Array.from(
          boite.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const premier = focusables[0];
        const dernier = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === premier) {
            e.preventDefault();
            dernier.focus();
          }
        } else if (document.activeElement === dernier) {
          e.preventDefault();
          premier.focus();
        }
      }
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [ouvert, resultats, index, onFermer, portailDisponible]);

  if (!ouvert || !portailDisponible) return null;

  return createPortal(
    <div className={styles.fond} role="dialog" aria-modal="true" aria-label="Palette de commandes" onClick={onFermer}>
      <div className={styles.boite} ref={boiteRef} onClick={(e) => e.stopPropagation()}>
        <input
          ref={champRef}
          type="search"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Taper une commande ou un onglet…"
          className={styles.champ}
          aria-autocomplete="list"
          aria-controls="palette-liste"
          aria-activedescendant={resultats[index] ? `cmd-${resultats[index].id}` : undefined}
        />
        <ul id="palette-liste" ref={listeRef} className={styles.liste} role="listbox">
          {resultats.length === 0 && <li className={styles.vide}>Aucune commande ne correspond.</li>}
          {resultats.map((c, i) => {
            const precedent = i > 0 ? resultats[i - 1].groupe : null;
            const nouvelEntete = c.groupe !== precedent;
            return (
              <Fragment key={`row-${c.id}`}>
                {nouvelEntete && (
                  <li className={styles.groupeEntete} role="presentation" aria-hidden="true">
                    {c.groupe}
                  </li>
                )}
                <li
                  id={`cmd-${c.id}`}
                  data-palette-index={i}
                  role="option"
                  aria-selected={i === index}
                  className={`${styles.item} ${i === index ? styles.itemActif : ""}`}
                  onClick={() => {
                    ajouterRecent(c.id);
                    c.executer();
                    onFermer();
                  }}
                  onMouseEnter={() => setIndex(i)}>
                  <span className={styles.groupe}>{c.groupe}</span>
                  <span className={styles.label}>{c.label}</span>
                  {c.raccourci && <kbd className={styles.raccourci}>{c.raccourci}</kbd>}
                </li>
              </Fragment>
            );
          })}
        </ul>
        <p className={styles.aide}>
          ↑↓ naviguer · Entrée exécuter · Échap fermer
        </p>
      </div>
    </div>,
    document.body,
  );
}
