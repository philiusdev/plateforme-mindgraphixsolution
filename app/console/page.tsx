import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { DashboardRouter } from "@/components/admin/dashboard-router";
import {
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
  sessionDebutDepuisValeur,
} from "@/lib/admin-session-idle";
import {
  URL_ESPACE_CLIENT_VITRINE,
  aiguillageDepuisMe,
  refusSecondFacteurMe,
} from "@/lib/classification-session";
import { verifierSessionAdministrateur } from "@/lib/mgs-api/admin-auth";
import { lireMeMgs, type LectureMe } from "@/lib/mgs-api/me";
import { entetesDepuisCookies } from "@/lib/mgs-api/server";

/**
 * Aiguillage de la console a /console.
 *
 * Identique a la racine mais accessible sur /console pour les liens
 * directs et l'historique de navigation.
 */
async function adminConnecte(): Promise<{
  email: string | null;
  activiteRefusee: boolean;
  secondFacteurRequis: boolean;
  debutSessionMs: number | null;
}> {
  const cookieStore = await cookies();
  if (!cookieStore.getAll().length)
    return { email: null, activiteRefusee: false, secondFacteurRequis: false, debutSessionMs: null };

  const resultat = await verifierSessionAdministrateur(
    entetesDepuisCookies(cookieStore.getAll()),
  );
  if (!resultat.ok)
    return {
      email: null,
      activiteRefusee: false,
      secondFacteurRequis: resultat.code === "DOUBLE_AUTHENTIFICATION_REQUISE",
      debutSessionMs: null,
    };

  const activite = cookieStore.get(NOM_COOKIE_ACTIVITE)?.value;
  if (!activiteRecente(activite, resultat.email))
    return { email: null, activiteRefusee: true, secondFacteurRequis: false, debutSessionMs: null };

  return {
    email: resultat.email,
    activiteRefusee: false,
    secondFacteurRequis: false,
    debutSessionMs: sessionDebutDepuisValeur(activite),
  };
}

async function membreConnecte(): Promise<LectureMe> {
  const cookieStore = await cookies();
  if (!cookieStore.getAll().length)
    return { ok: false, status: 401, message: "Connexion requise.", code: null };

  return lireMeMgs(entetesDepuisCookies(cookieStore.getAll()));
}

export default async function Page() {
  const lecture = await membreConnecte();

  if (refusSecondFacteurMe(lecture)) {
    redirect("/connexion?erreur=second-facteur-requis");
  }

  if (!lecture.ok && lecture.status === 503) {
    redirect("/connexion?erreur=service-indisponible");
  }

  const me = lecture.ok ? lecture.me : null;

  if (me && aiguillageDepuisMe(me) === "plateforme") {
    const admin = await adminConnecte();
    if (!admin.email) {
      if (admin.secondFacteurRequis) redirect("/connexion?erreur=second-facteur-requis");
      redirect(admin.activiteRefusee ? "/connexion?erreur=session-expiree" : "/connexion");
    }
    return <DashboardRouter debutSessionMs={admin.debutSessionMs} />;
  }

  if (me) {
    redirect(URL_ESPACE_CLIENT_VITRINE);
  }

  redirect("/connexion");
}