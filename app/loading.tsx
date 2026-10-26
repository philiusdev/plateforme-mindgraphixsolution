import { Squelette } from "@/components/ui";

export default function Chargement() {
  return (
    <main className="dashboard" id="contenu" aria-busy="true" role="main">
      <section className="panneau panneau--seule">
        <div className="panel-contenu">
          <Squelette lignes={6} colonnes={3} />
        </div>
      </section>
    </main>
  );
}