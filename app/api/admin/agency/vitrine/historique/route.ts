import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { estObjet, fusionnerProfond } from "@/lib/vitrine-content";
import {
  ACTION_HISTORIQUE_VITRINE,
  ACTION_RESTAURATION_VITRINE,
  versionDepuisLigne,
} from "@/lib/vitrine-historique";

/**
 * Historique des publications de la vitrine, et restauration d'une version.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI LE JOURNAL D'AUDIT, ET AUCUNE TABLE NOUVELLE
 * ---------------------------------------------------------------------------
 * Chaque publication de `agency_site_content` passe deja par
 * `journaliserAction()` avec l'action `contenu_vitrine_modifie`, l'etat avant
 * et l'etat apres. Cette route relit ces lignes : la source de verite reste
 * `public.admin_audit_log`, ecrite par l'unique porte `journaliser_action()`.
 * Aucune migration, aucune seconde trace a maintenir.
 *
 * ---------------------------------------------------------------------------
 * CE QUE LA LECTURE NE RENVOIE PAS
 * ---------------------------------------------------------------------------
 * Le GET ne renvoie que l'identifiant, la date, l'acteur et les sections
 * modifiees. Les documents `avant` et `apres` peuvent peser 250 Ko chacun : les
 * envoyer pour chaque ligne ferait transiter l'historique entier a chaque
 * ouverture de l'ecran. Le POST relit la version demandee par son identifiant.
 *
 * ---------------------------------------------------------------------------
 * LA RESTAURATION EST UNE FUSION, PAS UN REMPLACEMENT
 * ---------------------------------------------------------------------------
 * `fusionnerProfond(avant.content, snapshot)` rejoue les valeurs de la version
 * choisie par-dessus le contenu actuel. Une section ajoutee au site apres cette
 * version survit donc : restaurer le passe ne doit pas effacer l'avenir de la
 * vitrine. La restauration est elle-meme journalisee, pour qu'une seconde
 * restauration puisse revenir sur la premiere.
 */

/** Taille maximale d'un instantane, alignee sur la publication. */
const TAILLE_SNAPSHOT_MAX = 250_000;

/** Nombre de versions renvoyees par defaut, et borne haute de la lecture. */
const LIMITE_PAR_DEFAUT = 20;
const LIMITE_MAX = 50;

const schemaLimite = z.object({
  limite: z.coerce
    .number({ error: "La limite demandée est invalide." })
    .int("La limite demandée est invalide.")
    .min(1, "La limite doit être comprise entre 1 et 50.")
    .max(LIMITE_MAX, "La limite doit être comprise entre 1 et 50.")
    .default(LIMITE_PAR_DEFAUT),
});

const schemaCorps = z.object({
  id: z
    .number({ error: "L’identifiant de la version est invalide." })
    .int("L’identifiant de la version est invalide.")
    .positive("L’identifiant de la version est invalide."),
});

/** Parametre d'URL non vide, ou `undefined` pour « rien demande ». */
function parametre(url: URL, cle: string): string | undefined {
  const valeur = url.searchParams.get(cle)?.trim();
  return valeur ? valeur : undefined;
}

function responseIndisponible(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.view");
  if ("response" in autorisation) return autorisation.response;

  const url = new URL(request.url);
  const analyse = schemaLimite.safeParse({ limite: parametre(url, "limite") });
  if (!analyse.success) {
    return responseIndisponible(
      analyse.error.issues[0]?.message ?? "La limite demandée est invalide.",
      400,
    );
  }
  const limite = analyse.data.limite;

  const { data, error } = await getAdminClient()
    .from("admin_audit_log")
    .select("id,at,acteur,avant,apres")
    .eq("action", ACTION_HISTORIQUE_VITRINE)
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limite);

  if (error) {
    console.error("[mgs-vitrine-admin] Historique de la vitrine illisible.", error.message);
    return responseIndisponible("L’historique de la vitrine est momentanément indisponible.", 503);
  }

  const versions = ((data ?? []) as {
    id: number | string;
    at: string;
    acteur: string;
    avant: unknown;
    apres: unknown;
  }[]).map(versionDepuisLigne);

  // Seules les metadonnees et les sections sortent d'ici. Renvoyer `avant` et
  // `apres` reviendrait a telecharger chaque document complet pour n'afficher
  // qu'une ligne de resume.
  return NextResponse.json({ versions });
}

export async function POST(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;
  const reauthentification = await exigerReauthentification(request, autorisation.email);
  if (reauthentification) return reauthentification;

  let corps: unknown;
  try {
    corps = await request.json();
  } catch {
    return responseIndisponible("Le corps de la requête doit être un objet JSON valide.", 400);
  }

  const analyse = schemaCorps.safeParse(corps);
  if (!analyse.success) {
    return responseIndisponible(
      analyse.error.issues[0]?.message ?? "L’identifiant de la version est invalide.",
      400,
    );
  }
  const id = analyse.data.id;

  const supabase = getAdminClient();
  const { data: ligne, error: erreurLigne } = await supabase
    .from("admin_audit_log")
    .select("id,action,avant,apres")
    .eq("id", id)
    .maybeSingle();

  const snapshot = ligne?.apres as unknown;
  if (
    erreurLigne ||
    !ligne ||
    ligne.action !== ACTION_HISTORIQUE_VITRINE ||
    !estObjet(snapshot) ||
    Object.keys(snapshot).length === 0
  ) {
    if (erreurLigne) {
      console.error("[mgs-vitrine-admin] Version de vitrine illisible.", erreurLigne.message);
    }
    return responseIndisponible("Cette version n’est plus disponible.", 404);
  }

  if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > TAILLE_SNAPSHOT_MAX) {
    return responseIndisponible("Cette version est trop volumineuse pour être restaurée.", 409);
  }

  const { data: avant, error: erreurAvant } = await supabase
    .from("agency_site_content")
    .select("content")
    .eq("id", true)
    .maybeSingle();

  if (erreurAvant || !avant) {
    console.error(
      "[mgs-vitrine-admin] Contenu actuel de la vitrine illisible.",
      erreurAvant?.message,
    );
    return responseIndisponible("Le contenu de la vitrine n’a pas pu être relu avant sa restauration.", 503);
  }

  // Les valeurs de la version choisie ecrasent celles d'aujourd'hui, mais les
  // cles ajoutees depuis restent : c'est une restauration, pas un retour en
  // arriere du site entier.
  const contenu = fusionnerProfond(avant.content, snapshot) as Record<string, unknown>;

  const { error: erreurEcriture } = await supabase
    .from("agency_site_content")
    .update({ content: contenu, updated_by: autorisation.email.trim() })
    .eq("id", true);

  if (erreurEcriture) {
    console.error("[mgs-vitrine-admin] Restauration de la vitrine refusée.", erreurEcriture.message);
    return responseIndisponible("Le contenu de la vitrine n’a pas pu être restauré.", 503);
  }

  await journaliserAction(supabase, autorisation.email.trim(), {
    action: ACTION_RESTAURATION_VITRINE,
    cible: "agency_site_content",
    cible_id: "true",
    avant: avant.content,
    apres: contenu,
    detail: { version_id: id },
  });

  return NextResponse.json({ ok: true, content: contenu, updated_at: new Date().toISOString() });
}
