import { NextResponse } from "next/server";

import { ADMIN_PROPRIETAIRE_EMAIL } from "@/lib/admin-security-phrase";
import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  jourLocalIso,
  lireComptesEnEchec,
  lireDernieresActions,
  lireLeadsOuverts,
  lirePresence,
  lireSupport,
  type ResumeAssistant,
} from "@/lib/assistant-personnel";

export const maxDuration = 30;

const ENTETES = { "cache-control": "no-store, private" } as const;

/**
 * GET /api/admin/assistant-personnel
 *
 * Résumé réservé au compte propriétaire de la plateforme. Toute autre
 * session — même administrateur — reçoit un 404 indiscernable d'une route
 * inexistante : l'existence même de cet écran n'est pas divulguée.
 * Chaque source est lue indépendamment ; une source muette rend sa clé
 * `null` (ou sa liste vide), jamais une erreur de toute la route.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) {
    return authorization.response;
  }

  const adresse = authorization.email?.trim().toLowerCase();
  if (adresse !== ADMIN_PROPRIETAIRE_EMAIL) {
    return NextResponse.json({ error: "Not found" }, { status: 404, headers: ENTETES });
  }

  const repli: ResumeAssistant = {
    date: jourLocalIso(),
    presence: { actifs_5min: null, actifs_60min: null, uniques_30j: null },
    support: { ouverts: null, critiques: null },
    leads_ouverts: null,
    comptes_en_echec: [],
    dernieres_actions: [],
  };

  let admin: ReturnType<typeof getAdminClient> | null = null;
  try {
    admin = getAdminClient();
  } catch (erreur) {
    console.error("[mgs-assistant] Stockage indisponible.", erreur);
  }

  if (admin) {
    const [presence, support, leads_ouverts, comptes_en_echec, dernieres_actions] = await Promise.all([
      lirePresence(admin),
      lireSupport(admin),
      lireLeadsOuverts(admin),
      lireComptesEnEchec(admin, ADMIN_PROPRIETAIRE_EMAIL),
      lireDernieresActions(admin, ADMIN_PROPRIETAIRE_EMAIL),
    ]);
    repli.presence = presence;
    repli.support = support;
    repli.leads_ouverts = leads_ouverts;
    repli.comptes_en_echec = comptes_en_echec;
    repli.dernieres_actions = dernieres_actions;
    await journaliserAction(admin, ADMIN_PROPRIETAIRE_EMAIL, {
      action: "assistant_personnel_consulte",
      cible: "assistant_personnel",
      cible_id: null,
      avant: null,
      apres: null,
      detail: { perimetre: "resume_proprietaire" },
    });
  }

  const reponse = {
    date: repli.date,
    presence: repli.presence,
    support: repli.support,
    leads_ouverts: repli.leads_ouverts,
    comptes_en_echec: repli.comptes_en_echec,
    dernieres_actions: repli.dernieres_actions,
  };

  return NextResponse.json(reponse, { headers: ENTETES });
}
