import { NextResponse } from "next/server";
import { z } from "zod";

import {
  autorisationsCentreSecurite,
  codeErreurCentreSecurite,
  endpointSecurise,
  paginationCentreSecurite,
  schemaCentreSecuriteAbsent,
  totalExact,
} from "@/lib/admin-securite";
import { inventorierVariables } from "@/lib/secret-inventory";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  jours: z.coerce.number().int().min(1).max(30).default(7),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  taille: z.coerce.number().int().min(1).max(100).default(25),
});

const HEADERS_PRIVES = { "cache-control": "no-store, private" };

function reponseErreur(message: string, code: string, status = 503) {
  return NextResponse.json({ error: message, code }, { status, headers: HEADERS_PRIVES });
}

function joindre<T>(valeur: T | T[] | null): T | null {
  return Array.isArray(valeur) ? valeur[0] ?? null : valeur;
}

function estErreur(erreur: unknown): erreur is { code?: unknown } {
  return Boolean(erreur);
}

export async function GET(request: Request) {
  const authorization = await requirePlatformAdmin(request, "read_only");
  if ("response" in authorization) {
    authorization.response.headers.set("cache-control", "no-store, private");
    return authorization.response;
  }

  const autorisations = autorisationsCentreSecurite(authorization.role);
  const autorisationSecrets = roleAutorisePermission(authorization.role, "secrets.view");
  if (!autorisations.acces && !autorisations.identifiants) {
    return reponseErreur("Droits insuffisants pour consulter le centre de sécurité.", "ACCES_REFUSE", 403);
  }

  const url = new URL(request.url);
  const filtres = schema.safeParse({
    jours: url.searchParams.get("jours") ?? undefined,
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
  });
  if (!filtres.success) {
    return reponseErreur("Filtres de sécurité invalides.", "FILTRES_INVALIDES", 400);
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return reponseErreur(
      "Le centre de sécurité n’est pas configuré sur ce déploiement.",
      "CENTRE_SECURITE_NON_CONFIGURE",
    );
  }

  const { jours, page, taille } = filtres.data;
  const depuis = new Date(Date.now() - jours * 24 * 60 * 60 * 1000).toISOString();
  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponseErreur(
      "Le centre de sécurité n’est pas configuré sur ce déploiement.",
      "CENTRE_SECURITE_NON_CONFIGURE",
    );
  }

  const lireAcces = (numeroPage: number) =>
    admin
      .from("api_request_log")
      .select("id,endpoint,status,created_at,site:sites(name,tenant:tenants(name))", { count: "exact" })
      .gte("created_at", depuis)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range((numeroPage - 1) * taille, numeroPage * taille - 1);

  try {
    const [accesInitial, identifiants, identifiantsActifs, identifiantsRevoques] = await Promise.all([
      autorisations.acces ? lireAcces(page) : Promise.resolve(null),
      autorisations.identifiants
        ? admin
            .from("site_credentials")
            .select("created_at,rotated_at,revoked_at,site:sites(name,tenant:tenants(name))")
            .order("created_at", { ascending: false })
            .limit(25)
        : Promise.resolve(null),
      autorisations.identifiants
        ? admin.from("site_credentials").select("site_id", { count: "exact", head: true }).is("revoked_at", null)
        : Promise.resolve(null),
      autorisations.identifiants
        ? admin.from("site_credentials").select("site_id", { count: "exact", head: true }).not("revoked_at", "is", null)
        : Promise.resolve(null),
    ]);

    const erreurs = [
      accesInitial?.error,
      identifiants?.error,
      identifiantsActifs?.error,
      identifiantsRevoques?.error,
    ].filter(estErreur);
    if (erreurs.some(schemaCentreSecuriteAbsent)) {
      console.error("[mgs-admin] Schéma du centre de sécurité absent ou incomplet.", {
        codes: erreurs.map(codeErreurCentreSecurite).filter(Boolean),
      });
      return reponseErreur(
        "Le schéma requis par le centre de sécurité est absent ou incomplet. Les migrations doivent être vérifiées.",
        "SCHEMA_SECURITE_INCOMPLET",
      );
    }
    if (erreurs.length) {
      console.error("[mgs-admin] Lecture du centre de sécurité impossible.", {
        codes: erreurs.map(codeErreurCentreSecurite).filter(Boolean),
      });
      return reponseErreur("Les données de sécurité sont momentanément indisponibles.", "DONNEES_SECURITE_INDISPONIBLES");
    }

    const totalAcces = autorisations.acces ? totalExact(accesInitial?.count ?? null) : null;
    const totalActifs = autorisations.identifiants ? totalExact(identifiantsActifs?.count ?? null) : null;
    const totalRevoques = autorisations.identifiants ? totalExact(identifiantsRevoques?.count ?? null) : null;
    if (
      (autorisations.acces && totalAcces === null)
      || (autorisations.identifiants && (totalActifs === null || totalRevoques === null))
    ) {
      console.error("[mgs-admin] Comptage exact du centre de sécurité indisponible.");
      return reponseErreur("Les totaux de sécurité n’ont pas pu être vérifiés.", "COMPTAGE_SECURITE_INDISPONIBLE");
    }

    let accesFinal = accesInitial;
    let pagination = autorisations.acces
      ? paginationCentreSecurite(totalAcces!, page, taille)
      : null;
    if (autorisations.acces && pagination!.page !== page) {
      accesFinal = await lireAcces(pagination!.page);
      if (schemaCentreSecuriteAbsent(accesFinal.error)) {
        console.error("[mgs-admin] Schéma du centre de sécurité absent ou incomplet.", {
          code: codeErreurCentreSecurite(accesFinal.error),
        });
        return reponseErreur(
          "Le schéma requis par le centre de sécurité est absent ou incomplet. Les migrations doivent être vérifiées.",
          "SCHEMA_SECURITE_INCOMPLET",
        );
      }
      if (accesFinal.error || totalExact(accesFinal.count ?? null) !== totalAcces) {
        console.error("[mgs-admin] Relecture de la page securite impossible.", {
          code: codeErreurCentreSecurite(accesFinal.error),
        });
        return reponseErreur("Les données de sécurité sont momentanément indisponibles.", "DONNEES_SECURITE_INDISPONIBLES");
      }
    }

    const lignes = (accesFinal?.data ?? []).map((ligne) => {
      const site = joindre(ligne.site as
        | { name: string; tenant: { name: string } | { name: string }[] | null }
        | { name: string; tenant: { name: string } | { name: string }[] | null }[]
        | null);
      return {
        id: ligne.id,
        endpoint: endpointSecurise(ligne.endpoint),
        status: ligne.status,
        created_at: ligne.created_at,
        site_name: site?.name ?? "Site supprimé",
        tenant_name: joindre(site?.tenant ?? null)?.name ?? "Espace non disponible",
      };
    });

    const historiqueIdentifiants = (identifiants?.data ?? []).map((ligne) => {
      const site = joindre(ligne.site as
        | { name: string; tenant: { name: string } | { name: string }[] | null }
        | { name: string; tenant: { name: string } | { name: string }[] | null }[]
        | null);
      return {
        created_at: ligne.created_at,
        rotated_at: ligne.rotated_at,
        revoked_at: ligne.revoked_at,
        site_name: site?.name ?? "Site supprimé",
        tenant_name: joindre(site?.tenant ?? null)?.name ?? "Espace non disponible",
      };
    });

    return NextResponse.json({
      fenetre_jours: jours,
      acces: autorisations.acces
        ? { lignes, pagination }
        : null,
      identifiants: autorisations.identifiants
        ? {
            actifs: totalActifs,
            revoques: totalRevoques,
            historique: historiqueIdentifiants,
          }
        : null,
      secrets: autorisationSecrets
        ? {
            variables: inventorierVariables(),
            clesApiGeneriques: {
              actives: false,
              motif: "La gestion des clés API génériques reste désactivée tant que son stockage dédié n’est pas configuré.",
            },
          }
        : null,
      portee: "Les événements API sont inscrits après authentification réussie et admission par la limite de débit. Les refus d’authentification et les réponses métier ne sont pas historisés.",
    }, { headers: HEADERS_PRIVES });
  } catch (erreur) {
    if (schemaCentreSecuriteAbsent(erreur)) {
      console.error("[mgs-admin] Schéma du centre de sécurité absent ou incomplet.", {
        code: codeErreurCentreSecurite(erreur),
      });
      return reponseErreur(
        "Le schéma requis par le centre de sécurité est absent ou incomplet. Les migrations doivent être vérifiées.",
        "SCHEMA_SECURITE_INCOMPLET",
      );
    }
    console.error("[mgs-admin] Erreur inattendue du centre de sécurité.", {
      code: codeErreurCentreSecurite(erreur),
    });
    return reponseErreur("Les données de sécurité sont momentanément indisponibles.", "DONNEES_SECURITE_INDISPONIBLES");
  }
}
