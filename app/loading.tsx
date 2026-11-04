import { ChargementConsole } from "@/components/ui/chargement-console";

export default function Chargement() {
  return (
    <main className="chargement-route" id="contenu" aria-busy="true">
      <ChargementConsole
        variante="plein"
        titre="Préparation de votre espace"
        description="Chargement sécurisé du centre de contrôle…"
        detail="MINDGRAPHIXSOLUTION"
      />
    </main>
  );
}
