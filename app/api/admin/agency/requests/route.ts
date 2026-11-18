import { NextResponse } from "next/server";
import { z } from "zod";

import {
  appliquerActions,
  exigerEspaceAdmin,
  presenterDemandeAgent,
  type LigneDemande,
} from "@/lib/agency-requests";
import { COLONNES_DEMANDE_AGENT } from "@/lib/agency-shared-contract";
import { lireEvenements } from "@/lib/agency-service-couche";
import { actionEngageUnMontant, premierMessage, schemaActions, schemaFiltres } from "@/lib/agency-validation";
import { exigerReauthentification } from "@/lib/admin-step-up-http";

/**
 * File des demandes cote agence.
 *
 * L'acces est verifie par `exigerEspaceAdmin`, et la portee obtenue s'applique a
 * chaque lecture : un administrateur d'espace ne voit que ses espaces, un
 * administrateur de la plateforme les voit tous. Le filtre `tenant` ne sert
 * qu'a restreindre la portee, jamais a l'elargir : un espace hors portee est
 * refuse, pas silencieusement vide.
 *
 * Les transitions du `PATCH` de collection passent par le meme code que la
 * route sur un identifiant : memes regles, meme evenement de suivi, meme
 * verification de cloture. Son action `archiver` ne change que `archived_at` :
 * elle range la demande sans effacer son statut ni son historique.
 *
 * L'archivage n'est pas une transition metier et n'ajoute pas d'evenement :
 * les evenements de suivi decrivent le travail pour le client, pas le rangement
 * interne de la file. Les transitions gardent leur journal dans
 * `lib/agency-requests.ts`.
 */

function parametre(url: URL, cle: string): string | undefined {
  const valeur = url.searchParams.get(cle)?.trim();
  return valeur ? valeur : undefined;
}

/**
 * Nettoie un motif de recherche avant de le donner a un `ilike`.
 *
 * Recopie de `app/api/admin/route.ts` : PostgREST interprete `,()"` et un
 * antislash comme de la grammaire de filtre, et `%` `_` comme des jokers. Sans
 * cet echappement, un terme saisi par l'administrateur peut soit faire
 * echouer la requete, soit transformer un `or` en requete large et renvoyer des
 * demandes qui ne correspondent pas au texte cherche. La duplication est
 * assumee : les fichiers modifiables de ce lot sont deux routes, et un module
 * partage dans `lib/` n'en fait pas partie. Le jour ou le troisieme appelant
 * apparait, il faut mutualiser, sinon trois corrections divergeront.
 */
function echapperRecherche(valeur: string): string {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

/**
 * Filtres propres a la file, ajoutes au schema partage.
 *
 * `schemaFiltres` vit dans `lib/agency-validation.ts`, hors des fichiers
 * modifiables de ce lot : il n'est ni modifie ni recopie. Un `z.object` retire
 * les cles inconnues, donc ajouter `q`, `depuis` et `jusqua` a son parsing sans
 * les declarer les effacerait en silence — la route accepterait le parametre et
 * ne filtrerait rien. `extend` les declare ici.
 */
const schemaFiltresFile = schemaFiltres.extend({
  archive: z.enum(["actifs", "archives", "tous"], {
    error: "Filtre d’archive invalide.",
  }).default("actifs"),
  /**
   * recherche sur le sujet et l'adresse du demandeur.
   *
   * Bornee a 120 caracteres : c'est un fragment de sujet ou une adresse, pas un
   * paragraphe, et une borne evite qu'un collage de 100 Ko parte dans une
   * requete dont la table ne peut pas se servir. Le minimum est 1 pour qu'un
   * `?q=` vide soit traite comme une absence par `parametre`, jamais comme une
   * recherche qui ne trouve rien.
   */
  q: z
    .string({ error: "Recherche invalide." })
    .trim()
    .min(1, "Recherche invalide.")
    .max(120, "Recherche : 120 caractères au maximum.")
    .optional(),
  /**
   * Borne basse de la periode, sur `created_at`, date seule et en UTC.
   *
   * Une date sans heure est envoyee a un `timestamptz` : PostgREST l'y
   * comparerait en UTC, ce qui reculerait la periode d'un jour pour
   * quiconque ne pense pas en UTC — et l administrator Burkina est a UTC. La
   * borne est donc fixee explicitement, et elle vaut minuit pile. Ce que
   * l'ecran affiche et ce que la base filtre ne peuvent pas diverger.
   */
  depuis: z
    .string({ error: "Date de début invalide." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date de début invalide : utilisez le format AAAA-MM-JJ.")
    .optional(),
  /**
   * Borne haute de la periode, exclusive.
   *
   * Exclusive, et c'est deliberé : « du 1er au 5 » doit contenir cinq journees
   * de demandes, pas six en comptant la derniere a double. La borne est le
   * lendemain de la date demandee, a minuit pile.
   */
  jusqua: z
    .string({ error: "Date de fin invalide." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date de fin invalide : utilisez le format AAAA-MM-JJ.")
    .optional(),
}).refine(
  (filtres) => !filtres.depuis || !filtres.jusqua || filtres.depuis <= filtres.jusqua,
  { error: "La période commence après sa fin.", path: ["depuis"] },
);

const schemaArchivage = z.object({
  action: z.literal("archiver"),
  ids: z
    .array(z.string().uuid("Identifiant de demande invalide."))
    .min(1, "Indiquez au moins une demande.")
    .max(50, "Archivez au plus cinquante demandes à la fois.")
    .refine((ids) => new Set(ids).size === ids.length, "Une demande ne peut être indiquée qu’une fois."),
  archived: z.boolean({ error: "État d’archive invalide." }),
}).strict();

/**
 * Le lendemain d'une date, en `AAAA-MM-JJ`, sans passer par une locale.
 *
 * `Date.UTC` puis `toISOString` : la lecture des champs UTC, et non la
 * conversion implicite d'une date locale, qui ferait varier le lendemain selon
 * la machine — donc selon le serveur qui repond. Un `lt` sur cette valeur rend
 * la borne haute exclusive et la periode exacte, quel que soit le fuseau de
 * celui qui lit.
 */
function lendemainDe(date: string): string {
  const jour = new Date(`${date}T00:00:00.000Z`);
  jour.setUTCDate(jour.getUTCDate() + 1);
  return jour.toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  const acces = await exigerEspaceAdmin(request, "agency.view");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const url = new URL(request.url);
  const parsed = schemaFiltresFile.safeParse({
    statut: parametre(url, "statut"),
    tenant: parametre(url, "tenant"),
    archive: parametre(url, "archive"),
    q: parametre(url, "q"),
    depuis: parametre(url, "depuis"),
    jusqua: parametre(url, "jusqua"),
    page: parametre(url, "page"),
    taille: parametre(url, "taille"),
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: premierMessage(parsed.error, "Filtres invalides.") },
      { status: 400 },
    );
  }
  const filtres = parsed.data;

  if (filtres.tenant && agent.portee && !agent.portee.includes(filtres.tenant)) {
    return NextResponse.json(
      { error: "Cet espace ne vous est pas accessible." },
      { status: 403 },
    );
  }

  // `count: "exact"` compte les lignes du `COUNT` ; `count: "planned"`
  // lit le plan de la requete sans l'executer et demande a PostgREST de
  // borner la valeur annoncee. Le plan est gratuit, le compte ne l'est pas :
  // il parcourt la table. La portee fermee d'un administrateur d'espace est
  // un index sur `tenant_id`, donc le compte y reste bon marche ; a la
  // plateforme la table grossit avec tous les clients, et un compte exact a
  // chaque changement de page est la maniere de la faire tomber. Le plan borne
  // l'annonce a 1000 lignes, au-dela de quoi `total_exact` vaut `null` et
  // l'ecran affiche « plus de 1000 » au lieu d'un nombre faux.
  const porteeFermee = agent.portee !== null;
  const debut = (filtres.page - 1) * filtres.taille;
  let requete = agent.supabase
    .from("agency_requests")
    .select(COLONNES_DEMANDE_AGENT, { count: porteeFermee ? "exact" : "planned" });
  if (agent.portee) requete = requete.in("tenant_id", agent.portee);
  if (filtres.tenant) requete = requete.eq("tenant_id", filtres.tenant);
  if (filtres.statut) requete = requete.eq("status", filtres.statut);
  if (filtres.archive === "actifs") requete = requete.is("archived_at", null);
  else if (filtres.archive === "archives") requete = requete.not("archived_at", "is", null);
  // Les bornes sont derivees ici et non par la validation, pour que le schema
  // ne reconnaisse que `AAAA-MM-JJ` — une seule forme acceptee, un message
  // d'erreur unique — et que la conversion vers le `timestamptz` reste visible
  // au meme endroit que la requete qu'elle sert.
  if (filtres.depuis) requete = requete.gte("created_at", `${filtres.depuis}T00:00:00.000Z`);
  if (filtres.jusqua) requete = requete.lt("created_at", `${lendemainDe(filtres.jusqua)}T00:00:00.000Z`);
  if (filtres.q) {
    // Le motif echappe est insere dans un `or`, dont la grammaire est
    // justement celle que l'echappement neutralise. `requester_email` est dans
    // le `or` et pas dans un filtre a part : chercher « quelle demande vient de
    // cette adresse » est la question que se pose un administrateur quand un
    // client le relance, et il ne connait pas le sujet.
    const motif = `%${echapperRecherche(filtres.q)}%`;
    requete = requete.or(`subject.ilike.${motif},requester_email.ilike.${motif}`);
  }

  const { data, error, count } = await requete
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(debut, debut + filtres.taille - 1);
  if (error) {
    console.error("[mgs-agence] File des demandes illisible.", error.message);
    return NextResponse.json(
      { error: "Les demandes sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  const demandes = (data ?? []) as unknown as LigneDemande[];
  const historique = await lireEvenements(agent.supabase, demandes.map((demande) => demande.id));
  if (!historique.lisible) {
    return NextResponse.json(
      { error: "Les demandes sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  // Nom des espaces et des boutiques de la page affichee. Un libelle manquant
  // n'est pas une raison de faire echouer la file : la demande reste listee,
  // sans son nom, plutot que de disparaitre du tableau de bord.
  const nomsEspaces = new Map<string, string>();
  const nomsSites = new Map<string, string>();
  const tenantIds = [...new Set(demandes.map((demande) => demande.tenant_id))];
  const siteIds = [...new Set(demandes.flatMap((demande) => (demande.site_id ? [demande.site_id] : [])))];
  if (tenantIds.length > 0) {
    const { data: espaces } = await agent.supabase
      .from("tenants")
      .select("id,slug,name")
      .in("id", tenantIds);
    for (const espace of (espaces ?? []) as { id: string; slug: string; name: string }[]) {
      nomsEspaces.set(espace.id, espace.name || espace.slug);
    }
  }
  if (siteIds.length > 0) {
    const { data: sites } = await agent.supabase.from("sites").select("id,name").in("id", siteIds);
    for (const site of (sites ?? []) as { id: string; name: string }[]) {
      nomsSites.set(site.id, site.name);
    }
  }

  // `count` vaut `null` quand PostgREST a refuse d'annoncer un plan borne, et
  // 0 seulement quand le resultat est vraiment vide. Le repli sur la taille de
  // la page est donc le pire cas, et il reste borne : afficher « au moins N »
  // vaut mieux qu'inventer un total que personne n'a compte.
  const total = count ?? demandes.length;
  const pages = Math.max(1, Math.ceil(total / filtres.taille));
  return NextResponse.json({
    demandes: demandes.map((demande) =>
      presenterDemandeAgent(demande, historique.parDemande.get(demande.id) ?? [], {
        espace: nomsEspaces.get(demande.tenant_id) ?? null,
        site: demande.site_id ? (nomsSites.get(demande.site_id) ?? null) : null,
      }),
    ),
    pagination: {
      page: filtres.page,
      taille: filtres.taille,
      total,
      pages,
      // Le second tri par `id` rend la pagination stable : sans lui, deux
      // demandes creees dans la meme microseconde peuvent changer de page
      // entre deux chargements et faire disparaitre une ligne du tableau sans
      // que personne n'ait rien supprime. `created_at` seul n'est pas unique.
      tri: "created_at_desc,id_desc" as const,
      // `false` signifie « compte exact, fais confiance a `total` ». `true`
      // signifie « `total` est une borne, le vrai total peut depasser ».
      // L'ecran decide quoi afficher ; la route ne pretend pas avoir compte.
      total_exact: !porteeFermee || count !== null,
      ...(filtres.q || filtres.depuis || filtres.jusqua
        ? { filtre: { q: filtres.q ?? null, depuis: filtres.depuis ?? null, jusqua: filtres.jusqua ?? null } }
        : {}),
    },
  });
}

export async function PATCH(request: Request) {
  const acces = await exigerEspaceAdmin(request, "agency.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const corps = await request.json().catch(() => null);
  if (corps && typeof corps === "object" && (corps as Record<string, unknown>).action === "archiver") {
    // Archiver des dossiers est un geste de moderation courant (comme le
    // rangement des demandes et tickets) : un clic, sans code personnel.
    const archivage = schemaArchivage.safeParse(corps);
    if (!archivage.success) {
      return NextResponse.json(
        { error: premierMessage(archivage.error, "Action d’archive invalide.") },
        { status: 400 },
      );
    }

    const { ids, archived } = archivage.data;
    let verification = agent.supabase
      .from("agency_requests")
      .select("id,tenant_id")
      .in("id", ids);
    if (agent.portee) verification = verification.in("tenant_id", agent.portee);
    const { data: demandesVisibles, error: erreurLecture } = await verification;
    if (erreurLecture) {
      console.error("[mgs-agence] Portée des demandes illisible.", erreurLecture.message);
      return NextResponse.json(
        { error: "Les demandes sont momentanément indisponibles." },
        { status: 503 },
      );
    }
    if ((demandesVisibles ?? []).length !== ids.length) {
      return NextResponse.json({ error: "Une ou plusieurs demandes ne sont pas accessibles." }, { status: 403 });
    }

    let miseAJour = agent.supabase
      .from("agency_requests")
      .update({ archived_at: archived ? new Date().toISOString() : null })
      .in("id", ids);
    if (agent.portee) miseAJour = miseAJour.in("tenant_id", agent.portee);
    const { data: demandesModifiees, error: erreurEcriture } = await miseAJour.select("id");
    if (erreurEcriture) {
      console.error("[mgs-agence] Archivage des demandes impossible.", erreurEcriture.message);
      return NextResponse.json(
        { error: "L’archive des demandes est momentanément indisponible." },
        { status: 503 },
      );
    }
    if ((demandesModifiees ?? []).length !== ids.length) {
      return NextResponse.json({ error: "Une ou plusieurs demandes ne sont pas accessibles." }, { status: 403 });
    }
    return NextResponse.json({ demandes_modifiees: ids.length, archive: archived });
  }

  const parsed = schemaActions.safeParse(corps);
  if (!parsed.success) {
    return NextResponse.json(
      { error: premierMessage(parsed.error, "Action invalide.") },
      { status: 400 },
    );
  }
  const { ids, ...charge } = parsed.data;
  if (!ids) {
    return NextResponse.json(
      { error: "Indiquez les demandes concernées." },
      { status: 400 },
    );
  }

  // Chiffrer, accepter un devis ou enregistrer un reglement engage un montant
  // — c'est un encaissement, donc une mutation destructrice : elle garde le
  // code personnel. Les autres transitions (avancement du dossier, refus,
  // envoi…) sont des gestes courants de l'agence et agissent en un clic.
  // L'archivage, qui sort par la branche precedente, n'y est pas soumis : il
  // ne change ni le prix ni l'etat du dossier.
  if (actionEngageUnMontant(charge.action)) {
    const reauthentification = await exigerReauthentification(request, agent.email);
    if (reauthentification) return reauthentification;
  }

  const resultat = await appliquerActions(agent, charge, ids);
  if (!resultat.ok) {
    return NextResponse.json(
      { error: resultat.message, demandes_en_cause: resultat.ids },
      { status: resultat.statut },
    );
  }

  const historique = await lireEvenements(agent.supabase, resultat.demandes.map((d) => d.id));
  return NextResponse.json({
    demandes: resultat.demandes.map((demande) =>
      presenterDemandeAgent(demande, historique.parDemande.get(demande.id) ?? []),
    ),
  });
}
