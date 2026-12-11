import Image from "next/image";
import { Suspense } from "react";

import { AdminLoginForm } from "@/components/admin-login-form";
import { ConnexionEspaceClient } from "@/components/espace-client/connexion-espace-client";
import { ChargementConsole } from "@/components/ui/chargement-console";

export const metadata = {
  title: "MGS Center | Mind Graphix Solution",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="auth-shell auth-shell--security" id="contenu">
      <div className="auth-cadre">
        <p className="auth-marque">
          {/* Le meme fichier que la vitrine : le logo n'est pas redessine pour la console. */}
          <Image src="/images/logo-mark.png" alt="" width={36} height={39} priority />
          <span>MindGraphixSolution</span>
        </p>
        <section className="auth-card">
          <h1>MGS Center</h1>
          <Suspense
            fallback={
              <ChargementConsole
                variante="compact"
                titre="Préparation du poste de connexion"
                description="Vérification du lien sécurisé…"
              />
            }>
            <AdminLoginForm />
          </Suspense>
        </section>
        <section className="auth-card" aria-labelledby="titre-espace-client">
          <h2 id="titre-espace-client">Espace client</h2>
          <ConnexionEspaceClient />
        </section>
      </div>
    </main>
  );
}
