import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  ACTION_HISTORIQUE_VITRINE,
  ACTION_RESTAURATION_VITRINE,
  versionDepuisLigne,
  type VersionVitrine,
} from "@/lib/vitrine-historique";
import {
  TAILLE_CONTENU_MAX,
  estErreurColonnesBrouillonAbsentes,
  estErreurTableVersionsAbsente,
} from "@/lib/vitrine-publication";
import { estObjet, fusionnerProfond } from "@/lib/vitrine-content";

/**
 * Historique des publications de la vitrine, et restauration vers le brouillon.
 *
 * ---------------------------------------------------------------------------
 * OU VIVENT LES VERSIONS
 * ---------------------------------------------------------------------------
 * Chaque publication ecrit une ligne dans `agency_site_content_versions`
 * (document complet, acteur, date, sections modifiees) et la route conserve
 * les 50 dernieres versions — la purge est faite a la publication. Le journal
 * d'audit `admin_audit_log` reste la trace inviolable des publications, mais
 * il n'est plus la source de l'historique : le journal ne se purge pas.
 *
 * Tant que la migration 202611160008 n'est pas appliquee, le GET retombe sur
 * le journal (comportement historique) et la restauration repond 503 en
 * nommant la migration : sans table de versions ni brouillon, il n'y a rien a
 * copier ni ou le copier.
 *
 * ---------------------------------------------------------------------------
 * RESTAURER = COPIER VERS LE BROUILLON, JAMAIS PUBLIER DIRECTEMENT
 * ---------------------------------------------------------------------------
 * La restauration ecrit `draft_content`, jamais `content`. Le site public ne
 * change pas : l'administrateur relit le contenu restaure puis publie en
 * connaissance de cause. La fusion `fusionnerProfond(publie, version)`
 * rejoue la version choisie par-dessus le contenu actuel : une section
 * ajoutee au site apres cette version survit. La restauration est
 * elle-meme journalisee, pour qu'une seconde restauration puisse revenir sur
 * la premiere.
 */

/** Taille maximale d'un instantane, alignee sur la publication. */
const TAILLE_SNAPSHOT_MAX = TAILLE_CONTENU_MAX;

/** Nombre de versions renvoyees par defaut, et borne haute de la lecture. */
const LIMITE_PAR_DEFAUT = 20;
const LIMITE_MAX = 50;

const MIGRATION_BROUILLON = "202611160008";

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

/** Ligne de `agency_site_content_versions`, telle que la route la recoit. */
type LigneVersion = {
  id: number | string;
  published_at: string;
  published_by: string;
  sections: string[] | null;
  content: unknown;
};

function versionDepuisVersion(ligne: LigneVersion): VersionVitrine {
  const identifiant = typeof ligne.id === "number" ? ligne.id : Number(ligne.id);
  return {
    id: Number.isFinite(identifiant) ? identifiant : 0,
    at: ligne.published_at,
    acteur: ligne.published_by,
    sections: Array.isArray(ligne.sections) ? [...ligne.sections].sort() : [],
  };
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

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("agency_site_content_versions")
    .select("id,published_at,published_by,sections")
    .order("published_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limite);

  if (!error) {
    const versions = ((data ?? []) as LigneVersion[]).map(versionDepuisVersion);
    return NextResponse.json({ versions, source: "versions", conservation: LIMITE_MAX });
  }

  // Repli sur le journal d'audit tant que la table des versions n'existe pas.
  if (!estErreurTableVersionsAbsente(error)) {
    console.error("[mgs-vitrine-admin] Historique de la vitrine illisible.", error.message);
    return responseIndisponible("L’historique de la vitrine est momentanément indisponible.", 503);
  }

  console.error(`[mgs-vitrine-admin] Table des versions absente ; migration ${MIGRATION_BROUILLON} non appliquée. Lecture via le journal.`);
  const { data: journal, error: erreurJournal } = await supabase
    .from("admin_audit_log")
    .select("id,at,acteur,avant,apres")
    .eq("action", ACTION_HISTORIQUE_VITRINE)
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limite);

  if (erreurJournal) {
    console.error("[mgs-vitrine-admin] Historique de la vitrine illisible.", erreurJournal.message);
    return responseIndisponible("L’historique de la vitrine est momentanément indisponible.", 503);
  }

  const versions = ((journal ?? []) as {
    id: number | string;
    at: string;
    acteur: string;
    avant: unknown;
    apres: unknown;
  }[]).map(versionDepuisLigne);

  return NextResponse.json({ versions, source: "journal", conservation: LIMITE_MAX });
}

export async function POST(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;
  // Restaurer une version ecrase le contenu PUBLIE chez tous les visiteurs :
  // mutation destructrice, le code personnel reste exige (hors de la liste
  // « geste courant » de la console).
  const reauthentification = await exigerCodePersonnel(request, autorisation.email);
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

  // La version peut venir de la table dediee ou, faute de migration, du
  // journal ; dans les deux cas c'est le document complet qui compte.
  let snapshot: unknown = null;
  const { data: ligneVersion, error: erreurVersion } = await supabase
    .from("agency_site_content_versions")
    .select("id,content")
    .eq("id", id)
    .maybeSingle();

  if (!erreurVersion) {
    snapshot = (ligneVersion as { id: number | string; content: unknown } | null)?.content ?? null;
  } else if (estErreurTableVersionsAbsente(erreurVersion)) {
    console.error(`[mgs-vitrine-admin] Table des versions absente ; migration ${MIGRATION_BROUILLON} non appliquée. Restauration via le journal.`);
    const { data: ligneJournal, error: erreurLigne } = await supabase
      .from("admin_audit_log")
      .select("id,action,avant,apres")
      .eq("id", id)
      .maybeSingle();
    if (ligneJournal && !erreurLigne && ligneJournal.action === ACTION_HISTORIQUE_VITRINE) {
      snapshot = ligneJournal.apres;
    }
  } else {
    console.error("[mgs-vitrine-admin] Version de vitrine illisible.", erreurVersion.message);
    return responseIndisponible("L’historique de la vitrine est momentanément indisponible.", 503);
  }

  if (!estObjet(snapshot) || Object.keys(snapshot).length === 0) {
    return responseIndisponible("Cette version n’est plus disponible.", 404);
  }

  if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > TAILLE_SNAPSHOT_MAX) {
    return responseIndisponible("Cette version est trop volumineuse pour être restaurée.", 409);
  }

  const { data: avant, error: erreurAvant } = await supabase
    .from("agency_site_content")
    .select("content,updated_at,updated_by,draft_content,draft_updated_at,draft_updated_by")
    .eq("id", true)
    .maybeSingle();

  if (erreurAvant && estErreurColonnesBrouillonAbsentes(erreurAvant)) {
    return responseIndisponible(
      `Le brouillon n’a pas encore de stockage côté serveur : la migration ${MIGRATION_BROUILLON} (brouillon et versions de la vitrine) n’a pas été appliquée. La restauration a besoin du brouillon pour éviter de publier sans relecture.`,
      503,
    );
  }
  if (erreurAvant || !avant) {
    console.error(
      "[mgs-vitrine-admin] Contenu actuel de la vitrine illisible.",
      erreurAvant?.message,
    );
    return responseIndisponible("Le contenu de la vitrine n’a pas pu être relu avant sa restauration.", 503);
  }

  // Les valeurs de la version choisie ecrasent celles d'aujourd'hui, mais les
  // cles ajoutees depuis restent : c'est une restauration, pas un retour en
  // arriere du site entier. Le resultat va dans le BROUILLON : rien n'est
  // publie avant la relecture de l'administrateur.
  const brouillon = fusionnerProfond(avant.content, snapshot) as Record<string, unknown>;

  const { error: erreurEcriture } = await supabase
    .from("agency_site_content")
    .update({
      draft_content: brouillon,
      draft_updated_at: new Date().toISOString(),
      draft_updated_by: autorisation.email.trim(),
    })
    .eq("id", true);

  if (erreurEcriture) {
    if (estErreurColonnesBrouillonAbsentes(erreurEcriture)) {
      return responseIndisponible(
        `Le brouillon n’a pas encore de stockage côté serveur : la migration ${MIGRATION_BROUILLON} (brouillon et versions de la vitrine) n’a pas été appliquée.`,
        503,
      );
    }
    console.error("[mgs-vitrine-admin] Restauration de la vitrine refusée.", erreurEcriture.message);
    return responseIndisponible("Le brouillon n’a pas pu être écrit.", 503);
  }

  await journaliserAction(supabase, autorisation.email.trim(), {
    action: ACTION_RESTAURATION_VITRINE,
    cible: "agency_site_content",
    cible_id: "true",
    avant: avant.content,
    apres: brouillon,
    detail: { version_id: id, cible: "brouillon" },
  });

  return NextResponse.json({
    ok: true,
    content: brouillon,
    updated_at: new Date().toISOString(),
    cible: "brouillon",
  });
}
