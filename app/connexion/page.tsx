import Image from "next/image";
import { Suspense } from "react";

import { AdminLoginForm } from "@/components/admin-login-form";
import { ChargementConsole } from "@/components/ui/chargement-console";

export const metadata = {
  title: "MGS Center | Mind Graphix Solution",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="auth-shell auth-shell--security" id="contenu">
      <div className="auth-cadre">
        {/* Panneau de marque creme de la vitrine : logo et libelle existants,
            aucune variante claire de l'asset n'est presente dans ce depot,
            le fond creme fixe garde le logo encre lisible dans les deux
            themes. La baseline reprend la phrase deja affichee sur cette
            page. */}
        <div className="auth-panneau-marque">
          <p className="auth-marque">
            {/* Le meme fichier que la vitrine : le logo n'est pas redessine pour la console. */}
            <Image src="/images/logo-mark.png" alt="" width={72} height={78} priority />
            <span>Mind Graphix Solution</span>
          </p>
          <p className="auth-panneau-baseline">Vous recevrez un lien de connexion sécurisé par e-mail.</p>
        </div>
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
      </div>
    </main>
  );
}
