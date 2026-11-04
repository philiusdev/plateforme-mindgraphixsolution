import { NextResponse } from "next/server";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { interrogerSite } from "@/lib/site-readiness-probe";
import { getAdminClient } from "@/lib/supabase-admin";

export const maxDuration = 30;

const TYPES_SITE = new Set(["boutique", "vitrine", "application", "custom"]);
const TAILLE_PAGE = 20;
const ENTETES_PRIVEES = { "cache-control": "no-store, private" };

type Site = { id: string; name: string; url: string | null; site_type: string };
type Controle = { nom: string; ok: boolean | null; detail: string; type: "controle" | "information" };
type Diagnostic = {
  site_id: string;
  nom: string;
  type: string;
  url: string | null;
  status: "ok" | "degrade" | "indisponible" | "inconnu";
  duree_ms: number;
  controles: Controle[];
};

function verifierPage(status: number | null, contenu: string): Controle {
  const erreurRsc = /(?:^|\n|\\n)\d+:E\{/.test(contenu);
  const ok = status !== null && status >= 200 && status < 300 && !erreurRsc;
  return {
    nom: "Page d’accueil",
    ok,
    detail: status === null
      ? "La page n’a pas répondu."
      : erreurRsc
        ? "La page renvoie une erreur de rendu serveur, même si HTTP répond."
        : `La page répond avec HTTP ${status}.`,
    type: "controle",
  };
}

async function diagnostiquer(site: Site): Promise<Diagnostic> {
  const debut = Date.now();
  if (!site.url) {
    return {
      site_id: site.id,
      nom: site.name,
      type: site.site_type,
      url: null,
      status: "inconnu",
      duree_ms: Date.now() - debut,
      controles: [{ nom: "Adresse publique", ok: false, detail: "Aucune adresse publique n’est configurée.", type: "controle" }],
    };
  }

  const [page, sante] = await Promise.all([
    interrogerSite(site.url, "/"),
    interrogerSite(site.url, "/api/health"),
  ]);
  const controles: Controle[] = [verifierPage(page?.status ?? null, page?.body ?? "")];
  let contratValide = false;
  let sondeOk = false;
  let metierConfigure = false;

  if (sante) {
    let payload: unknown;
    try {
      payload = JSON.parse(sante.body);
    } catch {
      payload = null;
    }
    if (payload && typeof payload === "object") {
      const sonde = payload as {
        service?: unknown;
        status?: unknown;
        site_type?: unknown;
        checks?: { configuration?: unknown; business?: unknown };
      };
      contratValide = sonde.service === "mgs-client-site" &&
        TYPES_SITE.has(site.site_type) &&
        sonde.site_type === site.site_type &&
        (sonde.status === "ok" || sonde.status === "degraded") &&
        (sonde.checks?.configuration === "ok" || sonde.checks?.configuration === "incomplete") &&
        (sonde.checks?.business === "not_configured" || sonde.checks?.business === "ok");
      if (contratValide) {
        sondeOk = sonde.status === "ok" && sonde.checks?.configuration === "ok" && sante.status < 500;
        metierConfigure = sonde.checks?.business === "ok";
      }
    }
  }

  controles.push({
    nom: "Sonde applicative",
    ok: contratValide ? sondeOk : false,
    detail: !sante
      ? "La route /api/health ne répond pas."
      : !contratValide
        ? "Le contrat de santé MGS est absent ou invalide. Redéployez le modèle à jour."
        : sondeOk
          ? "Le modèle et sa configuration répondent correctement."
          : `La configuration du modèle est incomplète (HTTP ${sante.status}).`,
    type: "controle",
  });
  if (contratValide && !metierConfigure) {
    controles.push({
      nom: "Fonctionnalités métier",
      ok: null,
      detail: "Le modèle de départ ne configure pas encore les fonctions métier propres au client.",
      type: "information",
    });
  }

  const controlesEnEchec = controles.some((controle) => controle.ok === false);
  const statut = !page && !sante
    ? "indisponible"
    : controlesEnEchec
      ? "degrade"
      : page && sante
        ? "ok"
        : "inconnu";
  return {
    site_id: site.id,
    nom: site.name,
    type: site.site_type,
    url: site.url,
    status: statut,
    duree_ms: Date.now() - debut,
    controles,
  };
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) {
    authorization.response.headers.set("cache-control", "no-store, private");
    return authorization.response;
  }

  const url = new URL(request.url);
  const siteId = url.searchParams.get("site_id");
  if (siteId && !/^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(siteId)) {
    return NextResponse.json(
      { error: "L’identifiant du site est invalide." },
      { status: 400, headers: ENTETES_PRIVEES },
    );
  }
  const offsetParam = Number(siteId ? 0 : url.searchParams.get("offset") ?? 0);
  const offset = Number.isSafeInteger(offsetParam) && offsetParam >= 0 ? Math.min(offsetParam, 100_000) : 0;
  const admin = getAdminClient();
  let requete = admin
    .from("sites")
    .select("id,name,url,site_type", { count: "exact" })
    .is("archived_at", null);
  if (siteId) requete = requete.eq("id", siteId);
  const { data, error, count } = await requete
    .order("name", { ascending: true })
    .range(offset, offset + (siteId ? 0 : TAILLE_PAGE - 1));

  if (error || !data) {
    console.error("[mgs-admin-sante] Lecture des sites active impossible.", error?.message);
    return NextResponse.json(
      { error: "La liste des sites à diagnostiquer est indisponible." },
      { status: 503, headers: ENTETES_PRIVEES },
    );
  }

  const sites = data as Site[];
  const diagnostics: Diagnostic[] = [];
  let prochain = 0;
  const workers = Array.from({ length: Math.min(8, sites.length) }, async () => {
    while (prochain < sites.length) {
      const index = prochain++;
      diagnostics[index] = await diagnostiquer(sites[index]);
    }
  });
  await Promise.all(workers);

  return NextResponse.json({
    total: count ?? 0,
    offset,
    limit: siteId ? 1 : TAILLE_PAGE,
    diagnostics,
  }, { headers: ENTETES_PRIVEES });
}
