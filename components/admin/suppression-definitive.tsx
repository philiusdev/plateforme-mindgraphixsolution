"use client";

import { useEffect, useId, useRef, useState } from "react";

import styles from "./panneau-sites.module.css";

type Props = {
  ouvert: boolean;
  type: "site" | "tenant";
  nom: string;
  onFermer: () => void;
  onConfirmer: (confirmation: string) => Promise<boolean>;
};

/**
 * Double confirmation d'une suppression irreversible.
 *
 * La premiere etape demande de recopier le nom exact et de cocher une case ;
 * la seconde ne s'ouvre qu'apres, et c'est elle qui appelle la route. Deux
 * clics suffisent a supprimer un site, mais pas deux clics distraits : le nom
 * est une barriere, la case en est une seconde, et l'appel final en est une
 * troisieme. Le serveur revalide le nom de son cote.
 */
export function SuppressionDefinitive({ ouvert, type, nom, onFermer, onConfirmer }: Props) {
  const [etape, setEtape] = useState<1 | 2>(1);
  const [saisie, setSaisie] = useState("");
  const [reconnu, setReconnu] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);
  const idTitre = useId();

  /**
   * Le parent remonte ce dialogue avec une cle par cible : fermer puis rouvrir
   * repart donc d'un etat neuf sans remise a zero synchrone dans un effet.
   * Ici, seul le focus initial reste, et il s'applique au montage.
   */
  useEffect(() => {
    if (!ouvert) return;
    const frame = requestAnimationFrame(() => champ.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert || enCours) return;
    function surEchap(evenement: KeyboardEvent) {
      if (evenement.key !== "Escape") return;
      evenement.preventDefault();
      onFermer();
    }
    document.addEventListener("keydown", surEchap);
    return () => document.removeEventListener("keydown", surEchap);
  }, [ouvert, enCours, onFermer]);

  if (!ouvert) return null;

  const saisieValide = saisie.trim() === nom.trim() && nom.trim().length > 0;
  const peutContinuer = saisieValide && reconnu;
  const cible = type === "site" ? "ce site" : "cet espace client";

  async function supprimer() {
    if (enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      if (!(await onConfirmer(saisie))) {
        setErreur("La suppression n’a pas abouti. Lisez le message affiché en haut du tableau de bord puis réessayez.");
      }
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className={styles.modalOverlay} onClick={enCours ? undefined : onFermer}>
      <div
        className={styles.modalSuppression}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        onClick={(evenement) => evenement.stopPropagation()}>
        <div className={styles.modalEnteteDanger}>
          <div className={styles.iconeDanger} aria-hidden="true">!</div>
          <div className={styles.modalEnteteTexte}>
            <h3 id={idTitre}>
              {etape === 1 ? `Supprimer ${cible} ?` : "Dernière confirmation"}
            </h3>
            <p>
              {etape === 1
                ? `« ${nom} » sera effacé définitivement de la plateforme.`
                : `Vous êtes sur le point de supprimer « ${nom} » sans possibilité de retour.`}
            </p>
          </div>
        </div>

        <div className={styles.modalCorpsDanger}>
          {etape === 1 ? (
            <>
              <p style={{ margin: 0 }}>
                {type === "site"
                  ? "Les identifiants, tickets, déploiements, webhooks et jobs liés à ce site seront supprimés. Les dépôts GitHub et les projets Vercel ne sont pas supprimés par cette action."
                  : "Les membres rattachés à cet espace seront retirés. Un espace qui porte encore des sites, un abonnement ou des factures ne peut pas être supprimé : utilisez l’archivage dans ce cas."}
              </p>
              <p style={{ margin: 0 }}>
                Pour continuer, recopiez le nom exact <strong>{nom}</strong>.
              </p>
              <input
                ref={champ}
                type="text"
                value={saisie}
                onChange={(evenement) => setSaisie(evenement.target.value)}
                placeholder={nom}
                aria-label={`Recopiez le nom ${nom}`}
                autoComplete="off"
                disabled={enCours}
              />
              <div className={styles.optionsNettoyage}>
                <label className={styles.optionNettoyageLabel}>
                  <input
                    type="checkbox"
                    checked={reconnu}
                    onChange={(evenement) => setReconnu(evenement.target.checked)}
                    disabled={enCours}
                  />
                  Je comprends que cette suppression est irréversible.
                </label>
              </div>
              {erreur && <p className="notice warning" role="alert">{erreur}</p>}
            </>
          ) : (
            <>
              <p style={{ margin: 0 }}>
                La suppression de <strong>« {nom} »</strong> est irréversible. Les identifiants et
                l’historique liés ne pourront pas être restaurés depuis la console.
              </p>
              <p style={{ margin: 0 }}>
                {type === "site"
                  ? "Archivez plutôt le site si vous souhaitez seulement couper son accès en conservant ses données."
                  : "Archivez plutôt l’espace si vous souhaitez seulement couper les accès en conservant ses données."}
              </p>
            </>
          )}
        </div>

        <div className={styles.modalPiedDanger}>
          <button
            className={styles.boutonAnnuler}
            type="button"
            onClick={etape === 1 ? onFermer : () => setEtape(1)}
            disabled={enCours}>
            {etape === 1 ? "Annuler" : "Retour"}
          </button>
          {etape === 1 ? (
            <button
              className={styles.boutonSupprimerConfirmer}
              type="button"
              onClick={() => setEtape(2)}
              disabled={!peutContinuer || enCours}>
              Continuer
            </button>
          ) : (
            <button
              className={styles.boutonSupprimerConfirmer}
              type="button"
              onClick={() => void supprimer()}
              disabled={enCours}
              aria-busy={enCours || undefined}>
              {enCours ? "Suppression…" : "Supprimer définitivement"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
