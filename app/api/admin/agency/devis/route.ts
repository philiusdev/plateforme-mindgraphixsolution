import { NextResponse } from "next/server";
import { z } from "zod";

import {
  creerDevis,
  exigerEspaceAdmin,
  lireDevis,
  montantLisible,
  type Devis,
} from "@/lib/agency-facturation";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Les devis d'un espace.
 *
 * `GET` liste ce qui est chiffre, du plus recent au plus ancien, par pages.
 * Un plafond fixe masquerait les anciens devis sans dire qu'ils manquent.
 * La liste porte le total et la validite, mais pas les lignes : ouvrir un devis
 * pour savoir s'il est envoye ne doit pas couter le chargement de toutes ses lignes.
 *
 * `POST` chiffre une demande. Le client n'envoie pas de total, et cette route
 * n'en a pas de champ : il n'existe qu'une façon de chiffrer, celle qui laisse
 * la base additionner les lignes.
 */

const identifiant = z.string().uuid("Identifiant invalide.");

const ligneDevis = z.object({
  label: z.string().trim().min(1, "Une ligne doit être nommée.").max(200),
  quantity: z.number().positive("La quantité doit être supérieure à zéro.").max(1_000_000),
  unit_price_cents: z
    .number()
    .int("Le prix unitaire doit être un nombre entier de centimes.")
    .min(0, "Le prix unitaire ne peut pas être négatif.")
    .max(100_000_000_00),
  service_id: z.string().uuid().nullish(),
});

const schemaCreation = z.object({
  request_id: identifiant,
  lignes: z.array(ligneDevis).min(1, "Un devis doit comporter au moins une ligne.").max(30),
  jours_validite: z.number().int().min(1).max(365).default(14),
  notes: z.string().trim().max(2000).nullish(),
});

const schemaPagination = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  taille: z.coerce.number().int().min(1).max(100).default(20),
});

export async function GET(request: Request) {
  const acces = await exigerEspaceAdmin(request, "agency.view");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const url = new URL(request.url);
  const filtres = schemaPagination.safeParse({
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
  });
  if (!filtres.success) {
    return NextResponse.json(
      { error: filtres.error.issues[0]?.message ?? "Pagination invalide." },
      { status: 400 },
    );
  }

  const construireRequete = () => {
    const requete = agent.supabase
      .from("agency_quotes")
      .select("*", { count: "exact" });
    return agent.portee === null ? requete : requete.in("tenant_id", agent.portee);
  };

  const debut = (filtres.data.page - 1) * filtres.data.taille;
  const { data, error, count } = await construireRequete()
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(debut, debut + filtres.data.taille - 1);
  if (error) {
    console.error("[mgs-api] Devis illisibles.", error.message);
    return NextResponse.json(
      { error: "Les devis sont momentanément indisponibles." },
      { status: 503 },
    );
  }
  if (count === null) {
    console.error("[mgs-api] Nombre de devis illisible.");
    return NextResponse.json(
      { error: "Le nombre de devis est momentanément indisponible." },
      { status: 503 },
    );
  }

  return NextResponse.json({
    devis: ((data ?? []) as Devis[]).map((devis) => ({
      ...devis,
      total_lisible: montantLisible(devis.total_cents, devis.currency),
    })),
    pagination: {
      page: filtres.data.page,
      taille: filtres.data.taille,
      total: count,
      pages: Math.max(1, Math.ceil(count / filtres.data.taille)),
    },
  });
}

export async function POST(request: Request) {
  const acces = await exigerEspaceAdmin(request, "agency.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  // Chiffrer une demande fixe le montant que le client paiera : c'est une
  // decision d'argent, soumise a la confirmation recente.
  const reauthentification = await exigerReauthentification(request, agent.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaCreation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Devis invalide." },
      { status: 400 },
    );
  }

  const { request_id, lignes, jours_validite, notes } = parsed.data;

  // L'agent ne chiffre pas une demande d'un espace qu'il ne pilote pas. Le
  // controle est ici plutot que dans la fonction : la fonction recoit un
  // `request_id` et ne connait pas la portee de l'appelant, donc elle ne peut
  // pas verifier a qui la demande appartient.
  const { data: demande, error: erreurDemande } = await agent.supabase
    .from("agency_requests")
    .select("id, tenant_id")
    .eq("id", request_id)
    .maybeSingle();
  if (erreurDemande) {
    return NextResponse.json(
      { error: "La demande est momentanément indisponible." },
      { status: 503 },
    );
  }
  if (!demande) return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
  if (agent.portee !== null && !agent.portee.includes(demande.tenant_id)) {
    // Meme reponse qu'un identifiant fabrique : ne pas divulguer qu'une demande
    // existe dans un espace que cet agent ne pilote pas.
    return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
  }

  const resultat = await creerDevis(
    agent,
    request_id,
    lignes,
    jours_validite,
    notes ?? null,
  );
  if (!resultat.ok) {
    return NextResponse.json({ error: resultat.message }, { status: resultat.statut });
  }

  // Un devis fixe un montant : la trace doit dire qui l'a chiffre, pour quel
  // dossier et avec quel total, sans dependre de la relecture du devis.
  await journaliserAction(getAdminClient(), agent.email, {
    action: "devis_cree",
    cible: "agency_quotes",
    cible_id: resultat.devis.id,
    avant: null,
    apres: {
      number: resultat.devis.number,
      total_cents: resultat.devis.total_cents,
      currency: resultat.devis.currency,
    },
    detail: {
      request_id,
      lignes: lignes.length,
      jours_validite,
    },
  });

  const complet = await lireDevis(agent, resultat.devis.id);
  return NextResponse.json(
    {
      devis: complet.ok
        ? { ...complet.devis, lignes: complet.lignes, total_lisible: montantLisible(complet.devis.total_cents, complet.devis.currency) }
        : resultat.devis,
    },
    { status: 201 },
  );
}