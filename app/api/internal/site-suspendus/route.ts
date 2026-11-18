import { request as requestHttp, Agent as AgentHttp } from "node:http";
import { request as requestHttps, Agent as AgentHttps } from "node:https";
import type { LookupFunction } from "node:net";
import type { LookupAddress } from "node:dns";

import { NextResponse } from "next/server";

import { journaliserAction } from "@/lib/admin-journal";
import { autoriserCron } from "@/lib/cron-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { resoudreHotePublic, urlEstTestable } from "@/lib/public-network";
import { redirectionVersProtectionVercel } from "@/lib/site-public-verification";

/**
 * Surveillance planifiee des sites SUSPENDUS.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CETTE ROUTE COMBLE
 * ---------------------------------------------------------------------------
 * /api/health ne sonde QUE les sites actifs (archived_at IS NULL) : les sites
 * archives ne sont jamais re-sondes. Un site « suspendu puis redevenu
 * joignable » — protection Vercel retiree par erreur, middleware desactive,
 * projet dont le blocage est tombe — n'etait donc detecte par personne.
 * Cette route est appelee par GitHub Actions toutes les 30 minutes (le plan
 * Vercel hobby n'accepte que des crons quotidiens) et signale ces sites sans
 * aucune action manuelle.
 *
 * ---------------------------------------------------------------------------
 * EN LECTURE SEULE, VOLONTAIREMENT
 * ---------------------------------------------------------------------------
 * La route ne modifie RIEN : ni la table `sites` (probed_at / reachable restent
 * intacts, la sonde de sante ne les lit pas sur les archives de toute facon),
 * ni Vercel (aucune re-suspension, aucun redemarrage). La seule ecriture est
 * la ligne de journal posee par `journaliserAction` lorsqu'une alerte est
 * declenchee. Re-suspendre automatiquement a l'aveugle pourrait casser un
 * site reactivite volontairement par son proprietaire : la decision de
 * geler a nouveau reste humaine, le signal, lui, est automatique.
 *
 * ---------------------------------------------------------------------------
 * CE QUE LE CLASSEMENT SIGNIFIE
 * ---------------------------------------------------------------------------
 *   bloque              le site ne repond pas avec un succes : statut >= 400,
 *                       erreur reseau, ou redirection 3xx vers la protection
 *                       Vercel (sso-api). La suspension tient.
 *   redevenu_joignable  le site repond avec un statut < 400 (hors redirection
 *                       vers sso-api) : l'adresse publique sert a nouveau.
 *                       Une ligne de journal `site_suspendus_alerte` est
 *                       posee. Aucune autre action n'est declenchee.
 *
 * ---------------------------------------------------------------------------
 * BORNES
 * ---------------------------------------------------------------------------
 * 20 sites maximum par appel. Au-dela, une rotation du lot avance de vingt
 * positions toutes les 30 minutes (rotation par la minute, comme
 * `paralleleBorne` de `lib/site-availability.ts`) : la partie de la liste
 * analysee couvre l'ensemble des archives sur quelques cycles.
 *
 * GET /api/internal/site-suspendus
 * Protection `CRON_SECRET`, comme les autres taches planifiees ; voir
 * `lib/cron-auth.ts`. Lecture seule + appel API : aucun secret n'est expose
 * aux pull requests (le workflow appelant restreint l'execution a master).
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Nombre maximal de sites archives testes par appel. */
const TAILLE_LOT = 20;

/** Cadence de la rotation du lot, en millisecondes. */
const FENETRE_ROTATION_MS = 30 * 60 * 1000;

/** Delai maximal par methode HTTP. La sonde reste volontairement courte. */
const DELAI_TENTATIVE_MS = 3_500;
const DELAI_SONDE_MS = DELAI_TENTATIVE_MS * 2 + 500;

const CONCURRENCE_TACHES = 16;

/** Un seul constat par site : etat de la sonde. */
type ResultatSonde = {
  siteId: string;
  classification: "bloque" | "redevenu_joignable";
  statut: number | null;
};

type ReponsePublique = { statut: number | null; location: string | null };

/**
 * Sonde l'URL publique en HEAD puis, en cas d'erreur reseau, en GET. Aucune
 * redirection n'est suivie : une URL publique ne doit pas pouvoir rediriger la
 * requete vers un hote interne, et un 3xx prouve deja que l'adresse publique
 * repond. L'hote est resolu et valide AVANT la requete
 * (`resoudreHotePublic`) : une adresse interne ou privee echoue ici, pas
 * chez le client.
 */
async function sonderSiteHttp(url: string): Promise<ReponsePublique> {
  const cible = new URL(url);
  const nomHote = cible.hostname.replace(/^\[|\]$/g, "");

  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), DELAI_SONDE_MS);

  const lookupSecurise: LookupFunction = (_hostname, options, callback) => {
    void resoudreHotePublic(nomHote).then(
      (adresses: LookupAddress[]) => {
        if (options.all) callback(null, adresses);
        else callback(null, adresses[0].address, adresses[0].family);
      },
      (cause: unknown) => {
        const erreur = cause instanceof Error ? cause : new Error("Resolution DNS refusee.");
        callback(Object.assign(erreur, { code: "EACCES" }), "", 0);
      },
    ).catch((cause: unknown) => {
      console.error("[site-suspendus] Échec interne pendant la sonde DNS.", cause instanceof Error ? cause.message : cause);
    });
  };

  const envoyer = cible.protocol === "https:" ? requestHttps : requestHttp;
  const demander = (method: "HEAD" | "GET") =>
    new Promise<ReponsePublique>((resolve, reject) => {
      const agent = cible.protocol === "https:"
        ? new AgentHttps({ keepAlive: false })
        : new AgentHttp({ keepAlive: false });
      const tentative = new AbortController();
      const minuteurTentative = setTimeout(() => tentative.abort(), DELAI_TENTATIVE_MS);
      const interrompre = () => tentative.abort();
      if (controleur.signal.aborted) tentative.abort();
      else controleur.signal.addEventListener("abort", interrompre, { once: true });
      const requete = envoyer(cible, {
        method,
        agent,
        lookup: lookupSecurise,
        signal: tentative.signal,
        headers: { "user-agent": "MGS-Suspension/1.0 (surveillance des sites suspendus)" },
      }, (reponse) => {
        const statut = reponse.statusCode;
        if (statut === undefined) {
          reponse.destroy();
          reject(new Error("Reponse HTTP sans code de statut."));
          return;
        }
        const location = typeof reponse.headers.location === "string" ? reponse.headers.location : null;
        resolve({ statut, location });
        if (method === "GET") reponse.destroy();
        else reponse.resume();
      });
      requete.once("error", reject);
      requete.once("close", () => {
        clearTimeout(minuteurTentative);
        controleur.signal.removeEventListener("abort", interrompre);
        agent.destroy();
      });
      requete.end();
    });

  try {
    try {
      return await demander("HEAD");
    } catch {
      // Le HEAD a echoue (reseau, TLS, timeout) : un GET borne distingue le
      // cas « site injoignable » du cas « HEAD refuse ». Si le budget global
      // a coupe la sonde, l'erreur GET remonte et la fonction renvoie un
      // constat vide plutot qu'un verdict fabrique.
      if (controleur.signal.aborted) return { statut: null, location: null };
      return await demander("GET");
    }
  } catch {
    return { statut: null, location: null };
  } finally {
    clearTimeout(minuteur);
  }
}

/**
 * Classe une sonde selon la convention de la plateforme : un 3xx vers la
 * protection Vercel sso-api prouve que le site est TOUJOURS bloque, pas
 * qu'il sert a nouveau. Tout le reste des statuts < 400 signifie que
 * l'adresse publique repond.
 */
function classerSonde(resultat: ReponsePublique, url: string): ResultatSonde["classification"] {
  if (resultat.statut !== null && resultat.statut >= 300 && resultat.statut < 400
    && redirectionVersProtectionVercel(resultat.location, new URL(url))) {
    return "bloque";
  }
  if (resultat.statut !== null && resultat.statut < 400) return "redevenu_joignable";
  return "bloque";
}

/** Applique `tache` a chaque entree avec au plus `concurrences` taches en vol. */
async function paralleleBorne<T, R>(
  entrees: readonly T[],
  concurrences: number,
  tache: (entree: T) => Promise<R>,
): Promise<R[]> {
  const resultats: R[] = new Array<R>(entrees.length);
  let curseur = 0;
  let reste = entrees.length;
  const worker = async (): Promise<void> => {
    while (reste > 0) {
      const index = curseur;
      curseur += 1;
      reste -= 1;
      resultats[index] = await tache(entrees[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrences, entrees.length) }, worker));
  return resultats;
}

type SiteArchive = {
  id: string;
  name: string | null;
  url: string | null;
  archived_at: string | null;
  tenant_id: string | null;
  archive_suspension_reason: string | null;
};

export async function GET(request: Request) {
  if (!autoriserCron(request)) {
    return NextResponse.json(
      {
        error: "Non autorisé.",
        ...(process.env.CRON_SECRET
          ? {}
          : { detail: "CRON_SECRET n'est pas configuré sur le déploiement." }),
      },
      { status: 401 },
    );
  }

  const supabase = getAdminClient();

  // Le comptage exact des archives borne la rotation et alimente
  // `archives`. Si le comptage echoue, on repart a zero et on dit `null` :
  // un chiffre faux presente comme exact serait pire qu'un chiffre absent.
  const { count, error: erreurComptage } = await supabase
    .from("sites")
    .select("id", { count: "exact", head: true })
    .not("archived_at", "is", null);
  if (erreurComptage) console.error("[mgs-suspendus] Comptage des archives impossible.");
  const archives = erreurComptage ? null : (count ?? 0);

  // Rotation du lot : a plus de vingt archives, chaque appel couvre vingt
  // positions distinctes, l'ensemble est donc sonde en quelques cycles.
  // `order("id")` est unique (clef primaire) : la pagination par `range`
  // ne peut ni sauter ni dupliquer de ligne entre deux positions.
  const totalConnu = archives ?? 0;
  const decalage = totalConnu > TAILLE_LOT
    ? (Math.floor(Date.now() / FENETRE_ROTATION_MS) * TAILLE_LOT) % totalConnu
    : 0;

  const { data: sites, error: erreurSites } = await supabase
    .from("sites")
    .select("id,name,url,archived_at,tenant_id,archive_suspension_reason")
    .not("archived_at", "is", null)
    .order("id", { ascending: true })
    .range(decalage, decalage + TAILLE_LOT - 1);
  if (erreurSites) {
    console.error("[mgs-suspendus] Lecture des archives impossible.");
    return NextResponse.json(
      { error: "Les sites suspendus sont momentanément indisponibles." },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const archivesSuspendues = (sites ?? []) as SiteArchive[];

  const resultats = await paralleleBorne(
    archivesSuspendues,
    CONCURRENCE_TACHES,
    async (site): Promise<ResultatSonde> => {
      // URL absente ou non testable : rien a sonder. La suspension « tient »
      // pour un visiteur (il n'y a rien a voir) et aucun constat mesurable
      // n'a ete fabrique ici ; le site n'est pas compte dans
      // `sites_verifies`.
      if (!urlEstTestable(site.url)) {
        return { siteId: site.id, classification: "bloque", statut: null };
      }
      const sonde = await sonderSiteHttp(site.url as string);
      return {
        siteId: site.id,
        classification: classerSonde(sonde, site.url as string),
        statut: sonde.statut,
      };
    },
  );

  const sitesVerifies = resultats.filter((resultat) => resultat.statut !== null).length;
  const redevenusJoignables = resultats.filter((resultat) => resultat.classification === "redevenu_joignable");

  // Dedoublonnage : une meme alerte par site au plus toutes les 6 heures.
  // Sans ca, un site redevenu joignable ecrirait 48 lignes par jour au journal.
  const FENETRE_6H_MS = 6 * 60 * 60 * 1000;
  const recentes = await supabase
    .from("admin_audit_log")
    .select("cible_id,at")
    .eq("action", "site_suspendus_alerte")
    .in("cible_id", redevenusJoignables.map((resultat) => resultat.siteId))
    .order("at", { ascending: false });
  if (recentes.error) console.error("[mgs-suspendus] Lecture du journal pour dedoublonnage impossible.");
  const derniereAlerteParSite = new Map<string, number>();
  for (const entree of recentes.data ?? []) {
    if (typeof entree?.cible_id !== "string") continue;
    const at = typeof entree.at === "string" ? Date.parse(entree.at) : NaN;
    if (!Number.isNaN(at) && !derniereAlerteParSite.has(entree.cible_id)) {
      derniereAlerteParSite.set(entree.cible_id, at);
    }
  }

  // Alerte, sans jamais re-suspendre : la reactivation d'un site archive peut
  // etre VOLONTAIRE. Seules des lignes de journal sont posees ; la decision de
  // geler a nouveau reste a un humain.
  for (const resultat of redevenusJoignables) {
    const site = archivesSuspendues.find((candidat) => candidat.id === resultat.siteId);
    if (!site) continue;
    const derniere = derniereAlerteParSite.get(site.id);
    if (derniere && Date.now() - derniere < FENETRE_6H_MS) continue;
    await journaliserAction(supabase, "cron:surveillance-suspendus", {
      action: "site_suspendus_alerte",
      cible: "sites",
      cible_id: site.id,
      avant: null,
      apres: null,
      detail: {
        url: site.url,
        statut_http: resultat.statut,
        archived_at: site.archived_at,
        archive_suspension_reason: site.archive_suspension_reason,
        tenant_id: site.tenant_id,
      },
    });
  }

  return NextResponse.json(
    {
      sites_verifies: sitesVerifies,
      redevenus_joignables: redevenusJoignables.length,
      archives,
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
