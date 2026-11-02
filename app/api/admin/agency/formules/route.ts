import { NextResponse } from "next/server";
import { z } from "zod";

import {
  COLONNES_PLAN,
  DEVISE_PAR_DEFAUT,
  PERIODES_FACTURATION,
  TYPES_SITE,
  type TypeSite,
  lireCaracteristiques,
  type LignePlan,
} from "@/lib/agency-shared-contract";
import { premierMessage, texteSaisi } from "@/lib/agency-validation";
import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Catalogue des formules d'abonnement de l'agence.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CETTE ROUTE COMBLE
 * ---------------------------------------------------------------------------
 * `billing_plans` existe depuis 202609290010, ses colonnes sont completees, et
 * rien ne les ecrivait. Le catalogue se lisait — en lecture seule, dans
 * l'onglet Facturation — et ne s'ecrivait nulle part : une formule ne pouvait
 * etre creee, renommee, re-tarifee ni retiree. Une taille d'essai qui change,
 * un prix qui change, une formule qu'on ne propose plus : trois decisions que la
 * base sait enregistrer et que la console ne savait pas prendre. C'est aussi un
 * trou dans le filet : `agency_services.billing_plan_id` ne pouvait que
 * designer une formule sortie de nulle part, et
 * `app/api/admin/agency/config/route.ts` repondait « Reactivez-la dans l'onglet
 * Facturation » en renvoyant vers un reactivation qui n'existait pas. Cette route
 * rend ce renvoi vrai.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CETTE ROUTE NE FAIT PAS
 * ---------------------------------------------------------------------------
 * Elle ne supprime pas de formule. `agency_services.billing_plan_id` est en
 * `ON DELETE SET NULL` : une formule supprimee laisserait ses prestations
 * rattachees sans couverture, silencieusement, et l'espace continue de les
 * facturer comme si elles n'etaient couvertes par rien. La desactivation, elle,
 * se voit et se revertit. Une formule qui ne convient plus est donc desactivee,
 * et le catalogue garde l'historique de ce qui a ete propose.
 *
 * Elle ne touche pas aux abonnements. Un abonnement appartient a un espace, son
 * statut se change dans l'onglet Facturation, qui affiche la formule, la
 * periode, le prochain encaissement et l'action de resiliation. Cette route les
 * compte pour qu'une formule ne soit jamais desactivee sans que l'on sache
 * combien d'espaces elle porte, et laisse le detail la ou il se gere. Deux
 * ecrans pour la meme decision, c'est deux regles qui divergent.
 *
 * Elle n'ordonne pas le catalogue. `sort_order` existe, mais la permutation
 * demande une ecriture par ligne : interrompue a mi-parcours, elle laisse
 * plusieurs formules a la meme place. `creer_offre` (202610020002) resout cela
 * pour les offrescommerciales par un verrou consultif ; il n'existe pas
 * d'equivalent pour les formules, donc aucune ecriture d'ordre n'est proposee
 * ici plutot qu'une ecriture qui peut laisser le catalogue en desordre. Une
 * formule creee arrive en fin de catalogue, qui est un ordre valide et lisible.
 *
 * ---------------------------------------------------------------------------
 * LES LECTURES SONT BORNEES, ET LE DISENT
 * ---------------------------------------------------------------------------
 * Cette route lit trois tables dont une croit avec le nombre de clients
 * (`billing_subscriptions`). Aucune n'est rendue en entier : au-dela d'un seuil,
 * la reponse est coupee et le dit par `tronque`, plutot que de laisser croire
 * qu'un compte est complet. Le compte porte sur les seules colonnes utiles
 * (un code de statut, un identifiant de prestation), jamais sur des lignes
 * d'espace : la reponse ne contient pas le nom d'un client.
 *
 * ---------------------------------------------------------------------------
 * LES MONTANTS SONT VALIDES AVANT L'ECRITURE, LA DEVISE NE L'EST PAS
 * ---------------------------------------------------------------------------
 * La devise vient du contrat — `DEVISE_PAR_DEFAUT` — et n'est pas un champ de
 * formulaire : un prix en euros dans un catalogue qui facture en francs CFA
 * serait un bug de saisie silencieux, et il n'y a pas de second prix en base
 * pour le rattraper. Les periodes, elles, sont une liste fermee, celle du
 * contrat et celle du CHECK `billing_interval`.
 */

/** Nombre de formules rendues au-dela duquel la liste est coupee. */
const TAILLE_FORMULES_MAX = 200;

/** Prestations couvertes rendues par formule. */
const PRESTATIONS_PAR_FORMULE_MAX = 50;

/** Prestations lues au total, toutes formules confondues. */
const PRESTATIONS_LUES_MAX = 1000;

/** Abonnements lus au total, toutes formules confondues, pour les compter. */
const ABONNEMENTS_LUS_MAX = 2000;

/** Prix maximum d'une formule : 1 000 000 F CFA. */
const PRIX_MAX_CENTS = 100_000_000;

/** Essai maximum propose, en jours. Un an, comme les delais de prestation. */
const ESSAI_MAX_JOURS = 365;

/** Erreur PostgREST reduite a ce que l'ecran doit savoir. */
type ErreurBase = { code?: string | null; message?: string | null } | null;

function refus(statut: number, message: string, champ: string | null = null) {
  return NextResponse.json({ error: message, champ }, { status: statut });
}

/**
 * Phrase publique d'un refus de la base.
 *
 * Le message de Postgres ne part jamais dans la reponse : il est en anglais et il
 * peut contenir la valeur d'une autre colonne. L'ecran recoit la regle violee,
 * en francais, avec le champ a corriger.
 */
function refusDeLaBase(erreur: ErreurBase, parDefaut: string): { statut: number; message: string; champ: string | null } {
  const code = erreur?.code ?? "";

  if (code === "23505") {
    return {
      statut: 409,
      message:
        "Ce code de formule est déjà porté par une autre offre. Les codes servent dans les liens et dans l’API : ils doivent rester uniques. Choisissez-en un autre.",
      champ: "code",
    };
  }

  if (code === "23514") {
    return { statut: 409, message: parDefaut, champ: null };
  }

  // `42P01` et `42703` : la table ou la colonne n'existe pas encore. C'est une
  // base pas a jour, pas une faute de saisie : le dire en 503 evite que
  // l'administrateur reclique sans rien changer.
  if (["42P01", "42703", "PGRST204"].includes(code)) {
    return {
      statut: 503,
      message:
        "La base de facturation n’est pas à jour : appliquez les migrations de facturation, dont 202610110001_tarifs_creation_et_entretien.sql.",
      champ: null,
    };
  }

  return { statut: 503, message: parDefaut, champ: null };
}

/* ========================================================================= *
 * Ce que la reponse contient
 * ========================================================================= */

/** Une prestation couverte par la formule, telle que le catalogue la nomme. */
type PrestationCouverte = {
  id: string;
  code: string;
  title: string;
  is_active: boolean;
};

/**
 * Une formule, et ce que l'agent doit savoir avant de la desactiver.
 *
 * `abonnements_par_statut` porte des codes, pas des libelles : la route ne
 * decide d'aucun affichage. C'est `decrireStatutAbonnement`, dans le contrat,
 * qui transforme un code en phrase, cote client comme ici.
 */
type FormuleAdmin = LignePlan & {
  prestations: PrestationCouverte[];
  /** La liste des prestations couvertes est coupee. */
  prestations_tronque: boolean;
  abonnements_total: number;
  abonnements_par_statut: Record<string, number>;
  /** Le compte des abonnements est coupe : il sous-estime, il ne ment pas. */
  abonnements_tronque: boolean;
  /**
   * Le plafond que la route a applique, renvoye pour que l'ecran n'ait pas son
   * propre chiffre. « Au moins N abonnements » doit venir de la lecture qui a
   * ete coupee : un N recopie dans un composant devient faux a la premiere
   * hausse du plafond, et rien ne le signale.
   */
  abonnements_plafond: number;
};

type ReponseFormules = {
  formules: FormuleAdmin[];
  /** Le catalogue lui-meme est plus long que ce que l'ecran montre. */
  catalogue_tronque: boolean;
};

/** Une formule relue par `lireFormule`, avec son identifiant garanti. */
type LigneFormule = LignePlan & { id: string };

function lireFormule(brut: unknown): LigneFormule | null {
  if (!brut || typeof brut !== "object") return null;
  const ligne = brut as Record<string, unknown>;
  const id = typeof ligne.id === "string" ? ligne.id : "";
  if (!id) return null;
  if (typeof ligne.code !== "string" || !ligne.code) return null;
  if (typeof ligne.name !== "string") return null;
  if (typeof ligne.price_cents !== "number" || !Number.isInteger(ligne.price_cents)) return null;
  if (ligne.billing_interval !== "month" && ligne.billing_interval !== "year") return null;
  return {
    id,
    code: ligne.code,
    name: ligne.name,
    description: typeof ligne.description === "string" && ligne.description ? ligne.description : null,
    setup_price_cents:
      typeof ligne.setup_price_cents === "number" && Number.isInteger(ligne.setup_price_cents)
        ? ligne.setup_price_cents
        : null,
    price_cents: ligne.price_cents,
    currency: typeof ligne.currency === "string" ? ligne.currency : DEVISE_PAR_DEFAUT,
    billing_interval: ligne.billing_interval,
    features: lireCaracteristiques({ features: ligne.features } as LignePlan),
    trial_days: typeof ligne.trial_days === "number" ? ligne.trial_days : 0,
    is_active: ligne.is_active === true,
    sort_order: typeof ligne.sort_order === "number" ? ligne.sort_order : 0,
    created_at: typeof ligne.created_at === "string" ? ligne.created_at : "",
    compatible_site_types: Array.isArray(ligne.compatible_site_types)
      ? ligne.compatible_site_types.filter((value): value is TypeSite => TYPES_SITE.includes(value as TypeSite))
      : [...TYPES_SITE],
  };
}

/**
 * Compter par statut sans decider du sens d'un statut.
 *
 * Le compte porte sur les lignes lues, donc il est exact tant que la lecture
 * n'a pas ete coupee. Au-dela, `abonnements_tronque` l'annonce et le nombre
 * affiche est un minimum, jamais un total pretendu.
 */
function compterParStatut(brut: unknown): Record<string, number> {
  if (!Array.isArray(brut)) return {};
  const compte: Record<string, number> = {};
  for (const ligne of brut) {
    const statut = ligne && typeof ligne === "object" ? (ligne as Record<string, unknown>).status : null;
    if (typeof statut !== "string" || !statut) continue;
    compte[statut] = (compte[statut] ?? 0) + 1;
  }
  return compte;
}

export async function GET(request: Request) {
  // Lecture au niveau `lecture` : voir un catalogue de formules et savoir
  // combien d'espaces il porte n'est pas une ecriture. Le `PATCH`, lui, exige
  // `admin`, parce que modifier un prix engage l'argent d'un client.
  const autorisation = await requirePlatformPermission(request, "billing.view");
  if ("response" in autorisation) return autorisation.response;

  const supabase = getAdminClient();
  const { data: lignes, error } = await supabase
    .from("billing_plans")
    .select(COLONNES_PLAN)
    .order("sort_order", { ascending: true })
    .order("code", { ascending: true })
    .limit(TAILLE_FORMULES_MAX + 1);
  if (error) {
    console.error("[mgs-agence-formules] Catalogue illisible.", error.message);
    return refus(503, "Le catalogue des formules est momentanément indisponible.");
  }

  const brutes = Array.isArray(lignes) ? lignes : [];
  const catalogue_tronque = brutes.length > TAILLE_FORMULES_MAX;
  const formules = brutes.slice(0, TAILLE_FORMULES_MAX).map(lireFormule).filter((ligne): ligne is LigneFormule => Boolean(ligne));

  // Une formule sans identifiant lisible n'est pas rendue, et les lectures qui
  // suivent ne la cherchent pas : c'est une ligne que la base a ecrite et que
  // cette route ne sait pas nommer, pas une formule aisque l'agent se trompe.
  const identifiants = formules.map((formule) => formule.id);
  const parIdentifiant = new Map<string, LignePlan>();
  for (const formule of formules) parIdentifiant.set(formule.id, formule);

  const prestations = new Map<string, PrestationCouverte[]>();
  let prestations_lues = 0;
  let prestations_tronquees = false;
  if (identifiants.length > 0) {
    const { data: couvertures, error: erreurCouvertures } = await supabase
      .from("agency_services")
      .select("id,billing_plan_id,code,title,is_active")
      .in("billing_plan_id", identifiants)
      .order("title", { ascending: true })
      .limit(PRESTATIONS_LUES_MAX + 1);
    if (erreurCouvertures) {
      console.error("[mgs-agence-formules] Prestations couvertes illisibles.", erreurCouvertures.message);
      return refus(503, "Les prestations couvertes par les formules sont momentanément indisponibles.");
    }
    const lignesCouvertes = Array.isArray(couvertures) ? couvertures : [];
    prestations_lues = lignesCouvertes.length;
    prestations_tronquees = lignesCouvertes.length > PRESTATIONS_LUES_MAX;
    for (const brute of lignesCouvertes.slice(0, PRESTATIONS_LUES_MAX)) {
      if (!brute || typeof brute !== "object") continue;
      const ligne = brute as Record<string, unknown>;
      const plan = typeof ligne.billing_plan_id === "string" ? ligne.billing_plan_id : null;
      const id = typeof ligne.id === "string" ? ligne.id : "";
      if (!plan || !id || !parIdentifiant.has(plan)) continue;
      const deja = prestations.get(plan) ?? [];
      if (deja.length >= PRESTATIONS_PAR_FORMULE_MAX) continue;
      deja.push({
        id,
        code: typeof ligne.code === "string" ? ligne.code : "",
        title: typeof ligne.title === "string" ? ligne.title : "",
        is_active: ligne.is_active === true,
      });
      prestations.set(plan, deja);
    }
  }

  const comptes = new Map<string, Record<string, number>>();
  let abonnements_lus = 0;
  let abonnements_tronques = false;
  if (identifiants.length > 0) {
    const { data: abonnements, error: erreurAbonnements } = await supabase
      .from("billing_subscriptions")
      .select("plan_id,status")
      .in("plan_id", identifiants)
      .limit(ABONNEMENTS_LUS_MAX + 1);
    if (erreurAbonnements) {
      console.error("[mgs-agence-formules] Abonnements illisibles.", erreurAbonnements.message);
      return refus(503, "Les abonnements rattachés aux formules sont momentanément indisponibles.");
    }
    const lignesAbonnement = Array.isArray(abonnements) ? abonnements : [];
    abonnements_lus = lignesAbonnement.length;
    abonnements_tronques = lignesAbonnement.length > ABONNEMENTS_LUS_MAX;
    for (const brute of lignesAbonnement.slice(0, ABONNEMENTS_LUS_MAX)) {
      if (!brute || typeof brute !== "object") continue;
      const plan = (brute as Record<string, unknown>).plan_id;
      if (typeof plan !== "string" || !parIdentifiant.has(plan)) continue;
      const compte = compterParStatut([brute]);
      const deja = comptes.get(plan) ?? {};
      for (const [statut, nombre] of Object.entries(compte)) {
        deja[statut] = (deja[statut] ?? 0) + nombre;
      }
      comptes.set(plan, deja);
    }
  }

  const reponse: ReponseFormules = {
    catalogue_tronque,
    formules: formules.map((formule) => {
      const par_statut = comptes.get(formule.id) ?? {};
      return {
        ...formule,
        prestations: prestations.get(formule.id) ?? [],
        // Une formule peut avoir plus de `PRESTATIONS_PAR_FORMULE_MAX`
        // prestations, ou le catalogue entier a pu etre coupe : les deux
        // disent la meme chose a l'agent, et il doit le savoir.
        prestations_tronque: prestations_tronquees || (prestations.get(formule.id)?.length ?? 0) >= PRESTATIONS_PAR_FORMULE_MAX,
        abonnements_total: abonnements_lus > ABONNEMENTS_LUS_MAX ? 0 : Object.values(par_statut).reduce((total, nombre) => total + nombre, 0),
        abonnements_par_statut: par_statut,
        abonnements_tronque: abonnements_tronques,
        abonnements_plafond: ABONNEMENTS_LUS_MAX,
      };
    }),
  };

  return NextResponse.json(reponse);
}

/* ========================================================================= *
 * Ecriture
 * ========================================================================= */

/** Une chaine vide est une absence, pas une erreur : elle devient `null`. */
function videCommeNull(schema: z.ZodType<string | null, unknown>) {
  return z.preprocess(
    (valeur) => (typeof valeur === "string" && valeur.trim() === "" ? null : valeur),
    schema.nullable(),
  );
}

/**
 * Champs d'une formule, partages par la creation et la modification.
 *
 * Le code est l'adresse de la formule dans l'API et dans les liens : il suit le
 * format du catalogue des offres et ne se modifie pas dans la chaleur d'un clic.
 * On l'affiche, on ne l'edite pas.
 */
const champsFormule = {
  code: z
    .string({ error: "Le code de la formule est obligatoire." })
    .trim()
    .min(2, "Le code doit faire au moins 2 caractères.")
    .max(64, "Le code est limité à 64 caractères.")
    .regex(
      /^[a-z0-9][a-z0-9_-]*$/,
      "Le code n’accepte que des minuscules, des chiffres, le tiret et le souligné, et doit commencer par une lettre ou un chiffre.",
    ),
  name: texteSaisi(3, 120, "Le nom de la formule"),
  description: videCommeNull(texteSaisi(0, 2000, "La description de la formule", true)),
  setup_price_cents: z
    .number({ error: "Les frais de création doivent être un nombre." })
    .int("Les frais de création doivent être un nombre entier de centimes.")
    .min(0, "Les frais de création ne peuvent pas être négatifs.")
    .max(PRIX_MAX_CENTS, "Frais de création trop élevés.")
    .nullable()
    .optional(),
  /**
   * Prix de liste, en centimes. Zero est admis : la base l'autorise et
   * `formaterTarif` l'affiche « Inclus » plutot que « 0 F CFA ».
   */
  price_cents: z
    .number({ error: "Le prix doit être un nombre." })
    .int("Le prix doit être un nombre entier de centimes.")
    .min(0, "Le prix ne peut pas être négatif.")
    .max(PRIX_MAX_CENTS, "Prix trop élevé pour une formule."),
  billing_interval: z.enum(PERIODES_FACTURATION, { error: "Période inconnue : mensuel ou annuel." }),
  trial_days: z
    .number({ error: "Le nombre de jours d’essai doit être un nombre." })
    .int("Le nombre de jours d’essai doit être un nombre entier.")
    .min(0, "L’essai ne peut pas être négatif.")
    .max(ESSAI_MAX_JOURS, "L’essai ne peut pas dépasser 365 jours."),
  caracteristiques: z
    .array(texteSaisi(1, 160, "Une caractéristique de la formule"))
    .max(20, "Une formule ne peut pas porter plus de 20 caractéristiques."),
  compatible_site_types: z.array(z.enum(TYPES_SITE)).min(1, "Choisissez au moins un type de site."),
};

/**
 * Les deux faces de la meme regle, verifiees ensemble.
 *
 * Un essai gratuit sur une formule payante a du sens — c'est le(Cancellation
 * d'essai des prestataires). Un essai sans prix n'en a pas : il promet une
 * periode offerte sur une formule qui ne coute rien, donc une periode qui ne
 * change rien pour l'espace. Ce n'est pas une erreur de la base, qui n'a pas de
 * CHECK pour ca : c'est une regle de saisie, verifiee ici pour qu'elle arrive
 * sur le bon champ et tout de suite.
 */
function verifierEssai(valeurs: { price_cents: number; trial_days: number }, signaler: (champ: string, message: string) => void) {
  if (valeurs.trial_days > 0 && valeurs.price_cents === 0) {
    signaler(
      "trial_days",
      "Une formule sans prix n’a pas besoin d’essai : la période offerte ne changerait rien pour l’espace. Laissez 0 jour, ou donnez un prix à la formule.",
    );
  }
}

/** Branche la regle d'essai sur le contexte de zod, champ par champ. */
function avecEssai<T extends z.ZodType<{ price_cents: number; trial_days: number }, unknown>>(schema: T) {
  return schema.superRefine((valeurs, contexte) => {
    verifierEssai(valeurs, (champ, message) => {
      contexte.addIssue({ code: "custom", message, path: [champ] });
    });
  });
}

const schemaCreation = avecEssai(z.object({ kind: z.literal("formule_creer"), ...champsFormule }));

const schemaModification = avecEssai(
  z.object({
    kind: z.literal("formule_modifier"),
    id: z.string({ error: "Formule inconnue." }).uuid("Formule inconnue."),
    ...champsFormule,
  }),
);

/**
 * Activation et desactivation.
 *
 * `is_active` est un seul booleen et la route refuse d'inverser un etat deja
 * pose : reecrire `is_active = true` sur une formule deja active produirait une
 * trace de journal qui pretendrait avoir change quelque chose.
 */
const schemaActivation = z.object({
  kind: z.literal("formule_activer"),
  id: z.string({ error: "Formule inconnue." }).uuid("Formule inconnue."),
  is_active: z.boolean({ error: "État de la formule invalide." }),
});

const schemaEcriture = z.discriminatedUnion("kind", [schemaCreation, schemaModification, schemaActivation]);

type Ecriture = z.infer<typeof schemaEcriture>;

type ChargeFormule = Extract<Ecriture, { kind: "formule_creer" | "formule_modifier" }>;

/**
 * Les colonnes ecrites, et rien d'autre.
 *
 * La devise vient du contrat et la position d'affichage est calculee par la
 * route : les recvvoir du navigateur ferait de l'ecran une porte d'ecriture de
 * `currency` et de `sort_order`, deux colonnes qui ne se choisissent pas a la
 * main.
 */
function valeursFormule(charge: ChargeFormule) {
  return {
    code: charge.code,
    name: charge.name,
    description: charge.description,
    setup_price_cents: charge.setup_price_cents ?? null,
    price_cents: charge.price_cents,
    billing_interval: charge.billing_interval,
    features: charge.caracteristiques,
    compatible_site_types: charge.compatible_site_types,
    trial_days: charge.trial_days,
    currency: DEVISE_PAR_DEFAUT,
  };
}

async function lireFormulePourEcriture(
  supabase: ReturnType<typeof getAdminClient>,
  id: string,
): Promise<{ ligne: LigneFormule | null; error: { message: string } | null }> {
  const { data, error } = await supabase.from("billing_plans").select(COLONNES_PLAN).eq("id", id).maybeSingle();
  return { ligne: lireFormule(data), error };
}

/**
 * Ecriture du catalogue.
 *
 * Deux familles d'echecs, et la difference est visible dans le statut : 400 et
 * 409 pour une saisie a corriger, 503 pour une panne ou une base pas a jour. Un
 * administrateur qui voit 409 sait qu'il doit changer un champ ; un
 * administrateur qui voit 503 sait qu'il doit reessayer plus tard.
 */
export async function PATCH(request: Request) {
  const autorisation = await requirePlatformPermission(request, "billing.manage");
  if ("response" in autorisation) return autorisation.response;

  const acteur = autorisation.email.trim();
  if (!acteur) {
    console.error("[mgs-agence-formules] Écriture sans acteur identifiable.");
    return refus(503, "Écriture impossible : votre compte administrateur n’est plus identifiable.");
  }

  // Un tarif est une decision d'argent : creer, retarifer ou retirer une
  // formule change ce que paieront les clients. La confirmation recente passe
  // apres l'identification de l'acteur, pour que le 428 ne masque jamais un
  // probleme de session.
  const reauthentification = await exigerReauthentification(request, autorisation.email);
  if (reauthentification) return reauthentification;

  const corps = await request.json().catch(() => null);
  const analyse = schemaEcriture.safeParse(corps);
  if (!analyse.success) {
    const premier = analyse.error.issues[0];
    // Le discriminant invalide remonte avec un message anglais de zod : on le
    // remplace plutot que de l'afficher.
    if (!premier || premier.path[0] === "kind") {
      return refus(400, "Type de modification inconnu.");
    }
    return refus(400, premierMessage(analyse.error, "Modification invalide."), premier.path.join("."));
  }

  const charge = analyse.data;
  const supabase = getAdminClient();

  if (charge.kind === "formule_creer") {
    const valeurs = valeursFormule(charge);

    // La position d'affichage est relue puis incrementee, comme le fait la route
    // de configuration pour les prestations. Aucune fonction de la base ne le
    // fait pour `billing_plans` : deux creations simultanees peuvent obtenir la
    // meme position. La consequence est limitee — le catalogue trie par
    // `sort_order` puis par `code`, donc l'ordre reste stable et lisible — et la
    // migration qui fermerait ce point reste a ecrire.
    const { data: derniere, error: erreurLecture } = await supabase
      .from("billing_plans")
      .select("sort_order")
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (erreurLecture) {
      console.error("[mgs-agence-formules] Dernière position du catalogue illisible.", erreurLecture.message);
      return refus(503, "Le catalogue des formules est momentanément indisponible.");
    }
    const sort_order = (typeof derniere?.sort_order === "number" ? derniere.sort_order : 0) + 1;

    const { data: creee, error } = await supabase
      .from("billing_plans")
      .insert({ ...valeurs, is_active: true, sort_order })
      .select("id")
      .single();
    if (error) {
      const traduite = refusDeLaBase(error, "Formule non enregistrée.");
      console.error("[mgs-agence-formules] Création de formule refusée.", error);
      return refus(traduite.statut, traduite.message, traduite.champ);
    }

    await journaliserAction(supabase, acteur, {
      action: "formule_creee",
      cible: "billing_plans",
      // La cible de la trace est l'identifiant cree : une creation dont on
      // ignore l'identifiant n'est reverifiable par personne.
      cible_id: (creee as { id: string }).id,
      avant: null,
      apres: { ...valeurs, is_active: true, sort_order },
      detail: {
        code: charge.code,
        frais_creation_cents: charge.setup_price_cents ?? null,
        prix_cents: charge.price_cents,
        periode: charge.billing_interval,
      },
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  if (charge.kind === "formule_modifier") {
    const valeurs = valeursFormule(charge);

    // L'etat avant est relu avant toute ecriture, et c'est aussi ce qui prouve
    // que la ligne existe.
    const { ligne: avant, error: erreurLecture } = await lireFormulePourEcriture(supabase, charge.id);
    if (erreurLecture) {
      console.error("[mgs-agence-formules] Formule illisible avant modification.", erreurLecture.message);
      return refus(503, "Formule illisible. Rechargez le catalogue.");
    }
    if (!avant) return refus(404, "Formule introuvable : elle a peut-être déjà été supprimée.");

    if (avant.code !== charge.code) {
      return refus(400, "Le code d’une formule ne se modifie pas : il sert d’adresse dans les liens et dans l’API. Créez une nouvelle formule.", "code");
    }

    // `is_active` n'est pas dans le nu : changer un tarif ne reactive pas une
    // formule desactivee, et reactive par surprise une formule qu'on croyait
    // encore retiree du catalogue serait pire.
    const { error } = await supabase.from("billing_plans").update(valeurs).eq("id", charge.id);
    if (error) {
      const traduite = refusDeLaBase(error, "Formule non modifiée.");
      console.error("[mgs-agence-formules] Modification de formule refusée.", error);
      return refus(traduite.statut, traduite.message, traduite.champ);
    }

    await journaliserAction(supabase, acteur, {
      action: "formule_modifiee",
      cible: "billing_plans",
      cible_id: charge.id,
      avant,
      // L'apres est la ligne complete et non le seul nu de valeurs ecrites : la
      // trace doit se lire sans aller chercher le reste de la ligne, et
      // `apres - avant` doit etre exactement ce qui a bouge.
      apres: { ...avant, ...valeurs },
      detail: {
        code: charge.code,
        frais_creation_cents: charge.setup_price_cents ?? null,
        prix_cents: charge.price_cents,
        periode: charge.billing_interval,
      },
    });
    return NextResponse.json({ ok: true });
  }

  // Desactivation ou reactivation. L'etat vise est compare a l'etat relu :
  // inverser un etat deja pose n'est pas une ecriture, c'est une trace de
  // journal quiPretendrait avoir change quelque chose.
  const { ligne: avant, error: erreurLecture } = await lireFormulePourEcriture(supabase, charge.id);
  if (erreurLecture) {
    console.error("[mgs-agence-formules] Formule illisible avant activation.", erreurLecture.message);
    return refus(503, "Formule illisible. Rechargez le catalogue.");
  }
  if (!avant) return refus(404, "Formule introuvable : elle a peut-être déjà été supprimée.");

  if (avant.is_active === charge.is_active) {
    return NextResponse.json({ ok: true });
  }

  const { error } = await supabase.from("billing_plans").update({ is_active: charge.is_active }).eq("id", charge.id);
  if (error) {
    const traduite = refusDeLaBase(error, charge.is_active ? "Formule non réactivée." : "Formule non désactivée.");
    console.error("[mgs-agence-formules] Activation refusée.", error);
    return refus(traduite.statut, traduite.message, traduite.champ);
  }

  await journaliserAction(supabase, acteur, {
    action: charge.is_active ? "formule_activee" : "formule_desactivee",
    cible: "billing_plans",
    cible_id: charge.id,
    avant: { is_active: avant.is_active },
    apres: { is_active: charge.is_active },
    detail: { code: avant.code, nom: avant.name },
  });
  return NextResponse.json({ ok: true });
}
