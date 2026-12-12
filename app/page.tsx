import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { AdminDashboard } from "@/components/admin-dashboard";
import {
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
  sessionDebutDepuisValeur,
} from "@/lib/admin-session-idle";
import {
  URL_ESPACE_CLIENT_VITRINE,
  aiguillageDepuisMe,
  type MeMgs,
} from "@/lib/classification-session";
import { verifierSessionAdministrateur } from "@/lib/mgs-api/admin-auth";
import { lireMeMgs } from "@/lib/mgs-api/me";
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
 * redirection vers la connexion existante.
 */
async function adminConnecte(): Promise<{ email: string; debutSessionMs: number | null } | null> {
  const cookieStore = await cookies();
  if (!cookieStore.getAll().length) return null;

  const resultat = await verifierSessionAdministrateur(
    entetesDepuisCookies(cookieStore.getAll()),
  );
  if (!resultat.ok) return null;

  // Better Auth peut garder une session 30 jours ; la console conserve sa
  // fenetre d'inactivite de 12 heures et son plafond absolu de 12 heures.
  // La preuve est signee et liee a l'adresse ; son debut de session, lu apres
  // verification, sert au bandeau d'expiration a estimer le plafond absolu.
  const activite = cookieStore.get(NOM_COOKIE_ACTIVITE)?.value;
  if (!activiteRecente(activite, resultat.email)) return null;

  return { email: resultat.email, debutSessionMs: sessionDebutDepuisValeur(activite) };
}

async function membreConnecte(): Promise<MeMgs | null> {
  const cookieStore = await cookies();
  if (!cookieStore.getAll().length) return null;

  const lecture = await lireMeMgs(entetesDepuisCookies(cookieStore.getAll()));
  if (!lecture.ok) return null;
  return lecture.me;
}

export default async function Page() {
  const me = await membreConnecte();

  if (me && aiguillageDepuisMe(me) === "plateforme") {
    const sessionAdmin = await adminConnecte();
    if (!sessionAdmin) redirect("/connexion");
    // La console est un outil interne : elle n'a pas d'adresse publique.
    return <AdminDashboard debutSessionMs={sessionAdmin.debutSessionMs} />;
  }

  if (me) {
    redirect(URL_ESPACE_CLIENT_VITRINE);
  }

  redirect("/connexion");
}
