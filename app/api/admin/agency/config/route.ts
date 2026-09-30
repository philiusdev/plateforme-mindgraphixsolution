import { NextResponse } from "next/server";
import { z } from "zod";

import {
  COLONNES_AGENCE,
  COLONNES_BOUTON_FLOTTANT,
  COLONNES_PRESTATION,
  DEVISE_PAR_DEFAUT,
  NIVEAUX_URGENCE_BOUTON,
  POSITIONS_BOUTON,
  formaterSiteWeb,
  lireBoutonFlottant,
  presenterBoutonFlottant,
  type LigneAgenceSettings,
  type LigneService,
} from "@/lib/agency-shared-contract";
import {
  normaliserTelephoneBurkinabe,
  premierMessage,
  texteSaisi,
} from "@/lib/agency-validation";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Configuration de l'agence : identite, bouton flottant, catalogue des
 * prestations.
 *
 * ---------------------------------------------------------------------------
 * UNE SEULE AGENCE, UNE SEULE CONFIGURATION
 * ---------------------------------------------------------------------------
 * `agency_settings` est un SINGULON : une colonne `boolean id` avec
 * `PRIMARY KEY (id)` et `CHECK (id)`, donc `id = true` pour l'unique ligne.
 * Aucune requete de ce fichier ne porte de `tenant_id` sur cette table, et
 * aucune reponse ne porte de configuration par site. Ce n'est pas une
 * simplification : la base rend une deuxieme ligne impossible, et une interface
 * qui pretendant regler l'identite d'une boutique en particulier reglerait en
 * realite l'identite de toutes les autres sans jamais le dire.
 *
 * Ce qui est global : le nom, le WhatsApp, l'email, le site, et le bouton
 * flottant. Ce qui est au catalogue : chaque prestation porte son
 * `tenant_id`, `NULL` signifiant « proposee a tous les espaces » et une valeur
 * signifiant « reservee a cet espace-la ». C'est la seule distinction par site
 * qui existe, et elle porte sur une prestation, jamais sur la configuration.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CETTE ROUTE REFUSE
 * ---------------------------------------------------------------------------
 *  - toute valeur hors vocabulaire ferme (position, urgence, code de
 *    prestation), pour qu'une faute de frappe ne passe pas en silence ;
 *  - une prestation gratuite avec un prix, ou sans prix, et une prestation
 *    gratuite rattachee a un abonnement : ce sont les memes regles que celles
 *    des CHECK `agency_service_prix_coherent` et `agency_service_plan_payant` ;
 *  - un bouton actif sans libelle, avant l'ecriture, pour que l'administrateur
 *    sache pourquoi avant de perdre sa saisie ;
 *  - toute reponse d'erreur construite a partir du message de la base. Le
 *    detail part dans le journal du serveur, la reponse porte une phrase
 *    francaise et le nom du champ fautif, rien de plus.
 */

/** Colonnes lues, jamais `*` : la forme de la reponse fait partie du contrat. */
const COLONNES_REGLEMENTS = `${COLONNES_AGENCE},${COLONNES_BOUTON_FLOTTANT}`;

/**
 * Au-dela, le nombre de demandes liees a une prestation n'est plus qu'un
 * ordre de grandeur. L'ecran l'annonce comme tel plutot que de presenter un
 * chiffre faux, qui serait lu comme un compte exact.
 */
const LIMITE_COMPTAGE = 1000;

/** Plafond de prix d'une prestation : 1 000 000 XOF, au-dela c'est une erreur. */
const PRIX_MAX_CENTS = 100_000_000;

/** Delai indicatif maximal saisi : 8 760 heures, soit un an. */
const DELAI_MAX_HEURES = 8760;

/** Une reponse d'echec : un statut, une phrase, et le champ en cause. */
function refus(statut: number, message: string, champ: string | null = null) {
  return NextResponse.json({ error: message, champ }, { status: statut });
}

/**
 * Base pas a jour.
 *
 * La migration 202609290017 ajoute les colonnes du bouton flottant et
 * `billing_plan_id`. Sans elle, PostgREST repond `42P01`, `42703` ou
 * `PGRST204`, et l'ecran afficherait une panne la ou il doit afficher une
 * migration a appliquer.
 */
const BASE_ABSENTE = "La base ne permet pas encore de regler cela : la migration 202609290017_agence_commune_et_bouton_flottant.sql doit être appliquée.";

/* ========================================================================= *
 * Validation
 *
 * Chaque champ porte son message en francais : `premierMessage` renvoie le
 * premier, et un message anglais sur une console francaise fait passer une
 * faute de saisie pour un bug.
 * ========================================================================= */

/** Une chaine vide est une absence, pas une erreur : elle devient `null`. */
function videCommeNull(schema: z.ZodType<string | null, unknown>) {
  return z.preprocess(
    (valeur) => (typeof valeur === "string" && valeur.trim() === "" ? null : valeur),
    schema.nullable(),
  );
}

/**
 * Numero burkinabe.
 *
 * La regle vient de `agency-validation`, celle que les demandes de prestation
 * appliquent deja : indicatif facultatif, national avec ou sans zero initial,
 * huit chiffres commencant par 2, 5, 6 ou 7. On renvoie la forme normalisee,
 * pour que la meme agence ne s'affiche pas de six facons selon l'ecran.
 */
const telephone = z
  .string({ error: "Numéro de téléphone invalide." })
  .trim()
  .max(24, "Numéro de téléphone trop long.")
  .transform(normaliserTelephoneBurkinabe)
  .refine(
    (valeur): valeur is string => valeur !== null,
    "Numéro invalide : le WhatsApp de l’agence doit être un numéro burkinabé, par exemple +226 55 12 34 56.",
  );

const email = z
  .string({ error: "Adresse email invalide." })
  .trim()
  .toLowerCase()
  .max(254, "Adresse email trop longue.")
  .email("Adresse email invalide : vérifiez qu’elle contient un « @ » et un domaine.");

/** Adresse du site : `http` ou `https` seulement, `https` ajoute si besoin. */
const siteWeb = z
  .string({ error: "Adresse du site invalide." })
  .trim()
  .max(300, "Adresse du site trop longue.")
  .transform((valeur) => formaterSiteWeb(valeur))
  .refine(
    (valeur): valeur is string => valeur !== null,
    "Adresse du site invalide : utilisez une adresse http ou https, par exemple https://exemple.bf.",
  );

/**
 * Identite de l'agence : nom et trois coordonnees facultatives.
 *
 * Les trois coordonnees peuvent disparaitre : une agence sans site vitrine
 * reste une agence. Ce qui ne peut pas disparaitre, c'est le nom, parce que
 * c'est lui qui s'affiche partout.
 */
const schemaIdentite = z.object({
  kind: z.literal("identite"),
  name: texteSaisi(2, 80, "Le nom de l’agence"),
  whatsapp: videCommeNull(telephone),
  email: videCommeNull(email),
  website: videCommeNull(siteWeb),
});

/**
 * Bouton flottant.
 *
 * `position` et `urgence` viennent des CHECK de la base : les listes sont
 * celles du contrat partage, pas deux listes de plus qui divergeraient. La
 * regle du libelle est verifiee ici, avant l'ecriture, pour que l'administrateur
 * lise la raison au lieu de decouvrir un refus apres avoir tout saisi.
 */
const schemaBouton = z
  .object({
    kind: z.literal("bouton"),
    actif: z.boolean({ error: "État du bouton invalide." }),
    libelle: z
      .string({ error: "Le libellé du bouton est obligatoire." })
      .trim()
      .max(60, "Le libellé du bouton est limité à 60 caractères."),
    message: videCommeNull(
      z
        .string({ error: "Message d’accueil invalide." })
        .max(1000, "Le message d’accueil est limité à 1000 caractères.")
        .transform((valeur) => valeur.trim() || null),
    ),
    position: z.enum(POSITIONS_BOUTON, { error: "Position inconnue : bas_droite ou bas_gauche." }),
    urgence: z.enum(NIVEAUX_URGENCE_BOUTON, { error: "Urgence inconnue : neutre ou marque." }),
  })
  .refine((valeurs) => !valeurs.actif || valeurs.libelle !== "", {
    message:
      "Le libellé du bouton est obligatoire tant que le bouton est actif : un bouton sans nom est une pastille muette pour un lecteur d’écran. Écrivez le texte, ou désactivez le bouton.",
    path: ["libelle"],
  });

/**
 * Champs d'une prestation, partages par la creation et la modification.
 *
 * Le code est l'adresse de la prestation dans l'API et dans les liens : il
 * suit le format du CHECK `agency_service_code_format` et ne se modifie pas
 * dans la chaleur d'un clic. Le modifier ferait probablement casser un lien
 * deja distribue, pour rien : on l'affiche, on ne l'edite pas.
 */
const champsPrestation = {
  code: z
    .string({ error: "Le code de la prestation est obligatoire." })
    .trim()
    .min(2, "Le code doit faire au moins 2 caractères.")
    .max(64, "Le code est limité à 64 caractères.")
    .regex(
      /^[a-z0-9][a-z0-9_-]*$/,
      "Le code n’accepte que des minuscules, des chiffres, le tiret et le souligné, et doit commencer par une lettre ou un chiffre.",
    ),
  title: texteSaisi(3, 160, "Le titre de la prestation"),
  description: videCommeNull(texteSaisi(0, 4000, "La description de la prestation", true)),
  gratuit: z.boolean({ error: "Indiquez si la prestation est gratuite ou payante." }),
  prix_cents: z
    .number({ error: "Le prix doit être un nombre." })
    .int("Le prix doit être un nombre entier de centimes.")
    .min(1, "Une prestation payante doit avoir un prix strictement positif.")
    .max(PRIX_MAX_CENTS, "Prix trop élevé pour une prestation.")
    .nullable(),
  turnaround_hours: z
    .number({ error: "Le délai doit être un nombre d’heures." })
    .int("Le délai doit être un nombre entier d’heures.")
    .min(1, "Le délai doit être d’au moins une heure.")
    .max(DELAI_MAX_HEURES, "Le délai ne peut pas dépasser 8 760 heures (un an).")
    .nullable(),
  tenant_id: z.string({ error: "Espace inconnu." }).uuid("Espace inconnu.").nullable(),
  billing_plan_id: z.string({ error: "Offre inconnue." }).uuid("Offre inconnue.").nullable(),
};

/**
 * Les deux faces de la meme regle, verifiees ensemble.
 *
 * `agency_service_prix_coherent` : gratuit -> prix absent ; payant -> prix
 * present et strictement positif. `agency_service_plan_payant` : seule une
 * prestation payante peut etre couverte par un abonnement, parce qu'une
 * prestation gratuite est deja gratuite pour tout le monde, abonne ou non, et
 * qu'un `billing_plan_id` dessus rendrait la gratuitude inexplicable plus
 * tard. Ces regles sont aussi des CHECK en base ; on les verifie ici pour que
 * l'erreur arrive sur le bon champ, en 400, et non en 409 avec le nom d'une
 * contrainte que personne ne lit.
 */
/** Les trois champs dont depend la coherence gratuit / prix / abonnement. */
type Coherence = { gratuit: boolean; prix_cents: number | null; billing_plan_id: string | null };

function verifierCoherence(valeurs: Coherence, signaler: (champ: string, message: string) => void) {
  if (valeurs.gratuit && valeurs.prix_cents !== null) {
    signaler(
      "prix_cents",
      "Une prestation gratuite n’a pas de prix. Videz le montant, ou indiquez que la prestation est payante.",
    );
  }
  if (!valeurs.gratuit && valeurs.prix_cents === null) {
    signaler(
      "prix_cents",
      "Une prestation payante doit avoir un prix : un montant absent produirait une demande traitée comme gratuite, et l’agence travaillerait sans avoir été payée.",
    );
  }
  if (valeurs.gratuit && valeurs.billing_plan_id !== null) {
    signaler(
      "billing_plan_id",
      "Seule une prestation payante peut être couverte par un abonnement : une prestation gratuite l’est déjà pour tout le monde.",
    );
  }
}

/**
 * Branche la regle de coherence sur le contexte de zod, champ par champ.
 *
 * Le type de sortie du schema est preserve : c'est ce qui permet a
 * `z.discriminatedUnion` de reconnaitre chaque variante par son `kind`, et au
 * `PATCH` de restreindre `charge` sans jamais lire une propriete absente.
 */
function avecCoherence<T extends z.ZodType<Coherence, unknown>>(schema: T) {
  return schema.superRefine((valeurs, contexte) => {
    verifierCoherence(valeurs, (champ, message) => {
      contexte.addIssue({ code: "custom", message, path: [champ] });
    });
  });
}

const schemaCreation = avecCoherence(z.object({ kind: z.literal("prestation_creer"), ...champsPrestation }));

const schemaModification = avecCoherence(
  z.object({
    kind: z.literal("prestation_modifier"),
    id: z.string({ error: "Prestation inconnue." }).uuid("Prestation inconnue."),
    ...champsPrestation,
  }),
);

const schemaActivation = z.object({
  kind: z.literal("prestation_activer"),
  id: z.string({ error: "Prestation inconnue." }).uuid("Prestation inconnue."),
  is_active: z.boolean({ error: "État de la prestation invalide." }),
});

/**
 * Reordonnancement par permutation complete.
 *
 * Le navigateur envoie toute la liste dans l'ordre voulut, et le serveur la
 * verifie : meme nombre de lignes, aucun identifiant inconnu, aucun doublon. Un
 * envoi partiel laisserait des `sort_order` en double, et deux prestations a
 * la meme place s'afficheraient dans un ordre qui depend de la base.
 */
const schemaOrdonnancement = z.object({
  kind: z.literal("prestation_ordonner"),
  ordre: z
    .array(z.string({ error: "Identifiant de prestation invalide." }).uuid("Identifiant de prestation invalide."))
    .min(1, "Le catalogue a au moins une prestation.")
    .max(500, "Catalogue trop volumineux pour être réordonné en une fois."),
});

/**
 * Suppression.
 *
 * `confirme` est obligatoire et ne peut valoir que `true`. Ce n'est pas une
 * protection contre un attaquant : c'est une protection contre l'appel d'API
 * qui ne passe pas par l'ecran, et qui supprime sans avoir montre la
 * consequence. La consequence, elle, est expliquee avant le clic.
 */
const schemaSuppression = z.object({
  kind: z.literal("prestation_supprimer"),
  id: z.string({ error: "Prestation inconnue." }).uuid("Prestation inconnue."),
  confirme: z.boolean({ error: "Suppression non confirmée." }).refine((valeur) => valeur === true, "La suppression doit être confirmée explicitement."),
});

const schemaEcriture = z.discriminatedUnion("kind", [
  schemaIdentite,
  schemaBouton,
  schemaCreation,
  schemaModification,
  schemaActivation,
  schemaOrdonnancement,
  schemaSuppression,
]);

type Ecriture = z.infer<typeof schemaEcriture>;

/** Creation ou modification : les deux portent exactement les memes champs. */
type ChargePrestation = Extract<Ecriture, { kind: "prestation_creer" | "prestation_modifier" }>;

/* ========================================================================= *
 * Ce que la base peut refuser
 * ========================================================================= */

/** Erreur PostgREST reduite a ce que l'ecran doit savoir. */
type ErreurBase = { code?: string | null; message?: string | null } | null;

const MIGRATION_ABSENTE = ["42P01", "42703", "PGRST204"];

/**
 * Phrase publique d'un refus de la base.
 *
 * Le message de Postgres ne part jamais dans la reponse : il peut contenir la
 * valeur d'une colonne d'une autre table, et il est en anglais. Ce que l'ecran
 * recoit, c'est la regle violee, en francais, avec le champ a corriger.
 *
 * `23514` est une violation de CHECK, donc une donnee refusee : c'est un 409,
 * pas un 503. Presenter une faute de saisie comme une panne du serveur
 * apprait a l'administrateur a reessayer sans rien changer.
 */
function refusDeLaBase(erreur: ErreurBase, parDefaut: string): { statut: number; message: string; champ: string | null } {
  const code = erreur?.code ?? "";
  const detail = erreur?.message ?? "";

  if (MIGRATION_ABSENTE.includes(code)) {
    return { statut: 503, message: BASE_ABSENTE, champ: null };
  }

  if (code === "23505") {
    return {
      statut: 409,
      message: "Ce code est déjà porté par une autre prestation. Les codes servent dans les liens et dans l’API : ils doivent rester uniques. Choisissez-en un autre.",
      champ: "code",
    };
  }

  if (code === "23514") {
    if (detail.includes("agency_settings_bouton_flottant_libelle")) {
      return { statut: 409, message: "Le libellé du bouton est obligatoire tant que le bouton est actif.", champ: "libelle" };
    }
    if (detail.includes("agency_settings_bouton_flottant_position")) {
      return { statut: 409, message: "Position inconnue : bas_droite ou bas_gauche.", champ: "position" };
    }
    if (detail.includes("agency_settings_bouton_flottant_urgence")) {
      return { statut: 409, message: "Urgence inconnue : neutre ou marque.", champ: "urgence" };
    }
    if (detail.includes("agency_settings_bouton_flottant_tailles")) {
      return { statut: 409, message: "Le libellé du bouton est limité à 60 caractères, son message à 1000.", champ: "libelle" };
    }
    if (detail.includes("agency_service_prix_coherent")) {
      return {
        statut: 409,
        message: "Une prestation gratuite n’a pas de prix, une prestation payante en a un, strictement positif.",
        champ: "prix_cents",
      };
    }
    if (detail.includes("agency_service_plan_payant")) {
      return {
        statut: 409,
        message: "Seule une prestation payante peut être couverte par un abonnement.",
        champ: "billing_plan_id",
      };
    }
    if (detail.includes("agency_service_code_format")) {
      return { statut: 409, message: "Format de code invalide : minuscules, chiffres, tiret et souligné uniquement.", champ: "code" };
    }
    return { statut: 409, message: parDefaut, champ: null };
  }

  if (code === "23503") {
    return {
      statut: 409,
      message: "Espace ou offre d’abonnement introuvable. Il a peut-être été supprimé entre-temps : rechargez la page.",
      champ: null,
    };
  }

  return { statut: 503, message: parDefaut, champ: null };
}

/* ========================================================================= *
 * Lecture
 * ========================================================================= */

type Espace = { id: string; name: string; slug: string };

/**
 * Une formule d'abonnement, c'est-a-dire une ligne de `billing_plans`.
 *
 * Elle porte un prix et un rattachement de prestation : c'est ce que paie un
 * espace. Elle n'a rien a voir avec une offre de `agency_offers`, qui est un
 * texte marketing affiche dans « Nos autres services » sur tous les sites et
 * gere par `/api/admin`. Deux tables, deux mots dans le code ; nommer l'une
 * « offre » dans les deux endroits rendait la distinction invisible.
 */
type Formule = { id: string; code: string; name: string; is_active: boolean };

/**
 * Compteur de demandes par prestation.
 *
 * Une seule requete, une seule colonne : c'est de la lecture, pas de l'historique
 * complet. Au-dela de `LIMITE_COMPTAGE`, on renvoie la borne basse et
 * `tronque`, parce qu'un compte faux serait lu comme un compte exact — et que ce
 * nombre sert a expliquer une suppression irreversible.
 */
async function compterDemandes(supabase: ReturnType<typeof getAdminClient>, ids: string[]) {
  const parService: Record<string, number> = {};
  for (const id of ids) parService[id] = 0;
  if (ids.length === 0) return { parService, tronque: false };

  const { data, error } = await supabase
    .from("agency_requests")
    .select("service_id")
    .in("service_id", ids)
    .limit(LIMITE_COMPTAGE + 1);
  if (error) {
    console.error("[mgs-agence-config] Demandes liées au catalogue illisibles.", error.message);
    return { parService, tronque: false };
  }

  const lignes = data ?? [];
  for (const ligne of lignes as { service_id: string | null }[]) {
    if (ligne.service_id && parService[ligne.service_id] !== undefined) {
      parService[ligne.service_id] += 1;
    }
  }
  return { parService, tronque: lignes.length > LIMITE_COMPTAGE };
}

/**
 * Toute la configuration, en une lecture.
 *
 * La reponse est faite pour qu'un ecran puisse distinguer quatre etats : la
 * lecture a reussi, la base est a jour, le catalogue est vide, ou quelque chose
 * ne va pas. Aucun de ces quatre ne se deduit d'un autre, et un catalogue vide
 * ne doit jamais ressembler a une panne — c'est l'etat de depart du catalogue.
 */
export async function GET(request: Request) {
  const autorisation = await requirePlatformAdmin(request);
  if ("response" in autorisation) return autorisation.response;

  try {
    const supabase = getAdminClient();
    const [reglages, catalogue, formules, espaces] = await Promise.all([
      supabase.from("agency_settings").select(COLONNES_REGLEMENTS).eq("id", true).maybeSingle(),
      supabase.from("agency_services").select(COLONNES_PRESTATION).order("sort_order", { ascending: true }),
      supabase.from("billing_plans").select("id,code,name,is_active").order("sort_order", { ascending: true }),
      supabase.from("tenants").select("id,name,slug").order("name", { ascending: true }),
    ]);

    const premiereErreur = reglages.error ?? catalogue.error ?? formules.error ?? espaces.error;
    if (premiereErreur) {
      const traduite = refusDeLaBase(premiereErreur, "La configuration de l’agence est momentanément indisponible.");
      console.error("[mgs-agence-config] Lecture impossible.", premiereErreur);
      return refus(traduite.statut, traduite.message, traduite.champ);
    }

    if (!reglages.data) {
      // La ligne unique est inseree par la migration 202609280006. Son absence
      // n'est pas un etat de travail : c'est une base dont la ligne de reglage a
      // disparu. On ne renvoie donc pas une configuration vide — l'administrateur
      // la enregistrerait par-dessus une donnee qu'il n'a jamais vue.
      return refus(
        503,
        "La configuration de l’agence est absente de la base. Vérifiez que la migration 202609280006_agency_catalog.sql a été appliquée et que la ligne de paramétrage existe.",
      );
    }

    const configuration = reglages.data as unknown as LigneAgenceSettings;
    const services = (catalogue.data ?? []) as unknown as LigneService[];
    const comptes = await compterDemandes(supabase, services.map((service) => service.id));

    return NextResponse.json({
      configuration,
      // Le bouton passe par le contrat partage : l'apercu de l'ecran et
      // l'affichage des sites clients utilisent alors la meme fonction, et ne
      // peuvent pas diverger sur le repli du libelle ou sur la position.
      bouton: presenterBoutonFlottant(lireBoutonFlottant(configuration), configuration.whatsapp),
      catalogue: {
        services,
        demandes_par_service: comptes.parService,
        comptage_tronque: comptes.tronque,
      },
      // `formules`, et non `offres` : ce sont les formules d'abonnement
      // proposees dans le formulaire d'une prestation. Les offres marketing
      // restent lue par `/api/admin`, qui en est le seul proprietaire.
      formules: (formules.data ?? []) as unknown as Formule[],
      espaces: (espaces.data ?? []) as unknown as Espace[],
    });
  } catch (erreur) {
    console.error("[mgs-agence-config] Lecture interrompue.", erreur);
    return refus(503, "La configuration de l’agence est momentanément indisponible.");
  }
}

/* ========================================================================= *
 * Ecriture
 * ========================================================================= */

/** Valeurs ecrites pour l'identite, colonne par colonne, rien de plus. */
function valeursIdentite(charge: Extract<Ecriture, { kind: "identite" }>) {
  return {
    name: charge.name,
    whatsapp: charge.whatsapp,
    email: charge.email,
    website: charge.website,
    updated_at: new Date().toISOString(),
  };
}

/** Valeurs ecrites pour le bouton flottant. */
function valeursBouton(charge: Extract<Ecriture, { kind: "bouton" }>) {
  return {
    bouton_flottant_actif: charge.actif,
    bouton_flottant_libelle: charge.libelle,
    bouton_flottant_message: charge.message,
    bouton_flottant_position: charge.position,
    bouton_flottant_urgence: charge.urgence,
    updated_at: new Date().toISOString(),
  };
}

/** Valeurs communes a la creation et a la modification d'une prestation. */
function valeursPrestation(charge: ChargePrestation) {
  return {
    code: charge.code,
    title: charge.title,
    description: charge.description,
    is_free: charge.gratuit,
    price_cents: charge.gratuit ? null : charge.prix_cents,
    currency: DEVISE_PAR_DEFAUT,
    turnaround_hours: charge.turnaround_hours,
    tenant_id: charge.tenant_id,
    billing_plan_id: charge.gratuit ? null : charge.billing_plan_id,
  };
}

/**
 * Verifie qu'un espace et une offre existent, et qu'une offre est encore
 * proposee.
 *
 * `billing_plan_id` est en `ON DELETE SET NULL` : rattacher une prestation a une
 * offre sortie du catalogue ne casse rien, mais la prestation cesserait
 * silencieusement d'etre couverte. Une offre retiree de la vente doit donc
 * etre reactivee avant d'etre rattachee, comme pour un abonnement.
 */
async function verifierReferences(supabase: ReturnType<typeof getAdminClient>, tenant_id: string | null, billing_plan_id: string | null) {
  if (tenant_id) {
    const { data, error } = await supabase.from("tenants").select("id").eq("id", tenant_id).maybeSingle();
    if (error) {
      console.error("[mgs-agence-config] Espace illisible.", error.message);
      return { statut: 503 as const, message: "Espaces clients momentanément indisponibles." };
    }
    if (!data) return { statut: 409 as const, message: "Cet espace client n’existe plus. Rechargez la page pour connaître les espaces disponibles.", champ: "tenant_id" };
  }

  if (billing_plan_id) {
    const { data, error } = await supabase
      .from("billing_plans")
      .select("id,name,is_active")
      .eq("id", billing_plan_id)
      .maybeSingle();
    if (error) {
      console.error("[mgs-agence-config] Offre illisible.", error.message);
      return { statut: 503 as const, message: "Offres momentanément indisponibles." };
    }
    if (!data) return { statut: 409 as const, message: "Cette offre d’abonnement n’existe pas.", champ: "billing_plan_id" };
    if (!data.is_active) {
      return {
        statut: 409 as const,
        message: `L’offre « ${data.name} » n’est plus proposée. Réactivez-la dans l’onglet Facturation avant de la rattacher à une prestation.`,
        champ: "billing_plan_id",
      };
    }
  }

  return null;
}

/**
 * Ecriture de la configuration.
 *
 * Deux familles d'echecs, et la difference est visible dans le statut : 400 et
 * 409 pour une saisie a corriger, 503 pour une panne ou une base pas a jour.
 * Un administrateur qui voit 409 sait qu'il doit changer un champ ; un
 * administrateur qui voit 503 sait qu'il doit reessayer plus tard.
 */
export async function PATCH(request: Request) {
  const autorisation = await requirePlatformAdmin(request);
  if ("response" in autorisation) return autorisation.response;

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

  if (charge.kind === "identite" || charge.kind === "bouton") {
    const valeurs = charge.kind === "identite" ? valeursIdentite(charge) : valeursBouton(charge);
    // `upsert` et non `update` : la ligne est un SINGULON cree par la
    // migration 202609280006, et l'upsert la recree si elle a disparu. Seules
    // les colonnes envoyees sont ecrites, donc regler le bouton ne touche pas
    // l'identite, et l'inverse.
    const { error } = await supabase.from("agency_settings").upsert({ id: true, ...valeurs });
    if (error) {
      const traduite = refusDeLaBase(
        error,
        charge.kind === "identite"
          ? "Coordonnées non enregistrées."
          : "Bouton flottant non enregistré.",
      );
      console.error("[mgs-agence-config] Écriture des réglages refusée.", { kind: charge.kind, error });
      return refus(traduite.statut, traduite.message, traduite.champ);
    }
    return NextResponse.json({ ok: true });
  }

  if (charge.kind === "prestation_creer" || charge.kind === "prestation_modifier") {
    const reference = await verifierReferences(supabase, charge.tenant_id, charge.gratuit ? null : charge.billing_plan_id);
    if (reference) return refus(reference.statut, reference.message, reference.champ ?? null);

    const valeurs = valeursPrestation(charge);

    if (charge.kind === "prestation_creer") {
      const { data: derniere } = await supabase
        .from("agency_services")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { error } = await supabase.from("agency_services").insert({
        ...valeurs,
        is_active: true,
        sort_order: (derniere?.sort_order ?? 0) + 1,
      });
      if (error) {
        const traduite = refusDeLaBase(error, "Prestation non enregistrée.");
        console.error("[mgs-agence-config] Création de prestation refusée.", error);
        return refus(traduite.statut, traduite.message, traduite.champ);
      }
      return NextResponse.json({ ok: true }, { status: 201 });
    }

    // La modification est conditionnee a l'identifiant et non au code : changer
    // le code d'une prestation deja referencee casserait les liens distribues.
    const { error } = await supabase.from("agency_services").update(valeurs).eq("id", charge.id);
    if (error) {
      const traduite = refusDeLaBase(error, "Prestation non modifiée.");
      console.error("[mgs-agence-config] Modification de prestation refusée.", error);
      return refus(traduite.statut, traduite.message, traduite.champ);
    }
    return NextResponse.json({ ok: true });
  }

  if (charge.kind === "prestation_activer") {
    // Desactiver, jamais supprimer : la desactivation laisse la ligne en place,
    // donc les demandes passees gardent leur lien vers leur prestation.
    const { error } = await supabase.from("agency_services").update({ is_active: charge.is_active }).eq("id", charge.id);
    if (error) {
      const traduite = refusDeLaBase(error, "Prestation non modifiée.");
      console.error("[mgs-agence-config] Activation refusée.", error);
      return refus(traduite.statut, traduite.message, traduite.champ);
    }
    return NextResponse.json({ ok: true });
  }

  if (charge.kind === "prestation_ordonner") {
    const { data, error } = await supabase.from("agency_services").select("id,sort_order");
    if (error) {
      console.error("[mgs-agence-config] Catalogue illisible.", error.message);
      return refus(503, "Catalogue momentanément indisponible.");
    }

    const lignes = (data ?? []) as unknown as { id: string; sort_order: number }[];
    const connus = new Set(lignes.map((ligne) => ligne.id));
    const recus = new Set(charge.ordre);
    // La permutation doit etre exacte : meme nombre de lignes, chaque
    // identifiant connu, aucun doublon. Sinon une ecriture partielle laisserait
    // deux prestations a la meme place.
    if (charge.ordre.length !== lignes.length || recus.size !== charge.ordre.length || charge.ordre.some((id) => !connus.has(id))) {
      return refus(409, "Le catalogue a changé depuis votre dernier chargement. Rechargez-le avant de réordonner : votre ordre n’a pas été appliqué.");
    }

    for (const [position, id] of charge.ordre.entries()) {
      const ligne = lignes.find((element) => element.id === id);
      if (ligne && ligne.sort_order === position) continue;
      const { error: erreurEcriture } = await supabase.from("agency_services").update({ sort_order: position }).eq("id", id);
      if (erreurEcriture) {
        console.error("[mgs-agence-config] Réordonnancement interrompu.", erreurEcriture.message);
        return refus(503, "Ordre du catalogue non enregistré. Rechargez-le pour voir l’état réel.");
      }
    }
    return NextResponse.json({ ok: true });
  }

  const { id } = charge;
  const { data: cible, error: erreurCible } = await supabase
    .from("agency_services")
    .select("id,title")
    .eq("id", id)
    .maybeSingle();
  if (erreurCible) {
    const traduite = refusDeLaBase(erreurCible, "Suppression impossible.");
    console.error("[mgs-agence-config] Prestation introuvable.", erreurCible);
    return refus(traduite.statut, traduite.message, traduite.champ);
  }
  if (!cible) return refus(404, "Prestation introuvable : elle a peut-être déjà été supprimée.");

  // Compte des demandes rattachees, pour que l'ecran puisse dire ce qui se passe
  // au lieu de le promettre.
  const { count } = await supabase.from("agency_requests").select("id", { count: "exact", head: true }).eq("service_id", id);

  // `agency_requests.service_id` est en `ON DELETE SET NULL` : la demande
  // survit, sa ligne `service_libelle` et `service_code` — la recopie faite au
  // moment de la demande — restent intactes, mais le lien vers la prestation
  // disparait. La desactivation, proposee par defaut dans l'interface, evite
  // precisement cela.
  const { error } = await supabase.from("agency_services").delete().eq("id", id);
  if (error) {
    const traduite = refusDeLaBase(error, "Prestation non supprimée.");
    console.error("[mgs-agence-config] Suppression refusée.", error);
    return refus(traduite.statut, traduite.message, traduite.champ);
  }

  return NextResponse.json({ ok: true, demandes_orphelines: count ?? 0 });
}
