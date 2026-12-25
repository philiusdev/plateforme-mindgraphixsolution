"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement } from "react";

import type { Ton } from "./tableau";

/**
 * Boite de confirmation modale.
 *
 * Les suppressions passaient par `window.confirm()` : bloquee par certains
 * navigateurs, jamais Restatee par un lecteur d'ecran, et le focus y restait
 * prisonnier sans que rien ne l'annonce. Ici la boite porte son titre et sa
 * description (`aria-labelledby` / `aria-describedby`), prend le focus a
 * l'ouverture, le rend au declencheur a la fermeture, et surtout le RETIENT :
 * Tab et Maj+Tab bouclent entre ses seuls controles.
 *
 * Deux protections, deux raisons. Le decor ferme la boite, parce qu'un voile
 * sombre sous une question n'est pas une annulation implicite mais un
 * accident. Et pendant que l'action est en cours (`enCours`), tout ce qui
 * fermerait la boite est neutralise : annuler au milieu d'une ecriture
 * laisserait l'ecran dans un etat ou l'agent ne sait plus s'il a ecrit.
 */

const SELECTEUR_FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Confirmation({
  ouvert,
  titre,
  description,
  libelleConfirmer = "Confirmer",
  ton = "neutre",
  saisieRequise,
  options,
  selectMotif,
  apercu,
  enCours = false,
  onConfirmer,
  onAnnuler,
}: {
  ouvert: boolean;
  titre: string;
  description?: string;
  libelleConfirmer?: string;
  ton?: Ton;
  saisieRequise?: { libelle: string; valeur: string };
  options?: { id: string; libelle: string; coche?: boolean; groupe?: string }[];
  selectMotif?: { libelle: string; options: { id: string; libelle: string }[]; libelleCommentaire?: string };
  apercu?: { libelle: string; lignes: (string | null)[]; enChargement?: boolean };
  enCours?: boolean;
  onConfirmer: (options?: Record<string, boolean>, motif?: string, commentaire?: string) => void;
  onAnnuler: () => void;
}): ReactElement | null {
  const idTitre = useId();
  const idDescription = useId();
  const idSaisie = useId();
  const idMotif = useId();
  const idCommentaire = useId();
  const refBoite = useRef<HTMLDivElement>(null);
  const confirmationPrise = useRef(false);
  const [etatOptions, setEtatOptions] = useState<{
    demande: typeof options;
    valeurs: Record<string, boolean>;
  }>({ demande: undefined, valeurs: {} });
  const [etatSaisie, setEtatSaisie] = useState<{ demande: typeof saisieRequise; valeur: string }>({
    demande: undefined,
    valeur: "",
  });
  const [etatMotif, setEtatMotif] = useState<{ demande: typeof selectMotif; valeur: string }>({
    demande: undefined,
    valeur: "",
  });
  const [commentaire, setCommentaire] = useState<{ demande: typeof selectMotif; valeur: string }>({
    demande: undefined,
    valeur: "",
  });
  const motif = ouvert && etatMotif.demande === selectMotif ? etatMotif.valeur : "";
  const commentaireActif = ouvert && commentaire.demande === selectMotif ? commentaire.valeur : "";
  const saisie = ouvert && etatSaisie.demande === saisieRequise ? etatSaisie.valeur : "";

  const valeursInitiales = Object.fromEntries((options ?? []).map((option) => [option.id, option.coche === true]));
  const valeursOptions = etatOptions.demande === options ? etatOptions.valeurs : valeursInitiales;

  function changerOption(id: string, coche: boolean) {
    const option = options?.find((entree) => entree.id === id);
    const nouvelles = { ...valeursOptions, [id]: coche };
    if (coche && option?.groupe) {
      for (const entree of options ?? []) {
        if (entree.id !== id && entree.groupe === option.groupe) nouvelles[entree.id] = false;
      }
    }
    setEtatOptions({ demande: options, valeurs: nouvelles });
  }

  // Le declencheur est capture a l'ouverture, pas fourni par le parent : il
  // n'existe pas encore quand le composant est monte.
  useEffect(() => {
    if (!ouvert) {
      confirmationPrise.current = false;
      return;
    }
    confirmationPrise.current = false;
    const declencheur = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const boite = refBoite.current;
    boite?.focus();
    return () => {
      if (declencheur && document.contains(declencheur)) declencheur.focus();
    };
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const overflowPrecedent = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflowPrecedent;
    };
  }, [ouvert]);

  // Le focus ne doit pas pouvoir se poser derriere la boite.
  useEffect(() => {
    if (!ouvert) return;
    const boite = refBoite.current;
    if (!boite) return;
    function piegerFocus(evenement: KeyboardEvent) {
      if (evenement.key !== "Tab") return;
      const focalisables = Array.from(boite!.querySelectorAll<HTMLElement>(SELECTEUR_FOCUSABLE));
      if (focalisables.length === 0) {
        evenement.preventDefault();
        boite!.focus();
        return;
      }
      const premier = focalisables[0];
      const dernier = focalisables[focalisables.length - 1];
      const actif = document.activeElement;
      if (evenement.shiftKey && (actif === premier || actif === boite)) {
        evenement.preventDefault();
        dernier.focus();
      } else if (!evenement.shiftKey && actif === dernier) {
        evenement.preventDefault();
        premier.focus();
      } else if (actif && !boite!.contains(actif)) {
        evenement.preventDefault();
        premier.focus();
      }
    }
    boite.addEventListener("keydown", piegerFocus);
    return () => boite.removeEventListener("keydown", piegerFocus);
  }, [ouvert]);

  // Le decor ne ferme pas la boite tant que l'ecriture est en cours : c'est la
  // seule sortie de secours de l'agent, elle ne doit pas disparaitre sous lui.
  useEffect(() => {
    if (!ouvert || enCours) return;
    function surEchap(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        evenement.preventDefault();
        onAnnuler();
      }
    }
    document.addEventListener("keydown", surEchap);
    return () => document.removeEventListener("keydown", surEchap);
  }, [ouvert, enCours, onAnnuler]);

  if (!ouvert) return null;

  return (
    <div className="ui-voile" onClick={enCours ? undefined : onAnnuler}>
      <div
        ref={refBoite}
        className="ui-boite"
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        aria-describedby={description ? idDescription : undefined}
        tabIndex={-1}
        onClick={(evenement) => evenement.stopPropagation()}>
        <h2 id={idTitre} className="ui-boite-titre">
          {titre}
        </h2>
        {description ? (
          <p id={idDescription} className="muted ui-boite-description">
            {description}
          </p>
        ) : null}
        {apercu ? (
          <div className="ui-boite-options" aria-label={apercu.libelle}>
            <p className="muted" style={{ margin: "0 0 0.25rem" }}>{apercu.libelle}</p>
            <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
              {apercu.enChargement ? (
                <li className="muted">Chargement de l’inventaire…</li>
              ) : apercu.lignes.length === 0 ? (
                <li className="muted">Aucune URL publique trouvée pour ce site.</li>
              ) : (
                apercu.lignes.slice(0, 25).map((ligne) => (
                  <li key={ligne} style={{ fontFamily: "monospace", fontSize: "0.85em" }}>{ligne}</li>
                ))
              )}
            </ul>
          </div>
        ) : null}
        {selectMotif ? (
          <>
          <label className="ui-boite-description" htmlFor={idMotif}>
            <span>{selectMotif.libelle}</span>
            <select
              id={idMotif}
              value={motif}
              disabled={enCours}
              onChange={(evenement) => setEtatMotif({ demande: selectMotif, valeur: evenement.target.value })}>
              <option value="">Choisir…</option>
              {selectMotif.options.map((option) => (
                <option key={option.id} value={option.id}>{option.libelle}</option>
              ))}
            </select>
          </label>
            {selectMotif.libelleCommentaire !== undefined ? (
              <label className="ui-boite-description" htmlFor={idCommentaire} style={{ marginTop: "0.5rem" }}>
                <span>{selectMotif.libelleCommentaire}</span>
                <input
                  id={idCommentaire}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={300}
                  value={commentaireActif}
                  onChange={(evenement) => setCommentaire({ demande: selectMotif, valeur: evenement.target.value })}
                />
              </label>
            ) : null}
          </>
        ) : null}
        {saisieRequise ? (
          <label className="ui-boite-description" htmlFor={idSaisie}>
            <span>{saisieRequise.libelle}</span>
            <input
              id={idSaisie}
              autoComplete="off"
              spellCheck={false}
              value={saisie}
              onChange={(evenement) => setEtatSaisie({ demande: saisieRequise, valeur: evenement.target.value })}
            />
          </label>
        ) : null}
        {options?.length ? (
          <fieldset className="ui-boite-options" disabled={enCours}>
            <legend>Options de l’opération</legend>
            {options.map((option) => (
              <label key={option.id} className="ui-boite-option">
                <input
                  type="checkbox"
                  checked={valeursOptions[option.id] === true}
                  onChange={(evenement) => changerOption(option.id, evenement.target.checked)}
                />
                <span>{option.libelle}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <div className="ui-boite-actions">
          <button type="button" className="ui-bouton-fantome" onClick={onAnnuler} disabled={enCours}>
            Annuler
          </button>
          <button
            type="button"
            className={ton === "rouge" ? "ui-bouton-danger" : "ui-bouton"}
            onClick={() => {
              if (confirmationPrise.current) return;
              confirmationPrise.current = true;
              onConfirmer(valeursOptions, motif || undefined, commentaireActif || undefined);
            }}
            disabled={
              enCours
              || (saisieRequise !== undefined && saisie !== saisieRequise.valeur)
              || (selectMotif !== undefined && motif === "")
            }
            aria-busy={enCours || undefined}>
            {enCours ? `${libelleConfirmer}…` : libelleConfirmer}
          </button>
        </div>
      </div>
    </div>
  );
}
