import { NextResponse } from "next/server";
import { z } from "zod";

import {
  creerDevis,
  exigerEspaceAdmin,
  lireDevis,
  montantLisible,
  type Devis,
} from "@/lib/agency-facturation";

/**
 * Les devis d'un espace.
 *
 * `GET` liste ce qui est chiffré, du plus récent au plus ancien. La liste
 * porte le total et la validite, mais pas les lignes : ouvrir un devis pour
 * savoir s'il est envoye ne doit pas coûter le chargement de toutes ses lignes.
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

export async function GET(request: Request) {
  const acces = await exigerEspaceAdmin(request);
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const portee =
    agent.portee === null
      ? agent.supabase.from("agency_quotes").select("*")
      : agent.supabase.from("agency_quotes").select("*").in("tenant_id", agent.portee);

  const { data, error } = await portee
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("[mgs-api] Devis illisibles.", error.message);
    return NextResponse.json(
      { error: "Les devis sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  return NextResponse.json({
    devis: ((data ?? []) as Devis[]).map((devis) => ({
      ...devis,
      total_lisible: montantLisible(devis.total_cents, devis.currency),
    })),
  });
}

export async function POST(request: Request) {
  const acces = await exigerEspaceAdmin(request);
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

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