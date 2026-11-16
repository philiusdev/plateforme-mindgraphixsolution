import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { getAdminClient } from "./supabase-admin.ts";
import { noterPresenceSite } from "./site-presence.ts";
import { sitePeutEtreAuthentifie } from "./site-archive-policy.ts";
import { journaliserAction } from "./admin-journal.ts";
import {
  LONGUEUR_MAXIMALE_CLE,
  LONGUEUR_MINIMALE_CLE,
  PREFIXE_CLE_API,
  evaluerCleApiUtilisable,
  hacherCleApi,
  marquerCleApiUtilisee,
  verifierCleApi,
} from "./api-keys.ts";

/**
 * Authentification d'une requete de boutique : la porte la plus chaude de la
 * plateforme.
 *
 * Deux chemins d'entree, une seule passe de controle ensuite :
 *
 *   (a) legacy — `x-site-key` + `Authorization: Bearer <secret>` (paire
 *       technique creee avec le site, verification SHA-256, comparee en temps
 *       constant). Comportement inchange du debut a la fin : messages, ordre
 *       des controles, limite de debit, note de presence.
 *
 *   (b) cle API produit — `x-api-key: mgs_api_...` (migration 202611160003,
 *       grace de rotation 202611160007). La cle est resolue depuis la table
 *       `api_keys` : c'est ELLE qui porte le site et le tenant, jamais une
 *       donnee de la requete. Un site A ne peut pas obtenir l'identite d'un
 *       espace B avec sa propre cle, ni l'inverse.
 *
 * Les deux chemins aboutissent au MEME controle de site (`resoudreSiteAdmis` :
 * archivage, suspension de l'espace, suspension de facturation, limite de
 * debit en base, note de presence) et au MEME scoping ensuite : les routes
 * ne connaissent que le couple `siteId`/`tenantId` rendu ici.
 *
 * Refus cote cle API : reponse 401 sans detail (indistingable d'une cle
 * inconnue), chaque refus journalise (`cle_api_refusee`, cible `api_keys`,
 * sans la cle ni son empreinte — uniquement la raison et l'endpoint).
 *
 * Cout par requete ADMISE, recompte apres le remplacement de l'ecriture de
 * presence par `public.noter_presence_site` (migration 202610020001) :
 *
 *   4 appels reseau : 2 lectures, 2 appels de fonction.
 *   1 ecriture par requete : la ligne de `api_request_log`.
 *   1 ecriture de presence toutes les dix minutes et par boutique. Pour une
 *   boutique qui sature sa limite de 60 requetes par minute, cela fait une
 *   ecriture pour 600 requetes — donc 1,0017 ecriture par requete amorti, et
 *   plus une ecriture systematique comme avant la migration 202610020001.
 *
 * Detail des appels par chemin, dans l'ordre ou ils partent :
 *
 *   legacy : 1. `select` sur `site_credentials`, une ligne, index unique sur
 *               `key_id` ;
 *            2-4. comme ci-dessous ;
 *   cle API: 1. `select` sur `api_keys`, une ligne, index unique sur
 *               `key_hash` — la forme de la cle est verifiee avant la
 *               requete ;
 *            2-4. comme ci-dessous ;
 *     + 5.   `noter_usage_cle_api` : un UPDATE atomique (last_used_at +
 *               compteur). Un echec n'annule jamais la requete metier.
 *
 *   2. `select` sur `sites`, une ligne, cle primaire — sert a resoudre
 *      l'espace sans jamais rendre la cle au client ;
 *   3. `api_requete_admise` : verrou consultatif, `count` et `insert` dans une
 *      seule transaction ;
 *   4. `noter_presence_site` : un `update` conditionnel, sans ecriture dans
 *      neuf cas sur dix.
 *
 * Ce que ce plancher ne peut pas descendre
 * -----------------------------------------
 * L'ecriture inconditionnelle est l'appel 3, et elle est incompressible tant
 * qu'on garde une fenetre glissante exacte. `api_requete_admise` compte les
 * appels en lisant le journal lui-meme : supprimer l'insertion, ou la
 * remplacer par un compteur agrege par tranche de soixante secondes
 * (`202610020001`, section 8), echangerait une ecriture par requete contre une
 * par boutique et par minute — mais on perdrait la reconstitution d'un
 * incident, et surtout la justesse de la limite : un compteur agrege ne sait
 * pas qu'une boutique a fait soixante appels en dix secondes et aucun pendant
 * les cinquante suivantes. C'est un choix assume et ecrit, pas un oubli.
 *
 * Les deux lectures, elles, ne croissent pas avec le nombre de boutiques : ce
 * sont deux recherches de point sur un index unique et sur une cle primaire.
 * Ce qui croit avec le nombre de boutiques, c'est le debit d'appels, donc le
 * volume du journal et la purge qui doit le rattraper
 * (`app/api/v1/maintenance/route.ts`) — pas le nombre d'allers-retours par
 * requete.
 *
 * Ce qui ne doit pas bouger
 * -------------------------
 * La resolution du secret, la comparaison en temps constant et l'ordre des
 * controles sont corrects et justifies sur place. Toute reorganisation de ce
 * fichier doit les laisser intacts : c'est la sequence qui refuse une cle
 * inconnue avant de toucher a quoi que ce soit, et qui ne revele pas l'espace
 * d'une boutique dont le secret est faux.
 */

type Client = SupabaseClient<any, any, any>;

type ResultatAuthentification =
  | { error: string; status: number }
  | { siteId: string; tenantId: string; supabase: Client; cleApiId?: string };

const REPONSE_NON_AUTORISE = { error: "Non autorisé", status: 401 } as const;

/** Resultat du controle commun : `ok` discrimine refus et admis. */
type ResultatControleSite =
  | { ok: true; siteId: string; tenantId: string }
  | { ok: false; error: string; status: number };

/**
 * Controle commun aux deux chemins, apres la resolution de la boutique :
 * archivage, suspension de l'espace, droit d'acces facturation, limite de
 * debit en base, note de presence. Ne rend jamais la cle ni le tenant sans
 * les checks.
 */
async function resoudreSiteAdmis(
  supabase: Client,
  siteId: string,
  endpoint: string,
  options: { autoriserFacturation?: boolean },
): Promise<ResultatControleSite> {
  const { data: site, error: siteError } = await supabase
    .from("sites")
    .select("tenant_id,archived_at,tenant:tenants(status)")
    .eq("id", siteId)
    .maybeSingle();
  if (siteError) {
    console.error("[mgs-api] Impossible de résoudre le tenant du site.", siteError);
    return { ok: false, error: "Service momentanément indisponible", status: 503 };
  }
  if (!site?.tenant_id) {
    return { ok: false, error: "Boutique non rattachée au backend commun", status: 409 };
  }
  if (!sitePeutEtreAuthentifie(site.archived_at ?? null)) {
    return { ok: false, error: "Site désactivé", status: 403 };
  }
  const tenant = Array.isArray(site.tenant) ? site.tenant[0] : site.tenant;
  if (tenant?.status === "suspended") {
    return { ok: false, error: "Espace client suspendu", status: 403 };
  }

  if (!options.autoriserFacturation) {
    const { data: accesBloque, error: erreurAcces } = await supabase.rpc("tenant_access_blocked", {
      p_tenant_id: site.tenant_id,
    });
    if (erreurAcces) {
      console.error("[mgs-api] Impossible de verifier le droit d'acces lie a la facturation.", erreurAcces.message);
      return { ok: false, error: "Service momentanément indisponible", status: 503 };
    }
    if (accesBloque === true) {
      return {
        ok: false,
        error: "Accès suspendu : une facture a dépassé son échéance. Réglez-la ou contactez l’agence pour rétablir l’espace.",
        status: 402,
      };
    }
    if (accesBloque !== false) {
      console.error("[mgs-api] La base a renvoye un statut d'acces illisible.", accesBloque);
      return { ok: false, error: "Service momentanément indisponible", status: 503 };
    }
  }

// La limite de debit est appliquee en base, par `api_requete_admise`. Elle y
  // compte ET inscrit dans une seule transaction, sous verrou consultatif.
  //
  // Elle etait ici en deux requetes distinctes — un `count`, puis un `insert` —
  // donc en deux transactions : dix requetes simultanees d'une meme boutique
  // lisaient toutes les dix le meme compte et passaient toutes les trois pendant
  // que le compteur en affichait zero. Une limite qu'on franchit en parallele
  // n'en est pas une, et celle-ci etait la seule protection contre une boutique
  // qui boucle sur l'API.
  const { data: admis, error: rateError } = await supabase.rpc("api_requete_admise", {
    p_site_id: siteId,
    p_endpoint: endpoint,
  });
  if (rateError) {
    console.error("[mgs-api] Impossible de vérifier la limite de requêtes.", rateError);
    return { ok: false, error: "Service momentanément indisponible", status: 503 };
  }
  if (admis !== true) {
    return { ok: false, error: "Limite de requêtes atteinte", status: 429 };
  }

  // La requete est acceptee : la boutique repond, elle est donc en ligne.
  // Cette note n'existait qu'a cote du heartbeat, que les boutiques
  // n'appellent pas : le tableau de bord declarait hors ligne des sites actifs.
  //
  // L'ecriture elle-meme a disparu du chemin chaud : c'est la base qui decide
  // si la presence est deja recente (voir `lib/site-presence.ts`), et elle ne
  // renvoie `false` que si l'appel echoue — jamais renvoye au client, parce
  // qu'une note d'activite n'a pas de droit de veto sur une reponse acquise.
  await noterPresenceSite(supabase, siteId);

  return { ok: true, siteId, tenantId: site.tenant_id as string };
}

/**
 * Journalise un refus de cle API. La cle elle-meme — la chaine presentee, son
 * prefixe, son empreinte — n'est JAMAIS persistee : seul le motif (forme,
 * inconnue, revoquee, grace ecoulee, inactive) et l'endpoint le sont. Un 401
 * attaquant n'obtient aucun detail ; le journal d'audit garde la raison.
 */
async function journaliserRefusCleApi(
  supabase: Client,
  raison: string,
  endpoint: string,
  cleApiId: string | null,
): Promise<void> {
  await journaliserAction(supabase, "api_key", {
    action: "cle_api_refusee",
    cible: "api_keys",
    cible_id: cleApiId,
    avant: null,
    apres: null,
    detail: { raison, endpoint },
  });
}

/** Chemin `x-api-key` : resolution de la cle, refus sans fuite, controles du site. */
async function authentifierParCleApi(
  requestUrl: URL,
  obtenirClient: () => Client,
  cleBrute: string,
  options: { autoriserFacturation?: boolean },
): Promise<ResultatAuthentification> {
  const endpoint = requestUrl.pathname;

  // Forme avant tout acces a la base : une chaine qui n'a pas l'air d'une
  // cle n'a aucun droit d'y toucher. La construction du client attend la
  // forme validee, comme le chemin legacy.
  if (
    cleBrute.length < LONGUEUR_MINIMALE_CLE ||
    cleBrute.length > LONGUEUR_MAXIMALE_CLE ||
    !cleBrute.startsWith(PREFIXE_CLE_API)
  ) {
    const supabase = obtenirClient();
    await journaliserRefusCleApi(supabase, "format_invalide", endpoint, null);
    return REPONSE_NON_AUTORISE;
  }

  const supabase = obtenirClient();

  const hash = hacherCleApi(cleBrute);
  const { data: ligne, error } = await supabase
    .from("api_keys")
    .select("id,site_id,tenant_id,active,revoked_at,replaced_at,grace_until,key_hash")
    .eq("key_hash", hash)
    .maybeSingle();
  if (error) {
    console.error("[mgs-api] Lecture de la cle API impossible.", error);
    return { error: "Service momentanément indisponible", status: 503 } as const;
  }
  if (!ligne || !verifierCleApi(cleBrute, String(ligne.key_hash))) {
    await journaliserRefusCleApi(supabase, "cle_introuvable", endpoint, null);
    return REPONSE_NON_AUTORISE;
  }

  const etat = evaluerCleApiUtilisable({
    active: ligne.active,
    revoked_at: ligne.revoked_at,
    replaced_at: ligne.replaced_at,
    grace_until: ligne.grace_until,
  });
  if (!etat.utilisable) {
    await journaliserRefusCleApi(supabase, etat.raison, endpoint, String(ligne.id));
    return REPONSE_NON_AUTORISE;
  }

  // Le site et l'espace viennent de la ligne en base, JAMAIS de la requete :
  // une cle du site A ne peut authentifier que le site A.
  const siteId = String(ligne.site_id);
  const admis = await resoudreSiteAdmis(supabase, siteId, endpoint, options);
  if (!admis.ok) return { error: admis.error, status: admis.status } as const;

  // Note d'usage : la seule ecriture ajoutee par ce chemin. best effort, hors
  // du chemin d'echec, sans user-agent ni IP — un compteur et une date.
  await marquerCleApiUtilisee(supabase, String(ligne.id));

  return { siteId: admis.siteId, tenantId: admis.tenantId, supabase, cleApiId: String(ligne.id) } as const;
}

/** Chemin legacy `x-site-key` + `Bearer`, comportement inchange. */
async function authentifierParIdentifiantsSite(
  request: Request,
  requestUrl: URL,
  obtenirClient: () => Client,
  options: { autoriserFacturation?: boolean },
): Promise<ResultatAuthentification> {
  const keyId = request.headers.get("x-site-key");
  const secret = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!keyId || !secret) return REPONSE_NON_AUTORISE;
  // Validation de forme : évite les requêtes malformées et les injections.
  if (keyId.length > 128 || secret.length < 16 || secret.length > 512) {
    return REPONSE_NON_AUTORISE;
  }
  const supabase = obtenirClient();

  const { data: credential, error: credentialError } = await supabase
    .from("site_credentials")
    .select("site_id,secret_hash,revoked_at")
    .eq("key_id", keyId)
    .maybeSingle();
  if (credentialError || !credential || credential.revoked_at) {
    return REPONSE_NON_AUTORISE;
  }

  const suppliedHash = crypto.createHash("sha256").update(secret).digest("hex");
  const storedHash = Buffer.from(credential.secret_hash, "hex");
  const candidateHash = Buffer.from(suppliedHash, "hex");

  let autorise = storedHash.length === candidateHash.length && crypto.timingSafeEqual(candidateHash, storedHash);

  // Rotation de clés : si le secret courant ne correspond pas, on essaie les
  // secrets alternatifs configurés dans MGS_SITE_SECRET_ALTERNATES
  // (liste de hashs SHA-256 séparés par des virgules). Cela permet de faire
  // tourner une clé sans interrompre les sites qui utilisent encore l'ancienne.
  if (!autorise) {
    const alternates = process.env.MGS_SITE_SECRET_ALTERNATES
      ?.split(",")
      .map((h) => h.trim())
      .filter((h) => /^[0-9a-f]{64}$/i.test(h));
    if (alternates) {
      for (const alternate of alternates) {
        const altHash = Buffer.from(alternate, "hex");
        if (
          altHash.length === candidateHash.length &&
          crypto.timingSafeEqual(candidateHash, altHash)
        ) {
          autorise = true;
          break;
        }
      }
    }
  }

  if (!autorise) {
    return REPONSE_NON_AUTORISE;
  }

  const admis = await resoudreSiteAdmis(supabase, String(credential.site_id), requestUrl.pathname, options);
  if (!admis.ok) return { error: admis.error, status: admis.status } as const;
  return { siteId: admis.siteId, tenantId: admis.tenantId, supabase } as const;
}

export async function authenticateSite(
  request: Request,
  options: { autoriserFacturation?: boolean } = {},
) {
  return authentifierRequete(request, options);
}

/**
 * Variante injectable pour les tests : meme logique, client fourni plutot
 * que construit depuis l'environnement. Les routes de production passent par
 * `authenticateSite`, qui ne fournit jamais de client.
 */
export async function authentifierRequete(
  request: Request,
  options: { autoriserFacturation?: boolean } = {},
  client?: Client,
): Promise<ResultatAuthentification> {
  const requestUrl = new URL(request.url);
  if (requestUrl.protocol !== "https:" && requestUrl.hostname !== "localhost") {
    return { error: "Connexion sécurisée requise", status: 400 } as const;
  }

  const obtenirClient = () => client ?? getAdminClient();

  // Si les deux methodes sont presentees, la cle API produit prime : elle
  // est la plus recente et la plus restrictive. Documente dans
  // docs/acces-api-v1.md.
  const cleApi = request.headers.get("x-api-key");
  if (cleApi !== null) {
    return authentifierParCleApi(requestUrl, obtenirClient, cleApi, options);
  }

  return authentifierParIdentifiantsSite(request, requestUrl, obtenirClient, options);
}
