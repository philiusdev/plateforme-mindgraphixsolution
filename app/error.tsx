"use client";

import { useEffect } from "react";

// Meme borne que la 404 : aucun import de `app/console.css` depuis ce
// fichier, sinon elle partirait sur la connexion anonyme. Les classes de
// l'ecran d'erreur vivent dans les feuilles partagees du layout racine.

/**
 * Filet de securite du tableau de bord.
 *
 * Il n'existait pas. Sans lui, une exception dans un panneau afficheait la page
 * « This page couldn't load » de Next.js : ni cause, ni onglet, ni donnee
 * concernee. Pour un administrateur, c'est un ecran mort ; pour la personne qui
 * le repare, c'est un rapport de panne inutilisable.
 *
 * Ce fichier ne masque rien et ne pretend rien Reparer. Il affiche le message
 * reel et le nom du fichier ou il s'est produit, ce qui suffit a identifier la
 * cause, et propose de reessayer le rendu. Le bouton « Revenir » utilise
 * `reset` plutot qu'un `router.refresh()` : c'est le re-rendu local qui est
 *ici utile, pas un rechargement complet de la page.
 *
 * Il ne remplace pas les gardes : un panneau qui leve encore doit etre corrige
 * a la source, pas masque ici.
 */
export default function ErreurAdmin({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Console uniquement : l'administrateur n'a pas a voir une trace technique,
    // mais elle doit exister pour etre exploitable.
    console.error("[mgs-admin] Panneau en erreur.", error);
  }, [error]);

  return (
    <main className="dashboard" id="contenu" role="main">
      <section className="panneau panneau--seule">
        <div className="panel-contenu">
          <h1>Cet onglet n’a pas pu s’afficher</h1>
          <p>
            Le reste de la console fonctionne : les autres onglets restent
            accessibles, et rien n’a été modifié.
          </p>
          <p className="muted">
            Cause rapportée : <code>{error.message}</code>
          </p>
          {error.digest ? <p className="muted">Référence : {error.digest}</p> : null}
          <div className="actions">
            <button className="button-secondary" type="button" onClick={reset}>
              Réessayer cet onglet
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}