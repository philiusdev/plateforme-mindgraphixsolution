import { NextResponse } from "next/server";

import {
  statutSante,
  codeHttpSante,
  resumeSante,
  type Verification,
} from "@/lib/health-severite";
import {
  entetesSession,
  lireMgsJson,
  sonderMgs,
} from "@/lib/mgs-api/sante";
import {
  siteEstActif,
  sonderSites,
  urlEstTestable,
  FENETRE_ACTIVITE_MS,
} from "@/lib/site-availability";

// Sonde de sante publique de la console, lue depuis mgs-vps.
//
// Elle repond a trois questions distinctes, et les nomme separement pour
// qu'un moniteur ne les confonde pas :
//
//   * mgs repond-il ?          (`GET /health` sur mgs-vps, sans session)
//   * sa base repond-elle ?    (le champ `base` de cette meme reponse)
//   * les sites actifs repondent-ils en HTTP direct ?
//
// La troisieme question exige la liste des sites actifs. Elle n'existe
// plus en base cote console : elle se lit sur `/v1/admin` (section
// `sites` du tableau de bord mgs), avec la session de l'appelant relayee
// telle quelle. Une sonde publique sans session ne peut donc pas la
// mesurer : elle le dit explicitement (`sites: null`, verification en
// severite `information`) au lieu d'inventer des compteurs, et elle ne
// degrade pas la plateforme pour une session absente, qui est l'etat
// normal d'un moniteur externe. La console, elle, appelle cette route
// avec le cookie de l'administrateur, et obtient les mesures.
//
// Les sites lus chez mgs sont ensuite sondes ici, directement en HTTP
// (`lib/site-availability`), comme avant — mais leurs resultats ne sont
// plus ecrits en base : ils vivent dans le cache memoire du module, et
// la reponse elle-meme est cachee une minute. Aucun nom de site, aucune
// URL et aucune donnee sensible ne sortent : seuls des compteurs.
//
// La regle de severite qui transforme ces mesures en statut vit toujours
// dans `lib/health-severite.ts` : bloquante (hs/503), a surveiller
// (degrade/200) ou information. Ici on ne fait que mesurer.

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const FENETRE_ACTIVITE_MINUTES = Math.round(FENETRE_ACTIVITE_MS / 60_000);

/** Echantillon maximal sonde en HTTP direct, comme avant (deux pages de 100). */
const ECHANTILLON_MAX_SITES = 200;
const TAILLE_PAGE_SITES = 100;

/**
 * Cache memoire de la reponse, une minute.
 *
 * La cle distingue l'appel avec session de l'appel public : leurs
 * reponses different legitiment (les mesures de sites n'existent que
 * dans la premiere), et servir l'une en cache de l'autre donnerait soit
 * des compteurs a un moniteur anonyme, soit des `null` a un
 * administrateur connecte. Une reponse « hs » n'est jamais cachee : elle
 * doit etre re-sondee a chaque appel, sinon une panne serait servie
 * depuis le cache jusqu'a l'expiration.
 */
const CACHE_SANTE_MS = 60_000;
type EntreeCache = { genere_at: number; corps: unknown; init: ResponseInit; cle: string };
let cacheSante: EntreeCache | null = null;

function retourner(corps: unknown, init: ResponseInit, cle: string): NextResponse {
  const reponse = NextResponse.json(corps, init);
  if (typeof corps === "object" && corps !== null && "status" in corps && (corps as { status?: string }).status === "hs") {
    return reponse;
  }
  cacheSante = { genere_at: Date.now(), corps, init, cle };
  return reponse;
}

type LigneSite = { id: string; url: string | null; last_seen_at: string | null };
type LectureSites =
  | { ok: true; lignes: LigneSite[]; total: number | null; facturationConfiguree: boolean | null }
  | { ok: false; statut: number | null; code: string };

function nombreOuNull(valeur: unknown): number | null {
  return typeof valeur === "number" && Number.isFinite(valeur) ? valeur : null;
}

function chaineOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.length > 0 ? valeur : null;
}

/**
 * Valide la section `sites` du tableau de bord mgs.
 *
 * Seuls les champs que la sonde consomme sont retenus (`id`, `url`,
 * `last_seen_at`) : ni le nom, ni le tenant, ni aucune autre donnee
 * nominale ne sont recopies, et surtout rien de tout cela ne ressortira
 * dans la reponse publique. Une ligne sans `id` est ignoree plutot que
 * d'echouer toute la lecture ; un total absent vaut `null`
 * (« indisponible »), jamais le nombre de lignes lues — un echantillon
 * plafonne ne doit pas se presenter comme le total.
 */
function validerSectionSites(corps: unknown): Extract<LectureSites, { ok: true }> | null {
  if (!corps || typeof corps !== "object") return null;
  const objet = corps as { sites?: unknown; billing_configured?: unknown };
  if (!objet.sites || typeof objet.sites !== "object") return null;
  const section = objet.sites as { lignes?: unknown; pagination?: unknown };
  if (!Array.isArray(section.lignes)) return null;

  const pagination =
    section.pagination && typeof section.pagination === "object"
      ? (section.pagination as { total?: unknown })
      : null;

  const lignes: LigneSite[] = [];
  for (const brute of section.lignes) {
    if (!brute || typeof brute !== "object") continue;
    const ligne = brute as { id?: unknown; url?: unknown; last_seen_at?: unknown; archived_at?: unknown };
    const id = chaineOuNull(ligne.id);
    if (!id) continue;
    // Defesa: mgs filtre deja les sites archives (`sites_archive=actifs`),
    // mais une ligne archivee ne doit ni etre sondee ni degrader la sante.
    if (chaineOuNull(ligne.archived_at)) continue;
    lignes.push({
      id,
      url: typeof ligne.url === "string" ? ligne.url : null,
      last_seen_at: typeof ligne.last_seen_at === "string" ? ligne.last_seen_at : null,
    });
  }

  return {
    ok: true,
    lignes,
    total: nombreOuNull(pagination?.total),
    facturationConfiguree:
      typeof objet.billing_configured === "boolean" ? objet.billing_configured : null,
  };
}

/**
 * Lit les sites actifs (et le compteur exact) sur le tableau de bord mgs.
 *
 * Au plus deux pages de 100 : l'echantillon sonde en HTTP direct est
 * borne a `ECHANTILLON_MAX_SITES`, comme l'ancienne sonde bornail la sienne
 * a 200 lignes. `total`, lui, vient de la pagination mgs et reste exact
 * au-dela de l'echantillon.
 */
async function lireSitesMgs(entetes: Headers): Promise<LectureSites> {
  const page = async (numero: number) => {
    const lecture = await lireMgsJson<unknown>("/v1/admin", {
      entetes,
      search: `?sections=sites&sites_page=${numero}&sites_taille=${TAILLE_PAGE_SITES}&sites_archive=actifs`,
      delaiMs: 3_000,
    });
    if (!lecture.ok) return lecture;
    const valide = validerSectionSites(lecture.donnees);
    return valide ?? { ok: false as const, statut: lecture.statut, code: "MGS_REPONSE_ILLISIBLE" };
  };

  const premiere = await page(1);
  if (!premiere.ok) return premiere;

  const lignes = [...premiere.lignes];
  if (
    premiere.total !== null &&
    lignes.length < Math.min(premiere.total, ECHANTILLON_MAX_SITES) &&
    lignes.length >= TAILLE_PAGE_SITES
  ) {
    const deuxieme = await page(2);
    // Une deuxieme page illisible garde la premiere : l'echantillon reste
    // valide, simplement plus petit. Le total, lui, reste celui de mgs.
    if (deuxieme.ok) lignes.push(...deuxieme.lignes);
  }

  return { ...premiere, lignes: lignes.slice(0, ECHANTILLON_MAX_SITES) };
}

export async function GET(request: Request) {
  const depart = Date.now();
  const entetes = entetesSession(request.headers);
  const sessionPresente = entetes.has("cookie") || entetes.has("authorization");
  const cleCache = sessionPresente ? "session" : "publique";

  if (cacheSante && cacheSante.cle === cleCache && Date.now() - cacheSante.genere_at < CACHE_SANTE_MS) {
    return NextResponse.json(cacheSante.corps, cacheSante.init);
  }

  // La sonde publique de mgs et la lecture administree des sites partent
  // ensemble : la seconde ne depend pas du resultat de la premiere, et
  // les mener de front borne le temps total. Sans session, la lecture
  // des sites n'est meme pas tentee — son refus serait certain, et un
  // aller-retour pour rien.
  const [sonde, lectureSites] = await Promise.all([
    sonderMgs(),
    sessionPresente ? lireSitesMgs(entetes) : Promise.resolve<LectureSites | null>(null),
  ]);

  const verifications: Verification[] = [];

  // 1. mgs repond-il ?
  verifications.push({
    nom: "api mgs",
    ok: sonde.disponible,
    // Bloquante : sans mgs, plus aucune lecture de la console n'aboutit.
    severite: "bloquante",
    detail: sonde.disponible
      ? undefined
      : sonde.raison === "delai"
        ? "delai de reponse depasse"
        : sonde.raison === "reponse_illisible"
          ? "reponse de mgs illisible"
          : "l'API mgs ne repond pas",
  });

  // 2. Sa base repond-elle ? Fait distinct du precedent : mgs peut
  // repondre en declarant sa base tombee, et c'est une autre panne,
  // avec un autre responsable et un autre correctif.
  verifications.push({
    nom: "base de donnees",
    ok: sonde.base === "up",
    severite: sonde.base === "inconnue" ? "a_surveiller" : "bloquante",
    detail:
      sonde.base === "up"
        ? undefined
        : sonde.base === "down"
          ? "la base de mgs ne repond pas"
          : sonde.disponible
            ? "etat de la base non communique par mgs"
            : "etat de la base indisponible (mgs injoignable)",
  });

  let sites: {
    total: number | null;
    // Nombre de sites reellement sondes dans l'echantillon (plafonne a
    // `ECHANTILLON_MAX_SITES`) : les compteurs ci-dessous en decoulent, donc
    // un total superieur doit etre annonce « sur N sites sondes ».
    sondes: number | null;
    injoignables: number | null;
    sans_adresse: number | null;
    non_verifies: number | null;
    // Sans source depuis la bascule : `probed_at` vivait sur la ligne
    // `sites` de Supabase. Le champ reste present, a `null` explicite,
    // plutot que d'etre rempli par un zero invente.
    tests_perimes: number | null;
  } | null = null;
  let activite: { fenetre_minutes: number; actives: number; inactives: number } | null = null;
  let inactives: number | null = null;
  let facturationConfiguree: boolean | null = null;

  const mgsEtBaseJoignables = sonde.disponible && sonde.base === "up";

  if (!mgsEtBaseJoignables) {
    // Sans mgs joignable, la lecture des sites est impossible par
    // construction : les blocs de mesures restent `null`, et le constat
    // est une information — la cause bloquante est deja dite ci-dessus.
    verifications.push({
      nom: "boutiques joignables",
      ok: false,
      severite: "information",
      detail: sonde.disponible
        ? "lecture des sites indisponible (base de mgs injoignable)"
        : "lecture des sites indisponible (mgs injoignable)",
    });
  } else if (lectureSites === null) {
    // Sonde publique sans session : la liste des sites exige une session
    // administrateur. Indisponible explicite, sans degradation : un
    // moniteur externe est dans ce cas par construction.
    verifications.push({
      nom: "boutiques joignables",
      ok: false,
      severite: "information",
      detail: "lecture des sites indisponible (session administrateur requise)",
    });
  } else if (!lectureSites.ok) {
    // Session presente, lecture refusee ou illisible. Un 401/403 dit
    // « session requise ou expiree » (information) ; tout autre echec
    // alors qu'on attendait une mesure est a surveiller.
    const sessionRefusee = lectureSites.statut === 401 || lectureSites.statut === 403;
    verifications.push({
      nom: "boutiques joignables",
      ok: false,
      severite: sessionRefusee ? "information" : "a_surveiller",
      detail: sessionRefusee
        ? "lecture des sites indisponible (session administrateur requise ou expiree)"
        : "lecture des sites impossible",
    });
  } else {
    facturationConfiguree = lectureSites.facturationConfiguree;
    const lignes = lectureSites.lignes;

    // 3. Les sites actifs repondent-ils reellement ? Sondes HTTP directes,
    // en cache memoire du module, jamais ecrites. `joignable` vient du
    // test de l'adresse publique ; l'inactivite vient de `last_seen_at`,
    // relu depuis mgs — deux faits que la sonde ne confond plus. Le budget
    // des sondes absorbe le temps deja passe (sonde mgs + lecture des
    // sites) pour rester sous `maxDuration`.
    const budgetSondesMs = Math.max(1_500, 12_000 - (Date.now() - depart));
    const probes = await sonderSites(
      lignes.map((ligne) => ({ id: ligne.id, url: ligne.url })),
      budgetSondesMs,
    );
    const parSite = new Map(probes.map((probe) => [probe.siteId, probe]));
    const maintenant = Date.now();

    let injoignables = 0;
    let sansAdresse = 0;
    let nonVerifies = 0;
    let actives = 0;
    let inactivesEchantillon = 0;
    for (const ligne of lignes) {
      if (!urlEstTestable(ligne.url)) sansAdresse += 1;
      const probe = parSite.get(ligne.id);
      if (!probe) {
        nonVerifies += 1;
        continue;
      }
      if (probe.etat === "injoignable") injoignables += 1;
      if (probe.etat === "inconnu" && urlEstTestable(ligne.url)) nonVerifies += 1;
      if (probe.etat === "joignable") {
        if (siteEstActif(ligne.last_seen_at, maintenant)) actives += 1;
        else inactivesEchantillon += 1;
      }
    }
    inactives = inactivesEchantillon;

    sites = {
      total: lectureSites.total,
      sondes: lignes.length,
      injoignables,
      sans_adresse: sansAdresse,
      non_verifies: nonVerifies,
      tests_perimes: null,
    };
    activite = {
      fenetre_minutes: FENETRE_ACTIVITE_MINUTES,
      actives,
      inactives: inactivesEchantillon,
    };

    verifications.push({
      nom: "boutiques joignables",
      // « a surveiller » et non bloquante : une boutique cliente tombee
      // est une defaillance reelle qui concerne un client reel, mais elle
      // ne dit rien de l'etat de la plateforme, qui continue de repondre.
      ok: injoignables === 0 && sansAdresse === 0 && nonVerifies === 0,
      severite: "a_surveiller",
      detail:
        injoignables || sansAdresse || nonVerifies
          ? [
              injoignables ? `${injoignables} injoignable(s)` : null,
              sansAdresse ? `${sansAdresse} sans adresse publique testable` : null,
              nonVerifies ? `${nonVerifies} sans mesure de joignabilite` : null,
            ]
              .filter(Boolean)
              .join(", ")
          : undefined,
    });
  }

  // 4. Un fournisseur de facturation est-il configure chez mgs ? Le
  // tableau de bord mgs le dit (`billing_configured`) ; quand le champ
  // est absent, on ne conclut rien plutot que d'inventer une absence.
  // Severite information : un prestataire absent est un etat du monde a
  // connaitre, pas une panne de la plateforme.
  if (facturationConfiguree !== null) {
    verifications.push({
      nom: "facturation configuree",
      ok: facturationConfiguree,
      severite: "information",
      detail: facturationConfiguree ? undefined : "aucun fournisseur de facturation configure chez mgs",
    });
  }

  const statut = statutSante(verifications);

  return retourner(
    {
      status: statut,
      resume: resumeSante(statut, verifications, { inactives, fenetreActiviteMinutes: FENETRE_ACTIVITE_MINUTES }),
      duree_ms: Date.now() - depart,
      verifications,
      sites,
      activite,
    },
    { status: codeHttpSante(statut) },
    cleCache,
  );
}
