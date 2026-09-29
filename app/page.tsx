import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";

import { AdminDashboard } from "@/components/admin-dashboard";
import { estAdministrateurPlateforme } from "@/lib/platform-admin-auth";

async function adminConnecte(): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cleAnonyme = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !cleAnonyme) return null;

  const cookieStore = await cookies();
  const supabase = createClient(url, cleAnonyme, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { cookie: cookieStore.toString() } },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  // Meme regle que /api/admin : le registre public.platform_admins, avec
  // MGS_ADMIN_EMAIL en secours.
  const autorise = await estAdministrateurPlateforme(supabase, data.user.email);
  return autorise ? data.user.email!.trim().toLowerCase() : null;
}

export default async function Page() {
  const email = await adminConnecte();
  if (!email) redirect("/connexion");
  return <AdminDashboard />;
}
