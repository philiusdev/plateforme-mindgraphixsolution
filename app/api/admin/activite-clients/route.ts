import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  AGREGAT_LIMITE,
  PAGE_MAX,
  PERIODE_MAX_JOURS,
  PERIODE_PAR_DEFAUT_JOURS,
  TAILLE_BOUTIQUES,
  TAILLE_PAGE_MAX,
  calculerPanierMoyen,
  bornerAgregats,
  echapperRecherche,
  enrichirStatistiques,
  estFonctionAbsente,
  ligneAgregatDepuis,
  roleAutoriseAgregat,
  totaliserAgregats,
  type LigneAgregatEspace,
} from "@/lib/activite-clients";
import { RANG_DES_NIVEAUX } from "@/lib/niveaux-administration";

/**
 * Lit les achats et actions du backend partage apres controle du droit de lecture.
 *
 * Les routes source de Faso Mode, Royal Shop et des boutiques instanciees
 * separement ne sont pas interrogees ici : elles ne sont pas migrees vers cette base.
 *
 * ---------------------------------------------------------------------------
 * PERIODE
 * ---------------------------------------------------------------------------
 * Les indicateurs et les listes sont bornes a la periode demandee
 * (`periode_jours`, 30 par defaut, 90 au maximum — la retention des activites
 * est de 90 jours). Sans migration 202611160006 appliquee, les statistiques
 * se degrade au comportement historique (90 jours, sans filtrage de la
 * periode) plutot que de refuser la page : la reponse porte alors
 * `periode.appliquee = false` et `achats_periode_appliquee = false`, ce que
 * le client affiche. Les montants sont des entiers de francs (XOF).
 *
 * ---------------------------------------------------------------------------
 * FILTRE D'ESPACE (`tenant_id`)
 * ---------------------------------------------------------------------------
 * Le filtre `tenant_id` est verifie cote serveur AVANT toute lecture : un
 * espace inconnu est refuse (404) et le refus est journalise sans secret.
 * La console n'a pas d'ACL par espace : pour ce role, « un espace auquel il a
 * acces » est exactement la liste des espaces de la plateforme, bornee par la
 * permission exigee par la route. L'agregat par espace exige de plus le rang
 * `support` et la permission `clients.view` — c'est la seule section
 * reservee, et ses refus sont journalises.
 */
const filtresSchema = z.object({
  type: z.enum(["actions", "achats", "inscriptions"]).default("actions"),
  tenant_id: z.string().uuid().optional(),
  q: z.string().trim().max(120, "Recherche trop longue.").optional(),
  periode_jours: z.coerce.number().int().min(1).max(PERIODE_MAX_JOURS).default(PERIODE_PAR_DEFAUT_JOURS),
  page: z.coerce.number().int().min(1).max(PAGE_MAX).default(1),
  taille: z.coerce.number().int().min(1).max(TAILLE_PAGE_MAX).default(20),
  boutiques_q: z.string().trim().max(120, "Recherche de boutique trop longue.").default(""),
  boutiques_page: z.coerce.number().int().min(1).max(PAGE_MAX).default(1),
  agregat: z.enum(["1"]).optional(),
});

const statistiquesSchema = z.object({
  periode_jours: z.number().int().positive(),
  actions: z.number().int().nonnegative(),
  clients: z.number().int().nonnegative(),
  commandes: z.number().int().nonnegative(),
  montant: z.coerce.number().nonnegative(),
  boutiques_actives: z.number().int().nonnegative(),
});

const achatSchema = z.object({
  tenant_id: z.string().uuid(),
  boutique: z.string(),
  commande_id: z.string(),
  acheteur: z.string(),
  contact: z.string().nullable(),
  statut: z.string(),
  montant: z.coerce.number(),
  created_at: z.string(),
  articles: z.array(z.object({
    nom: z.string(),
    quantite: z.coerce.number(),
  })),
});

const achatsReponseSchema = z.object({
  lignes: z.array(achatSchema),
  total: z.coerce.number().int().nonnegative(),
});

const inscriptionsReponseSchema = z.object({
  depuis: z.string().datetime(),
  tenant_id: z.string().uuid().nullable().optional(),
  page: z.coerce.number().int().positive(),
  taille: z.coerce.number().int().positive(),
  lignes: z.array(z.object({
    profil_id: z.string().uuid(),
    email: z.string().email(),
    nom: z.string().nullable(),
    created_at: z.string(),
    tenant_id: z.string().uuid(),
    boutique_slug: z.string().nullable(),
    boutique_name: z.string().nullable(),
  })),
  total: z.coerce.number().int().nonnegative(),
});

const agregatSchema = z.object({
  lignes: z.array(z.unknown()),
  total_espaces: z.coerce.number().int().nonnegative().optional(),
  limite: z.coerce.number().int().positive().optional(),
});

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;

function entetesNoStore() {
  return { "Cache-Control": "no-store, private" };
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "analytics.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtresSchema.safeParse({
    type: url.searchParams.get("type") ?? undefined,
    tenant_id: url.searchParams.get("tenant_id") || undefined,
    q: url.searchParams.get("q") ?? undefined,
    periode_jours: url.searchParams.get("periode_jours") ?? undefined,
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
    boutiques_q: url.searchParams.get("boutiques_q") ?? undefined,
    boutiques_page: url.searchParams.get("boutiques_page") ?? undefined,
    agregat: url.searchParams.get("agregat") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Filtres invalides." }, { status: 400 });
  }

  const filtres = parsed.data;
  const email = authorization.email;
  const role = authorization.role;
  const RANG_SUPPORT = RANG_DES_NIVEAUX.support;
  const autoriseAgregat = roleAutoriseAgregat(role);

  // Demande explicite de l'agregat par un role qui n'y a pas droit : refus
  // net, journalise sans secret. La consultation normale (sans `agregat=1`)
  // recoit simplement la reponse sans le bloc agrege.
  if (filtres.agregat === "1" && !autoriseAgregat) {
    console.warn("[mgs-admin] Acces refuse a l'activite agregee par espace.", {
      email,
      role,
      rang: RANG_DES_NIVEAUX[role] ?? 0,
      exigence: `rang >= ${RANG_SUPPORT}`,
    });
    return NextResponse.json(
      { error: "Droits insuffisants : la consultation de l’activité agrégée par espace exige un rôle support ou supérieur." },
      { status: 403, headers: entetesNoStore() },
    );
  }

  const supabase = getAdminClient();

  // Borne de periode effective pour le flux ; les statistiques s'alignent sur
  // ce que la base sait faire, d'ou les deux valeurs ci-dessous.
  const periodeDebut = new Date(Date.now() - filtres.periode_jours * JOUR).toISOString();
  const periodeFin = new Date().toISOString();

  // Ecope serveur : un espace inconnu n'est jamais interroge. Le refus est
  // journalise sans secret (adresse, role, identifiant — jamais un jeton).
  if (filtres.tenant_id) {
    const { count, error: erreurTenant } = await supabase
      .from("tenants")
      .select("id", { count: "exact", head: true })
      .eq("id", filtres.tenant_id);
    if (erreurTenant) {
      console.error("[mgs-admin] Verification de l'espace filtre illisible.", erreurTenant.message);
      return NextResponse.json({ error: "La vérification de l’espace est momentanément indisponible." }, { status: 503 });
    }
    if ((count ?? 0) === 0) {
      console.warn("[mgs-admin] Filtre espace hors perimetre refuse.", {
        email,
        role,
        tenant_id: filtres.tenant_id,
      });
      return NextResponse.json(
        { error: "L’espace demandé n’existe pas ou n’est pas accessible." },
        { status: 404, headers: entetesNoStore() },
      );
    }
  }

  const lireBoutiques = (page: number) => {
    let requete = supabase.from("tenants").select("id,slug,name", { count: "exact" });
    if (filtres.boutiques_q) {
      const motif = `%${echapperRecherche(filtres.boutiques_q)}%`;
      requete = requete.or(`name.ilike.${motif},slug.ilike.${motif}`);
    }
    const debut = (page - 1) * TAILLE_BOUTIQUES;
    return requete
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(debut, debut + TAILLE_BOUTIQUES - 1);
  };

  const [resultatBoutiquesInitial, resultatStatistiques] = await Promise.all([
    lireBoutiques(filtres.boutiques_page),
    supabase.rpc("statistiques_activite_clients_admin", {
      p_tenant_id: filtres.tenant_id ?? null,
      p_periode_jours: filtres.periode_jours,
    }),
  ]);

  if (resultatBoutiquesInitial.error || resultatBoutiquesInitial.count === null) {
    console.error("[mgs-admin] Liste des boutiques illisible.", resultatBoutiquesInitial.error?.message);
    return NextResponse.json({ error: "La liste des boutiques est momentanément indisponible." }, { status: 503 });
  }

  // Degradation propre quand la migration 202611160006 n'est pas encore
  // appliquee : la signature historique (periode figee a 90 jours) sert de
  // secours, et `periode.appliquee` vaut false — jamais une fausse precision.
  let statistiquesBrutes: unknown = resultatStatistiques.data;
  let statistiquesErreur = resultatStatistiques.error;
  let periodeAppliquee = true;
  if (statistiquesErreur && estFonctionAbsente(statistiquesErreur)) {
    console.warn("[mgs-admin] Statistiques sur la periode indisponibles : migration 202611160006 absente, secours sur 90 jours.", {
      email,
      role,
    });
    const secours = await supabase.rpc("statistiques_activite_clients_admin", {
      p_tenant_id: filtres.tenant_id ?? null,
    });
    if (secours.error) {
      console.error("[mgs-admin] Secours sur les statistiques d'activite illisible.", secours.error.message);
      return NextResponse.json({ error: "Les chiffres d’activité sont momentanément indisponibles." }, { status: 503 });
    }
    statistiquesBrutes = secours.data;
    statistiquesErreur = null;
    periodeAppliquee = false;
  }
  if (statistiquesErreur) {
    console.error("[mgs-admin] Statistiques d’activité illisibles.", statistiquesErreur.message);
    return NextResponse.json({ error: "Les chiffres d’activité sont momentanément indisponibles." }, { status: 503 });
  }
  const statistiques = statistiquesSchema.safeParse(statistiquesBrutes);
  if (!statistiques.success) {
    console.error("[mgs-admin] Statistiques d’activité avec une forme invalide.", statistiques.error.issues);
    return NextResponse.json({ error: "Les chiffres d’activité ont renvoyé des données illisibles." }, { status: 503 });
  }
  const indicateurs = enrichirStatistiques(statistiques.data);
  const periodeStatsJours = indicateurs.periode_jours;
  const periodeDebutStats = periodeAppliquee
    ? periodeDebut
    : new Date(Date.now() - periodeStatsJours * JOUR).toISOString();

  const totalBoutiques = resultatBoutiquesInitial.count;
  const pagesBoutiques = Math.max(1, Math.ceil(totalBoutiques / TAILLE_BOUTIQUES));
  const pageBoutiques = Math.min(filtres.boutiques_page, pagesBoutiques);
  const resultatBoutiques = pageBoutiques === filtres.boutiques_page
    ? resultatBoutiquesInitial
    : await lireBoutiques(pageBoutiques);
  if (resultatBoutiques.error) {
    console.error("[mgs-admin] Dernière page des boutiques illisible.", resultatBoutiques.error.message);
    return NextResponse.json({ error: "La page des boutiques est momentanément indisponible." }, { status: 503 });
  }
  const boutiques = (resultatBoutiques.data ?? []).map((boutique) => {
    return { id: boutique.id, slug: boutique.slug, name: boutique.name };
  });

  // Agregat par espace : reserve au rang `support` et a la permission
  // `clients.view`. Un echec de cette section ne rend pas la page illisible :
  // elle est signalee indisponible, le reste est servi.
  let agregat:
    | {
        lignes: LigneAgregatEspace[];
        total_espaces: number;
        tronquee: boolean;
        achats: number;
        montant: number;
        actions: number;
        panier_moyen: number;
      }
    | null = null;
  let agregatIndisponible = false;
  if (autoriseAgregat) {
    const resultatAgregat = await supabase.rpc("agreger_activite_par_espace_admin", {
      p_depuis: periodeDebut,
      p_limite: AGREGAT_LIMITE,
    });
    if (resultatAgregat.error) {
      agregatIndisponible = true;
      if (estFonctionAbsente(resultatAgregat.error)) {
        console.warn("[mgs-admin] Agregat par espace indisponible : migration 202611160006 absente.", {
          email,
          role,
        });
      } else {
        console.error("[mgs-admin] Agregat par espace illisible.", resultatAgregat.error.message);
      }
    } else {
      const agregatParsed = agregatSchema.safeParse(resultatAgregat.data);
      const lignesBrutes = agregatParsed.success ? agregatParsed.data.lignes : [];
      const lignes: LigneAgregatEspace[] = [];
      let formeInvalide = !agregatParsed.success;
      if (!formeInvalide) {
        for (const brut of lignesBrutes) {
          const ligne = ligneAgregatDepuis(brut);
          if (!ligne) {
            formeInvalide = true;
            break;
          }
          lignes.push(ligne);
        }
      }
      if (formeInvalide) {
        agregatIndisponible = true;
        console.error("[mgs-admin] Agregat par espace avec une forme invalide.", {
          issues: agregatParsed.success ? undefined : agregatParsed.error.issues,
        });
      } else if (agregatParsed.success) {
        const bornees = bornerAgregats(lignes, AGREGAT_LIMITE);
        const totaux = totaliserAgregats(bornees.lignes);
        // Le total annonce ne peut jamais etre inferieur au nombre de lignes
        // reellement affichees, meme si la base renvoyait une valeur incoherente.
        const totalEspacesDeclare = Math.max(
          agregatParsed.data.total_espaces ?? 0,
          bornees.lignes.length,
        );
        agregat = {
          lignes: bornees.lignes,
          total_espaces: totalEspacesDeclare,
          tronquee: bornees.tronquee || totalEspacesDeclare > bornees.lignes.length,
          achats: totaux.achats,
          montant: totaux.montant,
          actions: totaux.actions,
          panier_moyen: calculerPanierMoyen(totaux.montant, totaux.achats),
        };
      }
    }
  }

  const agregatBlock = agregat
    ? { agregat }
    : agregatIndisponible
      ? { agregat_indisponible: true as const }
      : {};

  if (filtres.type === "inscriptions") {
    // Nouveaux comptes clients, captes depuis les deux schemas boutiques
    // (faso_mode + royal_shop). Bornes par la periode du contexte et par
    // espace si l'operateur filtre sur un espace.
    const resultatInscriptions = await supabase.rpc("inscriptions_clients_admin", {
      p_tenant_id: filtres.tenant_id ?? null,
      p_page: filtres.page,
      p_taille: filtres.taille,
      p_recherche: filtres.q ?? "",
      p_depuis: periodeDebut,
    });
    if (resultatInscriptions.error) {
      console.error("[mgs-admin] Inscriptions clients illisibles.", resultatInscriptions.error.message);
      return NextResponse.json({ error: "Les inscriptions clients sont momentanément indisponibles." }, { status: 503 });
    }
    const reponse = inscriptionsReponseSchema.safeParse(resultatInscriptions.data);
    if (!reponse.success) {
      console.error("[mgs-admin] Inscriptions clients forme invalide.", reponse.error.issues);
      return NextResponse.json({ error: "Les inscriptions clients ont renvoyé des données illisibles." }, { status: 503 });
    }
    return NextResponse.json({
      type: filtres.type,
      lignes: reponse.data.lignes,
      pagination: {
        page: filtres.page,
        taille: filtres.taille,
        total: reponse.data.total,
        pages: Math.min(PAGE_MAX, Math.max(1, Math.ceil(reponse.data.total / filtres.taille))),
        total_exact: true,
      },
      boutiques,
      boutiques_pagination: {
        page: pageBoutiques,
        taille: TAILLE_BOUTIQUES,
        total: totalBoutiques,
        pages: pagesBoutiques,
      },
      statistiques: indicateurs,
      periode: {
        jours: periodeStatsJours,
        debut: periodeDebutStats,
        fin: periodeFin,
        appliquee: periodeAppliquee,
      },
      agregat_autorise: autoriseAgregat,
      ...agregatBlock,
    }, { headers: entetesNoStore() });
  }

  if (filtres.type === "achats") {
    // Achats bornes par la periode ; secours historique (sans filtre) si la
    // migration 202611160006 n'est pas encore appliquee.
    let resultatAchats = await supabase.rpc("rechercher_achats_clients_admin", {
      p_tenant_id: filtres.tenant_id ?? null,
      p_page: filtres.page,
      p_taille: filtres.taille,
      p_recherche: filtres.q ?? "",
      p_depuis: periodeDebut,
    });
    let achatsPeriodeAppliquee = true;
    if (resultatAchats.error && estFonctionAbsente(resultatAchats.error)) {
      console.warn("[mgs-admin] Achats sur la periode indisponibles : migration 202611160006 absente, secours sur tout l'historique.", {
        email,
        role,
      });
      resultatAchats = await supabase.rpc("rechercher_achats_clients_admin", {
        p_tenant_id: filtres.tenant_id ?? null,
        p_page: filtres.page,
        p_taille: filtres.taille,
        p_recherche: filtres.q ?? "",
      });
      achatsPeriodeAppliquee = false;
    }
    if (resultatAchats.error) {
      console.error("[mgs-admin] Historique des achats illisible.", resultatAchats.error.message);
      return NextResponse.json({ error: "L’historique des achats est momentanément indisponible." }, { status: 503 });
    }

    const reponse = achatsReponseSchema.safeParse(resultatAchats.data);
    if (!reponse.success) {
      console.error("[mgs-admin] Historique des achats avec une forme invalide.", reponse.error.issues);
      return NextResponse.json({ error: "L’historique des achats a renvoyé des données illisibles." }, { status: 503 });
    }
    const lignesAchats = reponse.data.lignes.map((ligne) => ({
      ...ligne,
      montant: Math.round(ligne.montant),
    }));

    return NextResponse.json({
      type: filtres.type,
      lignes: lignesAchats,
      pagination: {
        page: filtres.page,
        taille: filtres.taille,
        total: reponse.data.total,
        pages: Math.min(PAGE_MAX, Math.max(1, Math.ceil(reponse.data.total / filtres.taille))),
        total_exact: true,
      },
      boutiques,
      boutiques_pagination: {
        page: pageBoutiques,
        taille: TAILLE_BOUTIQUES,
        total: totalBoutiques,
        pages: pagesBoutiques,
      },
      statistiques: indicateurs,
      periode: {
        jours: periodeStatsJours,
        debut: periodeDebutStats,
        fin: periodeFin,
        appliquee: periodeAppliquee,
      },
      achats_periode_appliquee: achatsPeriodeAppliquee,
      agregat_autorise: autoriseAgregat,
      ...agregatBlock,
    }, { headers: entetesNoStore() });
  }

  const depuisFlux = periodeDebut;
  let requete = supabase
    .from("customer_activity")
    .select("id,created_at,tenant_id,site_id,actor_id,actor_label,actor_kind,action,resource,resource_id,details", {
      count: "exact",
    })
    .gte("created_at", depuisFlux);

  if (filtres.tenant_id) requete = requete.eq("tenant_id", filtres.tenant_id);
  if (filtres.q) {
    const motif = `%${echapperRecherche(filtres.q)}%`;
    requete = requete.or(
      `actor_label.ilike.${motif},action.ilike.${motif},resource.ilike.${motif},resource_id.ilike.${motif},details->>article.ilike.${motif},details->>commande.ilike.${motif},details->>statut_apres.ilike.${motif}`,
    );
  }

  const debut = (filtres.page - 1) * filtres.taille;
  const { data, error, count } = await requete
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(debut, debut + filtres.taille - 1);

  if (error) {
    console.error("[mgs-admin] Activité des clients illisible.", error.message);
    return NextResponse.json({ error: "L’activité des clients est momentanément indisponible." }, { status: 503 });
  }

  const total = count ?? data?.length ?? 0;
  return NextResponse.json({
    type: filtres.type,
    lignes: data ?? [],
    pagination: {
      page: filtres.page,
      taille: filtres.taille,
      total,
      pages: Math.min(PAGE_MAX, Math.max(1, Math.ceil(total / filtres.taille))),
      total_exact: count !== null,
    },
    boutiques,
    boutiques_pagination: {
      page: pageBoutiques,
      taille: TAILLE_BOUTIQUES,
      total: totalBoutiques,
      pages: pagesBoutiques,
    },
    statistiques: indicateurs,
    periode: {
      jours: periodeStatsJours,
      debut: periodeDebutStats,
      fin: periodeFin,
      appliquee: periodeAppliquee,
    },
    agregat_autorise: autoriseAgregat,
    ...agregatBlock,
    retention_jours: 90,
  }, { headers: entetesNoStore() });
}
