import { NextResponse } from "next/server";

import {
  appliquerActions,
  exigerEspaceAdmin,
  presenterDemandeAgent,
  type LigneDemande,
} from "@/lib/agency-requests";
import { COLONNES_DEMANDE_AGENT } from "@/lib/agency-shared-contract";
import { lireEvenements } from "@/lib/agency-service-couche";
import { premierMessage, schemaActions, schemaFiltres } from "@/lib/agency-validation";

/**
 * File des demandes cote agence.
 *
 * L'acces est verifie par `exigerEspaceAdmin`, et la portee obtenue s'applique a
 * chaque lecture : un administrateur d'espace ne voit que ses espaces, un
 * administrateur de la plateforme les voit tous. Le filtre `tenant` ne sert
 * qu'a restreindre la portee, jamais a l'elargir : un espace hors portee est
 * refuse, pas silencieusement vide.
 *
 * Le `PATCH` de collection est l'action d'agent en lot. Il passe par le meme
 * code de transition que la route sur un identifiant : memes regles, meme
 * evenement de suivi, meme verification de cloture.
 */

function parametre(url: URL, cle: string): string | undefined {
  const valeur = url.searchParams.get(cle)?.trim();
  return valeur ? valeur : undefined;
}

export async function GET(request: Request) {
  const acces = await exigerEspaceAdmin(request);
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const url = new URL(request.url);
  const parsed = schemaFiltres.safeParse({
    statut: parametre(url, "statut"),
    tenant: parametre(url, "tenant"),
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

  const debut = (filtres.page - 1) * filtres.taille;
  let requete = agent.supabase
    .from("agency_requests")
    .select(COLONNES_DEMANDE_AGENT, { count: "exact" });
  if (agent.portee) requete = requete.in("tenant_id", agent.portee);
  if (filtres.tenant) requete = requete.eq("tenant_id", filtres.tenant);
  if (filtres.statut) requete = requete.eq("status", filtres.statut);

  const { data, error, count } = await requete
    .order("created_at", { ascending: false })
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

  const total = count ?? demandes.length;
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
      pages: Math.max(1, Math.ceil(total / filtres.taille)),
    },
  });
}

export async function PATCH(request: Request) {
  const acces = await exigerEspaceAdmin(request);
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const parsed = schemaActions.safeParse(await request.json().catch(() => null));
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
