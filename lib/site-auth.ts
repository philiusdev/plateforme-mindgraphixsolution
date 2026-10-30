import crypto from "node:crypto";
import { getAdminClient } from "./supabase-admin";
import { noterPresenceSite } from "./site-presence";
import { sitePeutEtreAuthentifie } from "./site-archive-policy";

/**
 * Authentification d'une requete de boutique : la porte la plus chaude de la
 * plateforme.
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
 * Detail des quatre appels, dans l'ordre ou ils partent :
 *
 *   1. `select` sur `site_credentials`, une ligne, index unique sur `key_id` ;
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
export async function authenticateSite(
  request: Request,
  options: { autoriserFacturation?: boolean } = {},
) {
  const requestUrl = new URL(request.url);
  if (requestUrl.protocol !== "https:" && requestUrl.hostname !== "localhost") {
    return { error: "Connexion sécurisée requise", status: 400 } as const;
  }
  const keyId = request.headers.get("x-site-key");
  const secret = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!keyId || !secret) return { error: "Non autorisé", status: 401 } as const;
  // Validation de forme : évite les requêtes malformées et les injections.
  if (keyId.length > 128 || secret.length < 16 || secret.length > 512) {
    return { error: "Non autorisé", status: 401 } as const;
  }

  const supabase = getAdminClient();
  const { data: credential, error: credentialError } = await supabase
    .from("site_credentials")
    .select("site_id,secret_hash,revoked_at")
    .eq("key_id", keyId)
    .maybeSingle();
  if (credentialError || !credential || credential.revoked_at) {
    return { error: "Non autorisé", status: 401 } as const;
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
    return { error: "Non autorisé", status: 401 } as const;
  }

  const { data: site, error: siteError } = await supabase
    .from("sites")
    .select("tenant_id,archived_at,tenant:tenants(status)")
    .eq("id", credential.site_id)
    .maybeSingle();
  if (siteError) {
    console.error("[mgs-api] Impossible de résoudre le tenant du site.", siteError);
    return { error: "Service momentanément indisponible", status: 503 } as const;
  }
  if (!site?.tenant_id) {
    return { error: "Boutique non rattachée au backend commun", status: 409 } as const;
  }
  if (!sitePeutEtreAuthentifie(site.archived_at ?? null)) {
    return { error: "Site désactivé", status: 403 } as const;
  }
  const tenant = Array.isArray(site.tenant) ? site.tenant[0] : site.tenant;
  if (tenant?.status === "suspended") {
    return { error: "Espace client suspendu", status: 403 } as const;
  }

  if (!options.autoriserFacturation) {
    const { data: accesBloque, error: erreurAcces } = await supabase.rpc("tenant_access_blocked", {
      p_tenant_id: site.tenant_id,
    });
    if (erreurAcces) {
      console.error("[mgs-api] Impossible de verifier le droit d'acces lie a la facturation.", erreurAcces.message);
      return { error: "Service momentanément indisponible", status: 503 } as const;
    }
    if (accesBloque === true) {
      return {
        error: "Accès suspendu : une facture a dépassé son échéance. Réglez-la ou contactez l’agence pour rétablir l’espace.",
        status: 402,
      } as const;
    }
    if (accesBloque !== false) {
      console.error("[mgs-api] La base a renvoye un statut d'acces illisible.", accesBloque);
      return { error: "Service momentanément indisponible", status: 503 } as const;
    }
  }

  const endpoint = requestUrl.pathname;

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
    p_site_id: credential.site_id,
    p_endpoint: endpoint,
  });
  if (rateError) {
    console.error("[mgs-api] Impossible de vérifier la limite de requêtes.", rateError);
    return { error: "Service momentanément indisponible", status: 503 } as const;
  }
  if (admis !== true) {
    return { error: "Limite de requêtes atteinte", status: 429 } as const;
  }

  // La requete est acceptee : la boutique repond, elle est donc en ligne.
  // Cette note n'existait qu'a cote du heartbeat, que les boutiques
  // n'appellent pas : le tableau de bord declarait hors ligne des sites actifs.
  //
  // L'ecriture elle-meme a disparu du chemin chaud : c'est la base qui decide
  // si la presence est deja recente (voir `lib/site-presence.ts`), et elle ne
  // renvoie `false` que si l'appel echoue — jamais renvoye au client, parce
  // qu'une note d'activite n'a pas de droit de veto sur une reponse acquise.
  await noterPresenceSite(supabase, credential.site_id);

  return { siteId: credential.site_id, tenantId: site.tenant_id, supabase } as const;
}
