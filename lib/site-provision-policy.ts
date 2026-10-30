import { nomProjetSite } from "@/lib/site-naming";

export function adresseCompatibleAvecProjet(url: string | null, nomSite: string): boolean {
  if (!url) return true;

  const nomProjet = nomProjetSite(nomSite);
  if (!nomProjet) return false;

  try {
    const adresse = new URL(url);
    return (
      adresse.protocol === "https:" &&
      !adresse.username &&
      !adresse.password &&
      adresse.pathname === "/" &&
      !adresse.search &&
      !adresse.hash &&
      adresse.origin === `https://${nomProjet}.vercel.app`
    );
  } catch {
    return false;
  }
}
