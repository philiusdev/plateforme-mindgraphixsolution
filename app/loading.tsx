import { Squelette } from "@/components/ui";

export default function Chargement() {
  return (
    <main id="contenu" aria-busy="true">
      <Squelette lignes={8} colonnes={5} />
    </main>
  );
}
