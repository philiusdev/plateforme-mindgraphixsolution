"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";

import type { Ton } from "./tableau";
import { Badge } from "./badge";
import { dureeAffichage } from "./bandeau-delai";

export { dureeAffichage } from "./bandeau-delai";

/**
 * File de messages — information et alerte.
 *
 * Chaque ecran empilait ses retours d'action dans son coin, avec son propre
 * delai de disparition et son propre role ARIA. Cette file decide des deux, et
 * la decision tient en une phrase : un message qu'on peut rater en continuant
 * a travailler disparait, un message d'erreur reste tant que personne ne l'a
 * efface. Les tons `neutre`, `vert`, `orange` et `bleu` passent donc en
 * `role="status"` (annonce polie, non perturbatrice), le ton `rouge` en
 * `role="alert"` (annonce immediate).
 *
 * Le role suffit a porter la politesse : `role="status"` vaut deja
 * `aria-live="polite"`, et ajouter l'attribut en double n'apporte rien.
 *
 * `id` est un entier, comme dans les listes de messages deja en place dans la
 * console : le contrat des ecrans qui consomment cette file ne change pas.
 */
/**
 * Lien porte par un message, apres son texte.
 *
 * Optionnel et retrocompatible : sans `lien`, le bandeau rend exactement ce
 * qu'il rendait avant. Le primitif ne decide pas quand un lien est present —
 * l'appelant fournit le libelle et la destination, la session expiree se
 * reconnait au centre (`lienSiSessionExpiree` dans step-up).
 */
export type LienBandeau = { libelle: string; href: string };

export type MessageBandeau = { id: number; ton: Ton; texte: string; lien?: LienBandeau };

/** Le ton ne doit jamais se lire par la seule couleur : il est aussi nomme. */
const LIBELLE_TON: Record<Ton, string> = {
  neutre: "Information",
  vert: "Succès",
  orange: "Attention",
  rouge: "Alerte",
  bleu: "Information",
};

/**
 * Un bandeau et son minuteur.
 *
 * Isolé dans son composant pour que son depart soit lie a son `id` et a son ton
 * seulement. Dans le composant parent, le minuteur serait recree a chaque rendu
 * du parent — donc a chaque rechargement de la liste — et un message qui
 * apparaitrait a cote d'une liste qui bouge ne disparaitrait jamais.
 *
 * Le survol et le focus suspendent le depart : un message qui part pendant
 * qu'on le lit, ou pendant qu'on vise sa croix, est un message perdu. Le temps
 * deja ecoule est conserve, la reprise ne recommence pas le compte a zero. La
 * barre du bas montre ce qui reste et s'arrete avec lui.
 */
function Bandeau({ message, onEffacer }: { message: MessageBandeau; onEffacer: (id: number) => void }) {
  const refEffacer = useRef(onEffacer);
  const duree = dureeAffichage(message);
  const restant = useRef(duree);
  const [enPause, setEnPause] = useState(false);

  useEffect(() => {
    refEffacer.current = onEffacer;
  });

  useEffect(() => {
    if (duree <= 0 || enPause) return;
    const debut = Date.now();
    const minuteur = setTimeout(() => refEffacer.current(message.id), restant.current);
    return () => {
      clearTimeout(minuteur);
      restant.current = Math.max(0, restant.current - (Date.now() - debut));
    };
  }, [duree, enPause, message.id]);

  return (
    <div
      className={`ui-bandeau ui-bandeau--${message.ton}`}
      role={message.ton === "rouge" ? "alert" : "status"}
      onMouseEnter={() => setEnPause(true)}
      onMouseLeave={() => setEnPause(false)}
      onFocus={() => setEnPause(true)}
      onBlur={(evenement) => {
        if (!evenement.currentTarget.contains(evenement.relatedTarget as Node | null)) setEnPause(false);
      }}>
      <Badge ton={message.ton}>{LIBELLE_TON[message.ton]}</Badge>
      <span className="ui-bandeau-texte">{message.texte}</span>
      {message.lien ? (
        <a className="ui-bandeau-lien" href={message.lien.href}>
          {message.lien.libelle}
        </a>
      ) : null}
      <button
        type="button"
        className="ui-bandeau-fermer"
        onClick={() => onEffacer(message.id)}
        aria-label="Fermer ce message">
        <span aria-hidden="true">×</span>
      </button>
      {duree > 0 ? (
        <span
          className="ui-bandeau-delai"
          aria-hidden="true"
          data-pause={enPause ? "oui" : undefined}
          style={{ "--ui-bandeau-duree": `${duree}ms` } as CSSProperties}
        />
      ) : null}
    </div>
  );
}

export function FileMessages({
  messages,
  onEffacer,
}: {
  messages: MessageBandeau[];
  onEffacer: (id: number) => void;
}): ReactElement | null {
  if (messages.length === 0) return null;

  return (
    <div className="ui-bandeaux">
      {messages.map((message) => (
        <Bandeau key={message.id} message={message} onEffacer={onEffacer} />
      ))}
    </div>
  );
}
