import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { famillesRechercheAutorisees } from "@/lib/admin-search-access";

/**
 * Recherche globale de la console : une seule saisie, toute la plateforme.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CETTE ROUTE COMBLE
 * ---------------------------------------------------------------------------
 * La console ne pouvait trouver une ligne qu'en sachant deja dans quel onglet
 * elle se trouvait : sept onglets, sept champs de recherche, sept listes a
 * ouvrir pour repondre a « ou est ce client ? ». Un administrateur qui
 * cherche une facture par son numero ne sait pas que la facture est dans
 * l'onglet « Facturation » ; il sait qu'elle existe. C'est une recherche de
 * memoire, pas une recherche d'information.
 *
 * Cette route repond donc a une seule question — « ou est ce que je cherche ? »
 * — et rend la REPONSE groupee par famille, parce que c'est la seule forme
 * qui dit a l'operateur ou aller ensuite : six resultats sites et rien d'autre
 * n'est pas « aucun resultat », c'est « le reste n'est pas ici ».
 *
 * ---------------------------------------------------------------------------
 * LES FAMILLES AUTORISEES PARTENT EN PARALLELE
 * ---------------------------------------------------------------------------
 * Les familles autorisees partent ensemble : la reponse arrive quand la
 * derniere famille a repondu, pas quand elles se sont ajoutees. Quand une
 * recherche porte aussi sur le nom d'une relation, ses lectures sont separees
 * puis fusionnees, car PostgREST ne permet pas de melanger plusieurs tables
 * dans un meme `or`. Une famille interdite au role n'est ni interrogee ni
 * renvoyee.
 *
 * Une famille qui echoue n'entraine pas les autres. Une table absente, une
 * colonne renommee, un verrou pose sur `billing_invoices` : l'operateur qui
 * cherche un client doit trouver ses tickets meme si les factures ne se lisent
 * pas. La famille fautante est donc annoncee comme non lisible (`lisible:
 * false`) au lieu de disparaitre, et l'ecran peut dire « la facturation n'a pas
 * repondu ». Seule une panne generale — aucune famille lisible — repond 503,
 * parce que la, il n'y a rien a afficher.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CETTE ROUTE N'ECRIT PAS
 * ---------------------------------------------------------------------------
 * Une lecture. Elle n'ecrit rien, donc elle ne journalise rien : le journal est
 * une piece comptable des modifications d'etat, et le remplir de consultations
 * le rendrait illisible le jour ou l'on a besoin de le lire.
 *
 * ---------------------------------------------------------------------------
 * LE NIVEAU DEMANDE EST `lecture`
 * ---------------------------------------------------------------------------
 * Chercher n'est pas agir. Un compte `lecture` doit pouvoir retrouver un client
 * autant qu'un compte `admin`, sinon le role le plus faible devient un role qui
 * ne peut pas faire son travail.
 */

/** Les sept familles, dans l'ordre d'affichage de l'ecran. L'ordre fait autorite. */
const FAMILLES = ["sites", "espaces", "activite", "devis", "tickets", "demandes", "factures"] as const;
type Famille = (typeof FAMILLES)[number];

/**
 * Onglets de la ou chaque famille se consulte.
 *
 * Cette table est la seule chose que la route sache de la console : elle ne
 * connait pas les composants, elle indique ou l'operateur doit aller. Le nom
 * des onglets est celui de `components/admin-dashboard.tsx` (`type Tab`) ; il
 * est duplique ici parce qu'un composant client ne peut pas importer une route,
 * et parce qu'un `string` libre laisserait passer un onglet qui n'existe pas.
 * Une valeur hors liste est refusee a la lecture cote client, jamais choisie
 * par defaut en silence.
 */
const ONGLETS: Record<Famille, OngletRecherche> = {
  sites: "sites",
  espaces: "sites",
  devis: "support",
  tickets: "support",
  demandes: "agency",
  factures: "billing",
  activite: "client_activity",
};

/** Les onglets que la recherche sait ouvrir. Miroir de `ONGLETS`, cote types. */
export type OngletRecherche = "sites" | "support" | "agency" | "billing" | "client_activity";

/** Libelle d'une famille, pour l'ecran. */
const LIBELLES: Record<Famille, string> = {
  sites: "Sites",
  espaces: "Espaces",
  devis: "Devis",
  tickets: "Tickets",
  demandes: "Demandes d’agence",
  factures: "Factures",
  activite: "Activité des clients",
};

/**
 * Resultats renvoyes par famille.
 *
 * Six suffisent a repondre a la question — « ou est-il ? » — et la borne se
 * paie deux fois : elle borne la reponse ET elle permet de savoir si la famille
 * a ete entierement renvoyee, ce qui est le seul moyen d'en connaitre le total
 * exact. Voir `mesurer`.
 */
const LIMITE_PAR_FAMILLE = 6;

/**
 * Longueur du terme recherche.
 *
 * Deux caracteres minimum : en dessous, la recherche porte sur une lettre ou
 * une ligature, et les index trigrammes de la migration 202610020001
 * ne servent plus rien du tout — ils stockent des groupes de trois
 * caracteres. La borne est donc aussi une economie : elle interdit le balayage
 * que le tiers de la base provoquerait.
 *
 * Cent vingt maximum : la meme borne que les autres listes de la console. Un
 * fragment d'adresse ou un bout de sujet, pas un paragraphe.
 */
const TERME_MIN = 2;
const RECHERCHE_MAX = 120;

const schemaRecherche = z.object({
  q: z
    .string({ error: "Recherche invalide." })
    .trim()
    .min(TERME_MIN, `Recherche : ${TERME_MIN} caractères au minimum.`)
    .max(RECHERCHE_MAX, `Recherche : ${RECHERCHE_MAX} caractères au maximum.`),
});

/** Un resultat, dans la forme que l'ecran consomme. */
type ResultatRecherche = {
  famille: Famille;
  id: string;
  /** Ce que l'operateur reconnait : nom, sujet, numero de facture. */
  titre: string;
  /** Ce qui complete le titre : adresse, e-mail, espace, URL. */
  detail: string;
  /** Onglet ou ce resultat doit s'ouvrir. */
  onglet: OngletRecherche;
};

/** Une famille et son etat de lecture. */
type Groupe = {
  famille: Famille;
  libelle: string;
  /** `false` si la requete a echoue : la famille est vide ET c'est dit. */
  lisible: boolean;
  total: number | null;
  total_exact: boolean;
  tronque: boolean;
  resultats: ResultatRecherche[];
};

/** Parametre d'URL non vide, ou `undefined` pour « rien demande ». */
function parametre(url: URL, cle: string): string | undefined {
  const valeur = url.searchParams.get(cle)?.trim();
  return valeur ? valeur : undefined;
}

/**
 * Motif de recherche, rendu inoffensif.
 *
 * Recopie VERBATIM de `app/api/admin/route.ts` et de
 * `app/api/admin/agency/requests/route.ts`, deux familles de caracteres
 * traitees, deux raisons :
 *
 *   `%` et `_`   jokers de LIKE : « 100 % » ne doit pas remonter toutes les
 *                lignes de la table. Un antislash suffit, c'est le caractere
 *                d'echappement de LIKE ;
 *   `,` `(` `)` `"`  grammaire du filtre `or=` de PostgREST, qui est coupe au
 *                niveau de la virgule et compte les parentheses. Ces caracteres
 *                sont REMPLACES, pas echappes : le serveur coupe avant que LIKE
 *                ne les voie, un antislash ne protegerait donc rien et
 *                polluerait le motif.
 *
 * Une divergence ici serait invisible jusqu'au premier bug : un `%` mal echappe
 * ne fait pas echouer la requete, il elargit silencieusement le resultat. La
 * duplication est donc assumee, et c'est TROISIEME copie : ce lot de fichiers
 * n'a pas le droit d'ajouter un module partage dans `lib/`, donc la
 * mutualisation que `agency/requests` reclamait deja reste a faire. Elle doit
 * porter les DEUX corrections (`echapperRecherche` et le point ci-dessous) et
 * les trois appelants doivent y changer en meme temps.
 *
 * Point connu et non corrige ici, pour rester identique aux deux autres
 * appels : le `.` n'est pas neutralise. Il est structurel dans
 * `colonne.operateur.valeur`, et les trois routes le laissent passer tel quel.
 * Le changer ici rendrait cette route differente des deux autres — donc pire
 * qu'une divergence invisible, elle serait une divergence connue.
 */
function echapperRecherche(valeur: string): string {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

/**
 * Ce que la famille renvoie, et si c'est tout.
 *
 * ---------------------------------------------------------------------------
 * LA REGLE QUI PERMET DE NE PAS COMPTER
 * ---------------------------------------------------------------------------
 * `total_exact` ne repose sur aucun `count` : la route demande six lignes, et
 * si la base en renvoie moins de six, c'est qu'il n'y en a pas plus. La
 * BORNE EST LA PREUVE. Un `count(*)` en plus serait un second aller-retour, ou
 * un parcours de la table, pour apprendre ce que le retour courant dit deja.
 *
 * `count: "planned"` — ce que fait la file des demandes de l'agence — ne
 * conviendrait pas : c'est l'ESTIMATION du plan, et une estimation peut
 * valoir plus ou moins que la realite. Annoncer « au moins 12 » sur une
 * estimation de 12 serait un mensonge dans les deux sens. Une borne honnete
 * vaut mieux : quand la famille est tronquee, `total` vaut `null` et l'ecran
 * ecrit « 6 resultats au moins », ce qui est vrai dans tous les cas.
 */
function mesurer(resultats: ResultatRecherche[]): Pick<Groupe, "total" | "total_exact" | "tronque"> {
  const tronque = resultats.length >= LIMITE_PAR_FAMILLE;
  return { total: tronque ? null : resultats.length, total_exact: !tronque, tronque };
}

/** Famille vide et lisible : le cas normal, « rien ne correspond a ce terme ». */
function groupeVide(famille: Famille): Groupe {
  return { famille, libelle: LIBELLES[famille], lisible: true, total: 0, total_exact: true, tronque: false, resultats: [] };
}

/** Famille vide et ILLISIBLE : la famille est distinctive, donc c'est dit. */
function groupeIllisible(famille: Famille): Groupe {
  return { famille, libelle: LIBELLES[famille], lisible: false, total: 0, total_exact: false, tronque: false, resultats: [] };
}

/**
 * Enveloppe une lecture de famille pour qu'elle ne puisse pas faire echouer les
 * cinq autres.
 *
 * C'est la seule chose que cette fonction fait : elle rend chaque famille
 * independante des autres. Le nom de la famille est dans le journal serveur,
 * ce qui suffit a retrouver la requete fautive.
 */
async function isoler(nom: Famille, lire: () => Promise<Groupe>): Promise<Groupe> {
  try {
    return await lire();
  } catch (erreur) {
    const message = erreur instanceof Error ? erreur.message : String(erreur);
    console.error(`[mgs-admin] Famille « ${nom} » illisible.`, message);
    return groupeIllisible(nom);
  }
}

/**
 * Les lignes utiles d'une reponse PostgREST, ou l'echec leve.
 *
 * `error` n'est pas une valeur de retour mais une exception : la famille
 * entiere est perdue, et c'est volontaire — mieux vaut sept familles qu'une
 * famille a moitie lue.
 */
function lignesDe<T>(resultat: { data: unknown; error: { message: string } | null }, nom: Famille): T[] {
  if (resultat.error) {
    console.error(`[mgs-admin] Famille « ${nom} » illisible.`, resultat.error.message);
    throw new Error(resultat.error.message);
  }
  return (resultat.data ?? []) as T[];
}

/**
 * PostgREST renvoie un objet pour une relation many-to-one et un tableau des
 * qu'il doute de la cardinalite. Les deux formes sont traitees ici, une fois,
 * plutot que dans chaque lecture.
 */
function joint<Ligne extends object>(valeur: Ligne | Ligne[] | null | undefined): Ligne | null {
  if (valeur === null || valeur === undefined) return null;
  return Array.isArray(valeur) ? (valeur[0] ?? null) : valeur;
}

type SiteTrouve = {
  id: string;
  name: string;
  url: string | null;
  tenant: { name: string; slug: string } | { name: string; slug: string }[] | null;
};

/**
 * Sites : nom, adresse publique, et nom de l'espace.
 *
 * Chercher « Faso Mode » doit aussi remonter les sites lies a cet espace :
 * on cherche un client, pas seulement une URL.
 *
 * Le nom du site porte un index trigramme, l'adresse en porte un aussi
 * (migration 202610020001) ; le nom de l'espace, lui, non : il est resolu par
 * la jointure, donc il balaie. C'est le prix d'une famille, sur une colonne de
 * jointure, et non une recherche sans index dans la table principale.
 */
async function lireSites(supabase: ReturnType<typeof getAdminClient>, motif: string): Promise<Groupe> {
  const [parSite, parEspace] = await Promise.all([
    supabase
      .from("sites")
      .select("id,name,url,tenant:tenants(name,slug)")
      .or(`name.ilike.${motif},url.ilike.${motif}`)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(LIMITE_PAR_FAMILLE),
    supabase
      .from("sites")
      .select("id,name,url,tenant:tenants!inner(name,slug)")
      .ilike("tenant.name", motif)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(LIMITE_PAR_FAMILLE),
  ]);
  const lignesParSite = lignesDe<SiteTrouve>(parSite, "sites");
  const lignesParEspace = lignesDe<SiteTrouve>(parEspace, "sites");
  const uniques = new Map<string, SiteTrouve>();
  for (const site of [...lignesParSite, ...lignesParEspace]) uniques.set(site.id, site);
  const lignes = [...uniques.values()]
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, LIMITE_PAR_FAMILLE);
  const resultats = lignes.map((site) => {
    const espace = joint(site.tenant);
    return {
      famille: "sites" as const,
      id: site.id,
      titre: site.name,
      detail: [site.url, espace?.name].filter(Boolean).join(" · "),
      onglet: ONGLETS.sites,
    };
  });
  return { ...groupeVide("sites"), resultats, ...mesurer(resultats) };
}

type EspaceTrouve = { id: string; name: string; slug: string };

/** Espaces clients : nom et slug. Les deux colonnes sont indexees en trigrammes. */
async function lireEspaces(supabase: ReturnType<typeof getAdminClient>, motif: string): Promise<Groupe> {
  const reponse = await supabase
    .from("tenants")
    .select("id,name,slug")
    .or(`name.ilike.${motif},slug.ilike.${motif}`)
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .limit(LIMITE_PAR_FAMILLE);
  const lignes = lignesDe<EspaceTrouve>(reponse, "espaces");
  const resultats = lignes.map((espace) => ({
    famille: "espaces" as const,
    id: espace.id,
    titre: espace.name,
    detail: espace.slug,
    onglet: ONGLETS.espaces,
  }));
  return { ...groupeVide("espaces"), resultats, ...mesurer(resultats) };
}

type DevisTrouve = { id: string; name: string; email: string | null };

/** Demandes de devis : nom et e-mail du demandeur. */
async function lireDevis(supabase: ReturnType<typeof getAdminClient>, motif: string): Promise<Groupe> {
  const reponse = await supabase
    .from("leads")
    .select("id,name,email")
    .or(`name.ilike.${motif},email.ilike.${motif}`)
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .limit(LIMITE_PAR_FAMILLE);
  const lignes = lignesDe<DevisTrouve>(reponse, "devis");
  const resultats = lignes.map((devis) => ({
    famille: "devis" as const,
    id: devis.id,
    titre: devis.name,
    detail: devis.email ?? "",
    onglet: ONGLETS.devis,
  }));
  return { ...groupeVide("devis"), resultats, ...mesurer(resultats) };
}

type TicketTrouve = { id: string; subject: string; requester_email: string };

/** Tickets de support : sujet et adresse du demandeur. */
async function lireTickets(supabase: ReturnType<typeof getAdminClient>, motif: string): Promise<Groupe> {
  const reponse = await supabase
    .from("tickets")
    .select("id,subject,requester_email")
    .or(`subject.ilike.${motif},requester_email.ilike.${motif}`)
    .order("subject", { ascending: true })
    .order("id", { ascending: true })
    .limit(LIMITE_PAR_FAMILLE);
  const lignes = lignesDe<TicketTrouve>(reponse, "tickets");
  const resultats = lignes.map((ticket) => ({
    famille: "tickets" as const,
    id: ticket.id,
    titre: ticket.subject,
    detail: ticket.requester_email,
    onglet: ONGLETS.tickets,
  }));
  return { ...groupeVide("tickets"), resultats, ...mesurer(resultats) };
}

// `requester_email` peut etre NULL depuis 202610190001 : un brief de la vitrine
// transfere a l'agence n'en porte pas.
type DemandeTrouvee = { id: string; subject: string; requester_email: string | null };

/** Demandes de prestation de l'agence : sujet et adresse du demandeur. */
async function lireDemandes(supabase: ReturnType<typeof getAdminClient>, motif: string): Promise<Groupe> {
  const reponse = await supabase
    .from("agency_requests")
    .select("id,subject,requester_email")
    .or(`subject.ilike.${motif},requester_email.ilike.${motif}`)
    .order("subject", { ascending: true })
    .order("id", { ascending: true })
    .limit(LIMITE_PAR_FAMILLE);
  const lignes = lignesDe<DemandeTrouvee>(reponse, "demandes");
  const resultats = lignes.map((demande) => ({
    famille: "demandes" as const,
    id: demande.id,
    titre: demande.subject,
    detail: demande.requester_email ?? "",
    onglet: ONGLETS.demandes,
  }));
  return { ...groupeVide("demandes"), resultats, ...mesurer(resultats) };
}

type FactureTrouvee = {
  id: string;
  number: string;
  tenant: { name: string } | { name: string }[] | null;
};

/** Factures : numero et nom de l'espace. Le numero porte l'index trigramme. */
async function lireFactures(supabase: ReturnType<typeof getAdminClient>, motif: string): Promise<Groupe> {
  const [parNumero, parEspace] = await Promise.all([
    supabase
      .from("billing_invoices")
      .select("id,number,tenant:tenants(name)")
      .ilike("number", motif)
      .order("number", { ascending: true })
      .limit(LIMITE_PAR_FAMILLE),
    supabase
      .from("billing_invoices")
      .select("id,number,tenant:tenants!inner(name)")
      .ilike("tenant.name", motif)
      .order("number", { ascending: true })
      .limit(LIMITE_PAR_FAMILLE),
  ]);
  const lignesParNumero = lignesDe<FactureTrouvee>(parNumero, "factures");
  const lignesParEspace = lignesDe<FactureTrouvee>(parEspace, "factures");
  const uniques = new Map<string, FactureTrouvee>();
  for (const facture of [...lignesParNumero, ...lignesParEspace]) uniques.set(facture.id, facture);
  const lignes = [...uniques.values()]
    .sort((a, b) => a.number.localeCompare(b.number) || a.id.localeCompare(b.id))
    .slice(0, LIMITE_PAR_FAMILLE);
  const resultats = lignes.map((facture) => ({
    famille: "factures" as const,
    id: facture.id,
    titre: facture.number,
    detail: joint(facture.tenant)?.name ?? "",
    onglet: ONGLETS.factures,
  }));
  return { ...groupeVide("factures"), resultats, ...mesurer(resultats) };
}

type ActiviteTrouvee = {
  id: number;
  created_at: string;
  tenant_id: string | null;
  actor_label: string;
  action: string;
  resource: string;
  resource_id: string | null;
  details: Record<string, unknown>;
  tenant: { name: string } | { name: string }[] | null;
};

const achatsActiviteSchema = z.object({
  lignes: z.array(z.object({
    tenant_id: z.string(),
    boutique: z.string(),
    commande_id: z.string(),
    acheteur: z.string(),
    montant: z.coerce.number(),
    created_at: z.string(),
    articles: z.array(z.object({ nom: z.string(), quantite: z.coerce.number() })),
  })),
  total: z.coerce.number().int().nonnegative(),
});

/** Actions clients et commandes : memes filtres dans la recherche globale et le panneau. */
async function lireActiviteClients(
  supabase: ReturnType<typeof getAdminClient>,
  terme: string,
  motif: string,
): Promise<Groupe> {
  const depuis = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const [resultatActivites, resultatAchats] = await Promise.all([
    supabase
      .from("customer_activity")
      .select("id,created_at,tenant_id,actor_label,action,resource,resource_id,details,tenant:tenants(name)", { count: "exact" })
      .gte("created_at", depuis)
      .or(`actor_label.ilike.${motif},action.ilike.${motif},resource.ilike.${motif},resource_id.ilike.${motif},details->>article.ilike.${motif},details->>commande.ilike.${motif}`)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(LIMITE_PAR_FAMILLE),
    supabase.rpc("rechercher_achats_clients_admin", {
      p_tenant_id: null,
      p_page: 1,
      p_taille: LIMITE_PAR_FAMILLE,
      p_recherche: terme,
    }),
  ]);
  const evenements = lignesDe<ActiviteTrouvee>(resultatActivites, "activite");
  if (resultatAchats.error) {
    console.error("[mgs-admin] Famille « activite » illisible.", resultatAchats.error.message);
    throw new Error(resultatAchats.error.message);
  }
  const achats = achatsActiviteSchema.safeParse(resultatAchats.data);
  if (!achats.success) {
    console.error("[mgs-admin] Achats de la recherche globale avec une forme invalide.", achats.error.issues);
    throw new Error("Forme des achats invalide.");
  }

  const resultats = [
    ...evenements
      .map((evenement) => {
        const boutique = joint(evenement.tenant)?.name;
        return {
          date: evenement.created_at,
          resultat: {
            famille: "activite" as const,
            id: `action-${evenement.id}`,
            titre: evenement.actor_label || "Action client",
            detail: [
              boutique,
              evenement.action,
              evenement.resource,
              evenement.resource_id,
              typeof evenement.details.article === "string" ? evenement.details.article : null,
            ].filter(Boolean).join(" · "),
            onglet: ONGLETS.activite,
          },
        };
      }),
    ...achats.data.lignes.map((achat) => ({
      date: achat.created_at,
      resultat: {
        famille: "activite" as const,
        id: `achat-${achat.tenant_id}-${achat.commande_id}`,
        titre: `${achat.acheteur} · commande ${achat.commande_id}`,
        detail: [
          achat.boutique,
          achat.articles.map((article) => `${article.nom} × ${article.quantite}`).join(", "),
          `${achat.montant.toLocaleString("fr-FR")} FCFA`,
        ].filter(Boolean).join(" · "),
        onglet: ONGLETS.activite,
      },
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, LIMITE_PAR_FAMILLE)
    .map(({ resultat }) => resultat);

  const total = (resultatActivites.count ?? evenements.length) + achats.data.total;
  return {
    famille: "activite",
    libelle: LIBELLES.activite,
    lisible: true,
    total,
    total_exact: resultatActivites.count !== null,
    tronque: total > resultats.length,
    resultats,
  };
}

export async function GET(request: Request) {
  // `lecture` et non `admin` : chercher n'est pas agir. Un compte en lecture
  // doit pouvoir retrouver un client, sinon son role consiste a ne rien faire.
  const authorization = await requirePlatformPermission(request, "global_search.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const brut = parametre(url, "q");
  const parsed = schemaRecherche.safeParse({ q: brut });
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Recherche invalide.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const supabase = getAdminClient();
  const motif = `%${echapperRecherche(parsed.data.q)}%`;
  const famillesAutorisees = new Set(famillesRechercheAutorisees(authorization.role));

  // Les familles autorisees partent ensemble : la reponse arrive quand la
  // DERNIERE lecture a repondu. Les autres ne sont pas interrogees.
  const [sites, espaces, activite, devis, tickets, demandes, factures] = await Promise.all([
    famillesAutorisees.has("sites") ? isoler("sites", () => lireSites(supabase, motif)) : null,
    famillesAutorisees.has("espaces") ? isoler("espaces", () => lireEspaces(supabase, motif)) : null,
    famillesAutorisees.has("activite") ? isoler("activite", () => lireActiviteClients(supabase, parsed.data.q, motif)) : null,
    famillesAutorisees.has("devis") ? isoler("devis", () => lireDevis(supabase, motif)) : null,
    famillesAutorisees.has("tickets") ? isoler("tickets", () => lireTickets(supabase, motif)) : null,
    famillesAutorisees.has("demandes") ? isoler("demandes", () => lireDemandes(supabase, motif)) : null,
    famillesAutorisees.has("factures") ? isoler("factures", () => lireFactures(supabase, motif)) : null,
  ]);

  const groupes: Groupe[] = [sites, espaces, activite, devis, tickets, demandes, factures]
    .filter((groupe): groupe is Groupe => groupe !== null);

  // Aucune famille lisible : la route n'a rien cherche du tout, et dire « aucun
  // resultat » serait une affirmation. C'est une panne, donc un 503.
  if (!groupes.some((groupe) => groupe.lisible)) {
    return NextResponse.json(
    { error: "La recherche est momentanément indisponible." },
    { status: 503 },
    );
  }

  // Le total general n'est connu que si CHAQUE famille a ete entierement
  // renvoyee : une famille tronquee laisse un total que l'on ne peut pas
  // additionner. Il vaut alors `null`, et l'ecran annonce « au moins N ».
  const complet = groupes.every((groupe) => groupe.total !== null);
  const total = complet ? groupes.reduce((somme, groupe) => somme + (groupe.total ?? 0), 0) : null;

  return NextResponse.json({
    q: parsed.data.q,
    limite: LIMITE_PAR_FAMILLE,
    total,
    total_exact: total !== null,
    groupes,
  });
}
