import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { diagnostiquerActionDestructrice } from "@/lib/admin-mutation-destructive";
import { journaliserAction } from "@/lib/admin-journal";
import { nettoyerHtmlAnnonce } from "@/lib/sanitize-annonce";

/**
 * Annonces de la plateforme : liste paginee, creation, edition, suppression.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CETTE ROUTE EXISTE
 * ---------------------------------------------------------------------------
 * La lecture integree au tableau de bord (`lireAnnonces`) ramenait les vingt
 * dernieres annonces sans pagination, sans recherche ni filtre, et aucune
 * route d'edition n'existait du tout : une annonce publiee avec une faute ne
 * pouvait qu'etre supprimee et recreee. Les sites clients lisent de leur cote
 * par `/api/v1/announcements`.
 *
 * ---------------------------------------------------------------------------
 * SANITISATION AVANT STOCKAGE, SANS EXCEPTION
 * ---------------------------------------------------------------------------
 * Le corps d'une annonce est du HTML rendu dans les sites clients : sans
 * filtre, il execute du script. `nettoyerHtmlAnnonce` est applique AVANT
 * l'insertion et AVANT la mise a jour, et la route refuse un corps que le
 * filtre vide entierement (par exemple `<script></script>`), plutot que de
 * stocker une « annonce vide » qui s'afficherait chez tous les clients.
 *
 * ---------------------------------------------------------------------------
 * PERMISSIONS
 * ---------------------------------------------------------------------------
 * Lecture : `announcements.view`. Ecriture : `announcements.manage`. La
 * moderation courante (creation, edition, suppression) agit en un clic ;
 * seule l'importance critique (creation ou edition) passe par le diagnostic
 * destructeur partage et exige le code personnel.
 */

export const maxDuration = 60;

const TAILLE_PAGE = 10;
const IMPORTANCES = ["info", "warning", "critical"] as const;
const IMPORTANCE_ENUM = z.enum(IMPORTANCES);

const EN_TETE_NO_STORE = { "cache-control": "no-store, private" } as const;

const filtres = z.object({
  q: z.string().trim().max(120, "Recherche trop longue.").default(""),
  importance: IMPORTANCE_ENUM.nullish(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
});

const corpsCommun = {
  title: z.string().trim().min(3, "Le titre doit contenir au moins 3 caractères.").max(160, "Le titre ne doit pas dépasser 160 caractères."),
  body: z.string().trim().min(3, "Le message doit contenir au moins 3 caractères.").max(4000, "Le message ne doit pas dépasser 4000 caractères."),
  severity: IMPORTANCE_ENUM,
  target_site_ids: z
    .array(z.string().uuid())
    .min(1, "Choisissez au moins un site ou diffusez à tous.")
    .max(100, "Une annonce peut cibler au maximum 100 sites.")
    .refine((ids) => new Set(ids).size === ids.length, "Les sites destinataires doivent être uniques.")
    .nullable(),
  ends_at: z.string().datetime().nullable(),
};

const creationSchema = z.object(corpsCommun);

const modificationSchema = z
  .object({
    id: z.string().uuid(),
    title: corpsCommun.title.optional(),
    body: corpsCommun.body.optional(),
    severity: corpsCommun.severity.optional(),
    target_site_ids: corpsCommun.target_site_ids.optional(),
    ends_at: corpsCommun.ends_at.optional(),
  })
  .refine((valeur) => Object.entries(valeur).some(([cle, sousValeur]) => cle !== "id" && sousValeur !== undefined),
    "Aucune modification : fournissez au moins un champ à modifier.",
  );

const suppressionSchema = z.object({ id: z.string().uuid() });

const COLONNES = "id,title,body,severity,starts_at,ends_at,target_site_ids" as const;

type LigneAnnonce = {
  id: string;
  title: string;
  body: string;
  severity: (typeof IMPORTANCES)[number];
  starts_at: string;
  ends_at: string | null;
  target_site_ids: string[] | null;
};

/** Motif `ilike` borne : jokers neutralises, separateurs PostgREST retires. */
function motifRecherche(q: string): string {
  return `%${q.replace(/[,()"'`\\]/g, " ").replace(/[%_]/g, (caractere) => `\\${caractere}`)}%`;
}

/** Compte sans ramener les lignes, jamais bloquant pour l'affichage. */
async function compterAnnonces(
  supabase: ReturnType<typeof getAdminClient>,
  filtre: { severity?: (typeof IMPORTANCES)[number] | null; enCours?: boolean } = {},
): Promise<number | null> {
  const maintenant = new Date().toISOString();
  let requete = supabase.from("announcements").select("id", { count: "exact", head: true });
  if (filtre.severity) requete = requete.eq("severity", filtre.severity);
  if (filtre.enCours) {
    requete = requete.lte("starts_at", maintenant).or(`ends_at.is.null,ends_at.gte.${maintenant}`);
  }
  const { count, error } = await requete;
  if (error) {
    console.error("[mgs-admin] Compte d'annonces impossible.", error.message);
    return null;
  }
  return count ?? 0;
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtres.safeParse({
    q: url.searchParams.get("q") ?? "",
    importance: url.searchParams.get("importance") ?? undefined,
    page: url.searchParams.get("page") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Filtres invalides." },
      { status: 400, headers: EN_TETE_NO_STORE },
    );
  }

  const { q, importance, page: pageDemandee } = parsed.data;
  const supabase = getAdminClient();
  const lirePage = (page: number) => {
    let requete = supabase
      .from("announcements")
      .select(COLONNES, { count: "exact" });
    if (q) {
      const motif = motifRecherche(q);
      requete = requete.or(`title.ilike.${motif},body.ilike.${motif}`);
    }
    if (importance) requete = requete.eq("severity", importance);
    const debut = (page - 1) * TAILLE_PAGE;
    return requete
      .order("starts_at", { ascending: false })
      .order("id", { ascending: false })
      .range(debut, debut + TAILLE_PAGE - 1);
  };

  const { data, error, count } = await lirePage(pageDemandee);
  if (error || count === null) {
    console.error("[mgs-admin] Annonces illisibles.", error?.message);
    return NextResponse.json(
      { error: "Impossible de charger les annonces." },
      { status: 503, headers: EN_TETE_NO_STORE },
    );
  }

  const pages = Math.max(1, Math.ceil(count / TAILLE_PAGE));
  const page = Math.min(pageDemandee, pages);
  let lignes = (data ?? []) as LigneAnnonce[];
  if (page !== pageDemandee) {
    const resultat = await lirePage(page);
    if (resultat.error) {
      console.error("[mgs-admin] Derniere page d'annonces illisible.", resultat.error.message);
      return NextResponse.json(
        { error: "Impossible de charger les annonces." },
        { status: 503, headers: EN_TETE_NO_STORE },
      );
    }
    lignes = (resultat.data ?? []) as LigneAnnonce[];
  }

  // Noms des destinataires : affichees dans l'ecran, pour que l'operateur
  // sache lesquels il vise avant de modifier. Une lecture, jamais une
  // jointure par ligne.
  const idsCibles = [...new Set(lignes.flatMap((ligne) => ligne.target_site_ids ?? []))];
  const nomsParId = new Map<string, string>();
  if (idsCibles.length) {
    const { data: sitesCibles, error: erreurSites } = await supabase
      .from("sites")
      .select("id,name")
      .in("id", idsCibles);
    if (erreurSites) {
      // Les identifiants sans nom restent affiches comme introuvables : la
      // page reste exploitable, mais ne ment pas sur les destinataires.
      console.error("[mgs-admin] Noms des destinataires d'annonces illisibles.", erreurSites.message);
    } else {
      for (const site of sitesCibles ?? []) nomsParId.set(site.id, site.name);
    }
  }

  const annonces = lignes.map((ligne) => ({
    ...ligne,
    // Le corps re-passe par le filtre avant affichage : les lignes heritees
    // d'avant la sanitisation ne peuvent pas injecter de balise.
    body: nettoyerHtmlAnnonce(ligne.body),
    cible_sites: (ligne.target_site_ids ?? []).map((id) => ({ id, name: nomsParId.get(id) ?? null })),
  }));

  const [total, enCours, ciblees, urgentes] = await Promise.all([
    compterAnnonces(supabase),
    compterAnnonces(supabase, { enCours: true }),
    supabase
      .from("announcements")
      .select("id", { count: "exact", head: true })
      .not("target_site_ids", "is", null)
      .then(({ count: c, error: e }) => {
        if (e) {
          console.error("[mgs-admin] Compte des annonces ciblees impossible.", e.message);
          return null;
        }
        return c ?? 0;
      }),
    compterAnnonces(supabase, { severity: "critical", enCours: true }),
  ]);

  return NextResponse.json(
    {
      annonces,
      pagination: { page, taille: TAILLE_PAGE, total: count, pages },
      stats: { total, en_cours: enCours, ciblees, urgentes },
    },
    { headers: EN_TETE_NO_STORE },
  );
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = creationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Annonce invalide." },
      { status: 400, headers: EN_TETE_NO_STORE },
    );
  }

  const { ends_at, ...payload } = parsed.data;
  if (ends_at !== null && Date.parse(ends_at) <= Date.now()) {
    return NextResponse.json(
      { error: "La fin de diffusion doit être postérieure à maintenant." },
      { status: 400, headers: EN_TETE_NO_STORE },
    );
  }

  const bodyNettoye = nettoyerHtmlAnnonce(payload.body).trim();
  if (bodyNettoye.length < 3) {
    return NextResponse.json(
      { error: "Le message ne contient aucun contenu autorisé." },
      { status: 400, headers: EN_TETE_NO_STORE },
    );
  }

  // Une annonce non critique est un geste de moderation courant : un clic.
  // Seule l'importance critique (qui s'affiche chez tous les clients) passe
  // par le diagnostic partage et exige le code personnel.
  const diagnostic = diagnostiquerActionDestructrice({ kind: "announcement", severity: payload.severity });
  const confirmation = diagnostic.destructrice
    ? await exigerReauthentification(request, authorization.email)
    : null;
  if (confirmation) return confirmation;

  const supabase = getAdminClient();
  if (payload.target_site_ids) {
    const { data: sitesCibles, error: erreurSitesCibles } = await supabase
      .from("sites")
      .select("id")
      .in("id", payload.target_site_ids);
    if (erreurSitesCibles) {
      console.error("[mgs-admin] Destinataires d'annonces invérifiables.", erreurSitesCibles.message);
      return NextResponse.json(
        { error: "Les sites destinataires ne peuvent pas être vérifiés." },
        { status: 503, headers: EN_TETE_NO_STORE },
      );
    }
    if (sitesCibles?.length !== payload.target_site_ids.length) {
      return NextResponse.json(
        { error: "Un site sélectionné n’existe plus. Actualisez la sélection avant de publier." },
        { status: 409, headers: EN_TETE_NO_STORE },
      );
    }
  }

  const { data: creee, error } = await supabase
    .from("announcements")
    .insert({ ...payload, body: bodyNettoye, ends_at })
    .select("id,title")
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin] Annonce non enregistrée.", error.message);
    return NextResponse.json(
      { error: "Annonce non enregistrée." },
      { status: 503, headers: EN_TETE_NO_STORE },
    );
  }

  await journaliserAction(supabase, authorization.email, {
    action: "annonce_creee",
    cible: "announcement",
    cible_id: creee?.id ?? "",
    avant: null,
    apres: { title: payload.title, severity: payload.severity, target_site_ids: payload.target_site_ids },
    detail: { ends_at },
  });
  return NextResponse.json({ ok: true, id: creee?.id ?? null }, { status: 201, headers: EN_TETE_NO_STORE });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = modificationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Modification invalide." },
      { status: 400, headers: EN_TETE_NO_STORE },
    );
  }
  const { id, ...modifications } = parsed.data;

  const supabase = getAdminClient();
  const { data: avant, error: erreurLecture } = await supabase
    .from("announcements")
    .select("id,title,body,severity,starts_at,ends_at,target_site_ids")
    .eq("id", id)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin] Annonce illisible avant modification.", erreurLecture.message);
    return NextResponse.json(
      { error: "Modification non enregistrée." },
      { status: 503, headers: EN_TETE_NO_STORE },
    );
  }
  if (!avant) {
    return NextResponse.json(
      { error: "Annonce introuvable." },
      { status: 404, headers: EN_TETE_NO_STORE },
    );
  }

  // L'importance effective decide : une annonce passee en critique passe par
  // le diagnostic partage et exige le code ; une moderation courante se fait
  // en un clic.
  const severiteEffective = modifications.severity ?? avant.severity;
  const diagnostic = diagnostiquerActionDestructrice({ kind: "announcement", severity: severiteEffective });
  const confirmation = diagnostic.destructrice
    ? await exigerReauthentification(request, authorization.email)
    : null;
  if (confirmation) return confirmation;

  const ecriture: Record<string, unknown> = {};
  if (modifications.title !== undefined) ecriture.title = modifications.title;
  if (modifications.severity !== undefined) ecriture.severity = modifications.severity;
  if (modifications.ends_at !== undefined) {
    if (modifications.ends_at !== null && Date.parse(modifications.ends_at) <= Date.now()) {
      return NextResponse.json(
        { error: "La fin de diffusion doit être postérieure à maintenant." },
        { status: 400, headers: EN_TETE_NO_STORE },
      );
    }
    ecriture.ends_at = modifications.ends_at;
  }
  if (modifications.body !== undefined) {
    const bodyNettoye = nettoyerHtmlAnnonce(modifications.body).trim();
    if (bodyNettoye.length < 3) {
      return NextResponse.json(
        { error: "Le message ne contient aucun contenu autorisé." },
        { status: 400, headers: EN_TETE_NO_STORE },
      );
    }
    ecriture.body = bodyNettoye;
  }
  if (modifications.target_site_ids !== undefined) {
    if (modifications.target_site_ids) {
      const { data: sitesCibles, error: erreurSitesCibles } = await supabase
        .from("sites")
        .select("id")
        .in("id", modifications.target_site_ids);
      if (erreurSitesCibles) {
        console.error("[mgs-admin] Destinataires d'annonces invérifiables.", erreurSitesCibles.message);
        return NextResponse.json(
          { error: "Les sites destinataires ne peuvent pas être vérifiés." },
          { status: 503, headers: EN_TETE_NO_STORE },
        );
      }
      if (sitesCibles?.length !== modifications.target_site_ids.length) {
        return NextResponse.json(
          { error: "Un site sélectionné n’existe plus. Actualisez la sélection avant d’enregistrer." },
          { status: 409, headers: EN_TETE_NO_STORE },
        );
      }
    }
    // null : diffusion a tous les sites. Un tableau : diffusion restreinte.
    ecriture.target_site_ids = modifications.target_site_ids;
  }

  const { data: apres, error } = await supabase
    .from("announcements")
    .update(ecriture)
    .eq("id", id)
    .select(COLONNES)
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin] Annonce non enregistrée.", error.message);
    return NextResponse.json(
      { error: "Modification non enregistrée." },
      { status: 503, headers: EN_TETE_NO_STORE },
    );
  }
  if (!apres) {
    return NextResponse.json(
      { error: "Annonce introuvable." },
      { status: 404, headers: EN_TETE_NO_STORE },
    );
  }

  await journaliserAction(supabase, authorization.email, {
    action: "annonce_modifiee",
    cible: "announcement",
    cible_id: id,
    avant,
    apres,
    detail: null,
  });
  return NextResponse.json({ ok: true, id }, { headers: EN_TETE_NO_STORE });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = suppressionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Suppression invalide." },
      { status: 400, headers: EN_TETE_NO_STORE },
    );
  }
  const { id } = parsed.data;

  // Supprimer une annonce est un geste de moderation courant (comme la
  // creer ou l'editer) : un clic, sans code personnel. Le contenu reste
  // journalise (avant/apres) pour toute reconstitution.
  const supabase = getAdminClient();
  const { data: avant, error: erreurLecture } = await supabase
    .from("announcements")
    .select("id,title,body,severity,starts_at,ends_at,target_site_ids")
    .eq("id", id)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin] Annonce illisible avant suppression.", erreurLecture.message);
    return NextResponse.json(
      { error: "Annonce non supprimée." },
      { status: 503, headers: EN_TETE_NO_STORE },
    );
  }
  if (!avant) {
    return NextResponse.json(
      { error: "Annonce introuvable." },
      { status: 404, headers: EN_TETE_NO_STORE },
    );
  }

  const { data: supprimee, error } = await supabase
    .from("announcements")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) {
    console.error("[mgs-admin] Annonce non supprimée.", error.message);
    return NextResponse.json(
      { error: "Annonce non supprimée." },
      { status: 503, headers: EN_TETE_NO_STORE },
    );
  }
  if (!(supprimee ?? []).length) {
    return NextResponse.json(
      { error: "Annonce introuvable." },
      { status: 404, headers: EN_TETE_NO_STORE },
    );
  }

  await journaliserAction(supabase, authorization.email, {
    action: "annonce_supprimee",
    cible: "announcement",
    cible_id: id,
    avant,
    apres: null,
    detail: null,
  });
  return NextResponse.json({ ok: true }, { headers: EN_TETE_NO_STORE });
}
