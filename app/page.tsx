import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { AdminDashboard } from "@/components/admin-dashboard";
import { MonEspaceClient } from "@/components/espace-client/mon-espace";
import {
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
} from "@/lib/admin-session-idle";
import { aiguillageDepuisMe, type MeMgs } from "@/lib/espace-client-affichage";
import { verifierSessionAdministrateur } from "@/lib/mgs-api/admin-auth";
import { lireMeMgs } from "@/lib/mgs-api/espace-client";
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
 * de bord ; membre valide vers « Mon espace » ; sinon, redirection vers
 * la connexion existante.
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
    const email = await adminConnecte();
    if (!email) redirect("/connexion");
    // La console est un outil interne : elle n'a pas d'adresse publique.
    return <AdminDashboard />;
  }

  if (me) {
    return <MonEspaceClient me={me} />;
  }

  redirect("/connexion");
}
