import { NextResponse } from "next/server";
import { z } from "zod";

import { lireCaracteristiques, type LignePlan } from "@/lib/agency-shared-contract";
import { situationFacturation } from "@/lib/billing/provider";
import { authenticateSite } from "@/lib/site-auth";

/**
 * Souscription au forfait demande par une boutique.
 *
 * Le tenant vient exclusivement de `authenticateSite()` : le corps n'accepte
 * qu'un identifiant de forfait, donc une cle de site ne peut jamais viser un
 * autre espace. La fonction SQL verrouille l'abonnement, rend les reprises
 * idempotentes et refuse de remplacer un abonnement en cours. Aucun paiement
 * n'est lance ici : un forfait payant cree une facture ouverte, puis la route
 * `/api/v1/billing/paiement` ouvre le prestataire si celui-ci est configure.
 * Seule la notification signee, ou une regularisation cote administration,
 * solde la facture et active l'abonnement.
 */

const schema = z.object({
  plan_id: z.string({ error: "Choisissez un forfait." }).uuid("Forfait inconnu."),
});

type LignePlanPublique = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  billing_interval: string;
  features: string[];
  trial_days: number;
};

type ResultatDemarrage = {
  resultat?: string;
  abonnement_id?: string;
  statut?: string;
  prestataire?: string;
  debut?: string;
  fin?: string;
  resiliation_programmee?: boolean;
  facture_id?: string | null;
  forfait?: {
    id?: string;
    code?: string;
    nom?: string;
    description?: string | null;
    prix_centimes?: number;
    devise?: string;
    periode?: string;
    caracteristiques?: unknown;
    jours_essai?: number;
  };
};

function lirePlan(resultat: ResultatDemarrage): LignePlanPublique | null {
  const brut = resultat.forfait;
  if (!brut || typeof brut.id !== "string" || typeof brut.code !== "string" || typeof brut.nom !== "string") {
    return null;
  }
  const plan: LignePlan = {
    id: brut.id,
    code: brut.code,
    name: brut.nom,
    description: typeof brut.description === "string" ? brut.description : null,
    price_cents: typeof brut.prix_centimes === "number" ? brut.prix_centimes : 0,
    currency: typeof brut.devise === "string" ? brut.devise : "XOF",
    billing_interval: brut.periode === "year" ? "year" : "month",
    features: Array.isArray(brut.caracteristiques) ? (brut.caracteristiques as string[]) : [],
    trial_days: typeof brut.jours_essai === "number" ? brut.jours_essai : 0,
    is_active: true,
    sort_order: 0,
    created_at: "",
  };
  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description,
    price_cents: plan.price_cents,
    currency: plan.currency,
    billing_interval: plan.billing_interval,
    features: lireCaracteristiques(plan),
    trial_days: plan.trial_days,
  };
}

export async function POST(request: Request) {
  const auth = await authenticateSite(request, { autoriserFacturation: true });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Forfait inconnu." }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc("demarrer_abonnement", {
    p_tenant_id: auth.tenantId,
    p_plan_id: parsed.data.plan_id,
    p_jours_echeance: 15,
    p_site_id: auth.siteId,
  });

  if (error) {
    console.error("[mgs-api] Souscription non demarree.", error.message);
    if (["42883", "PGRST202"].includes(error.code ?? "")) {
      return NextResponse.json(
        { error: "Le portail des forfaits n’est pas encore disponible. La migration 202610030002 doit être appliquée." },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "La souscription n’a pas pu être enregistrée. Réessayez dans un instant." }, { status: 503 });
  }

  const resultat = ((Array.isArray(data) ? data[0] : data) ?? {}) as ResultatDemarrage;
  if (resultat.resultat === "forfait_indisponible") {
    return NextResponse.json({ error: "Ce forfait n’est plus proposé. Choisissez un forfait actif." }, { status: 404 });
  }
  if (resultat.resultat === "type_site_incompatible") {
    return NextResponse.json({ error: "Ce forfait n’est pas compatible avec le type de votre site." }, { status: 409 });
  }
  if (resultat.resultat === "site_indisponible") {
    return NextResponse.json({ error: "Le site authentifié n’est plus associé à cet espace." }, { status: 409 });
  }
  if (resultat.resultat === "abonnement_existant") {
    return NextResponse.json(
      { error: "Un autre forfait est déjà associé à cet espace. Contactez l’agence pour faire évoluer votre abonnement." },
      { status: 409 },
    );
  }
  if (resultat.resultat === "facture_impayee") {
    return NextResponse.json(
      { error: "Une facture reste à régler avant de pouvoir démarrer un nouveau forfait." },
      { status: 409 },
    );
  }
  if (!["cree", "existant"].includes(resultat.resultat ?? "") || !resultat.abonnement_id || !resultat.statut) {
    console.error("[mgs-api] Reponse illisible de demarrer_abonnement.", resultat);
    return NextResponse.json({ error: "Le résultat de la souscription est illisible." }, { status: 503 });
  }

  const plan = lirePlan(resultat);
  if (!plan) {
    console.error("[mgs-api] Forfait illisible apres la souscription.", resultat);
    return NextResponse.json({ error: "Le forfait enregistré est momentanément illisible." }, { status: 503 });
  }

  let facture: {
    id: string;
    number: string;
    status: string;
    amount_cents: number;
    currency: string;
    issued_at: string;
    due_at: string | null;
    period_start: string | null;
    period_end: string | null;
  } | null = null;

  if (resultat.facture_id) {
    const { data: ligneFacture, error: erreurFacture } = await auth.supabase
      .from("billing_invoices")
      .select("id,number,status,amount_cents,currency,issued_at,due_at,period_start,period_end")
      .eq("id", resultat.facture_id)
      .eq("tenant_id", auth.tenantId)
      .maybeSingle();
    if (erreurFacture || !ligneFacture) {
      console.error("[mgs-api] Facture de souscription illisible.", erreurFacture?.message);
      return NextResponse.json({ error: "La facture de souscription est momentanément illisible." }, { status: 503 });
    }
    facture = ligneFacture;
  }

  const situation = situationFacturation();
  return NextResponse.json(
    {
      ok: true,
      created: resultat.resultat === "cree",
      subscription: {
        id: resultat.abonnement_id,
        status: resultat.statut,
        provider: resultat.prestataire ?? "none",
        current_period_start: resultat.debut ?? null,
        current_period_end: resultat.fin ?? null,
        cancel_at_period_end: resultat.resiliation_programmee === true,
        plan,
      },
      invoice: facture,
      payment_required: Boolean(facture),
      can_pay_online: situation.configure,
      billing_message: situation.message,
    },
    { status: resultat.resultat === "cree" ? 201 : 200 },
  );
}
