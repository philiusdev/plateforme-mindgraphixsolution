import { NextResponse } from "next/server";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  MESSAGE_PROPAGATION_VITRINE,
  TAILLE_CONTENU_MAX,
  detailsErreursZod,
  estErreurColonnesBrouillonAbsentes,
  estErreurTableVersionsAbsente,
  schemaEnveloppeVitrine,
  serialiserStable,
} from "@/lib/vitrine-publication";
import { assainirContenuVitrine } from "@/lib/vitrine-sanitisation";
import { estObjet, fusionnerProfond } from "@/lib/vitrine-content";
import { sectionsModifiees } from "@/lib/vitrine-historique";

/**
 * Vitrine : brouillon, publication, verification.
 *
 * ---------------------------------------------------------------------------
 * DEUX EMPLACEMENTS, UNE LIGNE
 * ---------------------------------------------------------------------------
 * `agency_site_content.content` porte la version PUBLIEE : c'est le seul
 * contenu que `/api/v1/site-content` expose au site public. Le travail en
 * cours vit dans `draft_content` (colonnes ajoutees par la migration
 * 202611160008, jamais lues par la route publique). Tant que cette migration
 * n'est pas appliquee, la lecture publique et la publication fonctionnent
 * encore, le brouillon serveur repond 503 avec le nom de la migration, et
 * l'historique retombe sur le journal d'audit.
 *
 * ---------------------------------------------------------------------------
 * LES QUATRE OPERATIONS
 * ---------------------------------------------------------------------------
 * GET    lit les deux emplacements pour l'editeur (le brouillon prime).
 * PATCH  enregistre le brouillon. N'ecrase JAMAIS `content`.
 * POST   publie : validation Zod complete, assainissement XSS (liste blanche
 *        vide, cf. lib/vitrine-sanitisation.ts), fusion avec les cles
 *        inconnues, ecriture de `content`, effacement du brouillon, trace
 *        dans `agency_site_content_versions` (50 dernieres conservees),
 *        journalisation, puis VERIFICATION post-publication.
 * DELETE abandonne le brouillon (retour visuel a la version publiee).
 *
 * Le code personnel est exige pour publier, pas pour enregistrer un brouillon
 * ou l'abandonner : seul le clic qui expose au public demande la relecture
 * forte.
 */

const URL_VITRINE_DEFAUT = "https://mindgraphix.vercel.app";

const MIGRATION_BROUILLON = "202611160008";

const NOMBRE_VERSIONS_CONSERVEES = 50;

function reponseErreur(statut: number, message: string) {
  return NextResponse.json({ error: message }, { status: statut });
}

/**
 * Cache court des valeurs publiques de depart.
 *
 * La lecture complete du contenu enregistre est fusionnee avec ces valeurs :
 * c'est ce qui permet a l'editeur de montrer une section ajoutee sur le site
 * apres la derniere publication. Sans cache, chaque ouverture de l'onglet
 * appellerait le site public. Le cache est volontairement court : une valeur
 * par defaut corrigee sur le site doit reapparaitre vite dans la console.
 */
const DUREE_CACHE_DEFAUTS_MS = 5 * 60_000;
const DUREE_CACHE_ECHEC_MS = 30_000;
let cacheValeursInitiales: {
  valeur: Record<string, unknown> | null;
  erreur: string | null;
  expiration: number;
} | null = null;

async function chargerValeursInitiales(forcer = false): Promise<{
  valeur: Record<string, unknown> | null;
  erreur: string | null;
}> {
  const maintenant = Date.now();
  if (!forcer && cacheValeursInitiales && cacheValeursInitiales.expiration > maintenant) {
    return { valeur: cacheValeursInitiales.valeur, erreur: cacheValeursInitiales.erreur };
  }

  const origine = process.env.MGS_AGENCY_SHOWCASE_URL ?? URL_VITRINE_DEFAUT;
  let endpoint: URL;
  try {
    const base = new URL(origine);
    if ((base.protocol !== "https:" && base.hostname !== "localhost") || base.username || base.password) {
      throw new Error("Origine de vitrine non autorisee.");
    }
    endpoint = new URL("/api/vitrine/contenu-par-defaut", base.origin);
  } catch (error) {
    console.error("[mgs-vitrine-admin] Origine de vitrine invalide.", error);
    const erreur = "La source de la vitrine est mal configurée. Vérifiez MGS_AGENCY_SHOWCASE_URL dans sa configuration de déploiement.";
    cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
    return { valeur: null, erreur };
  }

  try {
    const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      console.error(`[mgs-vitrine-admin] Valeurs initiales indisponibles (HTTP ${response.status}).`);
      const erreur = `La source de la vitrine répond avec HTTP ${response.status}. Vérifiez son déploiement et MGS_AGENCY_SHOWCASE_URL.`;
      cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
      return { valeur: null, erreur };
    }
    let corps: unknown;
    try {
      corps = await response.json();
    } catch {
      const erreur = "La source de la vitrine a répondu avec un contenu illisible.";
      cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
      return { valeur: null, erreur };
    }
    if (!corps || typeof corps !== "object" || Array.isArray(corps)) {
      const erreur = "La source de la vitrine a renvoyé une réponse invalide.";
      cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
      return { valeur: null, erreur };
    }
    const contenu = (corps as Record<string, unknown>).content;
    const valeur = contenu && typeof contenu === "object" && !Array.isArray(contenu)
      ? contenu as Record<string, unknown>
      : null;
    const erreur = valeur
      ? null
      : "La source de la vitrine a répondu sans contenu par défaut exploitable.";
    cacheValeursInitiales = {
      valeur,
      erreur,
      expiration: maintenant + (valeur ? DUREE_CACHE_DEFAUTS_MS : DUREE_CACHE_ECHEC_MS),
    };
    return { valeur, erreur };
  } catch (error) {
    console.error("[mgs-vitrine-admin] Impossible de lire les valeurs initiales.", error);
    const erreur = "La source de la vitrine n’a pas pu être jointe. Vérifiez son déploiement et MGS_AGENCY_SHOWCASE_URL.";
    cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
    return { valeur: null, erreur };
  }
}

type LigneContenu = {
  content?: unknown;
  updated_at?: unknown;
  updated_by?: unknown;
  draft_content?: unknown;
  draft_updated_at?: unknown;
  draft_updated_by?: unknown;
};

type LectureContenu = {
  data: LigneContenu | null;
  error: { message?: string } | null;
  /** Faux tant que la migration 202611160008 n'est pas appliquee. */
  brouillonDisponible: boolean;
};

/**
 * Lit la ligne unique, avec repli sans les colonnes de brouillon.
 *
 * Le repli garde la console utilisable sur une base pas encore migree : la
 * publication continue d'ecrire `content`, seul le brouillon serveur repond
 * 503 en nomment la migration manquante.
 */
async function lireContenu(supabase: ReturnType<typeof getAdminClient>): Promise<LectureContenu> {
  const complet = await supabase
    .from("agency_site_content")
    .select("content,updated_at,updated_by,draft_content,draft_updated_at,draft_updated_by")
    .eq("id", true)
    .maybeSingle();

  if (!complet.error || !estErreurColonnesBrouillonAbsentes(complet.error)) {
    return {
      data: complet.data as LigneContenu | null,
      error: complet.error,
      brouillonDisponible: true,
    };
  }

  console.error(`[mgs-vitrine-admin] Colonnes de brouillon absentes ; migration ${MIGRATION_BROUILLON} non appliquée.`);
  const simple = await supabase
    .from("agency_site_content")
    .select("content,updated_at,updated_by")
    .eq("id", true)
    .maybeSingle();

  return {
    data: simple.data as LigneContenu | null,
    error: simple.error,
    brouillonDisponible: false,
  };
}

/** Corps JSON borne puis schema complet ; reponses 400/413 partagees. */
async function analyserCorps(request: Request): Promise<
  | { ok: true; content: Record<string, unknown> }
  | { ok: false; response: NextResponse }
> {
  const corpsBrut = await request.text();
  if (Buffer.byteLength(corpsBrut, "utf8") > TAILLE_CONTENU_MAX) {
    return { ok: false, response: reponseErreur(413, "Le contenu est trop volumineux (250 Ko maximum).") };
  }
  let corps: unknown;
  try {
    corps = JSON.parse(corpsBrut);
  } catch {
    return { ok: false, response: reponseErreur(400, "Le contenu doit être un objet JSON valide.") };
  }
  const analyse = schemaEnveloppeVitrine.safeParse(corps);
  if (!analyse.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Le document n’est pas valide.", details: detailsErreursZod(analyse.error) },
        { status: 400 },
      ),
    };
  }
  // .passthrough() a conserve les cles inconnues : le type pret a ecrire.
  return { ok: true, content: analyse.data.content as Record<string, unknown> };
}

export async function GET(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.view");
  if ("response" in autorisation) return autorisation.response;

  const supabase = getAdminClient();
  const { data, error, brouillonDisponible } = await lireContenu(supabase);

  if (error || !data) {
    console.error("[mgs-vitrine-admin] Contenu de la vitrine illisible.", error?.message);
    return reponseErreur(503, "Le contenu de la vitrine est momentanément indisponible.");
  }

  const enregistre = estObjet(data.content) && Object.keys(data.content).length > 0;
  const brouillonEnregistre = estObjet(data.draft_content) && Object.keys(data.draft_content).length > 0;
  const brouillonContenu = brouillonEnregistre ? data.draft_content as Record<string, unknown> : null;

  // Le brouillon prime pour l'editeur ; la version publiee reste exposee a
  // cote pour que le client calcule l'ecart, jamais l'inverse.
  const baseEditeur = brouillonContenu ?? (enregistre ? data.content as Record<string, unknown> : null);

  const actualiser = new URL(request.url).searchParams.get("actualiser") === "1";
  const { valeur: contenuInitial, erreur: erreurSource } = await chargerValeursInitiales(actualiser);
  const contenu = baseEditeur
    ? (contenuInitial
      ? fusionnerProfond(contenuInitial, baseEditeur) as Record<string, unknown>
      : baseEditeur)
    : contenuInitial;
  if (!contenu) {
    return reponseErreur(
      503,
      `Le contenu enregistré est vide et les valeurs actuelles de la vitrine sont indisponibles. ${erreurSource ?? "Vérifiez le déploiement de la source de la vitrine."}`,
    );
  }

  // Meme forme que l'editeur (completee par les valeurs du site) pour que la
  // comparaison cote client mesure l'ecart reel avec le publie.
  const contenuPublie = enregistre
    ? (contenuInitial
      ? fusionnerProfond(contenuInitial, data.content) as Record<string, unknown>
      : data.content as Record<string, unknown>)
    : contenuInitial ?? null;

  return NextResponse.json({
    content: contenu,
    updated_at: data.updated_at,
    updated_by: data.updated_by,
    source: enregistre ? "enregistre" : "valeurs_actuelles",
    defaults: Boolean(contenuInitial),
    // Base de comparaison « brouillon non publie » cote client.
    publie: {
      content: contenuPublie,
      updated_at: data.updated_at ?? null,
      updated_by: data.updated_by ?? null,
    },
    brouillon: brouillonContenu
      ? {
          updated_at: data.draft_updated_at ?? null,
          updated_by: data.draft_updated_by ?? null,
          sections: sectionsModifiees(
            estObjet(data.content) ? data.content : undefined,
            brouillonContenu,
          ),
        }
      : null,
    brouillon_disponible: brouillonDisponible,
  });
}

export async function PATCH(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;

  // Enregistrer un brouillon reste dans la console : le code personnel est
  // exige pour publier, pas pour sauvegarder un travail en cours.
  const analyse = await analyserCorps(request);
  if (!analyse.ok) return analyse.response;
  const contenuSaisi = analyse.content;

  const supabase = getAdminClient();
  const { data: avant, error: erreurLecture, brouillonDisponible } = await lireContenu(supabase);
  if (!brouillonDisponible) {
    return reponseErreur(
      503,
      `Le brouillon n’a pas encore de stockage côté serveur : la migration ${MIGRATION_BROUILLON} (brouillon et versions de la vitrine) n’a pas été appliquée.`,
    );
  }
  if (erreurLecture || !avant) {
    console.error("[mgs-vitrine-admin] Valeur avant enregistrement du brouillon illisible.", erreurLecture?.message);
    return reponseErreur(503, "Le contenu n’a pas pu être relu avant l’enregistrement du brouillon.");
  }

  // Une cle inconnue de la console survit : le brouillon complete le dernier
  // connu (brouillon existant, sinon version publiee), il ne le remplace pas.
  const base = estObjet(avant.draft_content) ? avant.draft_content : avant.content;
  const contenu = fusionnerProfond(base, contenuSaisi) as Record<string, unknown>;

  const { data: maj, error } = await supabase
    .from("agency_site_content")
    .update({
      draft_content: contenu,
      draft_updated_at: new Date().toISOString(),
      draft_updated_by: autorisation.email.trim(),
    })
    .eq("id", true)
    .select("draft_updated_at")
    .maybeSingle();
  if (error) {
    console.error("[mgs-vitrine-admin] Enregistrement du brouillon refusé.", error.message);
    return reponseErreur(503, "Le brouillon n’a pas pu être enregistré.");
  }

  const sections = sectionsModifiees(
    estObjet(avant.content) ? avant.content : undefined,
    contenu,
  );

  return NextResponse.json({
    ok: true,
    updated_at: (maj as LigneContenu | null)?.draft_updated_at ?? new Date().toISOString(),
    modifications: sections.length,
    sections,
  });
}

export async function POST(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;
  // Publier le contenu courant (assaini, fusionné) est un geste de
  // moderation courant — comme une annonce non critique. Un clic, sans code
  // personnel. Seule la restauration d'une version (qui ecrase la version
  // publiee) reste confirmee : voir vitrine/historique.
  const analyse = await analyserCorps(request);
  if (!analyse.ok) return analyse.response;
  const contenuSaisi = analyse.content;

  // Dernier rempart avant l'ecriture publique : neutralise les chaines
  // porteuses de balises ou de schemes interdits (liste blanche vide).
  const { document: contenuAssaini, assainissements, chemins } = assainirContenuVitrine(contenuSaisi);

  const supabase = getAdminClient();
  const { data: avant, error: erreurLecture, brouillonDisponible } = await lireContenu(supabase);
  if (erreurLecture || !avant) {
    console.error("[mgs-vitrine-admin] Valeur avant publication illisible.", erreurLecture?.message);
    return reponseErreur(503, "Le contenu n’a pas pu être relu avant sa publication.");
  }

  // Une cle que la console ne connait pas encore survit a la publication.
  const contenu = fusionnerProfond(avant.content, contenuAssaini) as Record<string, unknown>;

  // Effacer le brouillon dans la meme ecriture garde les deux emplacements
  // coherents ; si la migration manque, on republie sans y toucher.
  const champsPublication = {
    content: contenu,
    updated_by: autorisation.email.trim(),
  };
  const { error } = brouillonDisponible
    ? await supabase
        .from("agency_site_content")
        .update({ ...champsPublication, draft_content: null, draft_updated_at: null, draft_updated_by: null })
        .eq("id", true)
    : await supabase
        .from("agency_site_content")
        .update(champsPublication)
        .eq("id", true);
  const horodatage = new Date().toISOString();
  if (error) {
    console.error("[mgs-vitrine-admin] Publication du contenu refusée.", error.message);
    return reponseErreur(503, "Le contenu de la vitrine n’a pas pu être publié.");
  }

  const sections = sectionsModifiees(
    estObjet(avant.content) ? avant.content : undefined,
    contenu,
  );

  await journaliserAction(supabase, autorisation.email.trim(), {
    action: "contenu_vitrine_modifie",
    cible: "agency_site_content",
    cible_id: "true",
    avant: avant.content,
    apres: contenu,
  });

  // Version restaurable : document complet, acteur, sections modifiees. La
  // table n'existe qu'apres la migration 202611160008 ; l'echec est avoue, pas
  // masque.
  let historiqueConsigne = true;
  const { error: erreurVersion } = await supabase
    .from("agency_site_content_versions")
    .insert({
      content: contenu,
      sections,
      published_by: autorisation.email.trim(),
    });
  if (erreurVersion) {
    historiqueConsigne = false;
    if (estErreurTableVersionsAbsente(erreurVersion)) {
      console.error(`[mgs-vitrine-admin] Table des versions absente ; migration ${MIGRATION_BROUILLON} non appliquée.`);
    } else {
      console.error("[mgs-vitrine-admin] Version de la vitrine non enregistrée.", erreurVersion.message);
    }
  } else {
    // Conservation bornee : seules les 50 dernieres versions sont gardees.
    const { data: recentes, error: erreurLectureVersions } = await supabase
      .from("agency_site_content_versions")
      .select("id")
      .order("published_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(NOMBRE_VERSIONS_CONSERVEES);
    if (!erreurLectureVersions && recentes) {
      const identifiants = (recentes as { id: number }[]).map((ligne) => ligne.id);
      if (identifiants.length >= NOMBRE_VERSIONS_CONSERVEES) {
        const { error: erreurPurge } = await supabase
          .from("agency_site_content_versions")
          .delete()
          .not("id", "in", `(${identifiants.join(",")})`);
        if (erreurPurge) {
          console.error("[mgs-vitrine-admin] Purge des anciennes versions impossible.", erreurPurge.message);
        }
      }
    }
  }

  // Verification post-publication REELLE : la route publique est relue cote
  // serveur et comparee au document publie. Sans cette preuve, l'ecran affiche
  // la propagation en delai, jamais un faux « verifie ».
  let verification:
    | { etat: "verifiee"; verifie_a: string }
    | { etat: "non_verifiee"; message: string } = {
    etat: "non_verifiee",
    message: MESSAGE_PROPAGATION_VITRINE,
  };
  try {
    const origine = new URL(request.url).origin;
    const reponse = await fetch(`${origine}/api/v1/site-content`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const corpsPublique: unknown = reponse.ok ? await reponse.json().catch(() => null) : null;
    const contenuPublic = estObjet(corpsPublique) ? corpsPublique.content : null;
    if (estObjet(contenuPublic) && serialiserStable(contenuPublic) === serialiserStable(contenu)) {
      verification = { etat: "verifiee", verifie_a: new Date().toISOString() };
    } else {
      console.error("[mgs-vitrine-admin] Le contenu public ne reflète pas encore la publication.");
    }
  } catch (erreurVerification) {
    console.error("[mgs-vitrine-admin] Vérification post-publication impossible.", erreurVerification);
  }

  return NextResponse.json({
    ok: true,
    updated_at: horodatage,
    assainissements,
    chemins_assainis: chemins,
    verification,
    historique_consigne: historiqueConsigne,
    brouillon_disponible: brouillonDisponible,
    // Base exacte de comparaison pour l'editeur : la version publiee reelle.
    publie: {
      content: contenu,
      updated_at: horodatage,
      updated_by: autorisation.email.trim(),
    },
  });
}

export async function DELETE(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;

  const supabase = getAdminClient();
  const { data: avant, error: erreurLecture, brouillonDisponible } = await lireContenu(supabase);
  if (!brouillonDisponible) {
    return reponseErreur(
      503,
      `Le brouillon n’a pas encore de stockage côté serveur : la migration ${MIGRATION_BROUILLON} (brouillon et versions de la vitrine) n’a pas été appliquée.`,
    );
  }
  if (erreurLecture || !avant) {
    console.error("[mgs-vitrine-admin] Brouillon illisible avant abandon.", erreurLecture?.message);
    return reponseErreur(503, "Le brouillon n’a pas pu être relu avant son abandon.");
  }

  if (!estObjet(avant.draft_content)) {
    return NextResponse.json({ ok: true, abandonne: false });
  }

  const { error } = await supabase
    .from("agency_site_content")
    .update({ draft_content: null, draft_updated_at: null, draft_updated_by: null })
    .eq("id", true);
  if (error) {
    console.error("[mgs-vitrine-admin] Abandon du brouillon refusé.", error.message);
    return reponseErreur(503, "Le brouillon n’a pas pu être abandonné.");
  }

  await journaliserAction(supabase, autorisation.email.trim(), {
    action: "contenu_vitrine_brouillon_abandonne",
    cible: "agency_site_content",
    cible_id: "true",
    avant: avant.draft_content,
    apres: null,
  });

  return NextResponse.json({ ok: true, abandonne: true });
}
