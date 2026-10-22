import { Suspense } from "react";

import { AdminLoginForm } from "@/components/admin-login-form";

export const metadata = {
  title: "Espace administrateur | Mind Graphix Solution",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="auth-shell" id="contenu">
      <div className="auth-cadre">
        <p className="auth-marque">
          <span className="marque-pastille" aria-hidden="true">M</span>
          <span>MindGraphixSolution</span>
        </p>
        <section className="auth-card">
          <p className="eyebrow">Espace administrateur</p>
          <h1>Accéder au centre de contrôle</h1>
          <p className="muted">Plateforme MGS — accès réservé à l’administrateur principal.</p>
          <Suspense fallback={<p className="muted">Chargement…</p>}>
            <AdminLoginForm />
          </Suspense>
          <nav className="legal-nav" aria-label="Informations légales">
            <a href="https://site-vitrine-mindgraphixsolution.vercel.app/mentions-legales" target="_blank" rel="noopener noreferrer">Mentions légales</a>
            <a href="https://site-vitrine-mindgraphixsolution.vercel.app/confidentialite" target="_blank" rel="noopener noreferrer">Confidentialité</a>
            <a href="https://site-vitrine-mindgraphixsolution.vercel.app/cookies" target="_blank" rel="noopener noreferrer">Cookies</a>
          </nav>
        </section>
      </div>
    </main>
  );
}
