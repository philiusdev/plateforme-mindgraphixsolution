import { NextResponse } from "next/server";

import {
  COLONNES_ABONNEMENT,
  COLONNES_PLAN,
  COLONNES_PRESTATION,
  decrirePrixService,
  formaterNom,
  formaterTarif,
  lireCaracteristiques,
  presenterAbonnement,
  type LigneAbonnement,
  type LignePlan,
  type LigneService,
} from "@/lib/agency-shared-contract";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Ce que chaque formule promet, et qui la porte.
 *
 * ---------------------------------------------------------------------------
 * LE MAILLON MANQUANT ENTRE LE CATALOGUE ET LA FACTURATION
 * ---------------------------------------------------------------------------
 * Les trois ecrans qui existent se repondent deux a deux, et aucun ne repond a
 * la question que pose un abonnement : de quelles prestations UNE formule est
 * faite.
 *
 *   - l'onglet catalogue (`components/admin-agency-config.tsx`) dit, pour
 *     chaque prestation, QUELLE formule la couvre — un badge, une seule ligne ;
 *   - l'onglet formules (`components/admin-billing-formules.tsx`) cree et
 *     edite les formules, et sait combien d'abonnements chacune porte ;
 *   - l'onglet facturation (`components/admin-billing.tsx`) liste les
 *     abonnements et les factures.
 *
 * Le sens inverse, lui, n'existe nulle part. C'est pourtant la seule
 * information qui engage l'agence — « ce que le client a paye couvre
 * exactement cela » — et c'est aussi la seule qu'on ne peut pas se souvenir.
 * Une formule dont la couverture a disparu du catalogue continue de tourner,
 * de facturer, et de renvoyer le client vers un panier incomplet, sans que
 * l'une des trois listes le signale.
 *
 * Cette route est le seul endroit du perimetre ou ce lien se lit sans ecrire
 * de SQL : `agency_services.billing_plan_id` (migration 202609290017) d'un
 * cote, `billing_subscriptions.plan_id` (migration 202609290010) de l'autre.
 *
 * ---------------------------------------------------------------------------
 * ELLE NE LIT QUE, ET ELLE NE FAIT PAS PROMESSE DE PLUS
 * ---------------------------------------------------------------------------
 * Aucune ecriture ici. La creation d'un abonnement passe par
 * `public.demarrer_abonnement` (migration 202610030002), et son changement de
 * formule n'est porte par aucune porte du perimetre : une seconde route qui
 * deplacerait un `plan_id` accepterait des souscriptions sans facture liee, ce
 * que la base interdit aujourd'hui par construction.
 *
 * Inversement, ce qui n'est pas ici est nomme plutot que promis : changer la
 * formule d'un espace, regler une facture et faire livedre un abonnement
 * restent dans l'onglet Facturation. Cette route sert a voir, pas a corriger.
 *
 * ---------------------------------------------------------------------------
 * TOUT EST BORNE, ET LA TRONCATURE EST RAPORTEE
 * ---------------------------------------------------------------------------
 * Une liste tronquee a exactement son plafond ne se distingue pas d'une liste
 * pleine : rendre 200 lignes ne prouve pas qu'il n'en existe pas 201. Le
 * routeur ne peut donc pas distinguer « exactement 200 » de « au moins 200 »,
 * et le signale plutot que de laisser l'appelant afficher un compte faux qu'il
 * lirait comme exact. Compter pour lever le doute riverait a faire un
 * `count(*)` sur les abonnements — une ligne par client — a chaque
 * rechargement, pour une information que personne n'attend.
 *
 * Les plafonds sont dimensionnes par la taille reelle de chaque liste : une
 * formule et une prestation se creent a la main, un abonnement non. Le seul
 * qui puisse mordre est donc celui des abonnements, et il mord sur la portee
 * d'un compte affiche, jamais sur son exactitude.
 */

type SupabaseAdmin = ReturnType<typeof getAdminClient>;

/** Plafond des formules rendues. */
const LIMITE_FORMULES = 200;
/** Plafond du catalogue lu. */
const LIMITE_PRESTATIONS = 500;
/** Plafond des abonnements lus : la seule liste qui depend du nombre de clients. */
const LIMITE_ABONNEMENTS = 200;

/** Colonnes de l'etiquette d'espace : jamais `*`. */
const COLONNES_ESPACE = "id,name,slug";

type ErreurBase = { code?: string; message?: string } | null;

/**
 * Une lecture bornee qui signale sa troncature.
 *
 * `range(0, limite - 1)` rend au plus `limite` lignes. La troncature est donc
 * une consequence arithmetique du rendu, pas une estimation : elle est donc
 * sure, et son absence ne prouve rien. `erreur` est distingue de `tronque`
 * parce qu'une panne n'est pas une page courte — les deux se repondent
 * diffremment, et l'ecran ne doit pas confondre « je n'ai rien » avec « je ne
 * sais pas ».
 */
async function lireBorne<T>(
  supabase: SupabaseAdmin,
  table: string,
  colonnes: string,
  tri: { colonne: string; croissant: boolean },
  limite: number,
): Promise<{ lignes: T[]; tronque: boolean; erreur: ErreurBase }> {
  const { data, error } = await supabase
    .from(table)
    .select(colonnes)
    .order(tri.colonne, { ascending: tri.croissant })
    .range(0, limite - 1);
  if (error) return { lignes: [], tronque: false, erreur: error };
  const lignes = (data ?? []) as unknown as T[];
  return { lignes, tronque: lignes.length >= limite, erreur: null };
}

type Espace = { id: string; name: string; slug: string };

/**
 * Noms des espaces abonnes, bornes par le nombre d'abonnements lus.
 *
 * Une etiquette manquante n'est pas une panne : la ligne reste listee, et c'est
 * son `tenant_id` qui fait foi. Meme regle, et meme raison, que
 * `nommerEspacesDuCatalogue` dans la route du catalogue.
 */
async function nommerEspaces(supabase: SupabaseAdmin, ids: string[]): Promise<Map<string, string>> {
  const noms = new Map<string, string>();
  const uniques = [...new Set(ids)].filter(Boolean);
  if (uniques.length === 0) return noms;

  const { data, error } = await supabase.from("tenants").select(COLONNES_ESPACE).in("id", uniques);
  if (error) {
    console.error("[mgs-agence-abonnements] Espaces abonnes illisibles.", error.message);
    return noms;
  }
  for (const espace of (data ?? []) as Espace[]) {
    noms.set(espace.id, formaterNom(espace.name || espace.slug));
  }
  return noms;
}

export async function GET(request: Request) {
  const autorisation = await requirePlatformPermission(request, "billing.view");
  if ("response" in autorisation) return autorisation.response;

  const supabase = getAdminClient();

  // Les formules d'abord : le catalogue et les abonnements sont ensuite groupes
  // par elles. Sans formule lue, il n'y a ni couverture a afficher ni
  // abonnement a rapporter, et le `sort_order` qui definit l'ordre du reste de
  // la page n'aurait pas d'ordre de reference.
  const formules = await lireBorne<LignePlan>(
    supabase,
    "billing_plans",
    COLONNES_PLAN,
    { colonne: "sort_order", croissant: true },
    LIMITE_FORMULES,
  );
  if (formules.erreur) {
    console.error("[mgs-agence-abonnements] Formules illisibles.", formules.erreur.message);
    return NextResponse.json(
      { error: "Les formules sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  const parFormule = new Map<string, LigneAbonnement[]>();
  for (const formule of formules.lignes) parFormule.set(formule.id, []);

  const [prestations, abonnements] = await Promise.all([
    // Le catalogue ENTIER, pas seulement les prestations rattachees : c'est
    // cette lecture qui permet de dire « prestation payante sans formule »,
    // et un filtre sur `billing_plan_id` ne pourrait pas le dire, puisque ces
    // lignes sont precisement celles qu'il elimine.
    lireBorne<LigneService>(
      supabase,
      "agency_services",
      COLONNES_PRESTATION,
      { colonne: "sort_order", croissant: true },
      LIMITE_PRESTATIONS,
    ),
    parFormule.size === 0
      ? Promise.resolve({ lignes: [] as LigneAbonnement[], tronque: false, erreur: null })
      : lireBorne<LigneAbonnement>(
          supabase,
          "billing_subscriptions",
          COLONNES_ABONNEMENT,
          { colonne: "current_period_end", croissant: false },
          LIMITE_ABONNEMENTS,
        ),
  ]);

  const premiereErreur = prestations.erreur ?? abonnements.erreur;
  if (premiereErreur) {
    console.error("[mgs-agence-abonnements] Lecture impossible.", premiereErreur);
    return NextResponse.json(
      { error: "La couverture des formules est momentanément indisponible." },
      { status: 503 },
    );
  }

  for (const abonnement of abonnements.lignes) {
    // `plan_id` est `ON DELETE RESTRICT`, donc la jointure ne rend pas un
    // dossier sans formule. Le test reste neanmoins : une formule lue apres
    // l'abonnement — une page de 200 sur 300 — doit rendre son dossier dans
    // `sans_formule` plutot que le perdre.
    const groupe = parFormule.get(abonnement.plan_id);
    if (groupe) groupe.push(abonnement);
  }

  const noms = await nommerEspaces(
    supabase,
    abonnements.lignes.map((abonnement) => abonnement.tenant_id),
  );

  const couverture = (formule: LignePlan) =>
    prestations.lignes.filter((service) => service.billing_plan_id === formule.id);

  return NextResponse.json({
    formules: formules.lignes.map((formule) => {
      const rattachees = couverture(formule);
      const siens = parFormule.get(formule.id) ?? [];
      return {
        id: formule.id,
        code: formule.code,
        nom: formule.name,
        description: formule.description,
        tarif: formaterTarif(formule),
        essai_jours: formule.trial_days,
        active: formule.is_active,
        caracteristiques: lireCaracteristiques(formule),
        services: rattachees.map((service) => ({
          id: service.id,
          code: service.code,
          titre: service.title,
          reservee: service.tenant_id !== null,
        })),
        services_total: rattachees.length,
        abonnements: siens.map((abonnement) => ({
          ...presenterAbonnement(abonnement, formule),
          tenant_id: abonnement.tenant_id,
          tenant_nom: noms.get(abonnement.tenant_id) ?? null,
        })),
        abonnements_total: siens.length,
      };
    }),

    // Ce que l'ecran ne peut pas deduire de la liste des formules : une
    // prestation ACTIVE et PAYANTE qu'aucune formule ne couvre. Elle continue
    // d'etre commandable et payable seule, sans que rien ne le dise ; c'est la
    // seule remarque de cette page qui demande une decision, alors que les
    // deux autres sont des constats. Une prestation gratuite ou retiree n'en
    // fait pas partie : aucune ne promet quoi que ce soit.
    services_sans_formule: prestations.lignes
      .filter((service) => service.is_active && !service.is_free && !service.billing_plan_id)
      .map((service) => ({
        id: service.id,
        code: service.code,
        titre: service.title,
        prix: decrirePrixService(service).libelle,
        reservee: service.tenant_id !== null,
      })),

    // La troncature est rapportee par lecture, pas par tableau : `tronque`
    // designe la liste dont le compte est devenu une borne, et chaque tableau
    // garde sa forme. Un compte tronque n'est pas un compte faux — il est
    // affiche comme « au moins N » — mais l'ecran doit pouvoir le dire.
    tronque: {
      formules: formules.tronque,
      prestations: prestations.tronque,
      abonnements: abonnements.tronque,
    },
  });
}