/**
 * Une seule porte pour la regle « ce projet est protege » : ni l'archivage,
 * ni la suppression definitive, ni la suspension d'espace ne doivent pouvoir
 * agir sur la plateforme elle-meme ou sur la vitrine publique.
 *
 * Trois sources, une seule reponse :
 *   1. le nom du projet en dur dans la migration 202611160001
 *      (`plateforme-mindgraphixsolution`, `site-vitrine-mindgraphixsolution`),
 *   2. la table `public.protected_projects` (ajout manuel audite),
 *   3. la variable d'environnement `MGS_PROTECTED_PROJECTS` (secours ops).
 *
 * Si la lecture de la table echoue, la suspension est REFUSEE : c'est le sens
 * du mot fail-closed. Un projet critique ne doit pas etre protege
 * "quand la base repond".
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const NOMS_PROTEGES_PAR_DEFAUT = ["plateforme-mindgraphixsolution", "site-vitrine-mindgraphixsolution"];

export async function nomsProjetsProteges(
  admin: SupabaseClient,
): Promise<Set<string>> {
  const noms = new Set(NOMS_PROTEGES_PAR_DEFAUT.map((nom) => nom.toLowerCase()));
  const depuisEnv = (process.env.MGS_PROTECTED_PROJECTS ?? "")
    .split(",")
    .map((entree) => entree.trim().toLowerCase())
    .filter(Boolean);
  for (const nom of depuisEnv) noms.add(nom);

  const { data, error } = await admin.from("protected_projects").select("project_name");
  if (error) {
    console.error("[mgs-admin-sites] Lecture de la liste des projets proteges impossible.", error.message);
    throw new Error("La liste des projets proteges n'a pas pu etre lue. L'operation est refusee.");
  }
  for (const ligne of data ?? []) {
    const nom = typeof ligne?.project_name === "string" ? ligne.project_name.toLowerCase() : null;
    if (nom) noms.add(nom);
  }
  return noms;
}

/** true si ce site doit echapper a toute suspension et suppression. */
export async function siteEstProtege(
  admin: SupabaseClient,
  site: { protected?: boolean | null; url?: string | null; vercel_project_name?: string | null },
  nomProjetVercel?: string | null,
): Promise<boolean> {
  if (site.protected === true) return true;
  const noms = [site.vercel_project_name, nomProjetVercel]
    .map((nom) => (typeof nom === "string" ? nom.trim().toLowerCase() : ""))
    .filter(Boolean);
  if (noms.length === 0) return false;
  const proteges = await nomsProjetsProteges(admin);
  return noms.some((nom) => proteges.has(nom));
}
