/**
 * Onglet « Annonces ».
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Publier une annonce et la lire sont deux gestes qui n'ont rien en commun, mais
 * qui occupaient la meme colonne du composant d'ecran, a cote des sept autres.
 * Le formulaire lui-meme est le seul endroit du tableau de bord ou l'on saisit du
 * texte libre : son etat local — trois champs, deux a vider apres publication —
 * n'a aucune raison d'etre porte par l'ecran, qui ne connait ni le titre d'une
 * annonce ni son importance.
 *
 * La suppression, elle, merite une boite de confirmation : une annonce s'adresse a
 * tous les clients connectes, et une phrase tapee en trois secondes se supprime
 * aussi facilement qu'elle s'ecrit. L'ancien `window.confirm` etait la seule
 * confirmation de l'ecran, et il disparait au profit de la primitive.
 */

import { Badge, EtatVide } from "@/components/ui";
import { useState } from "react";

import { displayDate } from "./affichage";
import { ETIQUETTE_IMPORTANCE, type Announcement } from "./contrat";
import type { DemandeConfirmation } from "./etats";

/** Ce que le formulaire transmet. Les trois champs, rien de plus. */
export type BrouillonAnnonce = { titre: string; corps: string; importance: Announcement["severity"] };

export function PanneauAnnonces({
  annonces,
  chargement,
  busy,
  onPublier,
  onSupprimer,
  confirmer,
}: {
  annonces: Announcement[];
  chargement: boolean;
  busy: boolean;
  /** Rend `true` quand l'annonce a ete publiee : le formulaire ne se vide qu'alors. */
  onPublier: (brouillon: BrouillonAnnonce) => Promise<boolean>;
  onSupprimer: (annonce: Announcement) => Promise<boolean>;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const [titre, setTitre] = useState("");
  const [corps, setCorps] = useState("");
  const [importance, setImportance] = useState<Announcement["severity"]>("info");

  /**
   * Supprimer passe par la boite, qui execute.
   *
   * La demande porte l'annonce, pas son identifiant : c'est ce qui permet au
   * titre de l'annonce de nommer l'annonce dans la question — une confirmation
   * « Supprimer ? » se repond « oui » sans etre lue.
   */
  function demanderSuppression(annonce: Announcement) {
    confirmer({
      titre: `Supprimer l’annonce « ${annonce.title} » ?`,
      description:
        "Elle disparaît pour tous les clients connectés, et son retrait ne peut pas s’annoncer lui-même.",
      libelleConfirmer: "Supprimer",
      ton: "rouge",
      action: () => onSupprimer(annonce),
    });
  }

  return (
    <section className="support-grid">
      <article className="panel">
        <h2>Publier une annonce</h2>
        <p className="muted">L’annonce sera visible par les deux boutiques connectées.</p>
        <form
          className="stack"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            void onPublier({ titre, corps, importance }).then((publiee) => {
              // Le formulaire ne se vide qu'une fois l'ecriture acceptee : le vider
              // avant reviendrait a perdre un texte retape apres une erreur.
              if (!publiee) return;
              setTitre("");
              setCorps("");
              setImportance("info");
            });
          }}>
          <label htmlFor="annonce-titre">Titre</label>
          <input
            id="annonce-titre"
            required
            minLength={3}
            maxLength={160}
            value={titre}
            onChange={(evenement) => setTitre(evenement.target.value)}
          />
          <label htmlFor="annonce-corps">Message</label>
          <textarea
            id="annonce-corps"
            required
            minLength={3}
            maxLength={4000}
            rows={5}
            value={corps}
            onChange={(evenement) => setCorps(evenement.target.value)}
          />
          <label htmlFor="annonce-importance">Importance</label>
          <select
            id="annonce-importance"
            value={importance}
            onChange={(evenement) => setImportance(evenement.target.value as Announcement["severity"])}>
            <option value="info">Information</option>
            <option value="warning">À surveiller</option>
            <option value="critical">Urgent</option>
          </select>
          <button disabled={busy} type="submit">Publier aux boutiques</button>
        </form>
      </article>

      <article className="panel">
        <h2>Annonces publiées</h2>

        {chargement ? (
          <p className="muted" role="status">Chargement des annonces…</p>
        ) : (
          annonces.map((annonce) => (
            <div className="record" key={annonce.id}>
              <div className="record-title">
                <strong>{annonce.title}</strong>
                <Badge ton={annonce.severity === "critical" ? "rouge" : annonce.severity === "warning" ? "orange" : "neutre"}>
                  {ETIQUETTE_IMPORTANCE[annonce.severity]}
                </Badge>
              </div>
              <p>{annonce.body}</p>
              <small>
                {displayDate(annonce.starts_at)}
                {annonce.ends_at ? ` · Fin ${displayDate(annonce.ends_at)}` : ""}
              </small>
              <button
                className="text-button danger"
                disabled={busy}
                onClick={() => demanderSuppression(annonce)}>
                Supprimer
              </button>
            </div>
          ))
        )}

        {!chargement && !annonces.length ? (
          <EtatVide
            titre="Aucune annonce publiée."
            description="Les boutiques connectées ne voient que les annonces publiées ici.">
            <a className="button-secondary" href="#annonce-titre">Écrire la première annonce</a>
          </EtatVide>
        ) : null}
      </article>
    </section>
  );
}