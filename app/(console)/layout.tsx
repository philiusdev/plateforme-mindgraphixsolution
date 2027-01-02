import "../console.css";
import "@/components/admin/layout/layout.css";

/**
 * Segment authentifie de la racine.
 *
 * Le groupe de routes ne change pas l'adresse : la page rendue ici reste
 * servie sur `/`. Il borne seulement la feuille du tableau de bord
 * (`app/console.css`, importee ci-dessus) au segment qui la rend apres
 * preuve de session : hors de ce segment, la connexion anonyme, la 404 et
 * l'erreur ne la chargent plus. Le layout ne rend aucun element : la
 * coque HTML et le fournisseur de messages restent au layout racine.
 */
export default function ConsoleLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
