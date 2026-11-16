import { NextResponse } from "next/server";

import {
  evaluerAncienneteCleApi,
  evaluerInactiviteCleApi,
  listerClesApi,
} from "@/lib/api-keys";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const ENTETES = { "Cache-Control": "no-store, private" } as const;

/**
 * GET /api/admin/securite/cles-api
 *
 * Liste les cles API des sites pour la console (owner et administrateur
 * uniquement) : site concerne, etat reel (active / remplacee / revoquee),
 * dernier usage, compteur d'appels, anciennete et indicateur « sans usage
 * depuis 30 jours ». Aucune empreinte n'est renvoyee — le prefixe public
 * suffit a reconnaitre une cle, la lecture n'est pas journalisee (un GET
 * n'ecrit pas dans le journal d'audit). L'alerte 30 jours est un
 * indicateur d'exploitation : rien n'expire ni ne se revoque tout seul.
 */
export async function GET(request: Request) {
  const autorisation = await requirePlatformAdmin(request, "administrator");
  if ("response" in autorisation) {
    autorisation.response.headers.set("cache-control", "no-store, private");
    return autorisation.response;
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return NextResponse.json(
      { error: "Le centre de sécurité n’est pas configuré sur ce déploiement." },
      { status: 503, headers: ENTETES },
    );
  }

  const { cles, error } = await listerClesApi(admin);
  if (error) {
    return NextResponse.json(
      { error: "Les clés API sont momentanément indisponibles." },
      { status: 503, headers: ENTETES },
    );
  }

  const maintenant = Date.now();
  const lignes = cles.map((cle) => {
    const inactivite = evaluerInactiviteCleApi(cle.lastUsedAt, cle.createdAt, maintenant);
    // L'alerte ne porte que sur les cles encore engagees (actives) : une cle
    // remplacee en grace est en transition, une cle revoquee sans usage est
    // un dossier clos, pas un probleme de configuration.
    const alerteInactivite = cle.statut === "active" && inactivite.inactive;
    return {
      id: cle.id,
      siteId: cle.siteId,
      tenantId: cle.tenantId,
      siteName: cle.siteName,
      label: cle.label,
      prefixe: cle.prefixe,
      active: cle.active,
      statut: cle.statut,
      lastUsedAt: cle.lastUsedAt,
      compteurUtilisation: cle.compteurUtilisation,
      createdAt: cle.createdAt,
      revokedAt: cle.revokedAt,
      replacedAt: cle.replacedAt,
      graceUntil: cle.graceUntil,
      jamaisUtilisee: cle.lastUsedAt === null,
      alerteInactivite,
      joursSansUsage: inactivite.joursSansUsage,
      anciennete: evaluerAncienneteCleApi(cle.createdAt, maintenant),
    };
  });

  return NextResponse.json({
    cles: lignes,
    clesSansUsage30Jours: lignes.filter((ligne) => ligne.alerteInactivite).length,
    portee: "Les clés sont listées avec leur préfixe public uniquement ; aucune empreinte n’est sélectionnée ni renvoyée. L’alerte 30 jours est un indicateur, jamais une suppression ou une révocation automatique.",
  }, { headers: ENTETES });
}
