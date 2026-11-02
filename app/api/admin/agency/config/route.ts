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
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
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
 *
 * ---------------------------------------------------------------------------
 * LE SELECTEUR D'ESPACE EST UNE PAGE, PLUS LA TABLE
 * ---------------------------------------------------------------------------
 * `tenants` est la seule table du perimetre de la console dont le nombre de
 * lignes croit exactement comme le nombre de clients. Elle etait lue sans
 * limite, donc rendue en entier, et quatre listes deroulantes du meme ecran
 * la recevaient : a mille espaces, mille lignes dans la reponse, et quatre
 * fois mille `<option>` dans le document. La reponse porte donc :
 *
 *   `espaces`        les lignes de la page demandee, `Espace[]`, au plus
 *                    `TAILLE_ESPACES_MAX` elements ;
 *   `espaces_page`   la PAGINATION de cette page, sans les lignes :
 *                    `{ page, taille, total, pages, recherche, taille_max,
 *                    tronque, total_hors_recherche }`. `total` est le compte
 *                    exact des espaces correspondant a `recherche`, et c'est
 *                    lui qu'un compteur « n sur N » doit afficher ;
 *                    `total_hors_recherche` est le nombre d'espaces ignores de
 *                    la recherche, pour qu'un compteur affiche « 12 / 1 000 »
 *                    et non « 12 / 3 » quand l'administrateur filtre ;
 *                    `tronque` dit si la page ne contient pas tout le resultat.
 *
 * La forme est explicite et le contrat de la recherche aussi :
 * `?espaces_page=`, `?espaces_taille=` (au plus 200) et `?espaces_q=`. Sans
 * parametre, la reponse est la premiere page de 200 espaces — c'est-a-dire la
 * meme liste qu'avant pour une base de moins de deux cents espaces, et une
 * liste bornee au-dela. Une liste deroulante qui doit joindre un espace au-dela
 * de la page interroge `espaces_q` : c'est ce que servent les index trigrammes
 * `tenants_nom_trgm` et `tenants_slug_trgm` poses par 202610020001.
 *
 * Consequence assumee, et sa compensation : une prestation reservee a un
 * espace qui n'est pas dans la page ne peut plus etre nommee par le
 * selecteur. Chaque ligne du catalogue porte donc desormais son
 * `espace_nom`, relu sur les seuls espaces references par le catalogue. Une
 * page de selecteur ne suffit plus a nommer une prestation, et c'est le nom de
 * l'espace porte par la prestation qui fait foi.
 *
 * ---------------------------------------------------------------------------
 * LE REORDONNEMENT EST ECRIT PAR LA BASE
 * ---------------------------------------------------------------------------
 * La permutation est appliquee par `public.reordonner_prestations` (migration
 * 202610020002), en une instruction et dans une transaction. La boucle
 * d'`update` qu'elle remplace pouvait etre interrompue a mi-parcours — jusqu'a
 * cinq cents ecritures sequentielles — et laissait alors un catalogue avec des
 * positions en double. Le nombre de lignes que la fonction renvoie sert a
 * verifier que l'ecriture a ete complete ; il ne se compare pas au nombre
 * d'identifiants envoyes, parce qu'une ligne dont la position ne change pas
 * n'est pas ecrite, mais au nombre de lignes dont la position changeait
 * reellement.
 *
 * La fonction ecrit les positions d'UN perimetre, et `NULL` y est un perimetre
 * — le catalogue commun a tous les espaces — depuis la migration 202610050001.
 * Avant elle, `tenant_id IS NULL` ne satisfait jamais `s.tenant_id = p_tenant_id` :
 * le catalogue par defaut d'une agence neuve n'etait donc pas reordonnable, et
 * les boutons « Monter » et « Descendre » repondaient 409 dessus. Les positions
 * sont en outre GLOBALES — le catalogue trie par `sort_order, code` sans
 * distinguer les reservations — donc la fonction ne peut pas les deduire du rang
 * dans le tableau : elle les recoit. La route decoupe la permutation par
 * perimetre, en ecrit chaque part, verifie le compte de lignes ecrites contre le
 * nombre de lignes dont la position changeait reellement, et nomme le perimetre
 * lorsqu'un appel echoue apres qu'un autre a reussi.
 *
 * ---------------------------------------------------------------------------
 * LA TRACE D'AUDIT, ET CE QU'ELLE NE TRACE PAS
 * ---------------------------------------------------------------------------
 * Toute ecriture de ce fichier passe par `public.journaliser_action`
 * (migration 202610020001) : acteur, verbe francais, cible, et l'etat avant
 * puis apres. L'etat avant est toujours relu AVANT l'ecriture — une valeur
 * rendue apres coup n'a plus d'interet. Un journal indisponible ne fait jamais
 * echouer la reponse : l'ecriture, elle, a reussi, et la reprendrait a l'identique.
 * Les lectures ne sont pas journalisees : le journal ne reçoit que des
 * modifications d'etat.
 *
 * Les transitions d'une DEMANDE ne passent pas par ici : elles sont deja
 * tracees dans `agency_request_events`, qui reste la source de verite du
 * dossier client. `lib/agency-requests.ts` porte la raison de cette frontiere.
 */

/** Colonnes lues, jamais `*` : la forme de la reponse fait partie du contrat. */
const COLONNES_REGLEMENTS = `${COLONNES_AGENCE},${COLONNES_BOUTON_FLOTTANT}`;

/** Colonnes de l'identite, lues pour le journal et pour rien d'autre. */
const COLONNES_IDENTITE = "name,whatsapp,email,website";

/** Colonnes du bouton flottant, lues pour le journal. */
const COLONNES_BOUTON_ETAT =
  "bouton_flottant_actif,bouton_flottant_libelle,bouton_flottant_message,bouton_flottant_position,bouton_flottant_urgence";

/**
 * Au-dela, le nombre de demandes liees a une prestation n'est plus qu'un
 * ordre de grandeur. L'ecran l'annonce comme tel plutot que de presenter un
 * chiffre faux, qui serait lu comme un compte exact.
 */
const LIMITE_COMPTAGE = 1000;

/**
 * Plafond du selecteur d'espace, et taille de sa page par defaut.
 *
 * Deux cents lignes suffisent a remplir un selecteur et a laisser uncran de
 * recherche au-dessus : au-dela, la liste deroulee devient illisible et la
 * reponse pese. C'est la seule lecture de ce fichier qui soit bornee, parce
 * que `tenants` est la seule table dont le nombre de lignes est le nombre de
 * clients.
 */
const TAILLE_ESPACES_MAX = 200;

/** Au-dela, c'est un balayage de table que l'administrateur n'a pas demande. */
const PAGE_ESPACES_MAX = 10_000;

/**
 * Longueur maximale d'une recherche d'espace.
 *
 * Le motif est envoye dans un `ilike '%terme%'` : la borne protege la base
 * d'une saisie de cent caracteres, pas l'utilisateur d'une recherche trop
 * longue, qui n'a de sens sur aucun nom d'espace.
 */
const RECHERCHE_ESPACES_MAX = 80;

/** Plafond de la permutation acceptee, aligne sur le schema de reordonnancement. */
const LIMITE_CATALOGUE = 500;

/** Plafond de prix d'une prestation : 1 000 000 XOF, au-dela c'est une erreur. */
const PRIX_MAX_CENTS = 100_000_000;

/** Delai indicatif maximal saisi : 8 760 heures, soit un an. */
const DELAI_MAX_HEURES = 8760;

/** Une reponse d'echec : un statut, une phrase, et le champ en cause. */
function refus(statut: number, message: string, champ: string | null = null) {
  return NextResponse.json({ error: message, champ }, { status: statut });
}

/**
 * Nom lisible d'un perimetre de reordonnancement, pour un message d'echec.
 *
 * L'identifiant d'espace n'apparait pas : il n'est pas dans l'URL de cet
 * ecran et l'administrateur ne l'a pas saisi, donc l'afficher ne lui
 * apprendrait rien. Ce qui compte est de savoir QUELLE partie du catalogue est
 * restee dans son ordre precedent — et donc laquelle est desormais dans celle
 * vue avant le rechargement.
 */
function nommerPerimetre(perimetre: string | null): string {
  return perimetre === null
    ? "les prestations proposées à tous les espaces"
    : "les prestations réservées à un espace";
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

/**
 * Fonction de base absente.
 *
 * `PGRST202` est le code de PostgREST quand la fonction n'est pas dans son
 * cache de schema, `42883` celui de PostgreSQL pour un nom de fonction
 * inconnu. Les deux disent la meme chose ici : la migration 202610020002 n'est
 * pas appliquee. La reponse nomme le fichier plutot que de dire « service
 * indisponible », parce que l'action a reussir et qu'un administrateur qui
 * reclique sans rien changer ne fera que la reperdre.
 */
const FONCTION_ABSENTE = [
  "PGRST202",
  "42883",
  "42P01",
  "PGRST204",
  "PGRST203",
];

/** Message nomme pour la seule ecriture qui depend des migrations 202610020002
 *  et 202610050001. Les deux sont nommees : appliquer l'ancienne seule laisse
 *  la signature a trois arguments introuvable, et appliquer la nouvelle seule
 *  laisse la base sans fonction du tout. */
const ECRITURE_ABSENTE =
  "Le réordonnancement passe désormais par la base : les migrations " +
  "202610020002_ecritures_atomiques_de_la_console.sql puis " +
  "202610050001_reordonner_le_catalogue_commun.sql doivent être appliquées, " +
  "dans cet ordre. Aucun ordre n’a été appliqué, et le catalogue est resté tel " +
  "qu’il était.";

/* ========================================================================= *
 * La trace d'audit
 *
 * `public.journaliser_action` (migration 202610020001) est la SEULE porte
 * d'ecriture de `admin_audit_log`. On l'appelle, on n'insere jamais
 * directement dans la table.
 * ========================================================================= */

/** Une ligne du journal : ce que l'appelant sait et la base ne peut pas deviner. */
type TraceAudit = {
  /** Verbe francais, accentue : c'est une valeur lue par un humain. */
  action: string;
  /** Table concernee, ou domaine quand l'ecriture porte sur plusieurs tables. */
  cible: string;
  /** Identifiant de la cible, en texte : la ligne unique vaut « true ». */
  cible_id?: string | null;
  avant?: unknown;
  apres?: unknown;
  detail?: unknown;
};

/**
 * Ecrit une ligne du journal d'administration, sans jamais faire echouer l'appel.
 *
 * L'echec du journal ne doit pas transformer une ecriture reussie en echec :
 * l'administrateur qui reclique apres un 503 creerait une seconde prestation,
 * une seconde offre, un second ordre. La trace perdue se rattrape ; l'ecriture
 * en double, non. L'echec part donc dans le journal du serveur, ou il est au
 * moins lu, et l'appelant est rendu avec la reponse de son ecriture.
 *
 * `acteur` est l'adresse de l'administrateur telle que
 * `requirePlatformAdmin` l'a rendue : c'est la question « qui », pas « quel
 * jeton ». Une adresse vide ne serait pas acceptee par la fonction, qui leve
 * une exception ; elle est donc refusee ici, avant l'appel.
 *
 * Cette porte est locale a ce fichier tant qu'un module partage de `lib/`
 * n'existe pas : `/api/admin` en aura besoin aussi, et le jour ou il
 * l'ecrira il faudra mutualiser, sinon deux portes d'ecriture du meme
 * journal finiront par diverger.
 */
async function journaliserAction(
  supabase: ReturnType<typeof getAdminClient>,
  acteur: string,
  trace: TraceAudit,
): Promise<void> {
  if (!acteur.trim()) {
    console.error("[mgs-agence-config] Trace d'audit sans acteur identifiable.", trace.action);
    return;
  }
  const { error } = await supabase.rpc("journaliser_action", {
    p_acteur: acteur,
    p_action: trace.action,
    p_cible: trace.cible,
    p_cible_id: trace.cible_id ?? null,
    p_avant: trace.avant ?? null,
    p_apres: trace.apres ?? null,
    p_detail: trace.detail ?? null,
  });
  if (error) {
    console.error("[mgs-agence-config] Trace d'audit non écrite.", {
      action: trace.action,
      cible: trace.cible,
      code: error.code,
      detail: error.message,
    });
  }
}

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
  is_site_creation: z.boolean({ error: "Indiquez si cette prestation correspond à la création d’un site." }),
  is_training: z.boolean({ error: "Indiquez si cette prestation est une formation." }),
};

/**
 * Les deux faces de la meme regle, verifiees ensemble.
 *
 * `agency_service_prix_coherent` : gratuit -> prix absent ; payant -> prix
 * absent (sur devis) ou strictement positif. `agency_service_plan_payant` : seule une
 * prestation payante peut etre couverte par un abonnement, parce qu'une
 * prestation gratuite est deja gratuite pour tout le monde, abonne ou non, et
 * qu'un `billing_plan_id` dessus rendrait la gratuitude inexplicable plus
 * tard. Ces regles sont aussi des CHECK en base ; on les verifie ici pour que
 * l'erreur arrive sur le bon champ, en 400, et non en 409 avec le nom d'une
 * contrainte que personne ne lit.
 */
/** Les trois champs dont depend la coherence gratuit / prix / abonnement. */
type Coherence = {
  gratuit: boolean;
  prix_cents: number | null;
  billing_plan_id: string | null;
  is_site_creation: boolean;
  is_training: boolean;
};

function verifierCoherence(valeurs: Coherence, signaler: (champ: string, message: string) => void) {
  if (valeurs.gratuit && valeurs.prix_cents !== null) {
    signaler(
      "prix_cents",
      "Une prestation gratuite n’a pas de prix. Videz le montant, ou indiquez que la prestation est payante.",
    );
  }
  if (valeurs.is_site_creation && valeurs.prix_cents === null) {
    signaler("prix_cents", "La création d’un site exige un prix fixe.");
  }
  if (valeurs.gratuit && valeurs.billing_plan_id !== null) {
    signaler(
      "billing_plan_id",
      "Seule une prestation payante peut être couverte par un abonnement : une prestation gratuite l’est déjà pour tout le monde.",
    );
  }
  if (valeurs.is_site_creation && valeurs.is_training) {
    signaler("is_training", "Une prestation ne peut pas être à la fois la création du site et la formation.");
  }
  if ((valeurs.is_site_creation || valeurs.is_training) && valeurs.gratuit) {
    signaler("prix_cents", "La création du site et la formation doivent porter leur tarif payant.");
  }
  if ((valeurs.is_site_creation || valeurs.is_training) && valeurs.billing_plan_id !== null) {
    signaler("billing_plan_id", "La création du site et la formation se facturent à l’unité, hors abonnement.");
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
        message: "Une prestation gratuite n’a pas de prix ; une prestation payante peut être tarifée ou proposée sur devis.",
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
    if (detail.includes("agency_service_training_type_coherent")) {
      return {
        statut: 409,
        message: "La création du site et la formation doivent être payantes, distinctes et facturées hors abonnement.",
        champ: "is_training",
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
 * Motif de recherche, rendu inoffensif.
 *
 * Copie de `echapperRecherche` (`app/api/admin/route.ts:281`), et non
 * appel : l'extraction dans un module partage demanderait soit d'editer ce
 * fichier-la, soit de creer un module dans `lib/`, et les deux sont hors du
 * perimetre de ce changement. Cette copie est donc datee et designatee — le
 * point de rendez-vous est `lib/admin-recherche.ts`, a creer au prochain
 * changement qui touche `/api/admin`, qui en a besoin pour `sites`, `leads` et
 * `tickets` sur les memes colonnes indexees par trigrammes.
 *
 * Les deux familles de caracteres traitees ont chacune une raison, et les
 * deux restent vraies ici :
 *
 *   `%` et `_`   jokers de LIKE : « 100 % » ne doit pas remonter toute la
 *                table. Un antislash suffit, c'est le caractere d'echappement
 *                de LIKE ;
 *   `,` `(` `)` `"`  grammaire du filtre `or=` de PostgREST, qui est coupe au
 *                niveau de la virgule et compte les parentheses. Ces
 *                caracteres sont REMPLACES, pas echappes : le serveur coupe
 *                avant que LIKE ne les voie, un antislash ne protegerait donc
 *                rien et polluerait le motif.
 *
 * Le `ilike '%terme%'` reste volontairement un motif encadre de jokers : il
 * est desormais servi par les index trigrammes `tenants_nom_trgm` et
 * `tenants_slug_trgm` (migration 202610020001), la ou le commentaire d'origine
 * ne pouvait que constater le balayage. La recherche est donc aussi bornee que
 * le reste de la page : deux cents lignes rendues, quel que soit le nombre
 * d'espaces.
 */
function echapperRecherche(valeur: string): string {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

/**
 * Filtres du selecteur d'espace.
 *
 * `q` est borne, comme partout ailleurs, et il n'a pas de taille minimale :
 * une recherche d'un caractere est une recherche, et c'est l'index qui decide
 * de la servir ou de balayer. La borne qui compte est celle de la page.
 */
const schemaEspaces = z.object({
  page: z.coerce
    .number({ error: "Page des espaces invalide." })
    .int("Page des espaces invalide.")
    .min(1, "Page des espaces invalide.")
    .max(PAGE_ESPACES_MAX, "Page des espaces invalide.")
    .default(1),
  taille: z.coerce
    .number({ error: "Nombre d’espaces par page invalide." })
    .int("Nombre d’espaces par page invalide.")
    .min(1, "Nombre d’espaces par page invalide.")
    .max(TAILLE_ESPACES_MAX, `${TAILLE_ESPACES_MAX} espaces au maximum par page.`)
    .default(TAILLE_ESPACES_MAX),
  q: z
    .string({ error: "Recherche d’espace invalide." })
    .trim()
    .max(RECHERCHE_ESPACES_MAX, `Recherche trop longue : ${RECHERCHE_ESPACES_MAX} caractères au maximum.`)
    .optional(),
});

type FiltresEspaces = z.infer<typeof schemaEspaces>;

/** `?espaces_q=` et l'absence du parametre sont la meme absence de recherche. */
function parametre(url: URL, cle: string): string | undefined {
  const valeur = url.searchParams.get(cle)?.trim();
  return valeur ? valeur : undefined;
}

/**
 * Une page d'espaces, avec le compte exact du resultat.
 *
 * Le compte reste `exact` ici, contrairement a la file des demandes : une
 * ligne par client, contre une ligne par demande, et un `count(*)` sur mille
 * lignes ne coute rien. Le cout qu'il faudrait borner, ici, n'est pas le
 * compte mais les lignes rendues — c'est la page qui les borne.
 *
 * Le tri se fait sur `name` sans index B-tree : `tenants_nom_trgm` est un
 * index de trigrammes, qui sert le `ilike` et pas le tri, donc PostgreSQL
 * trie le resultat en memoire. Sur une table de mille a dix mille espaces,
 * c'est le cout du tri, pas celui de la lecture ; un index `(name)` le
 * supprimerait, et il n'a pas ete pose parce que la page bornee rend le tri
 * proportionnel au nombre de clients, pas au nombre de lignes renvoyees.
 */
async function lireEspaces(
  supabase: ReturnType<typeof getAdminClient>,
  filtres: FiltresEspaces,
): Promise<{ lignes: Espace[]; total: number; totalHorsRecherche: number } | { erreur: ErreurBase }> {
  const debut = (filtres.page - 1) * filtres.taille;
  let requete = supabase.from("tenants").select("id,name,slug", { count: "exact" });
  if (filtres.q) {
    const motif = `%${echapperRecherche(filtres.q)}%`;
    requete = requete.or(`name.ilike.${motif},slug.ilike.${motif}`);
  }

  const { data, error, count } = await requete
    .order("name", { ascending: true })
    .range(debut, debut + filtres.taille - 1);
  if (error) {
    console.error("[mgs-agence-config] Espaces illisibles.", error.message);
    return { erreur: error };
  }

  const lignes = (data ?? []) as unknown as Espace[];
  const total = count ?? lignes.length;

  // Le compte hors recherche n'est demande que lorsqu'une recherche filtre la
  // page : sans elle, les deux compteurs sont le meme, et un compteur « 12 / N »
  // affiche par les listes deroulantes de facturation doit pouvoir dire « 12 /
  // 1 000 » meme quand l'administrateur filtre sur « boutique » pour choisir
  // un client.
  if (!filtres.q) return { lignes, total, totalHorsRecherche: total };

  const { count: totalGeneral } = await supabase
    .from("tenants")
    .select("id", { count: "exact", head: true });
  return { lignes, total, totalHorsRecherche: totalGeneral ?? total };
}

/**
 * Noms des espaces reserves par le catalogue.
 *
 * Bornes par le nombre de prestations, donc petit : une lecture de plus, sur
 * les seuls identifiants que la page contient deja. Elle existe parce que la
 * page d'espaces est bornee : une prestation reservee a un espace qui n'est pas
 * dans les deux cents premiers n'a plus de nom dans le selecteur, et l'ecran
 * afficherait « proposee a tous les espaces » pour une prestation qui ne l'est
 * pas. Le nom de l'espace est donc porte par la prestation elle-meme.
 */
async function nommerEspacesDuCatalogue(
  supabase: ReturnType<typeof getAdminClient>,
  services: LigneService[],
): Promise<Map<string, string>> {
  const noms = new Map<string, string>();
  const identifiants = [
    ...new Set(services.map((service) => service.tenant_id).filter((id): id is string => typeof id === "string")),
  ];
  if (identifiants.length === 0) return noms;

  const { data, error } = await supabase.from("tenants").select("id,name,slug").in("id", identifiants);
  if (error) {
    // Une etiquette manquante n'est pas une panne : la prestation reste
    // listee, et c'est son `tenant_id` qui fait foi.
    console.error("[mgs-agence-config] Espaces du catalogue illisibles.", error.message);
    return noms;
  }
  for (const espace of (data ?? []) as { id: string; name: string; slug: string }[]) {
    noms.set(espace.id, espace.name || espace.slug);
  }
  return noms;
}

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
 *
 * Le selecteur d'espace est le seul morceau borne : voir « LE SELECTEUR
 * D'ESPACE EST UNE PAGE, PLUS LA TABLE » en tete de fichier pour la forme
 * exacte de `espaces` et de `espaces_page`. Le reste de la reponse est deja
 * borne par la nature des donnees — une ligne de reglage, un catalogue de
 * prestations, une liste de formules d'abonnement — et lire la table des
 * espaces en entier ne l'etait pas.
 *
 * La lecture exige `lecture` et non le `admin` du defaut, pour la meme raison
 * que le GET de `/api/admin` : c'est une lecture, et c'est le selecteur d'espace
 * de l'ecran de facturation qui l'appelle. Un compte en lecture seule doit
 * pouvoir choisir sur quel espace il regarde. Le PATCH garde le defaut `admin` :
 * modifier le catalogue est une ecriture.
 */
export async function GET(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.view");
  if ("response" in autorisation) return autorisation.response;

  try {
    const url = new URL(request.url);
    const filtresEspaces = schemaEspaces.safeParse({
      page: parametre(url, "espaces_page"),
      taille: parametre(url, "espaces_taille"),
      q: parametre(url, "espaces_q"),
    });
    if (!filtresEspaces.success) {
      return refus(400, premierMessage(filtresEspaces.error, "Filtres d’espaces invalides."));
    }
    const filtres = filtresEspaces.data;

    const supabase = getAdminClient();
    const [reglages, catalogue, formules, pageEspaces] = await Promise.all([
      supabase.from("agency_settings").select(COLONNES_REGLEMENTS).eq("id", true).maybeSingle(),
      supabase.from("agency_services").select(COLONNES_PRESTATION).order("sort_order", { ascending: true }),
      supabase.from("billing_plans").select("id,code,name,is_active").order("sort_order", { ascending: true }),
      lireEspaces(supabase, filtres),
    ]);

    if ("erreur" in pageEspaces) {
      const traduite = refusDeLaBase(pageEspaces.erreur, "Les espaces clients sont momentanément indisponibles.");
      return refus(traduite.statut, traduite.message, traduite.champ);
    }

    const premiereErreur = reglages.error ?? catalogue.error ?? formules.error;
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
    const [comptes, nomsEspaces] = await Promise.all([
      compterDemandes(supabase, services.map((service) => service.id)),
      nommerEspacesDuCatalogue(supabase, services),
    ]);

    return NextResponse.json({
      configuration,
      // Le bouton passe par le contrat partage : l'apercu de l'ecran et
      // l'affichage des sites clients utilisent alors la meme fonction, et ne
      // peuvent pas diverger sur le repli du libelle ou sur la position.
      bouton: presenterBoutonFlottant(lireBoutonFlottant(configuration), configuration.whatsapp),
      catalogue: {
        // `espace_nom` est ajoute par cette route, pas par le contrat : c'est
        // l'equivalent de ce que le selecteur d'espace ne peut plus garantir
        // depuis qu'il est pagine. Le reste de la ligne est `LigneService`,
        // inchange.
        services: services.map((service) => ({
          ...service,
          espace_nom: service.tenant_id ? (nomsEspaces.get(service.tenant_id) ?? null) : null,
        })),
        demandes_par_service: comptes.parService,
        comptage_tronque: comptes.tronque,
      },
      // `formules`, et non `offres` : ce sont les formules d'abonnement
      // proposees dans le formulaire d'une prestation. Les offres marketing
      // restent lue par `/api/admin`, qui en est le seul proprietaire.
      formules: (formules.data ?? []) as unknown as Formule[],
      // Les lignes de la page, `Espace[]`, au plus `TAILLE_ESPACES_MAX`.
      espaces: pageEspaces.lignes,
      // La pagination de cette page, SANS les lignes : `espaces` porte les
      // lignes, `espaces_page` porte la page. Un composant qui affiche un
      // compteur « n sur N » lit `total` ; un composant qui doit dire « la liste
      // est tronquee » lit `tronque`.
      espaces_page: {
        page: filtres.page,
        taille: filtres.taille,
        total: pageEspaces.total,
        pages: Math.max(1, Math.ceil(pageEspaces.total / filtres.taille)),
        recherche: filtres.q ?? null,
        taille_max: TAILLE_ESPACES_MAX,
        tronque: pageEspaces.total > filtres.page * filtres.taille,
        total_hors_recherche: pageEspaces.totalHorsRecherche,
      },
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
    billing_plan_id: charge.gratuit || charge.is_site_creation || charge.is_training ? null : charge.billing_plan_id,
    is_site_creation: charge.is_site_creation,
    is_training: charge.is_training,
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
/**
 * Relit une prestation avant de l'ecrire, pour avoir son etat anterieur.
 *
 * La lecture sert a deux choses a la fois, et c'est pour cela qu'elle est ici
 * plutot qu'ecrite trois fois dans le `PATCH` :
 *
 *  - la trace d'audit. Un journal qui ne dit pas ce qu'etait la ligne avant
 *    l'ecriture ne permet pas de revenir en arriere, seulement de constater un
 *    resultat ;
 *  - l'existence de la ligne. Un `update` ou un `delete` sans `select()`
 *    renvoie la meme reponse qu'il ait ecrit ou touche zero ligne : l'ecran
 *    annonçait alors « enregistre » pour une prestation supprimee par un autre
 *    onglet une seconde plus tot.
 *
 * `colonnes` laisse choisir le perimetre : la trace de l'activation ne porte
 * que `is_active`, et y glisser le prix ferait de chaque bascule de catalogue
 * une ligne de journal qui recopie tout le catalogue.
 *
 * Le typage passe par `LigneService` parce que `COLONNES_PRESTATION` est une
 * constante : PostgREST ne peut deduire une forme de ligne a partir d'un
 * `select` contenu dans une variable, et rend `GenericStringError`. Le contrat
 * est donc affirme ici, une fois, plutot que caste dans chaque branche.
 */
async function lirePrestation(
  supabase: ReturnType<typeof getAdminClient>,
  id: string,
  colonnes: string,
): Promise<{ ligne: LigneService | null; error: { message: string } | null }> {
  const { data, error } = await supabase.from("agency_services").select(colonnes).eq("id", id).maybeSingle();
  return { ligne: (data ?? null) as unknown as LigneService | null, error };
}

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
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;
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
  const acteur = autorisation.email;

  if (charge.kind === "identite" || charge.kind === "bouton") {
    const valeurs = charge.kind === "identite" ? valeursIdentite(charge) : valeursBouton(charge);
    // L'etat avant est relu, pas devine : le journal doit repondre « qu'est-ce
    // qui a change ? », et seule la ligne lue avant l'ecriture y repond. La
    // lecture porte sur les colonnes du domaine ecrit, pour que la trace de
    // l'identite ne melange pas le bouton, ni l'inverse.
    const { data: avant, error: erreurLecture } = await supabase
      .from("agency_settings")
      .select(charge.kind === "identite" ? COLONNES_IDENTITE : COLONNES_BOUTON_ETAT)
      .eq("id", true)
      .maybeSingle();
    if (erreurLecture) {
      console.error("[mgs-agence-config] Réglages illisibles avant écriture.", erreurLecture.message);
      return refus(503, "La configuration de l’agence est momentanément indisponible.");
    }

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

    // `updated_at` est exclu de l'apres : c'est l'horodatage de l'ecriture, il
    // est deja dans la colonne `at` du journal et n'apprend rien du contenu.
    const { updated_at: _horodatage, ...apres } = valeurs;
    await journaliserAction(supabase, acteur, {
      action: charge.kind === "identite" ? "modifier l’identité de l’agence" : "modifier le bouton flottant",
      cible: "agency_settings",
      // La ligne unique porte `id = true` : son identifiant est litteralement
      // « true », et c'est ce que le journal doit montrer.
      cible_id: "true",
      avant: avant ?? null,
      apres,
      detail: { domaine: charge.kind },
    });
    return NextResponse.json({ ok: true });
  }

  if (charge.kind === "prestation_creer" || charge.kind === "prestation_modifier") {
    const reference = await verifierReferences(supabase, charge.tenant_id, charge.gratuit ? null : charge.billing_plan_id);
    if (reference) return refus(reference.statut, reference.message, reference.champ ?? null);

    const valeurs = valeursPrestation(charge);

    if (charge.kind === "prestation_creer") {
      // La position d'affichage est relue puis incrementee : c'est la meme
      // lecture-puis-ecriture que `creer_offre` (202610020002) corrige pour les
      // offres par un verrou consultif. Aucune fonction equivalente n'existe
      // pour les prestations, donc la course reste possible : deux creations
      // simultanees peuvent obtenir la meme position, et le catalogue s'en
      // remettra par un reordonnancement. La migration qui ferme ce point reste
      // a ecrire ; ne pas ecrire ici un commentaire qui pretend le contraire.
      const { data: derniere } = await supabase
        .from("agency_services")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      const sort_order = (derniere?.sort_order ?? 0) + 1;
      // `.select("id")` : l'identifiant cree est la cible de la trace, et une
      // creation dont on ignore l'identifiant n'est verifiable par personne.
      const { data: creee, error } = await supabase
        .from("agency_services")
        .insert({ ...valeurs, is_active: true, sort_order })
        .select("id")
        .single();
      if (error) {
        const traduite = refusDeLaBase(error, "Prestation non enregistrée.");
        console.error("[mgs-agence-config] Création de prestation refusée.", error);
        return refus(traduite.statut, traduite.message, traduite.champ);
      }
      await journaliserAction(supabase, acteur, {
        action: "créer une prestation",
        cible: "agency_services",
        cible_id: (creee as { id: string }).id,
        // Une creation n'a pas d'etat anterieur : `avant` reste vide plutot que
        // rempli d'une ligne qui n'existait pas.
        avant: null,
        apres: { ...valeurs, is_active: true, sort_order },
        detail: { code: charge.code, tenant_id: charge.tenant_id },
      });
      return NextResponse.json({ ok: true }, { status: 201 });
    }

    // L'etat avant est relu avant toute ecriture, et c'est aussi ce qui prouve
    // que la ligne existe.
    const { ligne: avant, error: erreurLecture } = await lirePrestation(supabase, charge.id, COLONNES_PRESTATION);
    if (erreurLecture) {
      console.error("[mgs-agence-config] Prestation illisible avant modification.", erreurLecture.message);
      return refus(503, "Prestation illisible. Rechargez le catalogue.");
    }
    if (!avant) return refus(404, "Prestation introuvable : elle a peut-être déjà été supprimée.");

    // La modification est conditionnee a l'identifiant et non au code : changer
    // le code d'une prestation deja referencee casserait les liens distribues.
    const { data: modifiee, error } = await supabase
      .from("agency_services")
      .update(valeurs)
      .eq("id", charge.id)
      .select("id")
      .maybeSingle();
    if (error) {
      const traduite = refusDeLaBase(error, "Prestation non modifiée.");
      console.error("[mgs-agence-config] Modification de prestation refusée.", error);
      return refus(traduite.statut, traduite.message, traduite.champ);
    }
    if (!modifiee) {
      return refus(409, "Cette prestation a été supprimée entre-temps. Rechargez le catalogue : rien n’a été enregistré.");
    }

    await journaliserAction(supabase, acteur, {
      action: "modifier une prestation",
      cible: "agency_services",
      cible_id: charge.id,
      avant,
      // L'apres est la ligne complete et non le seul nu de valeurs ecrites : la
      // trace doit se lire sans avoir a aller chercher le reste de la ligne, et
      // `apres - avant` doit etre exactement ce qui a bouge.
      apres: { ...avant, ...valeurs },
      detail: { code: charge.code, tenant_id: charge.tenant_id },
    });
    return NextResponse.json({ ok: true });
  }

  if (charge.kind === "prestation_activer") {
    // Desactiver, jamais supprimer : la desactivation laisse la ligne en place,
    // donc les demandes passees gardent leur lien vers leur prestation.
    // Seules les colonnes utiles a la trace sont relues : `title` sert a
    // reconnaitre la prestation dans le journal, et le reste du catalogue
    // n'aurait rien a y faire.
    const { ligne: avant, error: erreurLecture } = await lirePrestation(supabase, charge.id, "id,title,is_active");
    if (erreurLecture) {
      console.error("[mgs-agence-config] Prestation illisible avant activation.", erreurLecture.message);
      return refus(503, "Prestation illisible. Rechargez le catalogue.");
    }
    if (!avant) return refus(404, "Prestation introuvable : elle a peut-être déjà été supprimée.");

    const { data: activee, error } = await supabase
      .from("agency_services")
      .update({ is_active: charge.is_active })
      .eq("id", charge.id)
      .select("id")
      .maybeSingle();
    if (error) {
      const traduite = refusDeLaBase(error, "Prestation non modifiée.");
      console.error("[mgs-agence-config] Activation refusée.", error);
      return refus(traduite.statut, traduite.message, traduite.champ);
    }
    if (!activee) {
      return refus(409, "Cette prestation a été supprimée entre-temps. Rechargez le catalogue : rien n’a été enregistré.");
    }

    // Le verbe dit l'etat obtenu, pas l'operation technique : « activer » pour
    // une prestation que l'on sort du catalogue n'est pas ce que l'ecran a
    // demande, c'est « desactiver ».
    await journaliserAction(supabase, acteur, {
      action: charge.is_active ? "activer une prestation" : "désactiver une prestation",
      cible: "agency_services",
      cible_id: charge.id,
      avant: { is_active: avant.is_active },
      apres: { is_active: charge.is_active },
      detail: { title: avant.title },
    });
    return NextResponse.json({ ok: true });
  }

  if (charge.kind === "prestation_ordonner") {
    // Le catalogue est lu une fois, borne, et trie : c'est la seule source de
    // verite sur ce qui existe et sur les positions du moment. La borne est
    // celle du schema (500 elements) ; au-dela, la permutation ne peut plus
    // etre verifiee contre le catalogue.
    const { data, error } = await supabase
      .from("agency_services")
      .select("id,tenant_id,sort_order")
      .order("sort_order", { ascending: true })
      .limit(LIMITE_CATALOGUE + 1);
    if (error) {
      console.error("[mgs-agence-config] Catalogue illisible.", error.message);
      return refus(503, "Catalogue momentanément indisponible.");
    }

    const lignes = (data ?? []) as unknown as { id: string; tenant_id: string | null; sort_order: number }[];
    if (lignes.length > LIMITE_CATALOGUE) {
      return refus(
        409,
        `Ce catalogue compte plus de ${LIMITE_CATALOGUE} prestations : il ne peut plus être réordonné en une fois. Aucun ordre n’a été appliqué.`,
      );
    }

    const connus = new Set(lignes.map((ligne) => ligne.id));
    const recus = new Set(charge.ordre);
    // La permutation doit etre exacte : meme nombre de lignes, chaque
    // identifiant connu, aucun doublon. C'est le controle que la fonction ne
    // peut pas faire — elle ne voit pas le catalogue, seulement l'ordre qu'on
    // lui donne. Les trois refus qu'elle leve (tableau vide, identifiant nul,
    // identifiant repete) restent une derniere ligne de defense cote base,
    // pour un appel qui peut venir d'ailleurs que d'ici.
    if (charge.ordre.length !== lignes.length || recus.size !== charge.ordre.length || charge.ordre.some((id) => !connus.has(id))) {
      return refus(409, "Le catalogue a changé depuis votre dernier chargement. Rechargez-le avant de réordonner : votre ordre n’a pas été appliqué.");
    }

    // `sort_order` est une position GLOBALE : le catalogue est trie par
    // `sort_order, code`, et deux prestations d'espaces differents se suivent
    // dans le meme ordre. Un appel par perimetre ne peut donc pas renumeroter
    // sa part, sinon la deuxieme prestation d'une reservation recevrait la place
    // 1 au lieu de la sienne. La fonction (migration 202610050001) prend donc
    // les positions telles qu'elles existent dans le catalogue ENTIER.
    //
    // `p_tenant_id` y designe un perimetre, et `NULL` y vaut « commun a tous les
    // espaces » : c'est le cas general, celui de toute agence dont aucune
    // prestation n'est reservee. Les partitions sont donc triees — commun
    // d'abord, puis les reserves par identifiant — pour que l'ordre d'ecriture
    // soit toujours le meme et qu'un echec partiel se reproduise.
    const perimetreDe = new Map(lignes.map((ligne) => [ligne.id, ligne.tenant_id]));
    const positions = new Map(lignes.map((ligne) => [ligne.id, ligne.sort_order]));
    const partitions = new Map<string | null, { ordre: string[]; rangs: number[]; deplacees: number }>();
    charge.ordre.forEach((id, rang) => {
      const cle = perimetreDe.get(id) ?? null;
      const groupe = partitions.get(cle);
      // Une ligne deja a sa place n'est pas reecrite par la fonction : la
      // compter dans l'attente ferait croire a une ecriture incomplete.
      const bouge = positions.get(id) !== rang;
      if (groupe) {
        groupe.ordre.push(id);
        groupe.rangs.push(rang);
        if (bouge) groupe.deplacees += 1;
      } else {
        partitions.set(cle, { ordre: [id], rangs: [rang], deplacees: bouge ? 1 : 0 });
      }
    });
    const perimetres = [...partitions.entries()].sort(([gauche], [droite]) => {
      if (gauche === droite) return 0;
      if (gauche === null) return -1;
      if (droite === null) return 1;
      return gauche.localeCompare(droite);
    });

    const deplacees = charge.ordre
      .map((id, rang) => ({ id, rang }))
      .filter(({ id, rang }) => positions.get(id) !== rang);

    // Un ordre identique a celui qui est deja en place ne modifie rien : pas
    // d'ecriture, donc pas de trace. C'est aussi le cas le plus frequent quand
    // l'administrateur enregistre un formulaire sans avoir bouge le catalogue.
    if (deplacees.length === 0) return NextResponse.json({ ok: true });

    let nbEcrites = 0;
    for (const [rangPerimetre, [perimetre, groupe]] of perimetres.entries()) {
      if (groupe.deplacees === 0) continue;
      const { data: ecrites, error: erreurEcriture } = await supabase.rpc("reordonner_prestations", {
        p_tenant_id: perimetre,
        p_ordre: groupe.ordre,
        p_positions: groupe.rangs,
      });
      const nom = nommerPerimetre(perimetre);
      if (erreurEcriture) {
        console.error("[mgs-agence-config] Réordonnancement refusé par la base.", erreurEcriture.message);
        if (FONCTION_ABSENTE.includes(erreurEcriture.code ?? "")) return refus(503, ECRITURE_ABSENTE);
        // Le premier appel qui echoue laisse le catalogue intact : le refus est
        // alors un echec, pas un demi-succes.
        return refus(
          503,
          rangPerimetre === 0
            ? `Ordre du catalogue non enregistré : ${nom}. Rechargez-le pour voir l’état réel.`
            : `Ordre du catalogue partiellement enregistré : ${nom} n’a pas été enregistré, les autres positions ont été écrites. Rechargez-le pour voir l’état réel avant de recommencer.`,
        );
      }
      const nb = Number(ecrites ?? 0);
      if (nb !== groupe.deplacees) {
        // La fonction a ecrit moins que la permutation n'en demandait : c'est le
        // seul signe observable d'une ecriture incomplete. Le dire vaut mieux
        // qu'un « enregistre » suivi d'un catalogue qui n'est pas dans l'ordre vu.
        console.error("[mgs-agence-config] Réordonnancement incomplet.", {
          perimetre,
          attendu: groupe.deplacees,
          ecrit: nb,
        });
        return refus(
          503,
          `Ordre du catalogue partiellement enregistré : ${nom} n’a pas été écrit en entier. Rechargez-le pour voir l’état réel avant de recommencer.`,
        );
      }
      nbEcrites += nb;
    }

    // Un seul perimetre — le cas ordinaire — laisse une cible de trace
    // exploitable. Un catalogue mixte n'a pas de cible unique : la liste des
    // perimetres ecrits va dans le detail plutot que de choisir le premier.
    const cible = perimetres.length === 1 ? (perimetres[0][0] ?? null) : null;
    await journaliserAction(supabase, acteur, {
      action: "réordonner le catalogue",
      cible: "agency_services",
      cible_id: cible,
      // Seules les positions changees sont tracees : elles suffisent a
      // reconstituer l'ordre d'avant puisque toutes les autres sont inchangees,
      // et cela borne la taille de la ligne quel que soit le nombre de
      // prestations.
      avant: { positions: deplacees.map(({ id }) => ({ id, sort_order: positions.get(id) ?? null })) },
      apres: { positions: deplacees.map(({ id, rang }) => ({ id, sort_order: rang })) },
      detail: {
        lignes_ecrites: nbEcrites,
        lignes_attendues: deplacees.length,
        perimetres: perimetres.map(([perimetre]) => perimetre),
      },
    });
    return NextResponse.json({ ok: true, lignes_ecrites: nbEcrites });
  }

  const { id } = charge;
  const { ligne: cible, error: erreurCible } = await lirePrestation(supabase, id, COLONNES_PRESTATION);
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
  const { data: supprimee, error } = await supabase
    .from("agency_services")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    const traduite = refusDeLaBase(error, "Prestation non supprimée.");
    console.error("[mgs-agence-config] Suppression refusée.", error);
    return refus(traduite.statut, traduite.message, traduite.champ);
  }
  if (!supprimee) {
    return refus(409, "Cette prestation a déjà été supprimée entre-temps. Rien n’a été enregistré.");
  }

  await journaliserAction(supabase, acteur, {
    action: "supprimer une prestation",
    cible: "agency_services",
    cible_id: id,
    // La ligne relue juste avant sert d'etat anterieur : une suppression ne
    // laisse pas de « apres » a ecrire, donc c'est la seule copie qui restera de
    // ce que la prestation etait.
    avant: cible,
    apres: null,
    // Ce que devient le dossier client : autant de demandes qui gardent leur
    // texte et perdent leur lien vers la prestation.
    detail: { demandes_orphelines: count ?? 0 },
  });

  return NextResponse.json({ ok: true, demandes_orphelines: count ?? 0 });
}
