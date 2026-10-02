import { NextResponse } from "next/server";
import { z } from "zod";

import { estAdministrateurPlateforme } from "@/lib/platform-admin-auth";
import { creerClientServeur } from "@/lib/supabase/server";

/**
 * Repli par mot de passe.
 *
 * ---------------------------------------------------------------------------
-- POURQUOI CE CHEMIN EXISTE
 * ---------------------------------------------------------------------------
 * Le lien de connexion est le seul moyen d'entrer, et il depend entierement de
 * l'envoi d'email. Le projet a passe des semaines inaccessible pour cette
 * raison : le SMTP etait casse, donc aucun lien, donc aucune session. Le
 *portail etait ferme et la seule clef etait dehors, aupres d'un tiers.
 *
 * Ce repli ne remplace pas le lien : c'est un deuxieme moyen d'ouvrir la meme
 * porte, precisement pour que la panne d'un service tiers ne puisse plus
 * verrouiller l'administrateur dehors.
 *
 * ---------------------------------------------------------------------------
-- CE QUE CE CHEMIN NE FAIT PAS
 * ---------------------------------------------------------------------------
 * Il n'ajoute aucun droit. La decision reste `estAdministrateurPlateforme` et le
 * registre `public.platform_admins` : un compte Supabase valide mais absent de
 * ce registre est deconnecte immediatement et recoit le meme refus qu'un email
 * inconnu. Le message est identique dans les deux cas, pour que la reponse ne
 * revele pas quels administrateurs existent.
 *
 * Il ne conserve pas le mot de passe non plus : le hachage et la verification
 * restent a Supabase. Cette table ne compte que des echecs, pour les freiner.
 */

const schema = z.object({
  email: z.string().trim().email("Adresse e-mail invalide.").max(254),
  password: z.string().min(1, "Indiquez votre mot de passe.").max(200),
});

/** Messages volontairement identiques, quels que soient les cas. */
const REFUS = "Identifiants invalides.";

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Identifiants invalides." }, { status: 400 });
  }

  const supabase = await creerClientServeur();
  const email = parsed.data.email.trim().toLowerCase();

  // Le blocage est lu AVANT la verification du mot de passe, sinon un attaquant
  // pourrait continuer a tester des mots de passe pendant le blocage.
  const { data: bloque, error: erreurBloc } = await supabase.rpc("admin_tentatives_reinitialisees", {
    p_email: email,
  });
  if (erreurBloc) {
    // La table de tentatives est indisponible : mieux vaut refuser que laisser
    // une authentification sans limite. Le dire evite qu'un administrateur
    // cherche pendant des heures pourquoi son mot de passe correct est refuse.
    console.error("[mgs-admin] limite de tentatives illisible :", erreurBloc.message);
    return NextResponse.json({ error: "Connexion indisponible. Réessayez dans un instant." }, { status: 503 });
  }
  if (bloque === true) {
    return NextResponse.json(
      { error: "Trop de tentatives. Patientez quelques minutes avant de réessayer." },
      { status: 429 },
    );
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error || !data.user?.email) {
    const { data: restantes } = await supabase.rpc("admin_tentative_echouee", { p_email: email });
    console.error("[mgs-admin] echec de connexion :", error?.message);

    // Le message ne distingue pas « email inconnu », « pas administrateur » et
    // « mot de passe faux » : il ne doit pas aider a trouver un compte valide.
    // Le nombre restant, lui, est utile et ne revele rien — il est identique
    // pour toute adresse.
    const reste = typeof restantes === "number" ? restantes : 0;
    return NextResponse.json(
      {
        error: reste > 0 && reste <= 3 ? `${REFUS} Il vous reste ${reste} essai(s).` : REFUS,
      },
      { status: 401 },
    );
  }

  const autorise = await estAdministrateurPlateforme(supabase, data.user.email);
  if (!autorise) {
    // Le compte est valide mais n'a aucun droit : on ferme immediatement la
    // session que la verification vient d'ouvrir, sinon un compte non
    // administrateur resterait connecte alors que la garde serveur le refuse.
    await supabase.auth.signOut();
    await supabase.rpc("admin_tentative_echouee", { p_email: email });
    return NextResponse.json({ error: REFUS }, { status: 401 });
  }

  await supabase.rpc("admin_tentative_reussie", { p_email: email });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}