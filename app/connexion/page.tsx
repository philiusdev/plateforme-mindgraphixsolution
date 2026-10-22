import Image from "next/image";
import { Suspense } from "react";

import { AdminLoginForm } from "@/components/admin-login-form";

export const metadata = {
  title: "Connexion | Mind Graphix Solution",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="auth-shell" id="contenu">
      <div className="auth-cadre">
        <p className="auth-marque">
          {/* Le meme fichier que la vitrine : le logo n'est pas redessine pour la console. */}
          <Image src="/images/logo-mark.png" alt="" width={36} height={39} priority />
          <span>MindGraphixSolution</span>
        </p>
        <section className="auth-card">
          <h1>Accéder au centre de contrôle</h1>
          <Suspense fallback={<p className="muted">Chargement…</p>}>
            <AdminLoginForm />
          </Suspense>
        </section>
      </div>
    </main>
  );
}
