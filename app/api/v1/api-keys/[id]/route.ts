import { NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import { authenticateSite } from "@/lib/site-auth";
import { revoquerCleApi } from "@/lib/api-keys";

const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;
const schemaId = z.string().uuid();

type Client = SupabaseClient<any, any, any>;

type LigneCleApi = {
  id: string;
  label: string | null;
  key_id_encrypted: string | null;
  active: boolean;
  created_at: string;
  revoked_at: string | null;
  replaced_at: string | null;
  grace_until: string | null;
  last_used_at: string | null;
  last_usage_request_count: number | string | null;
};

const schemaMaj = z
  .object({
    label: z.string().trim().min(1).max(120).nullable(),
  })
  .strict();

/**
 * Lecture d'une cle du SITE AUTHENTIFIE : le filtre `site_id = auth.siteId`
 * est la frontiere de scoping. Une cle appartenant a un autre espace est
 * indistingable d'une cle inconnue (404).
 */
async function lireCleDuSite(
  supabase: Client,
  id: string,
  siteId: string,
) {
  return supabase
    .from("api_keys")
    .select("id,label,key_id_encrypted,active,created_at,revoked_at,replaced_at,grace_until,last_used_at,last_usage_request_count")
    .eq("id", id)
    .eq("site_id", siteId)
    .maybeSingle();
}

function cleEnJson(ligne: LigneCleApi) {
  const compteur = typeof ligne.last_usage_request_count === "number"
    ? ligne.last_usage_request_count
    : Math.floor(Number(ligne.last_usage_request_count) || 0);
  return {
    id: String(ligne.id),
    label: ligne.label ?? null,
    prefixe: ligne.key_id_encrypted ?? null,
    active: Boolean(ligne.active),
    createdAt: String(ligne.created_at),
    revokedAt: ligne.revoked_at ?? null,
    replacedAt: ligne.replaced_at ?? null,
    graceUntil: ligne.grace_until ?? null,
    lastUsedAt: ligne.last_used_at ?? null,
    compteurUtilisation: compteur,
  };
}

/** GET /api/v1/api-keys/[id] - Detail d'une cle du site (sans aucun secret) */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    const parsed = schemaId.safeParse(id);
    if (!parsed.success) {
      return NextResponse.json({ error: "Identifiant de clé API invalide." }, { status: 400, headers: SANS_CACHE });
    }

    const { data, error } = await lireCleDuSite(auth.supabase, parsed.data, auth.siteId);
    if (error || !data) {
      return NextResponse.json({ error: "Clé API introuvable." }, { status: 404, headers: SANS_CACHE });
    }

    return NextResponse.json({ cle: cleEnJson(data) }, { headers: SANS_CACHE });
  } catch (err) {
    console.error("[mgs-api-keys] Lecture de la clé impossible.", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500, headers: SANS_CACHE });
  }
}

/**
 * PATCH /api/v1/api-keys/[id] - Renommer une cle du site
 *
 * Seul `label` est modifiable : aucune autre colonne n'est exposee, aucun
 * secret n'est accepte ni renvoye.
 */
export async function PATCH(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    const parsedId = schemaId.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json({ error: "Identifiant de clé API invalide." }, { status: 400, headers: SANS_CACHE });
    }

    const body = await request.json().catch(() => null);
    const parsed = schemaMaj.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Données invalides", champs: parsed.error.issues }, { status: 400, headers: SANS_CACHE });
    }

    const { data, error } = await auth.supabase
      .from("api_keys")
      .update({ label: parsed.data.label })
      .eq("id", parsedId.data)
      .eq("site_id", auth.siteId)
      .select("id,label")
      .maybeSingle();

    if (error) {
      console.error("[mgs-api-keys] Renommage de la clé impossible.", error.message ?? error);
      return NextResponse.json({ error: "La mise à jour a échoué." }, { status: 503, headers: SANS_CACHE });
    }
    if (!data) {
      return NextResponse.json({ error: "Clé API introuvable." }, { status: 404, headers: SANS_CACHE });
    }

    return NextResponse.json({ ok: true, id: data.id, label: data.label }, { headers: SANS_CACHE });
  } catch (err) {
    console.error("[mgs-api-keys] Renommage de la clé impossible.", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500, headers: SANS_CACHE });
  }
}

/**
 * DELETE /api/v1/api-keys/[id] - Revoquer une cle du site
 *
 * Idempotente : une cle deja revoquee repond 200 avec dejaRevoquee = true.
 * La ligne est conservee pour l'audit. Le scoping par site s'applique avant
 * l'appel de revocation : une cle d'un autre espace est un 404, jamais une
 * revocation a distance.
 */
export async function DELETE(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    const parsedId = schemaId.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json({ error: "Identifiant de clé API invalide." }, { status: 400, headers: SANS_CACHE });
    }

    const body = await request.json().catch(() => null);
    const schemaRevoquer = z.object({ confirmer: z.literal(true) }).strict();
    const parsed = schemaRevoquer.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Confirmation requise. Envoyez { confirmer: true } pour révoquer la clé." },
        { status: 400, headers: SANS_CACHE },
      );
    }

    const { data: cle, error: erreurLecture } = await auth.supabase
      .from("api_keys")
      .select("id")
      .eq("id", parsedId.data)
      .eq("site_id", auth.siteId)
      .maybeSingle();
    if (erreurLecture) {
      console.error("[mgs-api-keys] Lecture de la clé impossible.", erreurLecture.message ?? erreurLecture);
      return NextResponse.json({ error: "Service momentanément indisponible." }, { status: 503, headers: SANS_CACHE });
    }
    if (!cle) {
      return NextResponse.json({ error: "Clé API introuvable." }, { status: 404, headers: SANS_CACHE });
    }

    const resultat = await revoquerCleApi(auth.supabase, parsedId.data);
    if (!resultat.ok) {
      return NextResponse.json({ error: "Impossible de révoquer la clé." }, { status: 503, headers: SANS_CACHE });
    }

    return NextResponse.json(
      {
        ok: true,
        dejaRevoquee: resultat.dejaRevoquee,
        message: resultat.dejaRevoquee ? "Clé API déjà révoquée." : "Clé API révoquée.",
      },
      { headers: SANS_CACHE },
    );
  } catch (err) {
    console.error("[mgs-api-keys] Révocation de la clé impossible.", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500, headers: SANS_CACHE });
  }
}
