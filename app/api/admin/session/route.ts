import { NextResponse } from "next/server";

import { creerClientServeur } from "@/lib/supabase/server";

/**
 * Adoption d'une session arrivee dans le fragment de l'URL.
 *
 * Pourquoi cette route existe : un lien de connexion renvoie les jetons apres le
 * `#` — `#access_token=…`. Le fragment n'est JAMAIS transmis au serveur, ni par
 * le navigateur, ni par une redirection. Un Server Component ne peut donc pas le
 * lire, et la garde de la racine ne voit aucun cookie : c'est exactement ce qui
 * faisait que le clic renvoyait a la page de connexion.
 *
 * Il n'existe qu'un seul endroit ou le fragment est lisible : la page qui s'y
 * trouve. Elle appelle cette route, qui pose les jetons en cookies apres les
 * avoir valides aupres de Supabase — un jeton invente est refuse avant d'etre
 * ecrit. Les pages suivantes n'ont plus qu'a lire les cookies.
 */
export async function POST(request: Request) {
  const { access_token, refresh_token } = (await request.json().catch(() => null)) ?? {};

  if (typeof access_token !== "string" || typeof refresh_token !== "string") {
    return NextResponse.json({ error: "Jetons absents." }, { status: 400 });
  }

  const supabase = await creerClientServeur();
  const { data, error } = await supabase.auth.setSession({ access_token, refresh_token });

  if (error || !data.session) {
    console.error("[mgs-admin] session refusee :", error?.message);
    return NextResponse.json({ error: "Lien invalide ou expire." }, { status: 401 });
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
