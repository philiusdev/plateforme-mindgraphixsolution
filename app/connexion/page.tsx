import { Suspense } from "react";

import { AdminLoginForm } from "@/components/admin-login-form";

export const metadata = {
  title: "Espace administrateur | Mind Graphix Solution",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <h1>Espace administrateur</h1>
        <p className="muted">Plateforme MGS — accès réservé à l’administrateur principal.</p>
        <Suspense fallback={<p className="muted">Chargement…</p>}>
          <AdminLoginForm />
        </Suspense>
      </section>
    </main>
  );
}
