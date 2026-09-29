import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";

import { AdminDashboard } from "@/components/admin-dashboard";

async function adminConnecte(): Promise<string | null> {
  const emailAdmin = process.env.MGS_ADMIN_EMAIL?.trim().toLowerCase();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cleAnonyme = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!emailAdmin || !url || !cleAnonyme) return null;

  const cookieStore = await cookies();
  const jeton = cookieStore
    .getAll()
    .find((cookie) => /^sb-[a-z0-9]+-auth-token\.\d+$/.test(cookie.name))
    ?.value;
  if (!jeton) return null;

  const supabase = createClient(url, cleAnonyme, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { cookie: cookieStore.toString() } },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const email = data.user.email?.trim().toLowerCase();
  return email === emailAdmin ? email : null;
}

export default async function Page() {
  const email = await adminConnecte();
  if (!email) redirect("/connexion");
  return <AdminDashboard />;
}
