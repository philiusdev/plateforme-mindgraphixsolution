import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { AdminDashboard } from "@/components/admin-dashboard";
import {
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
} from "@/lib/admin-session-idle";
import { verifierSessionAdministrateur } from "@/lib/mgs-api/admin-auth";
import { entetesDepuisCookies } from "@/lib/mgs-api/server";

/**
 * Verifie la session de console aupres de `mgs-vps`.
 *
 * L'API est la seule autorite : elle verifie la signature Better Auth, la
 * marque TOTP et le role du registre. La page ne lit plus aucun cookie
 * Supabase et ne duplique plus la politique de second facteur.
 */
async function adminConnecte(): Promise<string | null> {
  const cookieStore = await cookies();
  if (!cookieStore.getAll().length) return null;

  const resultat = await verifierSessionAdministrateur(
    entetesDepuisCookies(cookieStore.getAll()),
  );
  if (!resultat.ok) return null;

  // Better Auth peut garder une session 30 jours ; la console conserve sa
  // fenetre d'inactivite d'une heure. La preuve est signee et liee a l'adresse.
  const activite = cookieStore.get(NOM_COOKIE_ACTIVITE)?.value;
  if (!activiteRecente(activite, resultat.email)) return null;

  return resultat.email;
}

export default async function Page() {
  const email = await adminConnecte();
  if (!email) redirect("/connexion");
  // La console est un outil interne : elle n'a pas d'adresse publique.
  return <AdminDashboard />;
}
