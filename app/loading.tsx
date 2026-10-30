import { ChargementConsole } from "@/components/ui";

export default function Chargement() {
  return (
    <main className="auth-shell" id="contenu" aria-busy="true" style={{ padding: 0 }}>
      <ChargementConsole
        variante="plein"
        titre="Chargement du centre de contrôle"
        description="Nous préparons les données de votre plateforme."
        detail="MindGraphixSolution · Espace privé"
      />
    </main>
  );
}
