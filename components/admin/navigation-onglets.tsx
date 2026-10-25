/**
 * Le jeu d'onglets de la console.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * La navigation et les panneaux formaient un seul contrat ARIA — `onglet-*`
 * Annonce par `aria-labelledby`, `panneau-*` Annonce par `aria-controls`, un
 * seul point de tabulation, navigation aux fleches — mais ils etaient ecrits a
 * dix metres l'un de l'autre, dans le meme composant. Le commentaire qui
 * expliquait pourquoi un panneau doit avoir un point de tabulation etait
 * recopie six fois, a l'identique, et le recopier une septieme fois etait le
 * signe que la regle n'etait pas la ou elle devait etre.
 *
 * Les deux pieces sont donc ici, et l'ecran ne garde que le choix de l'onglet
 * courant.
 */

import { useEffect, useRef, type ReactNode } from "react";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { PERMISSION_PAR_ONGLET, TABS, type EtatFacturation, type Tab } from "./contrat";
import { hintRaccourciOnglet } from "./clavier";
import styles from "../admin-dashboard.module.css";

/**
 * Les onglets reellement affichables.
 *
 * Deux filtres, dans cet ordre : ce que le role permet de voir, puis ce que la
 * base permet d'afficher.
 *
 * Le role d'abord parce qu'un onglet interdit se lirait comme une panne. Le
 * registre des comptes de la plateforme exige `superadmin`, et un compte
 * `lecture` qui le verrait cliquerait sur un panneau qui repond 403 : il
* comprendrait que la console est cassee, pas qu'il n'a pas le droit.
 * Les onglets suivent la matrice de permissions explicite par rôle, sans
 * supposer que les rôles spécialisés forment une hiérarchie.
 * Ce module n'a aucune dependance serveur, donc la console peut comparer deux
 * niveaux sans trainner `next/headers` dans son bundle.
 *
 * La facturation ensuite, pour la raison qu'elle donnait deja : la section a
 * repondu que les tables n'existent pas dans cette base, et un onglet qui
 * mraine a un panneau vide n'explique rien. Tant que la section n'a pas ete
 * lue, l'onglet reste visible : le cacher pendant la lecture ferait disparaitre
 * puis revenir un onglet sous le curseur, et l'operateur enverrait un message
 * sur un panneau qu'il n'a jamais ouvert.
 */
export function ongletsVisibles(facturation: EtatFacturation, role: NiveauAdministration) {
  const autorises = TABS.filter((item) => {
    const permission = PERMISSION_PAR_ONGLET[item.id];
    if ((role as any) === "superadmin") return true;
    return !permission || roleAutorisePermission(role, permission);
  });
  if (facturation === "absente") {
    return autorises.filter((item) => item.id !== "billing");
  }
  return autorises;
}

/**
 * La navigation aux fleches du jeu d'onglets, comme l'exige le motif ARIA.
 *
 * Les touches promises sont les quatre directions et `Origine`/`Fin`, plus
 * `Entree` et `Espace` pour l'activation. Les fleches font les trois choses
 * attendues : elles activent, elles deplacent le focus, et elles bouclent — la
 * derniere fleche ramene au premier onglet, ce qui evite d'etre bloque en fin
 * de liste.
 *
 * `preventDefault` est indispensable : sans lui, la fleche droite fait aussi
 * defiler la page, et la touche Espace fait defiler puis active — le comportement
 * par defaut d'un `<button>`, qui n'a de sens que pour un bouton isole.
 */
export function NavigationOnglets({
  onglet,
  facturation,
  role,
  onChange,
}: {
  onglet: Tab;
  facturation: EtatFacturation;
  role: NiveauAdministration;
  onChange: (onglet: Tab) => void;
}) {
  // Les boutons d'onglet, indexes par identifiant, pour la navigation aux
  // fleches. Une `Map` et non un tableau : un `useRef` qui recoit une fonction
  // de rappel est vide puis re-rempli a chaque rendu, et un tableau construit a
  // partir de `TABS` chaque fois donnerait un tableau neuf a chaque fois, donc
  // une dependance d'effet qui ne se stabilise jamais.
  const boutons = useRef(new Map<Tab, HTMLButtonElement>());

  useEffect(() => {
    boutons.current.get(onglet)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [onglet]);

  function surTouche(evenement: React.KeyboardEvent<HTMLDivElement>) {
    const touches = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];
    if (!touches.includes(evenement.key)) return;

    const visibles = ongletsVisibles(facturation, role);
    const position = visibles.findIndex((item) => item.id === onglet);
    if (position < 0) return;

    let cible = position;
    if (evenement.key === "Home") cible = 0;
    else if (evenement.key === "End") cible = visibles.length - 1;
    else if (evenement.key === "ArrowRight" || evenement.key === "ArrowDown") cible = (position + 1) % visibles.length;
    else cible = (position - 1 + visibles.length) % visibles.length;

    evenement.preventDefault();
    const suivant = visibles[cible];
    onChange(suivant.id);
    boutons.current.get(suivant.id)?.focus();
  }

  const visibles = ongletsVisibles(facturation, role);
  const groupes = [...new Set(visibles.map((item) => item.group))];
  // La position dans la liste affichee vaut « Alt + suivant » : c'est la
  // position qui compte, pas l'adresse dans TABS, parce qu'un role ne voit pas
  // tous les onglets declares.
  const positions = new Map(visibles.map((item, position) => [item.id, position]));

  return (
    <div className="tabs" role="tablist" aria-label="Sections du centre de contrôle" onKeyDown={surTouche}>
      {groupes.map((groupe) => (
        <div key={groupe} className={styles.groupeOnglets} role="group" aria-label={groupe}>
          <span className={styles.libelleGroupeOnglets} aria-hidden="true">{groupe}</span>
          {visibles.filter((item) => item.group === groupe).map((item) => (
            <button
              key={item.id}
              id={`onglet-${item.id}`}
              type="button"
              role="tab"
              aria-selected={onglet === item.id}
              aria-controls={`panneau-${item.id}`}
              tabIndex={onglet === item.id ? 0 : -1}
              className={onglet === item.id ? "active" : ""}
              title={(() => {
                const hint = hintRaccourciOnglet(positions.get(item.id) ?? Infinity);
                return hint ? `${item.label} (${hint})` : item.label;
              })()}
              ref={(bouton) => {
                if (bouton) boutons.current.set(item.id, bouton);
                else boutons.current.delete(item.id);
              }}
              onClick={() => onChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Le contenu d'un onglet.
 *
 * `tabIndex={0}` rend le panneau atteignable par Tab. Un panneau sans point de
 * tabulation est saute : la personne qui vient de changer d'onglet avec la
 * fleche se retrouve ailleurs, sans jamais passer par le contenu qu'elle vient
 * d'ouvrir.
 *
 * L'anneau de focus est conserve — `outline: none` le supprimerait, et l'onglet
 * actif ne serait plus identifiable au clavier.
 */
export function PanneauOnglet({
  id,
  occupe,
  children,
}: {
  id: Tab;
  occupe: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className="panneau"
      id={`panneau-${id}`}
      role="tabpanel"
      aria-labelledby={`onglet-${id}`}
      tabIndex={0}
      aria-busy={occupe}>
      <div className="panel-contenu">{children}</div>
    </section>
  );
}
