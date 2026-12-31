import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { DashboardRouter } from "@/components/admin/dashboard-router";
// La feuille du tableau de bord est importee par le layout de ce segment
// (`app/(console)/layout.tsx`), pas par le layout racine : la connexion
// anonyme ne la recoit plus. Sans session, la page redirige avant tout rendu.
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
 * Aiguillage de la racine de la console.
 *
 * L'ordre compte : `GET /v1/me` est lu d'abord, et la classification
 * administrateur (`/v1/admin/session`, destructive pour un compte hors
 * registre sur le contrat actuel) n'est appelee que si cet aiguillage dit
 * « plateforme ». Un membre ne la confronte donc jamais — sa session
 * n'est pas supprimee par une visite a la racine.
 *
 * Trois issues : administrateur plateforme prouve (classification +
 * preuve d'activite, comportement historique inchange) vers le tableau
 * de bord ; membre valide redirige vers l'espace client de la vitrine
 * (`URL_ESPACE_CLIENT_VITRINE`), seul lieu de l'espace client ; sinon,
 * redirection vers la connexion existante. Deux refus portent un motif
 * explicite (`?erreur=...`) pour que le formulaire dise pourquoi : second
 * facteur requis, ou classification prouvee mais activite refusee (session
 * expiree).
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

  // Better Auth peut garder une session 30 jours ; la console conserve sa
  // fenetre d'inactivite de 12 heures et son plafond absolu de 12 heures.
  // La preuve est signee et liee a l'adresse ; son debut de session, lu apres
  // verification, sert au bandeau d'expiration a estimer le plafond absolu.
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

  // Une panne amont (503 de `/v1/me`) ne doit pas afficher un formulaire
  // vierge qui laisserait croire a une session absente : le motif dit la
  // panne, hors refus second facteur et refus de session ci-dessus.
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
    // La console est un outil interne : elle n'a pas d'adresse publique.
    return <DashboardRouter debutSessionMs={admin.debutSessionMs} />;
  }

  if (me) {
    redirect(URL_ESPACE_CLIENT_VITRINE);
  }

  redirect("/connexion");
}