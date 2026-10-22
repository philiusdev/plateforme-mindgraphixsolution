import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";

import { AdminDashboard } from "@/components/admin-dashboard";
import { estAdministrateurPlateforme } from "@/lib/platform-admin-auth";
import { creerClientServeur } from "@/lib/supabase/server";

async function adminConnecte(): Promise<string | null> {
  const cookieStore = await cookies();
  if (!cookieStore.getAll().length) return null;

  // Le client serveur lit les memes cookies que la route `/api/admin`, donc
  // l'ecran et l'API ne peuvent pas diverger sur l'identite reellement connectee.
  const supabase = await creerClientServeur();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email) return null;

  // Meme regle que `/api/admin` : seul le registre `public.platform_admins`
  // accorde un acces administrateur.
  const autorise = await estAdministrateurPlateforme(supabase, data.user.email);
  return autorise ? data.user.email.trim().toLowerCase() : null;
}

export default async function Page() {
  const email = await adminConnecte();
  if (!email) redirect("/connexion");
  // La console est un outil interne : elle n'a pas d'adresse publique.
  // La page d'accueil marketing qui occupait cette route a ete retiree —
  // elle ne s'adressait qu'a un public qui n'existe pas.
  return <AdminDashboard />;
}
