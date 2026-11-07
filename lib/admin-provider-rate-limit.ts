import "server-only";

import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";

import { empreinteIpRequete } from "@/lib/admin-rate-limit";
import { configurationServiceDisponible, getAdminClient } from "@/lib/supabase-admin";

export type ActionLimiteFournisseur =
  | "provider_inventory"
  | "provider_repository"
  | "provider_repository_write"
  | "provider_deployments"
  | "provider_logs"
  | "provider_account_mutation";

export type ResultatLimiteFournisseur = "autorisee" | "limitee" | "indisponible";

export async function lireJsonRequeteLimite(
  request: Request,
  tailleMax: number,
): Promise<{ data: unknown | null; tropVolumineux: boolean }> {
  const annonce = Number(request.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > tailleMax) {
    await request.body?.cancel();
    return { data: null, tropVolumineux: true };
  }

  const lecteur = request.body?.getReader();
  if (!lecteur) return { data: null, tropVolumineux: false };
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  try {
    while (true) {
      const { done, value } = await lecteur.read();
      if (done) break;
      taille += value.byteLength;
      if (taille > tailleMax) {
        await lecteur.cancel();
        return { data: null, tropVolumineux: true };
      }
      morceaux.push(value);
    }
    const corps = Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau)));
    const texte = new TextDecoder("utf-8", { fatal: true }).decode(corps);
    return { data: JSON.parse(texte) as unknown, tropVolumineux: false };
  } catch {
    await lecteur.cancel().catch(() => undefined);
    return { data: null, tropVolumineux: false };
  }
}

function empreinteAdmin(email: string): string | null {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!cle) return null;
  return createHmac("sha256", cle)
    .update(email.trim().toLowerCase())
    .digest("hex");
}

export async function consommerLimiteFournisseur(
  action: ActionLimiteFournisseur,
  request: Request,
  email: string,
): Promise<ResultatLimiteFournisseur> {
  if (!configurationServiceDisponible()) {
    console.error("[mgs-admin-provider] Limitation indisponible : configuration absente.");
    return "indisponible";
  }

  const adminHash = empreinteAdmin(email);
  const ipHash = empreinteIpRequete(request);
  if (!adminHash || !ipHash) {
    console.error("[mgs-admin-provider] Limitation indisponible : empreinte impossible.");
    return "indisponible";
  }

  try {
    const { data, error } = await getAdminClient().rpc("consume_admin_provider_rate_limit", {
      p_action: action,
      p_admin_hash: adminHash,
      p_ip_hash: ipHash,
    });
    if (error || typeof data !== "boolean") {
      console.error("[mgs-admin-provider] Limitation indisponible.", {
        code: typeof error?.code === "string" ? error.code : undefined,
      });
      return "indisponible";
    }
    return data ? "autorisee" : "limitee";
  } catch (error) {
    console.error("[mgs-admin-provider] Limitation en erreur.", {
      nom: error instanceof Error ? error.name : undefined,
    });
    return "indisponible";
  }
}

export async function verifierLimiteFournisseur(
  action: ActionLimiteFournisseur,
  request: Request,
  email: string,
): Promise<NextResponse | null> {
  const resultat = await consommerLimiteFournisseur(action, request, email);
  if (resultat === "autorisee") return null;
  return resultat === "limitee"
    ? reponseLimiteFournisseur()
    : reponseLimiteFournisseurIndisponible();
}

export function reponseLimiteFournisseur(): NextResponse {
  return NextResponse.json(
    { error: "Trop de requêtes vers les fournisseurs. Réessayez dans quinze minutes." },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store, private",
        "Retry-After": "900",
      },
    },
  );
}

export function reponseLimiteFournisseurIndisponible(): NextResponse {
  return NextResponse.json(
    { error: "La protection anti-abus est temporairement indisponible. Réessayez dans un instant." },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store, private",
        "Retry-After": "60",
      },
    },
  );
}
