import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ADMIN_PROPRIETAIRE_EMAIL } from "@/lib/admin-security-phrase";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { diagnostiquerActionDestructrice } from "@/lib/admin-mutation-destructive";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient, ConfigurationSupabaseManquante } from "@/lib/supabase-admin";
import { situationFacturation } from "@/lib/billing/provider";
import { enregistrerProbes, siteEstActif, FENETRE_ACTIVITE_MS } from "@/lib/site-availability";
import { journaliserAction } from "@/lib/admin-journal";
import { TYPES_SITE } from "@/lib/agency-shared-contract";
import { addBillingInterval } from "@/lib/billing/dates";
import {
  instantaneAuditDemande,
  instantaneAuditTicket,
  roleAutoriseAttributionTicket,
  STATUTS_TICKET_SUPPRIMABLES_PAR_SUPPORT,
} from "@/lib/admin-ticket-policy";
import {
  filtrerMesuresParRole,
  roleAutorisePermission,
  type PermissionAdministration,
} from "@/lib/permissions-administration";
import { chercherSiteAvecUrlHttps } from "@/lib/site-invitation";
import { changerStatutTenantPublic } from "@/lib/tenant-public-access";
import { validerUrlSortante } from "@/lib/url-securite";

export const maxDuration = 60;

const updateSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("site"),
    id: z.string().uuid(),
    name: z.string().trim().min(2).max(120).optional(),
    site_type: z.enum(TYPES_SITE).optional(),
    domain_expires_at: z.string().date().nullable().optional(),
    url: z.union([
      z.string().trim().min(1).max(2048).refine((value) => {
        // Toute adresse publique saisie ici sera sondee plus tard par la
        // console : elle passe deja par le validateur d'hotes (https
        // uniquement, aucun hote prive ou interne, aucun identifiant).
        return validerUrlSortante(value).ok;
      }, "L’adresse publique doit être une URL HTTPS publique, sans identifiants ni hôte interne."),
      z.literal(""),
    ]).optional(),
  }),
  z.object({ kind: z.literal("tenant"), id: z.string().uuid(), status: z.enum(["active", "suspended"]) }),
  z.object({
    kind: z.literal("lead"),
    id: z.string().uuid(),
    status: z.enum(["nouveau", "contacte", "termine", "converti", "transfere_agence"]).optional(),
    archived: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("ticket"),
    id: z.string().uuid(),
    status: z.enum(["ouvert", "en_cours", "resolu"]).optional(),
    priority: z.enum(["urgent", "high", "normal", "low"]).optional(),
    assigned_to: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
    archived: z.boolean().optional(),
  }),
  // Les offres restent gerees ici, et ici seulement : `agency_offers` n'a pas
  // d'autre ecrivain. Le reste de la configuration de l'agence — identite,
  // bouton flottant, catalogue des prestations — passe par
  // `/api/admin/agency/config`, qui en est le seul lecteur et le seul
  // ecrivain. Une table, un lecteur, un ecrivain : c'est ce qui permet de
  // dire ce que les sites clients afficheront.
  z.object({
    kind: z.literal("offer"),
    id: z.string().uuid(),
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().min(3).max(280).optional(),
    whatsapp_message: z.string().trim().max(500).optional(),
    billing_mode: z.enum(["quote", "fixed_once", "initial_included_then_paid"]).optional(),
    price_cents: z.number().int().min(1).max(100_000_000).nullable().optional(),
    active: z.boolean().optional(),
    display_order: z.number().int().min(0).max(999).optional(),
  }),
  z.object({ kind: z.literal("billing_settings"), require_active_subscription: z.boolean() }),
  z.object({ kind: z.literal("billing_subscription"), id: z.string().uuid(), status: z.enum(["trialing", "active", "past_due", "canceled", "unpaid", "incomplete"]), current_period_end: z.string().datetime().nullable(), cancel_at_period_end: z.boolean().optional() }),
  z.object({ kind: z.literal("billing_invoice"), id: z.string().uuid(), status: z.enum(["draft", "open", "paid", "void", "uncollectible"]), paid_at: z.string().datetime().nullable() }),
]);

const createSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("announcement"),
    title: z.string().trim().min(3).max(160),
    body: z.string().trim().min(3).max(4000),
    severity: z.enum(["info", "warning", "critical"]),
    target_site_ids: z.array(z.string().uuid()).min(1, "Choisissez au moins un site ou diffusez à tous.")
      .max(100, "Une annonce peut cibler au maximum 100 sites.")
      .refine((ids) => new Set(ids).size === ids.length, "Les sites destinataires doivent être uniques.")
      .nullable(),
    ends_at: z.string().datetime().nullable(),
  }),
  z.object({
    kind: z.literal("offer"),
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(3).max(280),
    whatsapp_message: z.string().trim().min(3).max(500),
  }),
  z.object({
    kind: z.literal("site_admin"),
    tenant_id: z.string().uuid(),
    email: z.string().trim().toLowerCase().email().max(254),
    role: z.enum(["admin", "customer"]),
  }),
  z.object({
    kind: z.literal("billing_subscription"),
    tenant_id: z.string().uuid(),
    plan_id: z.string().uuid(),
    // Une periode de grace expliquee vaut mieux qu'un acces coupe : c'est ce
    // qui evite qu'un client decouvre la coupure en essayant de commander.
    grace_days: z.number().int().min(0).max(90).default(0),
    status: z.enum(["trialing", "active", "past_due"]).default("active"),
  }),
  z.object({
    kind: z.literal("billing_invoice"),
    tenant_id: z.string().uuid(),
    plan_id: z.string().uuid(),
    period_start: z.string().date(),
    period_end: z.string().date(),
    due_days: z.number().int().min(0).max(60).default(15),
  }),
]);

const deleteSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("announcement"), id: z.string().uuid() }),
  z.object({ kind: z.literal("offer"), id: z.string().uuid() }),
  z.object({ kind: z.literal("lead"), id: z.string().uuid() }),
  z.object({ kind: z.literal("ticket"), id: z.string().uuid() }),
  z.object({ kind: z.literal("site_admin"), tenant_id: z.string().uuid(), user_id: z.string().uuid() }),
  z.object({
    kind: z.literal("site"),
    id: z.string().uuid(),
    delete_github: z.boolean().optional(),
    delete_vercel: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("tenant"),
    id: z.string().uuid(),
    delete_github: z.boolean().optional(),
    delete_vercel: z.boolean().optional(),
  }),
]);

const schemaByTenant = {
  "faso-mode": "faso_mode",
  "royal-shop": "royal_shop",
} as const;

// Un client par schéma, conservé en mémoire : le tableau de bord appelle
// cette route à chaque rafraîchissement et recréait un client HTTP
// par tenant et par requête.
// Le client est cree avec un schema dynamique, d'ou un type volontairement
// large : on n'utilise ici que from().select({ count }).
const clientsParSchema = new Map<string, SupabaseClient<any, any, any>>();

function clientTenant(schema: string) {
  const existant = clientsParSchema.get(schema);
  if (existant) return existant;
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { db: { schema }, auth: { autoRefreshToken: false, persistSession: false } },
  );
  clientsParSchema.set(schema, client);
  return client;
}

/* ========================================================================= *
 * LA LECTURE DU TABLEAU DE BORD : UN COUT CONSTANT
 *
 * Cette page est la seule qui frequente TOUTE la plateforme. Elle doit donc
 * repondre en un cout independant de la taille de la base. Ce qui etait fait,
 * et ce qui est fait maintenant, se resume en quatre nombres :
 *
 *   - `tenants` et `sites` etaient lus SANS LIMITE, tries par nom, et
 *     serialises dans un seul `NextResponse.json` : a 10 000 sites, la reponse
 *     portait 20 000 lignes, plus 10 000 objets `commerce`, et le navigateur
 *     faisait 10 000 × 10 000 comparaisons pour les rendre ;
 *   - `open_leads` et `open_tickets` etaient comptes sur des tableaux DEJA
 *     tronques a 50 lignes : « 50 demandes a traiter » s'affichait pour 50
 *     comme pour 50 000 demandes en attente. C'etait un defaut de VALEUR,
 *     pas de vitesse ;
 *   - `billing_subscriptions` et `billing_invoices` etaient lus en entier,
 *     avec deux jointures imbriquees, pour produire un resume et une liste de
 *     factures impayees ;
 *   - le registre des membres chargeait les lignes de tous les espaces
 *     affiches, avec un plafond global qui rendait certains totaux inexacts.
 *     Il vit maintenant dans `/api/admin/membres`, qui ne lit qu'un espace et
 *     une page a la fois.
 *
 * La reponse est donc decoupee en SECTIONS. Chacune est bornee, les deux
 * listes longues sont paginees cote serveur, et `?sections=` permet de ne
 * redemander que ce qu'une action a reellement change : corriger dix tickets
 * ne relit plus dix fois toute la plateforme.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CETTE ROUTE REFUSE DESORMAIS, PARCE QUE LES MESURES L'ONT PROUVE
 * ---------------------------------------------------------------------------
 *
 *   1. Une ECRITURE QUI N'ANNONCE PAS. `update().eq("id", id)` sans `select()`
 *      renvoie `{ok: true}` meme quand zero ligne n'a bouge : l'ecran affichait
 *      « enregistre » sans qu'une colonne n'ait change. Toute mise a jour passe
 *      desormais par `.select()` et repond 404 quand la ligne n'existe pas.
 *   2. UNE MUTATION SANS TRACE. Suspendre un espace, encaisser une facture,
 *      nommer ou retirer un membre ne laissait rien : `admin_audit_log` (migration
 *      202610020001) note maintenant chaque modification d'etat, avec la valeur
 *      avant et apres, via l'unique porte `journaliser_action()`.
 *   3. UNE ECRITURE EN PLUSIEURS REQUETES. Creer une facture etait cinq
 *      requetes — reglages, offre, numero, abonnement, facture, ligne — dont
 *      l'echec de la derniere laissait une creance sans detail, et un rejeu en
 *      creait une seconde. Les deux ecritures consequences de cette route
 *      passent par `creer_facture()` et `creer_offre()` (migration
 *      202610020002), donc dans une seule transaction SQL.
 *   4. UN TRI CONCATENE A LA CHAINE. Une valeur de tri venue de l'URL est
 *      refusee par une liste blanche et n'atteint jamais la requete : le
 *      `order()` recoit une colonne d'une liste fermee, jamais une chaine.
 *   5. LE SEPTIEME ALLER-RETOUR DU BANDEAU. Les sept mesures du RPC
 *      `mesures_plateforme(p_seuil)`, en une requete, sur des
 *      colonnes indexees — plus `failed_operations`, lue a part : la migration
 *      qui porte la fonction n'a pas a connaitre le cycle de vie des sites.
 *      Le seuil vient toujours de `FENETRE_ACTIVITE_MS` :
 *      la fenetre d'activite s'ecrit a un seul endroit dans le depot.
 *
 * Ce qui reste hors de portee de cette route, et non par oubli : le tri des
 * factures impayees et des factures par numero ne profite d'aucun index, donc
 * la base trie en memoire. Un index se pose par migration. Ce qui est pose est
 * dit ici, et `verifier-migrations` le controle.
 * ========================================================================= */

/** Sections que le GET sait produire. Cette liste fait autorite : `?sections=`. */
const SECTIONS = ["metrics", "sites", "tenants", "commerce", "leads", "tickets", "announcements", "offres", "billing"] as const;
type Section = (typeof SECTIONS)[number];
const PERMISSION_PAR_SECTION: Record<Section, PermissionAdministration> = {
  metrics: "dashboard.view",
  sites: "sites.view",
  tenants: "clients.view",
  commerce: "clients.view",
  leads: "support.view",
  tickets: "support.view",
  announcements: "announcements.view",
  offres: "agency.view",
  billing: "billing.view",
};

function permissionMutation(kind: string): PermissionAdministration | null {
  if (kind === "site") return "sites.manage";
  if (kind === "tenant" || kind === "site_admin") return "clients.manage";
  if (kind === "lead" || kind === "ticket") return "support.manage";
  if (kind === "offer") return "agency.manage";
  if (kind.startsWith("billing_")) return "billing.manage";
  if (kind === "announcement") return "announcements.manage";
  return null;
}

/** Extrait l hote d une adresse publique valide, sans son protocole ni son chemin. */
function hoteAdresse(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Bornes de pagination, calquees sur la file des demandes de l'agence
 * (`/api/admin/agency/requests`) : meme modele, memes bornes, meme robustesse.
 *
 * Vingt lignes par page suffisent a un ecran de console et tiennent la reponse
 * sous quelques dizaines de kilo-octets. Cent est le maximum qu'un appel
 * accepte : au-dela, la page cesse d'etre lisible, et chaque ligne de plus
 * coute une sonde de joignabilite de plus.
 */
const TAILLE_PAGE_PAR_DEFAUT = 20;
const TAILLE_PAGE_MAX = 100;
const PAGE_MAX = 10_000;
const RECHERCHE_MAX = 120;

/**
 * Lignes de catalogue renvoyees au maximum.
 *
 * Un catalogue se lit en entier, mais il ne se lit pas « par accident » : une
 * table `agency_offers` ou `billing_plans` qui recoit une ligne par jour se
 * trouve, apres trois ans, a dix mille lignes envoyees dans un ecran qui en
 * montre cinq. Le nombre de references d'un catalogue est une decision
 *Editoriale, pas une donnee qui croit toute seule.
 *
 * Cent lignes sont un catalogue credible pour une agence, et la borne est
 * annoncee quand elle mord : `count: "exact"` est demande pour pouvoir dire
 * combien de lignes ont ete laissees derriere, plutot que de laisser croire
 * que le catalogue s'arrete a la centieme.
 */
const PLAFOND_CATALOGUE = 100;

const pagination = z.object({
  page: z.coerce
    .number({ error: "Page invalide." })
    .int("Page invalide.")
    .min(1, "Page invalide.")
    .max(PAGE_MAX, "Page invalide.")
    .default(1),
  taille: z.coerce
    .number({ error: "Taille de page invalide." })
    .int("Taille de page invalide.")
    .min(1, "Taille de page invalide.")
    .max(TAILLE_PAGE_MAX, `${TAILLE_PAGE_MAX} lignes au maximum par page.`)
    .default(TAILLE_PAGE_PAR_DEFAUT),
});

/**
 * Filtres des sites.
 *
 * L'etat d'une boutique est un MOT DANS LA BASE, jamais une valeur recalculee
 * ici : `reachable` porte le dernier test de joignabilite, `last_seen_at` le
 * dernier appel de l'API. Filtrer dessus reste donc exact, et la condition se
 * lit en SQL — c'est la seule facon d'obtenir un `total` juste, un filtre
 * applique en JavaScript apres coup ne compte que la page qu'il a sous les
 * yeux.
 */
/**
 * Colonnes de tri acceptees pour les sites et les espaces.
 *
 * Un tri construit en concatenant une valeur venue de l'URL est une injection :
 * la chaine part en base et non dans un `enum`, donc PostgREST la transmet telle
 * quelle a Postgres. Elle separe par `,` et `.` dans le filtre `order=`, ce qui
 * permet d'ajouter une colonne, de contourner un filtre, ou d'ecrire dans une
 * autre table — et le nom d'une colonne ne se devine pas, il se cherche.
 *
 * La parade ici n'est pas un echappement, c'est un ENSEMBLE FERMÉ : ces listes
 * portent toutes les colonnes que l'ecran sait trier. La valeur sortie du
 * schema est de type union des colonnes liste, donc `.order(filtres.tri)` ne
 * peut rien transmettre d'autre — le compilateur le garantit, pas une condition
 * `if`.
 *
 * Ce qui n'est pas dans la liste doit donc etre traite comme une erreur de
 * saisie visible, jamais comme un tri par defaut silencieux : un operateur qui
 * trie sur une colonne inexistante doit l'apprendre.
 *
 * Ce que ces colonnes coûtent, dit franchement : `sites(name)` et
 * `tenants(name)` sont indexes, donc ces tris-la sont des parcours d'index.
 * `(reachable, last_seen_at desc)` sert le tri par `last_seen_at` LORSQUE le
 * filtre fixe `reachable` — sans lui, l'index ne peut pas etre utilise pour un
 * tri global. Enfin aucun index ne porte `created_at` : ces tris-la, et le tri
 * par `reachable` seul, se font en tri memoire. C'est assume et annonce plutot
 * que masque : les index supplementaires se posent par migration, et
 * `verifier-migrations` est la que l'on vient le dire.
 */
const TRIS_SITES = ["name", "last_seen_at", "reachable", "created_at"] as const;
const TRIS_TENANTS = ["name", "status", "created_at"] as const;
/** Sens de tri. Un sens inconnu est refuse, pas lu comme `asc`. */
const triSite = z.enum(TRIS_SITES, { error: "Tri des sites inconnu." });
const triTenant = z.enum(TRIS_TENANTS, { error: "Tri des espaces inconnu." });
const sensTri = z.enum(["asc", "desc"], { error: "Sens de tri inconnu." });

/** Recherche bornee : un fragment de nom, pas un paragraphe. */
const filtreRecherche = z.string().trim().max(RECHERCHE_MAX, "Recherche trop longue.").optional();

const filtresSites = pagination.extend({
  q: filtreRecherche,
  archive: z.enum(["actifs", "archives", "tous"], { error: "Filtre d’archivage inconnu." }).default("actifs"),
  statut: z
    .enum(["joignable", "injoignable", "inconnu", "actif", "sans-visite", "jamais-appele"], {
      error: "État de boutique inconnu.",
    })
    .optional(),
  tri: triSite.default("name"),
  sens: sensTri.default("asc"),
});

const filtresTenants = pagination.extend({
  q: filtreRecherche,
  statut: z.enum(["active", "suspended"], { error: "État d’espace inconnu." }).optional(),
  tri: triTenant.default("name"),
  sens: sensTri.default("asc"),
});

/**
 * Pagination des factures impayees.
 *
 * Elle vit a part du schema general pour une raison de forme : la section
 * facture partage sa page avec la liste des abonnements, et l'onglet de
 * facturation doit pouvoir faire defiler les factures sans faire dependre le
 * reste de la section de la meme page. Deux paginations dans une meme section
 * sont deux enveloppe independantes, pas deux tranches d'une seule.
 */
const paginationFacturation = z.object({
  billing_page: z.coerce
    .number({ error: "Page des factures invalide." })
    .int("Page des factures invalide.")
    .min(1, "Page des factures invalide.")
    .max(PAGE_MAX, "Page des factures invalide.")
    .default(1),
  billing_taille: z.coerce
    .number({ error: "Taille de page des factures invalide." })
    .int("Taille de page des factures invalide.")
    .min(1, "Taille de page des factures invalide.")
    .max(TAILLE_PAGE_MAX, `${TAILLE_PAGE_MAX} factures au maximum par page.`)
    .default(TAILLE_PAGE_PAR_DEFAUT),
});

/**
 * Filtre d'archivage des files de support.
 *
 * `actifs` est le defaut : une console ouverte sur un onglet de travail ne doit
 * pas melanger les dossiers ranges. Une valeur inconnue est refusee, comme les
 * autres filtres, plutot que lue comme le defaut.
 */
const filtreArchive = z.enum(["actifs", "archives", "tous"], {
  error: "Filtre d’archivage inconnu.",
});

/**
 * Statuts d'une demande de devis vitrine, tels que `updateSchema` les accepte.
 * Un filtre d'une autre valeur est refuse plutot que lu comme vide.
 */
const STATUTS_DEVIS = ["nouveau", "contacte", "termine", "converti", "transfere_agence"] as const;
const STATUTS_TICKET = ["ouvert", "en_cours", "resolu"] as const;
const PRIORITES_TICKET = ["urgent", "high", "normal", "low"] as const;

/**
 * Responsable de ticket : une adresse de `platform_admins`, ou le marqueur
 * des tickets non attribues. Le marqueur est delimite par des doubles
 * soulignes pour ne pouvoir entrer en collision avec aucune adresse.
 */
const responsableTicket = z.union([
  z.literal("__non_attribue__"),
  z.string().trim().toLowerCase().email("Responsable de ticket invalide.").max(254),
], { error: "Responsable de ticket invalide." });

const paginationDemandes = z.object({
  leads_page: z.coerce.number().int().min(1).max(PAGE_MAX).default(1),
  leads_taille: z.coerce.number().int().min(1).max(TAILLE_PAGE_MAX).default(TAILLE_PAGE_PAR_DEFAUT),
  leads_archive: filtreArchive.default("actifs"),
  leads_id: z.string().uuid("Identifiant de demande invalide.").optional(),
  leads_q: filtreRecherche,
  leads_statut: z.enum(STATUTS_DEVIS, { error: "Statut de demande inconnu." }).optional(),
  tickets_page: z.coerce.number().int().min(1).max(PAGE_MAX).default(1),
  tickets_taille: z.coerce.number().int().min(1).max(TAILLE_PAGE_MAX).default(TAILLE_PAGE_PAR_DEFAUT),
  tickets_archive: filtreArchive.default("actifs"),
  tickets_id: z.string().uuid("Identifiant de ticket invalide.").optional(),
  tickets_q: filtreRecherche,
  tickets_statut: z.enum(STATUTS_TICKET, { error: "Statut de ticket inconnu." }).optional(),
  tickets_priorite: z.enum(PRIORITES_TICKET, { error: "Priorité de ticket inconnue." }).optional(),
  tickets_responsable: responsableTicket.optional(),
});

type FiltresSites = z.infer<typeof filtresSites>;
type FiltresTenants = z.infer<typeof filtresTenants>;
type FiltresFacturation = z.infer<typeof paginationFacturation>;
type FiltresDemandes = z.infer<typeof paginationDemandes>;

/** Enveloppe de page : une liste ne ment pas sur ce qu'elle ne montre pas. */
type Pagination = { page: number; taille: number; total: number; pages: number };

/**
 * Forme unique des listes paginees.
 *
 * `lignes` est toujours un tableau, `pagination` toujours un objet complet :
 * une section en erreur partielle renvoie donc une enveloppe vide, jamais
 * `undefined`, jamais un tableau nu, et jamais une pagination trouee.
 */
type EnveloppeLignes<T> = { lignes: T[]; pagination: Pagination; erreur?: string };

/**
 * Les huit mesures du bandeau.
 *
 * Chacune est un `count(*)` sur la table entiere, jamais la longueur d'un
 * tableau. Une mesure illisible vaut `null` et non `0` : un zero de
 * remplacement ferait croire a une plateforme vide, alors qu'on n'en sait rien.
 * C'est le meme parti pris que la route de sante.
 *
 * `failed_operations` compte les operations de cycle de vie des sites
 * (`site_operations`, migration 202611160001) en echec ou partielles, creees
 * sur les 30 derniers jours — la fenetre dans laquelle elles restent
 * actionnables. Elle est lue independamment de `mesures_plateforme` : la
 * migration qui porte cette fonction n'a pas a connaitre le cycle de vie des
 * sites, et un `site_operations` absent ou illisible ne doit pas vider les
 * sept autres mesures.
 */
type Mesures = {
  active_tenants: number | null;
  total_sites: number | null;
  live_sites: number | null;
  unreachable_sites: number | null;
  idle_sites: number | null;
  open_leads: number | null;
  open_tickets: number | null;
  failed_operations: number | null;
};

type LigneTenant = { id: string; slug: string; name: string; status: string; created_at: string };

type LigneCommerce = {
  tenant_id: string;
  slug: string;
  name: string;
  products: number;
  orders: number;
};

type LigneSite = {
  id: string;
  name: string;
  url: string | null;
  site_type: (typeof TYPES_SITE)[number];
  domain_expires_at: string | null;
  last_seen_at: string | null;
  template_version: string;
  probed_at: string | null;
  reachable: boolean | null;
  github_repository: string | null;
  vercel_project_id: string | null;
  deployment_status: string | null;
  deployment_updated_at: string | null;
  archived_at: string | null;
  archive_vercel_protection_saved: boolean;
  archive_public_access_verified: boolean;
  tenant: { name: string; slug: string } | { name: string; slug: string }[] | null;
};

/** Parametre d'URL non vide, ou `undefined` pour laisser la valeur par defaut. */
function parametre(url: URL, cle: string): string | undefined {
  const valeur = url.searchParams.get(cle)?.trim();
  return valeur ? valeur : undefined;
}

/** Premier message d'une erreur de filtres, en francais. */
function messageErreur(erreur: z.ZodError, repli: string): string {
  return erreur.issues[0]?.message ?? repli;
}

/**
 * Sections demandees, ou `null` pour « tout ».
 *
 * L'absence du parametre signifie « le tableau de bord complet » : c'est le
 * premier chargement, et le seul cas ou toutes les sections voyagent ensemble.
 * Une valeur inconnue est refusee plutot qu'ignoree : une faute de frappe
 * silencieuse se traduirait par un onglet vide que personne ne sait expliquer.
 */
function lireSections(url: URL) {
  const brut = parametre(url, "sections");
  if (!brut) return { ok: true as const, sections: null };
  const demandees = brut.split(",").map((item) => item.trim()).filter(Boolean);
  if (!demandees.length) return { ok: false as const, message: "Sections invalides." };
  const inconnue = demandees.find((item) => !SECTIONS.includes(item as Section));
  if (inconnue) return { ok: false as const, message: `Section inconnue : ${inconnue}.` };
  return { ok: true as const, sections: new Set(demandees as Section[]) };
}

/**
 * Motif de recherche, rendu inoffensif.
 *
 * Deux familles de caracteres sont traitees, chacune pour une raison :
 *
 *   `%` et `_`   jokers de LIKE : « 100 % » ne doit pas remonter toutes les
 *                lignes de la table. Un antislash suffit, c'est le caractere
 *                d'echappement de LIKE ;
 *   `,` `(` `)` `"`  grammaire du filtre `or=` de PostgREST, qui est coupe au
 *                niveau de la virgule et compte les parentheses. Ces caracteres
 *                sont REMPLACES, pas echappes : le serveur coupe avant que LIKE
 *                ne les voie, un antislash ne protegerait donc rien et polluerait
 *                le motif. Un espace ne coupe rien et ne rapproche pas deux mots
 *                qui n'etaient pas voisins.
 *
 * La recherche reste volontairement un `ilike '%terme%'` sur le nom et l'adresse
 * de TOUS les sites, et c'est un choix assume : un motif encadre de jokers ne
 * peut pas servir un index B-tree — celui-ci ne cherche qu'un prefixe — donc la
 * base balaie la colonne. A 10 000 sites, ce balayage coute quelques
 * millisecondes, et il n'est paye que par un usage d'administrateur qui
 * filtre pour trouver UN espace. Un index trigramme le rendrait consultable,
 * mais il se cree par une migration, donc hors de portee de cette route ; le
 * plafond de taille de page borne de toute facon le resultat, donc la memoire
 * de la reponse comme le travail du navigateur.
 */
function echapperRecherche(valeur: string): string {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

/**
 * Jointure ramenee a une ligne.
 *
 * PostgREST renvoie un objet pour une relation many-to-one et un tableau des
 * qu'il doute de la cardinalite. Les deux formes sont traitees ici, une fois,
 * plutot que dans chaque lecture.
 */
function joint<Ligne extends object>(valeur: Ligne | Ligne[] | null | undefined): Ligne | null {
  if (valeur === null || valeur === undefined) return null;
  return Array.isArray(valeur) ? (valeur[0] ?? null) : valeur;
}

/** Entier positif borne, ou la valeur de repli si l'entree n'est pas un nombre. */
function entierPositif(valeur: unknown, repli: number, max: number): number {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) return repli;
  const entier = Math.trunc(valeur);
  if (entier < 1) return repli;
  return Math.min(entier, max);
}

/**
 * Pagination normalisee.
 *
 * `count` peut valoir `null` quand PostgREST ne rend pas le total, et une page
 * peut arriver `undefined` si un appelant oublie de la fournir. Les quatre
 * champs sont donc toujours des entiers finis : le client ne recoit jamais
 * `undefined`, `null` ou `NaN` dans une enveloppe.
 */
function normaliserPagination(
  page: unknown,
  taille: unknown,
  total: unknown,
  affichees: number,
): Pagination {
  const pageSure = entierPositif(page, 1, PAGE_MAX);
  const tailleSure = entierPositif(taille, TAILLE_PAGE_PAR_DEFAUT, TAILLE_PAGE_MAX);
  const totalSur =
    typeof total === "number" && Number.isFinite(total) && total >= 0
      ? Math.trunc(total)
      : Math.max(0, Number.isFinite(affichees) ? Math.trunc(affichees) : 0);
  return {
    page: pageSure,
    taille: tailleSure,
    total: totalSur,
    pages: Math.max(1, Math.ceil(totalSur / tailleSure)),
  };
}

/** Enveloppe de page : le total exact compte, et la page jamais au-dela du total. */
function enveloppe(page: number, taille: number, total: number | null | undefined, affichees: number): Pagination {
  return normaliserPagination(page, taille, total, affichees);
}

/** Enveloppe de repli, deja conforme a la forme attendue par le client. */
function enveloppeVide<T>(page = 1, taille = TAILLE_PAGE_PAR_DEFAUT): EnveloppeLignes<T> {
  return { lignes: [], pagination: normaliserPagination(page, taille, 0, 0) };
}

/** Ramene une lecture a une enveloppe complete, meme si elle est partielle. */
function normaliserEnveloppe<T>(
  valeur: {
    lignes?: T[] | null;
    pagination?: Partial<Pagination> | null;
    erreur?: string;
  } | null | undefined,
  page: number,
  taille: number,
): EnveloppeLignes<T> {
  const lignes = Array.isArray(valeur?.lignes) ? valeur.lignes : [];
  const pagination = valeur?.pagination;
  return {
    lignes,
    pagination: normaliserPagination(
      pagination?.page ?? page,
      pagination?.taille ?? taille,
      pagination?.total,
      lignes.length,
    ),
    ...(valeur?.erreur ? { erreur: valeur.erreur } : {}),
  };
}

/**
 * Lit une section sans laisser son echec emporter les autres.
 *
 * Une erreur partielle — une table illisible, une jointure refusee — ne doit
 * pas transformer toute la reponse en `{ error }` : la section concernee
 * revient vide, avec une pagination valide, et le reste du tableau de bord
 * reste consultable. L'incident est journalise pour l'exploitant.
 */
async function lireEnveloppe<T>(
  nom: string,
  page: number,
  taille: number,
  lecture: () => Promise<EnveloppeLignes<T>>,
): Promise<EnveloppeLignes<T>> {
  try {
    return normaliserEnveloppe(await lecture(), page, taille);
  } catch (error) {
    console.error(`[mgs-admin] ${nom} indisponibles, enveloppe vide renvoyee.`, error);
    return {
      ...enveloppeVide<T>(page, taille),
      erreur: `${nom} temporairement indisponibles. Réessayez la lecture.`,
    };
  }
}

/**
 * Les espaces, une page.
 *
 * Cette lecture alimente les sites, `commerce` et `billing` : ces sections
 * s'appuient sur les espaces de la page courante.
 */
async function lireTenants(
  supabase: SupabaseClient<any, any, any>,
  filtres: FiltresTenants,
): Promise<EnveloppeLignes<LigneTenant>> {
  let requete = supabase.from("tenants").select("id,slug,name,status,created_at", { count: "exact" });
  if (filtres.q) {
    const motif = `%${echapperRecherche(filtres.q)}%`;
    requete = requete.or(`name.ilike.${motif},slug.ilike.${motif}`);
  }
  if (filtres.statut) requete = requete.eq("status", filtres.statut);

  const debut = (filtres.page - 1) * filtres.taille;
  const { data, error, count } = await requete
    // `filtres.tri` sort de la liste blanche du schema : c'est une colonne
    // d'un ensemble ferme, jamais une chaine venue de l'URL. Le second `order`
    // n'est pas du decor : sans departage par `id`, deux espaces homonymes
    // peuvent changer de page d'une requete a l'autre, et l'operateur voit une
    // ligne disparaitre alors qu'elle existe toujours.
    .order(filtres.tri, { ascending: filtres.sens === "asc", nullsFirst: false })
    .order("id", { ascending: true })
    .range(debut, debut + filtres.taille - 1);
  if (error) {
    console.error("[mgs-admin] Espaces illisibles.", error.message);
    throw new Error("ESPACES_ILLISIBLES");
  }
  const lignes = Array.isArray(data) ? (data as LigneTenant[]) : [];
  return { lignes, pagination: enveloppe(filtres.page, filtres.taille, count, lignes.length) };
}

/**
 * Les sites, une page, et le test de joignabilite de CETTE page.
 *
 * Le test porte sur les lignes affichees, jamais sur la base entiere : c'est
 * lui qui rend la liste vivante, et il a un budget de temps comme un nombre de
 * sondes en vol. Mesurer dix mille boutiques a chaque ouverture serait la
 * maniere la plus courte de ne jamais repondre.
 *
 * Le nom du client vient de la jointure, et non d'une recherche dans la liste
 * des espaces : cette liste est desormais paginee, donc le client d'un site
 * affiche n'est plus forcement dans la reponse — et le navigateur affichait
 * « Client » a la place de son nom.
 */
async function lireSites(supabase: SupabaseClient<any, any, any>, filtres: FiltresSites) {
  const debut = (filtres.page - 1) * filtres.taille;
  const seuilActivite = new Date(Date.now() - FENETRE_ACTIVITE_MS).toISOString();

  let requete = supabase
    .from("sites")
    .select(
      "id,name,url,site_type,domain_expires_at,last_seen_at,template_version,probed_at,reachable," +
      "github_repository,vercel_project_id,deployment_status,deployment_updated_at,archived_at,archive_vercel_protection_saved,archive_public_access_verified,tenant:tenants(name,slug)",
      { count: "exact" },
    );
  requete = filtres.archive === "actifs"
    ? requete.is("archived_at", null)
    : filtres.archive === "archives"
      ? requete.not("archived_at", "is", null)
      : requete;
  if (filtres.q) {
    const motif = `%${echapperRecherche(filtres.q)}%`;
    requete = requete.or(`name.ilike.${motif},url.ilike.${motif}`);
  }
  // Un seul `or=` par requete : PostgREST n'en accepte qu'un, et la recherche
  // l'occupe deja. D'ou des etats qui sont chacun UNE seule comparaison — dont
  // « jamais appele », separe de « sans visite », parce que « pas d'appel
  // recent » se dit `IS NULL` OU `< seuil`, donc deux conditions.
  switch (filtres.statut) {
    case "joignable":
      requete = requete.eq("reachable", true);
      break;
    case "injoignable":
      requete = requete.eq("reachable", false);
      break;
    case "inconnu":
      requete = requete.is("reachable", null);
      break;
    case "actif":
      requete = requete.gte("last_seen_at", seuilActivite);
      break;
    case "sans-visite":
      requete = requete.lt("last_seen_at", seuilActivite);
      break;
    case "jamais-appele":
      requete = requete.is("last_seen_at", null);
      break;
  }

  const { data, error, count } = await requete
    // Meme garantie qu'`id` pour les espaces : la colonne sort de la liste
    // blanche, donc elle ne peut pas etre une chaine concatenee depuis l'URL.
    .order(filtres.tri, { ascending: filtres.sens === "asc", nullsFirst: false })
    .order("id", { ascending: true })
    .range(debut, debut + filtres.taille - 1);
  if (error) {
    console.error("[mgs-admin] Sites illisibles.", error.message);
    throw new Error("SITES_ILLISIBLES");
  }
  const sites = Array.isArray(data) ? (data as unknown as LigneSite[]) : [];

  // Deux grandeurs distinctes, et non un seul « en ligne / hors ligne ».
  //
  //   joignable : l'adresse publique de la boutique repond-elle ? C'est ce que
  //               le client vit. C'est la seule question qui merite le mot
  //               « en ligne ».
  //   actif     : la boutique a-t-elle appele l'API recemment ? C'est une
  //               mesure d'activite. Une boutique joignable mais inactive
  //               n'est pas une panne : c'est une boutique sans visiteur.
  //
  // L'ancien etat unique confondait les deux, d'ou l'affichage de boutiques
  // parfaitement fonctionnelles comme eteintes des qu'elles n'avaient pas eu
  // de visite depuis deux heures.
  const probes = await enregistrerProbes(
    sites
      .filter((site) => !site.archived_at)
      .map((site) => ({ id: site.id, url: site.url, probed_at: site.probed_at, reachable: site.reachable })),
  );
  const etatsParSite = new Map(probes.map((probe) => [probe.siteId, probe.etat]));
  const maintenant = Date.now();
  const lignes = sites.map((site) => ({
    id: site.id,
    name: site.name,
    tenant: joint(site.tenant) ?? null,
    url: site.url ?? null,
    site_type: site.site_type,
    domain_expires_at: site.domain_expires_at ?? null,
    last_seen_at: site.last_seen_at ?? null,
    template_version: site.template_version ?? "",
    joignable: etatsParSite.get(site.id) ?? "inconnu",
    actif: siteEstActif(site.last_seen_at, maintenant),
    // Le projet n'est presente que s'il existe : son absence est ce qui distingue
    // « site a deployer » de « site en service », et deux colonnes booleennes
    // obligeraient l'ecran a recomposer cette distinction.
    archived_at: site.archived_at ?? null,
    public_access_disabled: Boolean(site.archived_at && site.archive_vercel_protection_saved),
    public_access_verified: Boolean(site.archived_at && site.archive_public_access_verified),
    deploiement: site.github_repository || site.vercel_project_id
      ? {
          github_repository: site.github_repository ?? null,
          vercel_project_id: site.vercel_project_id ?? null,
          statut: site.deployment_status ?? null,
          updated_at: site.deployment_updated_at ?? null,
        }
      : null,
  }));
  return { lignes, pagination: enveloppe(filtres.page, filtres.taille, count, lignes.length) };
}

/**
 * Les huit mesures du bandeau, en un aller-retour — plus une lecture independante des operations echouees.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UNE FONCTION SQL, ALORS QUE SEPT `count(*)` ETAIENT HONNETES
 * ---------------------------------------------------------------------------
 * Chaque `count(*)` seul ne coute presque rien, et le code d'avant le disait :
 * sept requetes, emises en parallele, sur des colonnes indexees. C'etait vrai.
 * Ce qui ne l'etait pas, c'est le cout du RESEAU : sept allers-retours pour une
 * reponse de quelques octets, et sept echecs possibles au lieu d'un.
 *
 * Et surtout, le bandeau est relu apres CHAQUE action. Marquer dix tickets
 * resolus valait soixante-dix requetes pour sept nombres dont cinq n'avaient pas
 * bouge. La console pouvait donc passer plus de temps a mesurer qu'a corriger.
 *
 * `mesures_plateforme(p_seuil)` (migration 202610020001) rend le meme objet,
 * avec les memes cles, calcule sur des colonnes indexees, en une requete.
 * `security definer` et `search_path` vide sont poses par la migration ; cette
 * route n'y ajoute rien.
 *
 * ---------------------------------------------------------------------------
 * LE SEUIL VIENT DE `FENETRE_ACTIVITE_MS`, ET NULLE PART AILLEURS
 * ---------------------------------------------------------------------------
 * C'est le contrat entre la sonde de joignabilite et le tableau de bord : si
 * les deux lisaient des fenetres differentes, « Sites actifs » et « Sites
 * joignables » mentiraient l'un sur l'autre. La valeur est donc passee en
 * parametre depuis la seule constante du depot.
 *
 * ---------------------------------------------------------------------------
 * CE QUE VEUT DIRE « LIVE », ET POURQUOI LE DIRE ICI
 * ---------------------------------------------------------------------------
 * `live_sites`, `unreachable_sites` et `idle_sites` comptent la MESURE
 * ENREGISTREE — la colonne `sites.reachable`, telle que le dernier test l'a
 * laissée — et non un test lance a la volee. Tester dix mille boutiques a chaque
 * ouverture n'a pas le temps de finir, et la valeur enregistree EST la mesure.
 *
 * Ce qu'il faut dire honnetement : ces trois nombres datent du DERNIER TEST
 * CONNU de chaque boutique, pas des cinq dernieres minutes pour toutes. Seules
 * les lignes affichees sont retestees a chaque lecture ; une boutique qu'on ne
 * ouvre plus garde la valeur de son dernier passage. Le bandeau compte donc des
 * boutiques « joignables lors de leur dernier test », et non des boutiques
 * testees a l'instant.
 *
 * ---------------------------------------------------------------------------
 * UN `null` N'EST PAS UN ZERO
 * ---------------------------------------------------------------------------
 * La fonction ne renvoie jamais de `null` — si une sous-requete echoue, toute la
 * requete echoue. Donc un `null` ici ne peut signifier qu'une seule chose : la
 * fonction elle-meme est indisponible, donc la migration 202610020001 n'est pas
 * encore appliquee. C'est le cas qu'on doit survivre, parce qu'un tableau de
 * bord qui ne s'ouvre pas tant qu'une migration n'est pas posee est pire qu'un
 * tableau de bord a sept tirets. Le journal le signale ; les valeurs du RPC
 * restent `null`, ce que l'ecran sait rendre par un tiret. `failed_operations`
 * est lue independamment : son echec ne vide pas les sept autres.
 */
/** Fenetre des operations echouees encore actionnables pour l'operateur. */
const FENETRE_OPERATIONS_ECHOUEES_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Les operations de cycle de vie en echec ou partielles, recentes.
 *
 * `null` quand la lecture echoue (table absente avant la migration
 * 202611160001, ou incident) : l'ecran devra afficher un tiret, jamais zero.
 * Aucune ligne n'est lue — un `count(*)` exact suffit.
 */
async function lireOperationsEchouees(
  supabase: SupabaseClient<any, any, any>,
): Promise<number | null> {
  const seuil = new Date(Date.now() - FENETRE_OPERATIONS_ECHOUEES_MS).toISOString();
  const { count, error } = await supabase
    .from("site_operations")
    .select("id", { count: "exact", head: true })
    .in("status", ["failed", "partial"])
    .gte("created_at", seuil);
  if (error) {
    console.error("[mgs-admin] Opérations échouées illisibles.", error.message);
    return null;
  }
  return count ?? 0;
}

async function lireMesures(supabase: SupabaseClient<any, any, any>): Promise<Mesures> {
  const seuilActivite = new Date(Date.now() - FENETRE_ACTIVITE_MS).toISOString();
  const [{ data, error }, operationsEchouees] = await Promise.all([
    supabase.rpc("mesures_plateforme", { p_seuil: seuilActivite }),
    lireOperationsEchouees(supabase),
  ]);
  if (error) {
    console.error("[mgs-admin] Mesures indisponibles.", error.message);
    return {
      active_tenants: null,
      total_sites: null,
      live_sites: null,
      unreachable_sites: null,
      idle_sites: null,
      open_leads: null,
      open_tickets: null,
      failed_operations: operationsEchouees,
    };
  }

  // Le JSON vient de la fonction, donc ses cles sont celles qu'on attend ; on
  // les relit quand meme une par une plutot que de faire confiance au type de
  // `unknown` que PostgREST renvoie. Un nombre qui ne serait pas un nombre vaut
  // `null` : afficher `NaN` dans un bandeau est le pire des deux.
  const brut = (data ?? {}) as Record<string, unknown>;
  const mesure = (cle: keyof Mesures): number | null => {
    const valeur = brut[cle];
    return typeof valeur === "number" && Number.isFinite(valeur) ? valeur : null;
  };
  return {
    active_tenants: mesure("active_tenants"),
    total_sites: mesure("total_sites"),
    live_sites: mesure("live_sites"),
    unreachable_sites: mesure("unreachable_sites"),
    idle_sites: mesure("idle_sites"),
    open_leads: mesure("open_leads"),
    open_tickets: mesure("open_tickets"),
    failed_operations: operationsEchouees,
  };
}

/**
 * Une page de devis, avec son compte exact pour parcourir toute la file.
 *
 * La recherche porte sur TOUTE la file, et non sur la page affichee : un
 * motif encadre de jokers ne sert aucun index B-tree, donc la base balaie
 * la colonne, comme pour les boutiques. Le plafond de taille borne le
 * resultat et le travail du navigateur. `leads_statut`, lui, sert l'index
 * `leads_status_created_at_idx`.
 */
async function lireLeads(
  supabase: SupabaseClient<any, any, any>,
  filtres: FiltresDemandes,
): Promise<EnveloppeLignes<Record<string, unknown>>> {
  const debut = (filtres.leads_page - 1) * filtres.leads_taille;
  let requete = supabase
    .from("leads")
    .select("id,name,email,phone,message,status,created_at,updated_at,archived_at,agency_request:agency_requests(id)", { count: "exact" });
  if (filtres.leads_archive === "actifs") requete = requete.is("archived_at", null);
  else if (filtres.leads_archive === "archives") requete = requete.not("archived_at", "is", null);
  if (filtres.leads_id) requete = requete.eq("id", filtres.leads_id);
  if (filtres.leads_statut) requete = requete.eq("status", filtres.leads_statut);
  if (filtres.leads_q) {
    // Les coordonnees du demandeur sont le seul endroit ou l'operateur peut
    // reconnaitre une relance : chercher « quelle demande vient de cette
    // adresse » est la question que se pose un agent quand un client le
    // relance. Le message est dans la recherche pour la meme raison.
    const motif = `%${echapperRecherche(filtres.leads_q)}%`;
    requete = requete.or(`name.ilike.${motif},email.ilike.${motif},phone.ilike.${motif},message.ilike.${motif}`);
  }
  const { data, error, count } = await requete
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(debut, debut + filtres.leads_taille - 1);
  if (error) {
    console.error("[mgs-admin] Demandes de devis illisibles.", error.message);
    throw new Error("DEVIS_ILLISIBLES");
  }
  const lignes = Array.isArray(data) ? data : [];
  return {
    lignes: lignes.map((ligne) => {
      const demande = Array.isArray(ligne.agency_request) ? ligne.agency_request[0] : ligne.agency_request;
      return {
        ...ligne,
        email: ligne.email ?? null,
        phone: ligne.phone ?? null,
        agency_request_id: demande?.id ?? null,
      };
    }),
    pagination: enveloppe(filtres.leads_page, filtres.leads_taille, count, lignes.length),
  };
}

type LigneTicket = {
  id: string;
  site_id: string;
  site_name: string;
  requester_name: string;
  requester_email: string;
  category: string;
  subject: string;
  message: string;
  status: string;
  priority: "urgent" | "high" | "normal" | "low";
  assigned_to: string | null;
  created_at: string;
  archived_at: string | null;
};

/**
 * Une page de tickets, avec le nom de leur boutique.
 *
 * Le nom vient de la jointure, et non d'une table de correspondance batie sur
 * la page des sites : les deux listes sont paginees, un ticket peut concerner
 * une boutique qui n'est pas sur la page courante, et il resterait alors sans
 * nom — ou porterait celui d'une autre.
 *
 * L'ordre sert le tri de la file : statut non resolu d'abord, puis priorite,
 * puis anciennete. `tickets_actifs_queue_idx` couvre exactement cet ordre sur
 * les tickets actifs, et `tickets_status_created_at_idx` l'ordre par statut ;
 * les archives se trient en memoire, bornees par la page.
 */
async function lireTickets(
  supabase: SupabaseClient<any, any, any>,
  filtres: FiltresDemandes,
): Promise<EnveloppeLignes<LigneTicket>> {
  const debut = (filtres.tickets_page - 1) * filtres.tickets_taille;
  let requete = supabase
    .from("tickets")
    .select("id,site_id,requester_name,requester_email,category,subject,message,status,priority,assigned_to,created_at,archived_at,site:sites(name)", { count: "exact" });
  if (filtres.tickets_archive === "actifs") requete = requete.is("archived_at", null);
  else if (filtres.tickets_archive === "archives") requete = requete.not("archived_at", "is", null);
  if (filtres.tickets_id) requete = requete.eq("id", filtres.tickets_id);
  if (filtres.tickets_statut) requete = requete.eq("status", filtres.tickets_statut);
  if (filtres.tickets_priorite) requete = requete.eq("priority", filtres.tickets_priorite);
  if (filtres.tickets_responsable === "__non_attribue__") {
    requete = requete.is("assigned_to", null);
  } else if (filtres.tickets_responsable) {
    requete = requete.eq("assigned_to", filtres.tickets_responsable);
  }
  if (filtres.tickets_q) {
    // Le nom de la boutique ne peut pas entrer dans ce `or` : c'est une
    // colonne d'une autre table. Chercher « de quelle boutique parle ce
    // ticket » passe donc par le sujet, le message et les coordonnees du
    // demandeur — c'est presque toujours ainsi que l'operateur le reconnait.
    const motif = `%${echapperRecherche(filtres.tickets_q)}%`;
    requete = requete.or(`subject.ilike.${motif},message.ilike.${motif},requester_name.ilike.${motif},requester_email.ilike.${motif}`);
  }
  const { data, error, count } = await requete
    .order("status_rank", { ascending: true })
    .order("priority_rank", { ascending: true })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(debut, debut + filtres.tickets_taille - 1);
  if (error) {
    console.error("[mgs-admin] Tickets illisibles.", error.message);
    throw new Error("TICKETS_ILLISIBLES");
  }
  const lignes = Array.isArray(data)
    ? (data as unknown as (Omit<LigneTicket, "site_name"> & {
        site: { name: string } | { name: string }[] | null;
      })[])
    : [];
  return {
    lignes: lignes.map((ticket) => ({
      ...ticket,
      site_name: joint(ticket.site)?.name ?? "Site inconnu",
      assigned_to: ticket.assigned_to ?? null,
    })),
    pagination: enveloppe(filtres.tickets_page, filtres.tickets_taille, count, lignes.length),
  };
}

/** Les dernieres annonces : la liste de travail, pas l'historique. */
async function lireAnnonces(supabase: SupabaseClient<any, any, any>) {
  const { data, error } = await supabase
    .from("announcements")
    .select("id,title,body,severity,starts_at,ends_at,target_site_ids")
    .order("starts_at", { ascending: false })
    .limit(20);
  if (error) {
    console.error("[mgs-admin] Annonces illisibles.", error.message);
    return [];
  }
  return Array.isArray(data) ? data : [];
}

/**
 * Les offres de l'agence, lues a part et volontairement tolerantes : avant
 * l'application de la migration agency_catalog, ou en cas d'incident, elles
 * restent absentes au lieu de rendre tout le tableau de bord indisponible.
 *
 * Cette route ne lit plus `agency_settings`. L'identite, le bouton flottant
 * et le catalogue des prestations ont un seul lecteur et un seul ecrivain :
 * `/api/admin/agency/config`. Deux lecteurs d'une meme ligne unique finissent
 * inevitablement par afficher deux valeurs differentes quand l'une des deux
 * ecritures echoue, et personne ne sait laquelle est la bonne.
 * `agency_offers` reste ici parce que c'est la seule table d'agence dont
 * cette route est le proprietaire.
 */
async function lireOffres(supabase: SupabaseClient<any, any, any>) {
  const { data, error, count } = await supabase
    .from("agency_offers")
    .select("id,title,description,whatsapp_message,price_cents,billing_mode,active,display_order", { count: "exact" })
    .order("display_order")
    .limit(PLAFOND_CATALOGUE);
  if (error) {
    console.error("[mgs-admin] Offres de l'agence illisibles.", error.message);
    return null;
  }
  const total = count ?? 0;
  if (total > PLAFOND_CATALOGUE) {
    console.error("[mgs-admin] Catalogue d'offres tronque.", { total, renvoys: PLAFOND_CATALOGUE });
  }
  return Array.isArray(data) ? data : [];
}

/**
 * Compteurs de catalogue et de commandes, pour les espaces de la page.
 *
 * Cette lecture ne depend pas du nombre d'espaces de la plateforme : au plus
 * deux slugs portent un schema, donc au plus quatre comptes, quelle que soit
 * la taille de la base. C'est ce qui la rend constante — elle ne fait plus un
 * compte par espace, comme avant.
 */
async function lireCommerce(tenants: EnveloppeLignes<LigneTenant>): Promise<EnveloppeLignes<LigneCommerce>> {
  const lignes = await Promise.all(
    tenants.lignes.map(async (tenant): Promise<LigneCommerce> => {
      const schema = schemaByTenant[tenant.slug as keyof typeof schemaByTenant];
      const vide: LigneCommerce = {
        tenant_id: tenant.id,
        slug: tenant.slug,
        name: tenant.name,
        products: 0,
        orders: 0,
      };
      if (!schema) return vide;

      try {
        const tenantClient = clientTenant(schema);
        const [products, orders] = await Promise.all([
          tenantClient.from("products").select("id", { count: "exact", head: true }),
          tenantClient.from("orders").select("id", { count: "exact", head: true }),
        ]);
        if (products.error || orders.error) {
          console.error("[mgs-admin] Statistiques de boutique illisibles.", {
            tenant: tenant.slug,
            error: products.error ?? orders.error,
          });
          return vide;
        }
        return { ...vide, products: products.count ?? 0, orders: orders.count ?? 0 };
      } catch (error) {
        // L'echec d'une boutique ne doit pas emporter les compteurs des autres :
        // celle-ci revient a zero, les suivantes restent mesurees.
        console.error("[mgs-admin] Statistiques de boutique indisponibles.", {
          tenant: tenant.slug,
          error,
        });
        return vide;
      }
    }),
  );
  return { lignes, pagination: tenants.pagination };
}

/**
 * Facturation : resume et registre des impayes.
 *
 * ---------------------------------------------------------------------------
 * LES ABONNEMENTS RESTENT BORNES AUX ESPACES AFFICHES
 * ---------------------------------------------------------------------------
 * `billing_subscriptions` porte une ligne par espace, et aucune fonction SQL
 * existante n'additionne leurs prix sans renvoyer les lignes — les migrations
 * sont hors de portee de cette route. Le revenu mensuel se calcule donc sur ce
 * qui est reellement envoye, et ce qui est envoye, c'est ce que l'ecran montre.
 * Consequence assumee, et annoncee a l'ecran : le revenu mensuel porte sur les
 * espaces affiches, pas sur toute la plateforme.
 *
 * ---------------------------------------------------------------------------
 * LES FACTURES SONT PAGINEES, LEUR SOMME NE L'EST PAS
 * ---------------------------------------------------------------------------
 * Ces deux choix seement contradictoires et ne le sont pas. Ce qui pese sur le
 * reseau, c'est le nombre de LIGNES : dix mille factures envoyees entieres font
 * une reponse de plusieurs mega-octets, et le navigateur n'en affiche que
 * vingt. Une page de vingt resout le transport, rien d'autre.
 *
 * En revanche `total_impaye_cents` est une somme d'argent DUE. Le borner, ou
 * le calculer sur les seules lignes d'une page, afficherait une creance
 * inferieure a la realite : l'operateur relancerait un encaissement deja fait,
 * et l'ecran donnerait tort a la base. Ce total est donc obtenu par une
 * lecture etroitement dimensionnee — `amount_cents` seul, sans jointure sur
 * `tenants`, sans tri, une colonne par facture impayee — et non par la page
 * affichee. Son cout suit la DETTE du moment, pas la taille de la plateforme,
 * ce qui est une borne qui se defend.
 */
async function lireFacturation(
  supabase: SupabaseClient<any, any, any>,
  idsTenants: string[],
  filtres: FiltresFacturation,
) {
  const situation = situationFacturation();
  const debut = (filtres.billing_page - 1) * filtres.billing_taille;
  const enveloppe: Pagination = {
    page: filtres.billing_page,
    taille: filtres.billing_taille,
    total: 0,
    pages: 0,
  };
  const indisponible = {
    disponible: false,
    situation,
    reglage: null,
    plans: [],
    abonnements: [],
    factures_impayees: [],
    factures_impayees_pagination: enveloppe,
    revenu_mensuel_cents: 0,
    total_impaye_cents: 0,
  };

  // -- 1. Les reglages ------------------------------------------------------
  //
  // Seule lecture sequentielle : sa valeur decide de la forme de la reponse
  // entiere. Tant qu'il est lu, le reste est demande en parallele.
  const { data: reglage, error: erreurReglage } = await supabase
    .from("billing_settings")
    .select("require_active_subscription,default_currency")
    .eq("id", true)
    .maybeSingle();
  if (erreurReglage) {
    if (!["42P01", "42703", "PGRST204"].includes(erreurReglage.code ?? "")) {
      console.error("[mgs-admin] Reglage de facturation illisible.", erreurReglage.message);
    }
    return indisponible;
  }

  // -- 2. Tout le reste, en un seul envoi ------------------------------------
  const [abonnements, factures, somme, plans] = await Promise.all([
    // `issued_at` manquait a cette lecture alors que l'ecran l'affiche : la
    // date d'emission s'affichait « — » sur chaque facture impayee. Elle fait
    // partie de ce qui est reellement lu, donc elle revient.
    idsTenants.length
      ? supabase
          .from("billing_subscriptions")
          .select("id,tenant_id,status,provider,current_period_start,current_period_end,cancel_at_period_end,plan:billing_plans(code,name,price_cents,currency,billing_interval),tenant:tenants(slug,name)")
          .in("tenant_id", idsTenants)
      : Promise.resolve({ data: [], error: null }),

    supabase
      .from("billing_invoices")
      .select("id,tenant_id,number,status,amount_cents,currency,issued_at,due_at,tenant:tenants(slug,name)", { count: "exact" })
      .in("status", ["open", "uncollectible"])
      // Le registre des impayes se lit par anciennete de la dette : c'est la
      // plus ancienne qu'on relance, donc la premiere triee. `number` départage
      // les egaux, sinon deux factures de meme echeance sortent dans un ordre
      // que Postgres ne garantit pas d'une requete a l'autre.
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("number", { ascending: true })
      .range(debut, debut + filtres.billing_taille - 1),

    // La somme exacte de la dette, hors de la page affichee. Une seule
    // colonne, aucune jointure, aucun tri : c'est la lecture la moins chere qui
    // rende la somme juste.
    supabase
      .from("billing_invoices")
      .select("amount_cents")
      .in("status", ["open", "uncollectible"]),

    supabase
      .from("billing_plans")
      .select("id,code,name,description,price_cents,currency,billing_interval,features,trial_days,is_active,sort_order,compatible_site_types", { count: "exact" })
      .order("sort_order", { ascending: true })
      .limit(PLAFOND_CATALOGUE),
  ]);

  for (const [nom, erreur] of [
    ["Abonnements", (abonnements as { error: { message: string } | null }).error],
    ["Factures impayees", (factures as { error: { message: string } | null }).error],
    ["Montant de la dette", (somme as { error: { message: string } | null }).error],
    ["Offres d'abonnement", (plans as { error: { message: string } | null }).error],
  ] as const) {
    if (erreur) {
      console.error(`[mgs-admin] ${nom} illisibles.`, erreur.message);
      return indisponible;
    }
  }

  const totalPlans = (plans as { count: number | null }).count ?? 0;
  if (totalPlans > PLAFOND_CATALOGUE) {
    console.error("[mgs-admin] Catalogue d'abonnements tronque.", { total: totalPlans, renvoys: PLAFOND_CATALOGUE });
  }

  const facturesPage = (factures as { data: unknown[] | null; count: number | null }).data ?? [];
  const totalImpaye = ((somme as { data: { amount_cents: number | null }[] | null }).data ?? []).reduce(
    (total, facture) => total + (facture.amount_cents ?? 0),
    0,
  );
  const totalFactures = (factures as { count: number | null }).count ?? 0;

  const lignes = (abonnements as { data: unknown[] | null }).data ?? [];
  // Revenu mensuel recurrent : seul un abonnement reellement actif compte. Un
  // abonnement echu ou a resilier ne rapporte rien, le compter gonflerait le
  // chiffre affiche et induirait en erreur.
  const revenu = (lignes as { status: string; plan: { price_cents: number; billing_interval: string } | { price_cents: number; billing_interval: string }[] | null }[])
    .filter((a) => a.status === "active" || a.status === "trialing")
    .reduce((total, a) => {
      const plan = joint(a.plan);
      if (!plan || plan.billing_interval !== "month") return total;
      return total + (plan.price_cents ?? 0);
    }, 0);

  return {
    disponible: true,
    situation,
    reglage: reglage ?? { require_active_subscription: false, default_currency: "XOF" },
    plans: (plans as { data: unknown[] | null }).data ?? [],
    abonnements: lignes,
    factures_impayees: facturesPage,
    // La forme de la reponse reste celle d'avant pour ce que l'onglet attendait,
    // et gagne une enveloppe qui dit ce que la liste ne montre pas. C'est la
    // seule cle ajoutee : rien n'est retire, rien n'est renomme.
    factures_impayees_pagination: {
      ...enveloppe,
      total: totalFactures,
      pages: Math.ceil(totalFactures / filtres.billing_taille),
    } satisfies Pagination,
    revenu_mensuel_cents: revenu,
    total_impaye_cents: totalImpaye,
  };
}

/**
 * La lecture du tableau de bord.
 *
 * Elle exige `lecture`, et non le `admin` que la garde prend par defaut — c'est
 * le seul endroit de la route ou un niveau plus faible est legitime, parce que
 * c'est le seul qui ne change rien.
 *
 * Sans cet argument, la hierarchie des trois niveaux ne sert a rien : `app/page.tsx`
 * ne rend la console que pour une adresse inscrite au registre, quel que soit son
 * niveau, et un compte `lecture` obtenait donc un tableau de bord dont toutes les
 * lectures repondaient 403. Un operateur charge pourWatching ne verrait qu'une
 * erreur, alors que tout ce qu'il demande est de regarder. Les trois autres
 * verbes gardent le defaut `admin` : ecrire reste un privilege.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  try {
    const supabase = getAdminClient();
    const url = new URL(request.url);

    const choix = lireSections(url);
    if (!choix.ok) return NextResponse.json({ error: choix.message }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
    const sections = choix.sections ?? new Set(
      SECTIONS.filter((section) => roleAutorisePermission(authorization.role, PERMISSION_PAR_SECTION[section])),
    );
    const sectionInterdite = [...sections].find(
      (section) => !roleAutorisePermission(authorization.role, PERMISSION_PAR_SECTION[section]),
    );
    if (sectionInterdite) {
      return NextResponse.json({ error: "Votre rôle ne permet pas de lire cette section." }, { status: 403, headers: { "Cache-Control": "no-store, private" } });
    }
    const veut = (section: Section) => sections.has(section);

    const sites = filtresSites.safeParse({
      page: parametre(url, "sites_page"),
      taille: parametre(url, "sites_taille"),
      q: parametre(url, "sites_q"),
      statut: parametre(url, "sites_statut"),
      archive: parametre(url, "sites_archive"),
      tri: parametre(url, "sites_tri"),
      sens: parametre(url, "sites_sens"),
    });
    if (!sites.success) {
      return NextResponse.json({ error: messageErreur(sites.error, "Filtres de sites invalides.") }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
    }
    const tenants = filtresTenants.safeParse({
      page: parametre(url, "tenants_page"),
      taille: parametre(url, "tenants_taille"),
      q: parametre(url, "tenants_q"),
      statut: parametre(url, "tenants_statut"),
      tri: parametre(url, "tenants_tri"),
      sens: parametre(url, "tenants_sens"),
    });
    if (!tenants.success) {
      return NextResponse.json({ error: messageErreur(tenants.error, "Filtres d’espaces invalides.") }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
    }
    // Les parametres de la section facturation sont valides comme les autres,
    // meme quand la section n'est pas demandee : une URL erroneeuse doit etre
    // refusee de la meme facon quelle que soit la section demandee.
    const filtresFacturation = paginationFacturation.safeParse({
      billing_page: parametre(url, "billing_page"),
      billing_taille: parametre(url, "billing_taille"),
    });
    if (!filtresFacturation.success) {
      return NextResponse.json({ error: messageErreur(filtresFacturation.error, "Pagination des factures invalide.") }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
    }
    const filtresDemandes = paginationDemandes.safeParse({
      leads_page: parametre(url, "leads_page"),
      leads_taille: parametre(url, "leads_taille"),
      leads_archive: parametre(url, "leads_archive"),
      leads_id: parametre(url, "leads_id"),
      leads_q: parametre(url, "leads_q"),
      leads_statut: parametre(url, "leads_statut"),
      tickets_page: parametre(url, "tickets_page"),
      tickets_taille: parametre(url, "tickets_taille"),
      tickets_archive: parametre(url, "tickets_archive"),
      tickets_id: parametre(url, "tickets_id"),
      tickets_q: parametre(url, "tickets_q"),
      tickets_statut: parametre(url, "tickets_statut"),
      tickets_priorite: parametre(url, "tickets_priorite"),
      tickets_responsable: parametre(url, "tickets_responsable"),
    });
    if (!filtresDemandes.success) {
      return NextResponse.json({ error: messageErreur(filtresDemandes.error, "Pagination des demandes invalide.") }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
    }

    // `tenants` alimente la liste des espaces, `commerce` et `billing` : c'est
    // elle qui donne les identifiants sur lesquels ces sections se bornent.
    const veutTenants = veut("tenants") || veut("commerce") || veut("billing");

    const [tenantsPage, sitesPage, mesures, devis, tickets, annonces, offres] = await Promise.all([
      veutTenants
        ? lireEnveloppe("Espaces", tenants.data.page, tenants.data.taille, () =>
            lireTenants(supabase, tenants.data),
          )
        : null,
      veut("sites")
        ? lireEnveloppe("Sites", sites.data.page, sites.data.taille, () =>
            lireSites(supabase, sites.data),
          )
        : null,
      veut("metrics") ? lireMesures(supabase) : null,
      veut("leads")
        ? lireEnveloppe("Demandes de devis", filtresDemandes.data.leads_page, filtresDemandes.data.leads_taille, () =>
            lireLeads(supabase, filtresDemandes.data),
          )
        : null,
      veut("tickets")
        ? lireEnveloppe("Tickets", filtresDemandes.data.tickets_page, filtresDemandes.data.tickets_taille, () =>
            lireTickets(supabase, filtresDemandes.data),
          )
        : null,
      veut("announcements") ? lireAnnonces(supabase) : null,
      veut("offres") ? lireOffres(supabase) : null,
    ]);

    const idsTenants = tenantsPage?.lignes.map((tenant) => tenant.id) ?? [];
    const [commerce, facturation] = await Promise.all([
      veut("commerce")
        ? lireEnveloppe(
            "Statistiques de boutique",
            tenants.data.page,
            tenants.data.taille,
            () =>
              lireCommerce(
                tenantsPage ?? enveloppeVide<LigneTenant>(tenants.data.page, tenants.data.taille),
              ),
          )
        : null,
      veut("billing") ? lireFacturation(supabase, idsTenants, filtresFacturation.data) : null,
    ]);

    // Le corps ne porte que les sections demandees : une relecture ciblee ne
    // remplace que ce qu'elle a change, et le client fusionne le reste.
    //
    // Le niveau de la session accompagne TOUJOURS le corps, meme dans une
    // relecture ciblee : c'est lui qui dit a l'ecran quels onglets il a le droit
    // de montrer. Un ecran qui ne connait pas son niveau afficherait le registre
    // des administrateurs a un compte « lecture », qui n'y entrera pas — un onglet
    // qui ne mene nulle part est pire que son absence. La garde a deja resolu le
    // niveau pour autoriser la requete : le renvoyer ne coute aucune lecture.
    //
    // Le compte propriétaire n'est pas le rôle « owner » : plusieurs comptes
    // peuvent porter ce rôle. Cette distinction ne modifie pas les permissions,
    // qui restent exclusivement déterminées par le registre.
    const corps: Record<string, unknown> = {
      admin_email: authorization.email,
      admin_role: authorization.role,
      admin_compte_proprietaire: authorization.email === ADMIN_PROPRIETAIRE_EMAIL,
    };
    if (veutTenants) {
      corps.tenants = tenantsPage ?? enveloppeVide<LigneTenant>(tenants.data.page, tenants.data.taille);
    }
    if (veut("sites")) {
      corps.sites = sitesPage ?? enveloppeVide(sites.data.page, sites.data.taille);
    }
    if (mesures) corps.metrics = filtrerMesuresParRole(authorization.role, mesures);
    if (veut("commerce")) {
      corps.commerce = commerce ?? enveloppeVide(tenants.data.page, tenants.data.taille);
    }
    if (veut("leads")) {
      corps.leads =
        devis ?? enveloppeVide(filtresDemandes.data.leads_page, filtresDemandes.data.leads_taille);
    }
    if (veut("tickets")) {
      corps.tickets =
        tickets ?? enveloppeVide(filtresDemandes.data.tickets_page, filtresDemandes.data.tickets_taille);
    }
    if (annonces) corps.announcements = annonces;
    // `offres` peut valoir `null` : la table est lue avec tolerance, et son absence
    // doit se voir. Tester `if (offres)` la ferait disparaitre de la reponse, donc
    // le client garderait les offres d'avant au lieu d'apprendre qu'elles sont
    // illisibles. La cle est donc posee des que la section est demandee.
    if (veut("offres")) corps.offres = offres;
    if (facturation) {
      corps.billing = facturation;
      // Etat reel : l'API a-t-elle reussi a lire les tables de facturation ?
      corps.billing_configured = facturation.disponible;
    }
    return NextResponse.json(corps, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    // La pile reste dans les journaux serveur : le client n'a pas besoin des
    // details internes, mais l'exploitant doit pouvoir retrouver l'origine.
    console.error("[mgs-admin] Dashboard failed.", error);
    if (error instanceof ConfigurationSupabaseManquante) {
      return NextResponse.json(
        {
          error: "Le tableau de bord est momentanément indisponible : la configuration serveur est incomplète (clé de service Supabase absente).",
          code: "CONFIGURATION_SERVEUR_INCOMPLETE",
        },
        { status: 503, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    return NextResponse.json({ error: "Le tableau de bord est momentanément indisponible." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  }
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Modification invalide." }, { status: 400, headers: { "Cache-Control": "no-store, private" } });

  const payload = parsed.data;
  const permission = permissionMutation(payload.kind);
  if (!permission || !roleAutorisePermission(authorization.role, permission)) {
    return NextResponse.json({ error: "Votre rôle ne permet pas cette modification." }, { status: 403, headers: { "Cache-Control": "no-store, private" } });
  }

  // `updateSchema` ne connait pas `site_admin` : la modification d'un
  // administrateur de site passe par les routes dediees sous `/sites/`.
  //
  // Le geste courant ne demande plus rien : seule une mutation destructrice,
  // telle que la definit le diagnostic partage, exige le code personnel. Un
  // site renomme, un ticket repriorite, une demande archivee, une offre
  // modifiee, une reactivation d'abonnement se font en un clic ; suspendre
  // un espace, couper l'acces des sites non abonnes, encaisser ou annuler
  // une facture et retirer un administrateur, jamais.
  const diagnostic = diagnostiquerActionDestructrice(payload);
  const actionCritique = diagnostic.destructrice;
  const confirmation = actionCritique
    ? await exigerReauthentification(request, authorization.email)
    : null;
  if (confirmation) return confirmation;

  const supabase = getAdminClient();

  if (payload.kind === "offer") {
    const { data: actuelle, error: erreurLecture } = await supabase
      .from("agency_offers")
      .select("id,title,description,whatsapp_message,price_cents,billing_mode,active,display_order")
      .eq("id", payload.id)
      .maybeSingle();
    if (erreurLecture) {
      console.error("[mgs-admin] Offer read before update failed.", erreurLecture.message);
      return NextResponse.json({ error: "Offre momentanément indisponible." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!actuelle) return NextResponse.json({ error: "Offre introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });

    const billingMode = payload.billing_mode ?? actuelle.billing_mode;
    const priceCents = payload.price_cents === undefined ? actuelle.price_cents : payload.price_cents;
    if (billingMode !== "quote" && priceCents === null) {
      return NextResponse.json(
        { error: "Saisissez le tarif avant de choisir ce mode de facturation." },
        { status: 400, headers: { "Cache-Control": "no-store, private" } },
      );
    }

    const modifications = {
      ...(payload.title === undefined ? {} : { title: payload.title }),
      ...(payload.description === undefined ? {} : { description: payload.description }),
      ...(payload.whatsapp_message === undefined ? {} : { whatsapp_message: payload.whatsapp_message }),
      ...(payload.billing_mode === undefined ? {} : { billing_mode: payload.billing_mode }),
      ...(payload.price_cents === undefined ? {} : { price_cents: payload.price_cents }),
      ...(payload.active === undefined ? {} : { active: payload.active }),
      ...(payload.display_order === undefined ? {} : { display_order: payload.display_order }),
    };
    const { data: miseAJour, error } = await supabase
      .from("agency_offers")
      .update(modifications)
      .eq("id", payload.id)
      .select("id,title,description,whatsapp_message,price_cents,billing_mode,active,display_order")
      .maybeSingle();
    if (error) {
      console.error("[mgs-admin] Offer update failed.", error.message);
      return NextResponse.json({ error: "Offre non enregistrée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!miseAJour) return NextResponse.json({ error: "Offre introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    await journaliserAction(supabase, authorization.email, {
      action: "offre_modifiee",
      cible: "agency_offer",
      cible_id: payload.id,
      avant: actuelle,
      apres: miseAJour,
      detail: null,
    });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
  }

  // `agency_settings` n'a plus d'ecrivain ici. L'identite de l'agence est
  // enregistree par `/api/admin/agency/config`, qui normalise le numero en
  // burkinabe et le site web de la meme facon que le bouton flottant et que les
  // sites clients. Ce code-ci en faisait une seconde version, qui retirait
  // l'indicatif 226 : le bouton flottant pouvait alors pointer vers un numero
  // different de celui affiche dans l'onglet « Mon agence ».
  if (payload.kind === "billing_settings") {
    // `.select()` sur la ligne unique : c'est ce qui distingue « enregistre » de
    // « la ligne n'existe pas ». Ici l'echec est peu probable — la table porte
    // une ligne unique contrainte — mais le principe est le meme que partout
    // ailleurs dans cette route, et une exception posee ici sans raison
    // deviendrait une exception non posee la ou elle compte.
    const { data: reglage, error } = await supabase
      .from("billing_settings")
      .update({ require_active_subscription: payload.require_active_subscription })
      .eq("id", true)
      .select("require_active_subscription")
      .maybeSingle();
    if (error) {
      console.error("[mgs-admin] Billing settings update failed.", error);
      return NextResponse.json({ error: "Réglage non enregistré." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!reglage) {
      return NextResponse.json({ error: "Réglage introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    }

    await journaliserAction(supabase, authorization.email, {
      action: "reglement_abonnement_modifie",
      cible: "billing_settings",
      cible_id: "global",
      avant: null,
      apres: { require_active_subscription: reglage.require_active_subscription },
      detail: null,
    });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
  }

  if (payload.kind === "billing_subscription") {
    // Allonger la periode de grace, sans jamais la raccourcir par accident.
    const valeurs: Record<string, unknown> = { status: payload.status };
    if (Object.prototype.hasOwnProperty.call(payload, "current_period_end")) {
      valeurs.current_period_end = payload.current_period_end;
    }
    if (payload.cancel_at_period_end !== undefined) valeurs.cancel_at_period_end = payload.cancel_at_period_end;
    if (payload.status === "canceled") valeurs.canceled_at = new Date().toISOString();

    const { data: avant, error: erreurLecture } = await supabase
      .from("billing_subscriptions")
      .select("id,tenant_id,status,current_period_end,cancel_at_period_end,canceled_at,plan:billing_plans(billing_interval)")
      .eq("id", payload.id)
      .maybeSingle();
    if (erreurLecture) {
      console.error("[mgs-admin] Abonnement illisible.", erreurLecture.message);
      return NextResponse.json({ error: "Abonnement non modifié." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!avant) {
      return NextResponse.json({ error: "Abonnement introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    }
    if (payload.status === "active" || payload.status === "trialing") {
      const { data: factureImpayee, error: erreurFacture } = await supabase
        .from("billing_invoices")
        .select("id,number")
        .eq("tenant_id", avant.tenant_id)
        .in("status", ["open", "uncollectible"])
        .limit(1)
        .maybeSingle();
      if (erreurFacture) {
        console.error("[mgs-admin] Factures impayees illisibles avant activation.", erreurFacture.message);
        return NextResponse.json(
          { error: "Impossible de vérifier les factures impayées de cet espace." },
          { status: 503, headers: { "Cache-Control": "no-store, private" } },
        );
      }
      if (factureImpayee) {
        return NextResponse.json(
          {
            error: `Impossible d’activer l’abonnement : la facture ${factureImpayee.number} doit d’abord être réglée ou annulée.`,
          },
          { status: 409, headers: { "Cache-Control": "no-store, private" } },
        );
      }
      valeurs.canceled_at = null;
      valeurs.cancel_at_period_end = false;
    }
    if (
      payload.status === "active" || payload.status === "trialing"
    ) {
      if (
        Object.prototype.hasOwnProperty.call(payload, "current_period_end") &&
        payload.current_period_end === null
      ) {
      const plan = Array.isArray(avant.plan) ? avant.plan[0] : avant.plan;
      const intervalle = plan?.billing_interval;
      if (intervalle !== "month" && intervalle !== "year") {
        return NextResponse.json(
          { error: "Impossible de réactiver cet abonnement : son offre de facturation est introuvable." },
          { status: 409, headers: { "Cache-Control": "no-store, private" } },
        );
      }
      const debut = new Date();
      valeurs.current_period_start = debut.toISOString();
      valeurs.current_period_end = addBillingInterval(debut, intervalle).toISOString();
      }
    }

    const { data: apres, error } = await supabase
      .from("billing_subscriptions")
      .update(valeurs)
      .eq("id", payload.id)
      .select("id,tenant_id,status,current_period_end,cancel_at_period_end,canceled_at")
      .maybeSingle();
    if (error) {
      console.error("[mgs-admin] Billing subscription update failed.", error);
      return NextResponse.json({ error: "Abonnement non modifié." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!apres) {
      return NextResponse.json({ error: "Abonnement introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    }

    await journaliserAction(supabase, authorization.email, {
      action: "abonnement_modifie",
      cible: "billing_subscription",
      cible_id: apres.id,
      avant,
      apres,
      detail: { tenant_id: apres.tenant_id },
    });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
  }

// Le nom du changement, une fois, et par VERBE : deux mutations qui ne
  // different que par le sens meritent deux lignes de journal. Suspendre un
  // espace et le reactiver changent tous deux `status`, mais ils repondent a
  // deux questions opposees ; les confondre rendrait le registre incapable de
  // dire « quand cet espace a-t-il repris ? », qui est la question qu'on pose en
  // premier.
  //
  // `avant` et `apres` sont lus dans les memes colonnes que celles que la
  // mutation touche : un registre qui cite une valeur lue ailleurs ne prouve
  // rien si les deux lectures n'ont pas la meme forme.
  const actions: Record<string, string> = {
    site: "site_renomme",
    lead: "demande_statut_changee",
    ticket: "ticket_statut_change",
    offer: "offre_modifiee",
  };
  const actionEspace = (status: string) => (status === "suspended" ? "espace_suspendu" : "espace_reactive");

  // -- Facture : la lecture sert a l'audit ET au controle metier --------------
  // NB (2026-11) : aucune route « /api/admin/billing/refunds » n'existe a ce
  // jour — le remboursement, s'il est livre, portera un montant sortant et
  // devra garder le code personnel, au meme titre que l'encaissement d'une
  // facture (kind "billing_invoice", statut "paid" -> "encaissement_facture"
  // dans lib/admin-mutation-destructive.ts). Qui demande confirmation ; a
  // revoir quand la route de remboursement existera.
  if (payload.kind === "billing_invoice") {
    // Marquer payee et changer le statut en meme temps : une facture « paid »
    // sans date de reglement, ou une date sans le statut, sont tous deux faux.
    if (payload.status === "paid" && !payload.paid_at) {
      return NextResponse.json({ error: "Indiquez la date de règlement." }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
    }
    if (payload.status !== "paid" && payload.paid_at) {
      return NextResponse.json({ error: "Une date de règlement suppose une facture payée." }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
    }

    // Une facture ne peut pas avoir ete reglee avant d'avoir ete emise. La
    // contrainte le refuserait, mais en renvoyant 503 : une erreur de saisie
    // serait presentee comme une panne du serveur.
    const { data: facture } = await supabase
      .from("billing_invoices")
      .select("id,number,issued_at,status,paid_at")
      .eq("id", payload.id)
      .maybeSingle();
    if (!facture) {
      return NextResponse.json({ error: "Facture introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    }
    if (payload.status === "paid" && !["open", "uncollectible"].includes(facture.status)) {
      return NextResponse.json(
        { error: facture.status === "paid" ? "Cette facture est déjà réglée." : "Seules les factures impayées peuvent être régularisées." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    if (payload.status !== "paid" && facture.status === "paid") {
      return NextResponse.json({ error: "Une facture réglée ne peut plus changer de statut." }, { status: 409, headers: { "Cache-Control": "no-store, private" } });
    }
    if (payload.paid_at && Date.parse(payload.paid_at) < Date.parse(facture.issued_at)) {
      return NextResponse.json(
        { error: `La date de règlement ne peut pas précéder l’émission de la facture ${facture.number}.` },
        { status: 400, headers: { "Cache-Control": "no-store, private" } },
      );
    }

    const { data: apres, error } = await supabase
      .from("billing_invoices")
      .update({ status: payload.status, paid_at: payload.paid_at })
      .eq("id", payload.id)
      .eq("status", facture.status)
      .select("id,number,status,paid_at")
      .maybeSingle();
    if (error) {
      console.error("[mgs-admin] Billing invoice update failed.", error);
      return NextResponse.json({ error: "Facture non modifiée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!apres) {
      return NextResponse.json({ error: "La facture a changé entre-temps. Rechargez la liste avant de réessayer." }, { status: 409, headers: { "Cache-Control": "no-store, private" } });
    }

    await journaliserAction(supabase, authorization.email, {
      // Un encaissement se distingue d'un changement de statut : c'est la seule
      // mutation de la console qui touche de l'argent.
      action: facture.status !== "paid" && apres.status === "paid" ? "facture_payee" : "facture_statut_changee",
      cible: "billing_invoice",
      cible_id: apres.id,
      avant: { status: facture.status, paid_at: facture.paid_at },
      apres: { status: apres.status, paid_at: apres.paid_at },
      detail: { number: apres.number },
    });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
  }

  const { kind, id, ...values } = payload;
  const demandeArchivage = kind === "lead" || kind === "ticket"
    ? (values as { archived?: boolean }).archived
    : undefined;
  const expirationExplicite = "domain_expires_at" in payload && payload.domain_expires_at !== undefined;
  const table = kind === "site" ? "sites" : kind === "tenant" ? "tenants" : kind === "lead" ? "leads" : kind === "ticket" ? "tickets" : "agency_offers";
  const cleanValues = Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, key === "url" && value === "" ? null : value]),
  );
  // `archived` est le vocabulaire de l'API ; la base ne connait que la date.
  // Archiver maintenant et restaurer en posant NULL evite deux colonnes pour
  // une seule question et laisse le statut metier intact.
  if (demandeArchivage !== undefined) {
    cleanValues.archived_at = demandeArchivage ? new Date().toISOString() : null;
    delete cleanValues.archived;
  }
  if (!Object.keys(cleanValues).length) return NextResponse.json({ error: "Modification invalide." }, { status: 400, headers: { "Cache-Control": "no-store, private" } });

  // Ces cinq cibles sont toutes filtrees par une cle primaire, donc le
  // `update` touche au plus une ligne et `maybeSingle` ne peut pas lever sur
  // plusieurs resultats : `null` signifie « aucune ligne », donc 404.
  //
  // C'est le point que cette route traitait mal. `update().eq("id", id)` sans
  // `select()` renvoie `{ok: true}` meme quand le `where` neDesigne rien — le
  // statut HTTP 200 etait donc la seule reponse, et l'ecran affichait
  // « enregistre » pour un identifiant qui n'avait jamais existe. Une
  // affirmation d'ecriture sans preuve : c'est ce qui rendait un incident
  // impossible a reconstituer.
  const { data: avant, error: erreurLecture } = await supabase.from(table).select("*").eq("id", id).maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin] Enregistrement illisible.", { kind, error: erreurLecture });
    return NextResponse.json({ error: "Modification non enregistrée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  }
  if (!avant) {
    return NextResponse.json({ error: "Enregistrement introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
  }

  if (kind === "tenant") {
    if (!roleAutorisePermission(authorization.role, "vercel.deploy")) {
      return NextResponse.json(
        { error: "Votre rôle ne permet pas de modifier l’accès public des sites de cet espace." },
        { status: 403 },
      );
    }
    const statut = cleanValues.status === "suspended" ? "suspended" : "active";
    const resultat = await changerStatutTenantPublic(supabase, id, statut);
    if (!resultat.ok) {
      return NextResponse.json({ error: resultat.error }, { status: resultat.status });
    }
    if (!resultat.changed) return NextResponse.json({ ok: true, public_sites: resultat.publicSites });

    await journaliserAction(supabase, authorization.email, {
      action: actionEspace(resultat.after),
      cible: "tenants",
      cible_id: id,
      avant: { status: resultat.before },
      apres: { status: resultat.after },
      detail: {
        public_sites: resultat.publicSites,
        public_access_disabled: resultat.after === "suspended",
      },
    });
    return NextResponse.json({
      ok: true,
      public_sites: resultat.publicSites,
      public_access_disabled: resultat.after === "suspended",
    });
  }

  // Une date d echeance appartient au domaine actuel, jamais au suivant.
  const domaineAvant = hoteAdresse(avant.url);
  const domaineApres = cleanValues.url === undefined ? domaineAvant : hoteAdresse(cleanValues.url);
  if (
    kind === "site"
    && cleanValues.url !== undefined
    && (!domaineApres || domaineApres !== domaineAvant)
    && !expirationExplicite
  ) {
    cleanValues.domain_expires_at = null;
  }
  if (
    kind === "site"
    && "domain_expires_at" in payload
    && payload.domain_expires_at !== undefined
    && payload.domain_expires_at !== null
  ) {
    const adressePublique = cleanValues.url === undefined ? avant.url : cleanValues.url;
    if (!adressePublique) {
      return NextResponse.json(
        { error: "Enregistrez d’abord l’adresse publique du site avant son échéance." },
        { status: 400, headers: { "Cache-Control": "no-store, private" } },
      );
    }
  }

  if (kind === "site" && typeof cleanValues.site_type === "string" && cleanValues.site_type !== avant.site_type) {
    const admin = getAdminClient();
    const { data: abonnement, error: erreurAbonnement } = await admin
      .from("billing_subscriptions")
      .select("status,plan:billing_plans(compatible_site_types)")
      .eq("tenant_id", avant.tenant_id)
      .maybeSingle();
    if (erreurAbonnement) {
      console.error("[mgs-admin] Compatibilité du forfait illisible.", erreurAbonnement.message);
      return NextResponse.json({ error: "La compatibilité du forfait est momentanément indisponible." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }

    if (abonnement && abonnement.status !== "canceled") {
      const { data: sites, error: erreurSites } = await admin
        .from("sites")
        .select("id,site_type")
        .eq("tenant_id", avant.tenant_id);
      if (erreurSites || !sites) {
        console.error("[mgs-admin] Types des sites illisibles.", erreurSites?.message);
        return NextResponse.json({ error: "Les types de sites du client sont momentanément indisponibles." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
      }
      const plan = Array.isArray(abonnement.plan) ? abonnement.plan[0] : abonnement.plan;
      const typesCompatibles = plan?.compatible_site_types;
      if (!Array.isArray(typesCompatibles) || sites.some((site) =>
        !typesCompatibles.includes(site.id === id ? cleanValues.site_type : site.site_type)
      )) {
        return NextResponse.json(
          { error: "Ce changement rendrait le forfait actuel incompatible. Changez d’abord le forfait ou choisissez un autre type de site." },
          { status: 409, headers: { "Cache-Control": "no-store, private" } },
        );
      }
    }
  }

  if (kind === "ticket" && typeof cleanValues.assigned_to === "string") {
    const { data: assignee, error: assigneeError } = await supabase
      .from("platform_admins")
      .select("email,role")
      .eq("email", cleanValues.assigned_to)
      .maybeSingle();
    if (assigneeError) {
      console.error("[mgs-admin] Ticket assignee could not be verified.", assigneeError.message);
      return NextResponse.json({ error: "Le membre de l’équipe ne peut pas être vérifié." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!roleAutoriseAttributionTicket(assignee?.role)) {
      return NextResponse.json(
        { error: "Choisissez un membre actif de l’équipe support (owner, administrator ou support)." },
        { status: 400, headers: { "Cache-Control": "no-store, private" } },
      );
    }
  }

  const { data: apres, error } = await supabase
    .from(table)
    .update(cleanValues)
    .eq("id", id)
    .select("*")
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin] Record update failed.", { kind, error });
    if (kind === "ticket" && (error.code === "23503" || error.code === "23514")) {
      return NextResponse.json(
        { error: "Ce membre n’est plus autorisé à traiter les tickets. Actualisez le dossier et choisissez un autre responsable." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    return NextResponse.json({ error: "Modification non enregistrée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  }
  if (!apres) {
    return NextResponse.json({ error: "Enregistrement introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
  }

  // Les demandes de devis et les tickets contiennent les coordonnees du
  // demandeur; leur instantane d'audit ne conserve que les champs de
  // statut, de tri et d'archivage — jamais le message ni l'identite.
  await journaliserAction(supabase, authorization.email, {
    action: kind === "site" && expirationExplicite
        ? "site_expiration_domaine_modifiee"
      : kind === "site" && cleanValues.site_type !== undefined
        ? "site_type_modifie"
        : kind === "site" && cleanValues.url !== undefined
          ? "site_url_modifie"
          : kind === "lead" && demandeArchivage !== undefined
            ? demandeArchivage ? "demande_archivee" : "demande_restauree"
          : kind === "ticket" && demandeArchivage !== undefined
            ? demandeArchivage ? "ticket_archive" : "ticket_restaure"
          : kind === "ticket" && (cleanValues.priority !== undefined || cleanValues.assigned_to !== undefined)
            ? "ticket_triage_modifie"
          : (actions[kind] ?? "enregistrement_modifie"),
    cible: table,
    cible_id: id,
    avant: kind === "ticket"
      ? instantaneAuditTicket(avant)
      : kind === "lead"
        ? instantaneAuditDemande(avant)
      : avant,
    apres: kind === "ticket"
      ? instantaneAuditTicket(apres)
      : kind === "lead"
        ? instantaneAuditDemande(apres)
      : apres,
    detail: null,
  });
  // Une adresse publique vient de changer : la joignabilite enregistree decrit
  // l'ANCIENNE adresse et ne vaut plus pour la nouvelle — cinq minutes de
  // verdict perime sinon. On remet donc probed_at (et reachable avec) a NULL :
  // la prochaine lecture relance la sonde au lieu de recycler une mesure.
  // L'echec n'est pas remonte : l'ecriture demandee a eu lieu et le journal
  // est ecrit ; au pire la console affiche une mesure d'ancienne adresse le
  // temps d'une relecture — le journal signale que la base n'a pas suivi.
  if (kind === "site" && cleanValues.url !== undefined) {
    const { error: erreurInvalidation } = await supabase
      .from("sites")
      .update({ probed_at: null, reachable: null })
      .eq("id", id);
    if (erreurInvalidation) {
      console.error("[mgs-admin] Invalidation de la sonde apres changement d’URL impossible.", { id, erreur: erreurInvalidation });
    }
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.path[0] === "kind" ? "Type d’envoi non reconnu." : "Annonce invalide." }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
  }
  const payload = parsed.data;
  const permission = permissionMutation(payload.kind);
  if (!permission || !roleAutorisePermission(authorization.role, permission)) {
    return NextResponse.json({ error: "Votre rôle ne permet pas cette création." }, { status: 403, headers: { "Cache-Control": "no-store, private" } });
  }

  // Meme regle qu'en `PATCH` : un bouton de la console agit en un clic,
  // sauf si le diagnostic partage classe la mutation comme destructrice.
  const diagnostic = diagnostiquerActionDestructrice(payload);
  const actionCritique = diagnostic.destructrice;
  const confirmation = actionCritique
    ? await exigerReauthentification(request, authorization.email)
    : null;
  if (confirmation) return confirmation;

  if (payload.kind === "site_admin") {
    const { tenant_id, email, role } = payload;
    const admin = getAdminClient();

    let site: { id: string; url: string | null } | null;
    try {
      site = await chercherSiteAvecUrlHttps(async (debut, taille) => {
        const { data, error } = await admin
          .from("sites")
          .select("id,url")
          .eq("tenant_id", tenant_id)
          .not("url", "is", null)
          .order("id", { ascending: true })
          .range(debut, debut + taille - 1);
        return { sites: data, erreur: error };
      });
    } catch (error) {
      console.error(
        "[mgs-admin] Adresse du site client illisible.",
        error instanceof Error ? error.message : "Erreur inconnue.",
      );
      return NextResponse.json({ error: "L’adresse du site client ne peut pas être vérifiée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!site) {
      return NextResponse.json(
        { error: "Enregistrez d’abord une adresse HTTPS pour ce client afin de lui envoyer son lien d’accès." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }

    // La colonne de rattachement est une cle etrangere vers auth.users : il faut
    // un compte. `user_id_par_email` evite de parcourir la liste des comptes.
    const { data: found, error: lookupError } = await admin.rpc("user_id_par_email", { p_email: email });
    if (lookupError) {
      console.error("[mgs-admin] Recherche du compte impossible.", lookupError.message);
      return NextResponse.json({ error: "Recherche du compte impossible." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }

    let userId: string | null = found ?? null;
    let cree = false;

    if (!userId) {
      // Compte absent : on le cree en « non confirme ». La personne n'a pas
      // encore demarre de session, donc aucun mot de passe n'est defini. Son
      // premier lien de connexion le confirmera.
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        email_confirm: false,
      });
      if (createError) {
        console.error("[mgs-admin] Creation du compte impossible.", createError.message);
        return NextResponse.json(
          { error: "Aucun compte ne correspond à cette adresse et sa création a échoué." },
          { status: 502, headers: { "Cache-Control": "no-store, private" } },
        );
      }
      userId = created.user.id;
      cree = true;
    }

    const { data: mutation, error: upsertError } = await admin.rpc("modifier_membre_tenant", {
      p_tenant_id: tenant_id,
      p_user_id: userId,
      p_operation: "upsert",
      p_role: role,
    });
    if (upsertError) {
      console.error("[mgs-admin] Attribution impossible.", upsertError.message);
      if (cree) {
        const { error: cleanupError } = await admin.auth.admin.deleteUser(userId);
        if (cleanupError) console.error("[mgs-admin] Nettoyage du compte non rattache impossible.", cleanupError.message);
      }
      return NextResponse.json({ error: "Administrateur non enregistré." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    const resultatMutation = mutation as {
      outcome?: string;
      previous?: { tenant_id: string; user_id: string; role: string } | null;
    } | null;
    if (resultatMutation?.outcome === "last_admin") {
      if (cree) {
        const { error: cleanupError } = await admin.auth.admin.deleteUser(userId);
        if (cleanupError) console.error("[mgs-admin] Nettoyage du compte non rattache impossible.", cleanupError.message);
      }
      return NextResponse.json(
        { error: "Impossible de rétrograder le dernier administrateur de cet espace. Nommez d’abord quelqu’un d’autre." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    if (resultatMutation?.outcome !== "upserted") {
      console.error("[mgs-admin] Attribution refusee par la base.", resultatMutation?.outcome);
      if (cree) {
        const { error: cleanupError } = await admin.auth.admin.deleteUser(userId);
        if (cleanupError) console.error("[mgs-admin] Nettoyage du compte non rattache impossible.", cleanupError.message);
      }
      return NextResponse.json({ error: "Administrateur non enregistré." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    const membreAvant = resultatMutation.previous ?? null;

    let invitationEnvoyee = false;
    let avertissementInvitation: string | null = null;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      avertissementInvitation = "Le service d’envoi des liens de connexion n’est pas configuré.";
    } else {
      const authClient = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      try {
        const { data: delivery, error: deliveryError } = await authClient.functions.invoke<{ ok?: boolean }>(
          "auth-email-start",
          {
            body: {
              brand: "mgs",
              email,
              siteId: site.id,
              emailRedirectTo: `https://plateforme-mindgraphixsolution.vercel.app/auth/site-callback?site_id=${encodeURIComponent(site.id)}`,
              clientSendsEmail: false,
            },
          },
        );
        if (deliveryError || delivery?.ok !== true) {
          console.error("[mgs-admin] Lien d’accès client non envoyé.", deliveryError?.message ?? "Réponse sans confirmation.");
          avertissementInvitation = "L’accès est attribué, mais le lien n’a pas pu être envoyé. Réessayez ou demandez au client de se connecter depuis son site.";
        } else {
          invitationEnvoyee = true;
        }
      } catch (erreur) {
        console.error(
          "[mgs-admin] Envoi du lien d’accès client impossible.",
          erreur instanceof Error ? erreur.message : "Erreur inconnue.",
        );
        avertissementInvitation = "L’accès est attribué, mais le lien n’a pas pu être envoyé. Réessayez ou demandez au client de se connecter depuis son site.";
      }
    }

    await journaliserAction(admin, authorization.email, {
      action: cree ? "membre_nomme_avec_compte_cree" : "membre_nomme",
      cible: "tenant_membership",
      cible_id: userId,
      avant: membreAvant,
      apres: { tenant_id, user_id: userId, role },
      detail: { email, role, compte_cree: cree, email_confirme: false, invitation_envoyee: invitationEnvoyee },
    });

    return NextResponse.json(
      {
        ok: true,
        user_id: userId,
        compte_cree: cree,
        invitation_envoyee: invitationEnvoyee,
        invitation_avertissement: avertissementInvitation,
      },
      { status: 201, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  if (payload.kind === "billing_subscription") {
    const admin = getAdminClient();
    const { data: plan, error: erreurPlan } = await admin
      .from("billing_plans")
      .select("id,code,name,price_cents,currency,billing_interval,trial_days,is_active,compatible_site_types")
      .eq("id", payload.plan_id)
      .maybeSingle();
    if (erreurPlan) {
      console.error("[mgs-admin] Offre illisible.", erreurPlan.message);
      return NextResponse.json({ error: "Offre introuvable." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!plan) {
      return NextResponse.json({ error: "Offre introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    }
    // Une offre retiree de la vente peut encore abonner par erreur si on ne
    // verifie rien : elle reste en base pour la memoire des anciens clients, mais
    // on ne doit pas pouvoir y inscrire quelqu'un de nouveau.
    if (!plan.is_active) {
      return NextResponse.json(
        { error: `L'offre « ${plan.name} » n'est plus proposee. Reactivez-la avant d'y inscrire un espace.` },
        { status: 400, headers: { "Cache-Control": "no-store, private" } },
      );
    }

    const { data: sites, error: erreurSites } = await admin
      .from("sites")
      .select("id,site_type")
      .eq("tenant_id", payload.tenant_id);
    if (erreurSites) {
      console.error("[mgs-admin] Types des sites illisibles.", erreurSites.message);
      return NextResponse.json({ error: "Les types de sites du client sont momentanément indisponibles." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (sites?.some((site) => !plan.compatible_site_types?.includes(site.site_type))) {
      return NextResponse.json(
        { error: "Cette formule n’est pas compatible avec tous les sites de cet espace." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }

    const debut = new Date();
    const jours = payload.status === "trialing" && plan.trial_days > 0 ? plan.trial_days : 0;
    const debutEffectif = new Date(debut.getTime() + jours * 86_400_000);
    const fin = addBillingInterval(debutEffectif, plan.billing_interval);

    // Un espace ne peut avoir qu'un abonnement : on remplace plutot que
    // d'echouer sur la contrainte, pour ne pas coincer l'utilisateur.
    //
    // L'etat anterieur est lu d'abord parce que l'upsert le DECONSTRUIT quand il
    // remplace : apres l'ecriture, il n'y a plus de « avant » a releve, et le
    // registre noterait « cree » pour un abonnement qui existe depuis un an. Une
    // lecture de plus, contre un journal qui raconte faux.
    const { data: avant } = await admin
      .from("billing_subscriptions")
      .select("id,tenant_id,plan_id,status,current_period_start,current_period_end")
      .eq("tenant_id", payload.tenant_id)
      .maybeSingle();

    const { data: apres, error } = await admin
      .from("billing_subscriptions")
      .upsert(
        {
          tenant_id: payload.tenant_id,
          plan_id: plan.id,
          status: payload.status,
          provider: "none",
          current_period_start: debutEffectif.toISOString(),
          current_period_end: new Date(fin.getTime() + payload.grace_days * 86_400_000).toISOString(),
          cancel_at_period_end: false,
        },
        { onConflict: "tenant_id" },
      )
      .select("id,tenant_id,plan_id,status,current_period_start,current_period_end")
      .maybeSingle();
    if (error) {
      console.error("[mgs-admin] Billing subscription creation failed.", error);
      return NextResponse.json({ error: "Abonnement non enregistré." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }

    await journaliserAction(admin, authorization.email, {
      action: avant ? "abonnement_remplace" : "abonnement_cree",
      cible: "billing_subscription",
      cible_id: apres?.id ?? avant?.id ?? payload.tenant_id,
      avant: avant ?? null,
      apres: apres ?? null,
      detail: { tenant_id: payload.tenant_id, plan_id: plan.id, grace_days: payload.grace_days },
    });
    return NextResponse.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
  }

  if (payload.kind === "billing_invoice") {
    const admin = getAdminClient();

    // ------------------------------------------------------------------------
    // UNE REQUETE, UNE TRANSACTION
    // ------------------------------------------------------------------------
    // Le code d'avant faisait cinq requetes : reglages, offre, numero,
    // abonnement, facture, ligne. Un echec sur la cinquieme laissait une
    // creance SANS detail — et un rejeu du bouton en creait une seconde. Deux
    // annees apres, la dette de la plateforme etait irrecouvrable parce que
    // personne ne savait laquelle des deux factures etait la bonne.
    //
    // `creer_facture()` (migration 202610020002) fait les trois ecritures dans
    // une seule transaction SQL et renvoie `{id, number}`. Le reglage, la
    // devise, le numero et le libelle sont lus DANS la fonction : la lire en
    // double recreerait en JavaScript la coherence qu'elle garantit deja.
    //
    // Pas de controle `is_active` ici, contrairement a la creation
    // d'abonnement : on DOIT pouvoir facturer une offre retiree de la vente. Un
    // client reste redevable de la periode qu'il a souscrite, meme si l'offre a
    // ete retiree depuis. Le refuser empecherait de cloturer un abonnement
    // existant.
    //
    // `p_detail` est laisse a `null` : la fonction produit alors exactement le
    // libelle d'avant, « Abonnement <nom de l'offre> ». Le passer
    // explicitement serait une redite : il serait construit ici avec le nom que la
    // fonction va lire de toute facon, donc identique, donc une seconde source
    // de verite qui divergerait des le jour ou le libelle change.
    const { data: facture, error: erreurFacture } = await admin.rpc("creer_facture", {
      p_tenant_id: payload.tenant_id,
      p_plan_id: payload.plan_id,
      p_periode_debut: payload.period_start,
      p_periode_fin: payload.period_end,
      p_jours_echeance: payload.due_days,
      p_detail: null,
    });
    if (erreurFacture) {
      // Une erreur de saisie n'est pas une panne du serveur. La fonction leve
      // `22023` pour un periode invalide et `P0002` pour une offre absente ;
      // les renvoyer en 503 affichait « Service momentanement indisponible » a
      // un operateur qui venait de taper une mauvaise date.
      console.error("[mgs-admin] Creation de facture refusee.", erreurFacture.message);
      if (erreurFacture.code === "P0002") {
        return NextResponse.json({ error: "Offre introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
      }
      if (["22023", "23514", "22P02"].includes(erreurFacture.code ?? "")) {
        return NextResponse.json(
          { error: "Facture invalide : vérifiez la période et l’offre." },
          { status: 400, headers: { "Cache-Control": "no-store, private" } },
        );
      }
      return NextResponse.json({ error: "Facture non enregistrée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }

    // supabase-js rend une fonction JSONB comme un tableau d'une ligne. Defaire
    // ce degeneresement ici plutot que dans chaque appelant : c'est le format
    // de cette bibliotheque, pas une propriete de la fonction.
    const creee = (Array.isArray(facture) ? facture[0] : facture) as { id: string; number: string } | null;
    if (!creee?.id) {
      console.error("[mgs-admin] Creation de facture sans identifiant renvoye.");
      return NextResponse.json({ error: "Facture non enregistrée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }

    await journaliserAction(admin, authorization.email, {
      action: "facture_creee",
      cible: "billing_invoice",
      cible_id: creee.id,
      avant: null,
      apres: { number: creee.number, tenant_id: payload.tenant_id, plan_id: payload.plan_id },
      detail: { numero: creee.number, jours_echeance: payload.due_days },
    });

    return NextResponse.json({ ok: true, id: creee.id, number: creee.number }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
  }

  if (payload.kind === "offer") {
    const { title, description, whatsapp_message } = payload;
    // La position d'affichage est allouee par `creer_offre()`
    // (migration 202610020002), sous verrou. Le code d'avant la lisait avec un
    // `order ... limit 1` puis inscrivait `dernier + 1` : deux creations
    // simultanees lisaient la meme derniere ligne et inscrivaient la meme
    // position, donc deux offres indistinguables dans le catalogue.
    const { data: id, error } = await getAdminClient().rpc("creer_offre", {
      p_title: title,
      p_description: description,
      p_whatsapp_message: whatsapp_message,
    });
    if (error) {
      console.error("[mgs-admin] Offer creation failed.", error);
      if (["22023", "23514", "22P02"].includes(error.code ?? "")) {
        return NextResponse.json({ error: "Offre invalide." }, { status: 400, headers: { "Cache-Control": "no-store, private" } });
      }
      return NextResponse.json({ error: "Offre non enregistrée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    const nouvelleId = Array.isArray(id) ? id[0] : id;

    await journaliserAction(getAdminClient(), authorization.email, {
      action: "offre_creee",
      cible: "agency_offer",
      cible_id: String(nouvelleId ?? ""),
      avant: null,
      apres: { id: nouvelleId ?? null, title, description, whatsapp_message },
      detail: null,
    });
    return NextResponse.json({ ok: true, id: nouvelleId ?? null }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
  }

  const { kind: _kind, ...announcement } = payload;
  const admin = getAdminClient();
  if (announcement.target_site_ids) {
    const { data: sitesCibles, error: erreurSitesCibles } = await admin
      .from("sites")
      .select("id")
      .in("id", announcement.target_site_ids);
    if (erreurSitesCibles) {
      console.error("[mgs-admin] Announcement targets could not be verified.", erreurSitesCibles.message);
      return NextResponse.json({ error: "Les sites destinataires ne peuvent pas être vérifiés." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (sitesCibles?.length !== announcement.target_site_ids.length) {
      return NextResponse.json({
        error: "Un site sélectionné n’existe plus. Actualisez la sélection avant de publier.",
      }, { status: 409, headers: { "Cache-Control": "no-store, private" } });
    }
  }
  const { data: creee, error } = await admin.from("announcements").insert(announcement).select("id,title").maybeSingle();
  if (error) {
    console.error("[mgs-admin] Announcement creation failed.", error);
    return NextResponse.json({ error: "Annonce non enregistrée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  }

  await journaliserAction(admin, authorization.email, {
    action: "annonce_creee",
    cible: "announcement",
    cible_id: creee?.id ?? "",
    avant: null,
    apres: { title: announcement.title, severity: announcement.severity, target_site_ids: announcement.target_site_ids },
    detail: { ends_at: announcement.ends_at },
  });
  return NextResponse.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Suppression invalide." }, { status: 400, headers: { "Cache-Control": "no-store, private" } });

  const { kind } = parsed.data;
  const permission = permissionMutation(kind);
  if (!permission || !roleAutorisePermission(authorization.role, permission)) {
    return NextResponse.json({ error: "Votre rôle ne permet pas cette suppression." }, { status: 403, headers: { "Cache-Control": "no-store, private" } });
  }
  // Meme diagnostic qu'en `PATCH` et `POST` : seule la suppression
  // destructrice (retrait d'un administrateur d'espace) demande le code.
  // Les autres suppressions — annonce, offre, demande, ticket — sont des
  // gestes de moderation courants et agissent en un clic. La suppression
  // d'un site ou d'un espace reste, elle, toujours refusee ci-dessous.
  const diagnostic = diagnostiquerActionDestructrice({ ...parsed.data, kind });
  const reauthentification = diagnostic.destructrice
    ? await exigerReauthentification(request, authorization.email)
    : null;
  if (reauthentification) return reauthentification;

  if (kind === "site_admin") {
    const { tenant_id, user_id } = parsed.data;
    const admin = getAdminClient();
    const { data: compte, error: erreurCompte } = await admin.auth.admin.getUserById(user_id);
    if (erreurCompte) {
      console.error("[mgs-admin] Adresse du membre retiré illisible pour le journal.", erreurCompte.message);
    }

    const { data: mutation, error } = await admin.rpc("modifier_membre_tenant", {
      p_tenant_id: tenant_id,
      p_user_id: user_id,
      p_operation: "delete",
      p_role: null,
    });
    if (error) {
      console.error("[mgs-admin] Retrait impossible.", error.message);
      return NextResponse.json({ error: "Administrateur non retiré." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    const resultatMutation = mutation as {
      outcome?: string;
      previous?: { tenant_id: string; user_id: string; role: string } | null;
    } | null;
    if (resultatMutation?.outcome === "last_admin") {
      return NextResponse.json(
        { error: "Impossible de retirer le dernier administrateur de cet espace. Nommez d’abord quelqu’un d’autre." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    if (resultatMutation?.outcome === "target_missing") {
      return NextResponse.json({ error: "Administrateur introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    }
    if (resultatMutation?.outcome !== "deleted" || !resultatMutation.previous) {
      console.error("[mgs-admin] Retrait refuse par la base.", resultatMutation?.outcome);
      return NextResponse.json({ error: "Administrateur non retiré." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }

    await journaliserAction(admin, authorization.email, {
      action: "membre_retire",
      cible: "tenant_membership",
      cible_id: user_id,
      avant: resultatMutation.previous,
      apres: null,
      detail: { tenant_id, email: compte.user?.email ?? null },
    });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
  }

  if (kind === "site") {
    return NextResponse.json(
      { error: "Les sites ne peuvent pas être supprimés. Archivez-les pour désactiver l’accès en conservant leurs données et projets." },
      { status: 409, headers: { "Cache-Control": "no-store, private" } },
    );
  }
  if (kind === "tenant") {
    return NextResponse.json(
      { error: "Les espaces clients ne peuvent pas être supprimés. Suspendez-les pour désactiver l’accès sans perdre leurs données." },
      { status: 409, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const { id } = parsed.data;
  const table = kind === "offer"
    ? "agency_offers"
    : kind === "lead"
      ? "leads"
      : kind === "ticket"
        ? "tickets"
        : "announcements";
  const admin = getAdminClient();

  // Une demande convertie ou transferee porte la trace d'un dossier agence.
  // La supprimer effacerait cette provenance (`agency_requests.lead_id` passe a
  // NULL), donc l'archivage est propose a sa place. Les autres demandes se
  // suppriment normalement.
  if (kind === "lead") {
    const { data: demande, error: erreurDemande } = await admin
      .from("leads")
      .select("id,status")
      .eq("id", id)
      .maybeSingle();
    if (erreurDemande) {
      console.error("[mgs-admin] Demande illisible avant suppression.", erreurDemande.message);
      return NextResponse.json({ error: "Demande non supprimée." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
    if (!demande) {
      return NextResponse.json({ error: "Demande introuvable." }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
    }
    if (demande.status === "converti" || demande.status === "transfere_agence") {
      return NextResponse.json(
        { error: "Cette demande est liée à un dossier agence. Archivez-la plutôt que de la supprimer." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }
  }

  const suppression = admin
    .from(table)
    .delete()
    .eq("id", id);
  const requeteSuppression = kind === "ticket" && authorization.role === "support"
    ? suppression.in("status", [...STATUTS_TICKET_SUPPRIMABLES_PAR_SUPPORT]).select("*")
    : suppression.select("*");
  const { data: supprime, error } = await requeteSuppression;
  const messages = {
    offer: { echec: "Offre non supprimée.", introuvable: "Offre introuvable." },
    announcement: { echec: "Annonce non supprimée.", introuvable: "Annonce introuvable." },
    lead: { echec: "Demande non supprimée.", introuvable: "Demande introuvable." },
    ticket: { echec: "Ticket non supprimé.", introuvable: "Ticket introuvable." },
  } as const;
  const message = messages[kind];
  if (error) {
    console.error("[mgs-admin] Record deletion failed.", { kind, error });
    return NextResponse.json({ error: message.echec }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  }
  if (!(supprime ?? []).length) {
    // Le support ne voit pas la difference entre « deja supprime » et « statut
    // interdit » : la requete filtre les deux. On nomme la regle plutot que de
    // repondre « introuvable » a un ticket qui est bien la.
    if (kind === "ticket" && authorization.role === "support") {
      return NextResponse.json(
        { error: "Le support ne peut supprimer qu’un ticket ouvert ou en cours. Archivez les autres." },
        { status: 409, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    return NextResponse.json({ error: message.introuvable }, { status: 404, headers: { "Cache-Control": "no-store, private" } });
  }

  const action = kind === "offer"
    ? "offre_supprimee"
    : kind === "lead"
      ? "demande_supprimee"
      : kind === "ticket"
        ? "ticket_supprime"
        : "annonce_supprimee";
  await journaliserAction(admin, authorization.email, {
    action,
    cible: table,
    cible_id: id,
    avant: kind === "ticket" && supprime?.[0]
      ? instantaneAuditTicket(supprime[0])
      : kind === "lead" && supprime?.[0]
        ? instantaneAuditDemande(supprime[0])
        : supprime?.[0] ?? null,
    apres: null,
    detail: null,
  });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
}
