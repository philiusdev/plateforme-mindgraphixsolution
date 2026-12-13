"use client";

import Link from "next/link";

// Aucun import de feuille ici : les classes de cette page (`.dashboard`,
// `.panneau--seule`, `.panel-contenu`, `.ui-bouton`) vivent dans les
// feuilles partagees du layout racine. Importer `app/console.css` depuis
// ce fichier la chargerait sur toutes les pages du segment racine,
// connexion anonyme comprise.

export default function Introuvable() {
  return (
    <main className="dashboard" id="contenu" role="main">
      <section className="panneau panneau--seule">
        <div className="panel-contenu" style={{ textAlign: "center", padding: "48px 20px" }}>
          <p className="eyebrow">ERREUR 404</p>
          <h1>Cette page n’existe pas</h1>
          <p className="muted" style={{ maxWidth: 420, margin: "0 auto 20px" }}>
            Le lien est peut-être périmé ou a été déplacé. Retournez au centre de contrôle pour
            reprendre votre travail.
          </p>
          <div className="actions" style={{ justifyContent: "center" }}>
            <Link className="ui-bouton" href="/" style={{ minHeight: "44px" }}>
              Retour au centre de contrôle
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}