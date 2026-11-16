import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { lireJsonRequeteLimite, verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { FOURNISSEURS_COMPTE, verifierComptePersonnel } from "@/lib/comptes-fournisseurs";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Reverification en direct d'un compte GitHub ou Vercel de l'appelant.
 *
 * Le jeton stocke est relu, dechiffre, puis controle chez le fournisseur :
 * le resultat reflete l'etat reel a l'instant de l'appel, pas seulement la
 * date de derniere verification enregistree. Au succes, `verified_at` est mis
 * a jour ; au refus fournisseur, rien n'est ecrit en base.
 *
 * Le jeton ne quitte jamais le serveur : aucune reponse de cette route ne
 * contient sa valeur ni son apercu. Chaque appel est journalise (qui, quand,
 * quel fournisseur, quel resultat) sans la valeur.
 *
 *   POST { provider } — permission development.view (lecture), limitee.
 */

const ENTETES = { "Cache-Control": "no-store, private" };
const TAILLE_CORPS_MAX = 2 * 1024;

const schema = z.object({ provider: z.enum(FOURNISSEURS_COMPTE) }).strict();

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  const corps = await lireJsonRequeteLimite(request, TAILLE_CORPS_MAX);
  if (corps.tropVolumineux) {
    return NextResponse.json({ error: "La requête dépasse la taille maximale autorisée." }, { status: 413, headers: ENTETES });
  }
  const parsed = schema.safeParse(corps.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Fournisseur inconnu." }, { status: 400, headers: ENTETES });
  }
  // Lecture fournisseur limitee comme l'inventaire : le compteur est celui
  // des lectures, pas celui des mutations avec code personnel.
  const limite = await verifierLimiteFournisseur("provider_inventory", request, authorization.email);
  if (limite) return limite;

  const resultat = await verifierComptePersonnel(authorization.email, parsed.data.provider).catch((cause: unknown) => {
    console.error("[mgs-comptes-fournisseurs] Vérification impossible.", {
      nom: cause instanceof Error ? cause.constructor.name : "erreur inconnue",
    });
    return null;
  });
  if (!resultat) {
    return NextResponse.json({ error: "La vérification est momentanément indisponible." }, { status: 503, headers: ENTETES });
  }

  try {
    await journaliserAction(getAdminClient(), authorization.email, {
      action: "compte_fournisseur_reverifie",
      cible: "admin_provider_accounts",
      cible_id: resultat.etat === "verifie" ? resultat.compte.id : resultat.compteId,
      avant: null,
      apres: { provider: parsed.data.provider, resultat: resultat.etat },
    });
  } catch (erreurJournal) {
    console.error("[mgs-comptes-fournisseurs] Journalisation de la vérification impossible.", {
      nom: erreurJournal instanceof Error ? erreurJournal.name : "erreur inconnue",
    });
  }

  if (resultat.etat === "verifie") {
    return NextResponse.json({ etat: "verifie", compte: { ...resultat.compte, mine: true } }, { headers: ENTETES });
  }
  if (resultat.etat === "invalide") {
    return NextResponse.json({ etat: "invalide", message: resultat.message }, { headers: ENTETES });
  }
  const entetesEchec = resultat.retryAfter !== null && resultat.retryAfter !== undefined
    ? { ...ENTETES, "Retry-After": String(resultat.retryAfter) }
    : ENTETES;
  return NextResponse.json(
    { etat: "indisponible", message: resultat.message },
    { status: resultat.status >= 400 && resultat.status < 600 ? resultat.status : 503, headers: entetesEchec },
  );
}
