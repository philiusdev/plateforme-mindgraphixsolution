import { NextResponse } from "next/server";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { masquerValeursAudit } from "@/lib/admin-audit-redaction";
import {
  PAGE_MAX_JOURNAL,
  assainirFuitesAudit,
  borneBasseJour,
  echapperRechercheLike,
  lendemainDe,
  schemaFiltresJournal,
} from "@/lib/admin-journal-lecture";

/**
 * Lecture du journal d'administration : qui a fait quoi, quand, et ce que cela
 * a change.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CETTE ROUTE COMBLE
 * ---------------------------------------------------------------------------
 * `admin_audit_log` existe et s'ecrit depuis la migration 202610020001, a
 * travers l'unique porte `journaliser_action()`. Personne ne pouvait la lire :
 * la question « qui a suspendu cet espace en mars ? » demandait un acces SQL.
 * Cette route est l'ecran de cette question.
 *
 * ---------------------------------------------------------------------------
 * `avant` ET `apres` SONT DANS LA REPONSE, PAS SEULEMENT L'ACTION
 * ---------------------------------------------------------------------------
 * `facture_payee` ne dit pas ce que la facture valait avant, alors que c'est
 * la question qu'on posera. Les deux etats voyagent donc avec la ligne, et
 * c'est l'ecran qui les met en diff. Les couper de la reponse obligerait le
 * navigateur a refaire une lecture par ligne pour reconstituer un changement :
 * vingt allers-retours pour une page.
 *
 * ---------------------------------------------------------------------------
 * CETTE ROUTE NE LIT QUE, ET NE PEUT PAS ECRIRE
 * ---------------------------------------------------------------------------
 * Elle n'exporte qu'une methode utile : `GET`. Les autres (`POST`, `PUT`,
 * `PATCH`, `DELETE`) renvoient un 405 explicite avec `Allow: GET` : la seule
 * porte d'ecriture du journal est `journaliser_action()`, en base, et
 * elle n'accepte qu'un acteur, une action et une cible. Une route qui permettrait
 * d'ecrire dans le journal depuis la console pourrait etre appelee pour
 * fabriquer des traces — c'est-a-dire des alibis.
 *
 * Elle ne journalise pas ses propres lectures, non plus : un journal rempli de
 * consultations cesse d'etre lisible le jour ou l'on a besoin de le lire, et
 * `lib/admin-journal.ts` pose deja cette regle pour toute la plateforme.
 *
 * ---------------------------------------------------------------------------
 * LE NIVEAU DEMANDE EST `lecture`
 * ---------------------------------------------------------------------------
 * Un comptable qui surveille l'encaissement doit pouvoir voir qui a encaisse.
 * Il n'a rien a voir avec le droit de le faire, et lui cacher la reponse
 * l'obligerait a demander l'information a quelqu'un d'autre — c'est-a-dire a
 * la perdre.
 */

/**
 * Bornes et schema de filtrage : `lib/admin-journal-lecture.ts`.
 *
 * Vingt lignes par page suffisent a un ecran de console, cent est le maximum
 * qu'un appel accepte, et la page ne peut pas depasser mille. Au-dela, la
 * requete `offset` parcourt un index pour rien et l'annonce de `pages` n'a
 * plus de sens : la page demandee est refusee (400), jamais plafonnee en
 * silence.
 *
 * Pagination keyset (curseur `at,id`) : REPORTEE, et voici pourquoi. Le
 * composant consomme un contrat numerote (`page`, `pages`, `total`, boutons
 * « page N ») ; un keyset n'a pas de numero de page stable et ne peut pas
 * produire de total. Le faire proprement imposerait un nouveau parametre
 * `curseur`, la suppression de `pages` et `total`, et une refonte de l'ecran —
 * pour un gain d'offset nul dans l'usage reel : le journal se consulte par
 * periodes, et `at` est indexe. Le contrat offset reste, borne par
 * `PAGE_MAX_JOURNAL`. Si un jour le journal exige le keyset, il faudra
 * changer le contrat ET le composant ensemble, pas l'un sans l'autre.
 */

/** Parametre d'URL non vide, ou `undefined` pour « rien demande ». */
function parametre(url: URL, cle: string): string | undefined {
  const valeur = url.searchParams.get(cle)?.trim();
  return valeur ? valeur : undefined;
}

/**
 * Le lendemain, en UTC — le meme raisonnement que la file des demandes de
 * l'agence, applique a `admin_audit_log.at` :
 *
 *   - une date sans heure envoyee a un `timestamptz` serait comparee en UTC,
 *     ce qui reculerait la periode d'un jour pour qui ne pense pas en UTC ;
 *   - la borne haute est EXCLUSIVE, sinon « du 1er au 5 » compterait six
 *     journees en comptant la derniere deux fois.
 *
 * Le journal n'a pas de fuseau : `at` est ce que Postgres a ecrit. Les bornes
 * (`borneBasseJour`, `lendemainDe`) vivent dans `lib/admin-journal-lecture.ts`,
 * aupres du schema qui valide les dates : l'ecran affiche en Africa/Ouagadougou,
 * mais la requete est posee en UTC des deux cotes.
 */
function objetAudit(valeur: unknown): Record<string, unknown> | null {
  return valeur && typeof valeur === "object" && !Array.isArray(valeur)
    ? valeur as Record<string, unknown>
    : null;
}

/**
 * Le nom lisible d'une cible, tire de ce que l'evenement a enregistre.
 *
 * Une valeur egale a la sentinelle de masquage est ignoree : la prendre pour
 * un nom afficherait « [valeur masquée] » en toutes lettres dans la colonne
 * « cible », ce qui n'est pas une information.
 */
function nomDansAudit(...valeurs: unknown[]): string | null {
  const cles = ["site_name", "tenant_name", "name", "title", "subject", "number", "email", "slug", "code", "url", "path"];
  for (const valeur of valeurs) {
    const objet = objetAudit(valeur);
    if (!objet) continue;
    for (const cle of cles) {
      const nom = objet[cle];
      if (typeof nom === "string" && nom.trim() && nom.trim() !== "[valeur masquée]") return nom.trim();
    }
  }
  return null;
}

const NOMS_CIBLES_FIXES: Record<string, string> = {
  agency_settings: "Réglages de l’agence",
  billing_settings: "Réglages de facturation",
  agency_site_content: "Contenu du site de l’agence",
};

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "audit.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = schemaFiltresJournal.safeParse({
    id: parametre(url, "id"),
    acteur: parametre(url, "acteur"),
    cible: parametre(url, "cible"),
    action: parametre(url, "action"),
    q: parametre(url, "q"),
    depuis: parametre(url, "depuis"),
    jusqua: parametre(url, "jusqua"),
    page: parametre(url, "page"),
    taille: parametre(url, "taille"),
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Filtres invalides." },
      { status: 400 },
    );
  }
  const filtres = parsed.data;

  const debut = (filtres.page - 1) * filtres.taille;
  const admin = getAdminClient();
  let requete = admin
    .from("admin_audit_log")
    // `count: "planned"` lit le plan de la requete sans l'executer. Le journal
    // ne se purge pas — c'est une piece comptable — donc un `count(*)` exact
    // deviendrait de plus en plus cher, et il est relu a chaque changement de
    // page et a chaque filtre. Le plan est gratuit ; il borne l'annonce et
    // `total_exact` dit a l'ecran de ne pas la prendre pour un compte.
    .select("id,at,acteur,action,cible,cible_id,avant,apres,detail", { count: "planned" });

  // `.eq` sur `acteur` et sur `cible` : les index `(acteur, at desc)` et
  // `(cible, at desc)` couvrent exactement ces deux colonnes, donc le filtre ne
  // coute rien de plus que la lecture.
  //
  // Le predicat n'est pose QUE si le filtre existe. Ecrire `.eq("acteur", null)`
  // sans filtre ne veut pas dire « pas de filtre » : ca veut dire
  // `acteur = null`, et comme la colonne est `not null` la reponse serait
  // vide. Une absence de filtre traduite en predicat est le genre de faute qui
  // ne se voit qu'a l'usage : l'ecran affiche un journal vide et l'operateur
  // croit que tout l'historique a disparu. Si le filtre est presente, on
  // compare la chaine entiere, pas sa versionatee : c'est une adresse, pas un
  // fragment — la casse et les espaces autour sont traits plus haut.
  if (filtres.id !== undefined) {
    requete = requete.eq("id", filtres.id);
  }
  if (filtres.acteur) {
    requete = requete.eq("acteur", filtres.acteur);
  }
  if (filtres.cible) {
    requete = requete.eq("cible", filtres.cible);
  }

  // `action` est un fragment, pas une valeur : les verbes sont des phrases
  // libres (« creer une prestation », `reglement_abonnement_modifie`), donc
  // aucun operateur ne peut deviner la valeur exacte. La colonne n'a pas
  // d'index — le poser se ferait par migration (pg_trgm + GIN), hors de ce
  // lot et non appliquee — et le cout suit la PERIODE demandee, parce que
  // `at` est indexe et borne le parcours avant que le filtre ne s'applique.
  // D'ou la consequence assumee : un filtre sur `action` sans borne de dates
  // est la seule requete de cette route qui peut devenir couteuse, et l'ecran
  // en propose la periode.
  if (filtres.action) {
    requete = requete.ilike("action", `%${echapperRechercheLike(filtres.action)}%`);
  }

  // Recherche libre sur `action`, `cible` et `acteur` : un `or=` unique,
  // construit cote serveur — jamais de filtrage cote client, jamais de
  // chargement massif dans le navigateur. La requete s'appuie sur les
  // colonnes existantes et leurs index `at desc` ; comme pour `action`,
  // les `ilike` en `%...%` ne peuvent pas utiliser les index btree
  // `(acteur, at desc)` et `(cible, at desc)` — seul un trigramme le
  // pourrait, et il serait pose par migration, hors de ce lot. La recherche
  // libre se combine donc de preference avec une periode : c'est la borne de
  // `at` qui limite le parcours. Le motif est neutralise par
  // `echapperRechercheLike` (jokers LIKE et caracteres structurels d'un
  // `or=`), la chaine entiere voyage, rien n'est interpole tel quel.
  if (filtres.q) {
    const motif = `%${echapperRechercheLike(filtres.q)}%`;
    requete = requete.or(
      `action.ilike.${motif},cible.ilike.${motif},acteur.ilike.${motif}`,
    );
  }

  if (filtres.depuis) requete = requete.gte("at", borneBasseJour(filtres.depuis));
  if (filtres.jusqua) requete = requete.lt("at", borneBasseJour(lendemainDe(filtres.jusqua)));

  const { data, error, count } = await requete
    // Antechronologique : ce qu'on cherche d'abord, c'est « qu'a-t-on fait ces
    // derniers jours ». `id` departage les egalites, et c'est indispensable :
    // `at` est un `timestamptz` au meme instant pour plusieurs entrees
    // possibles, et sans departage une table se reordonne d'une requete a
    // l'autre — donc une ligne change de page sous les yeux du lecteur.
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .range(debut, debut + filtres.taille - 1);
  if (error) {
    console.error("[mgs-admin] Journal d'administration illisible.");
    return NextResponse.json(
      { error: "Le journal est momentanément indisponible." },
      { status: 503 },
    );
  }

  const entreesBrutes = ((data ?? []) as {
    id: number;
    at: string;
    acteur: string;
    action: string;
    cible: string;
    cible_id: string | null;
    avant: unknown;
    apres: unknown;
    detail: unknown;
  }[]).map((entree) => ({
    ...entree,
    avant: masquerValeursAudit(entree.avant),
    apres: masquerValeursAudit(entree.apres),
    detail: masquerValeursAudit(entree.detail),
  }));
  const nomsCibles = new Map<string, string>();
  const idsTenant = new Set<string>();
  for (const entree of entreesBrutes) {
    if (entree.cible_id) {
      const nom = nomDansAudit(entree.detail, entree.apres, entree.avant);
      if (nom) nomsCibles.set(`${entree.cible}:${entree.cible_id}`, nom);
      if (entree.cible === "tenants") idsTenant.add(entree.cible_id);
      if (entree.cible === "billing_subscription") idsTenant.add(entree.cible_id);
      if (entree.cible === "platform_admins") {
        nomsCibles.set(`${entree.cible}:${entree.cible_id}`, entree.cible_id);
      }
    }
    for (const valeur of [entree.apres, entree.avant]) {
      const tenantId = objetAudit(valeur)?.tenant_id;
      if (typeof tenantId === "string") idsTenant.add(tenantId);
    }
    const tenantDansDetail = objetAudit(entree.detail)?.tenant_id;
    if (typeof tenantDansDetail === "string") idsTenant.add(tenantDansDetail);
    if (entree.cible_id && NOMS_CIBLES_FIXES[entree.cible]) {
      nomsCibles.set(`${entree.cible}:${entree.cible_id}`, NOMS_CIBLES_FIXES[entree.cible]);
    }
    if (entree.cible.startsWith("storage.") && entree.cible_id) {
      nomsCibles.set(`${entree.cible}:${entree.cible_id}`, entree.cible_id);
    }
  }

  const nomsTenants = new Map<string, string>();
  if (idsTenant.size > 0) {
    const { data: tenants, error: erreurTenants } = await admin
      .from("tenants")
      .select("id,name,slug")
      .in("id", [...idsTenant]);
    if (erreurTenants) {
      console.error("[mgs-admin] Résolution des noms d’espaces du journal impossible.", erreurTenants.message);
    } else {
      for (const tenant of tenants ?? []) {
        if (typeof tenant.id === "string" && typeof tenant.name === "string") {
          nomsTenants.set(tenant.id, tenant.name);
          const cle = `tenants:${tenant.id}`;
          if (!nomsCibles.has(cle)) nomsCibles.set(cle, tenant.name);
        }
      }
    }
  }

  for (const entree of entreesBrutes) {
    const cle = `${entree.cible}:${entree.cible_id ?? ""}`;
    if (nomsCibles.has(cle)) continue;
    const etat = objetAudit(entree.apres) ?? objetAudit(entree.avant);
    const tenantId = etat?.tenant_id;
    if (typeof tenantId === "string") {
      const nomTenant = nomsTenants.get(tenantId);
      if (nomTenant) {
        const nomDocument = nomDansAudit(entree.detail, entree.apres, entree.avant);
        nomsCibles.set(cle, nomDocument ? `${nomDocument} · ${nomTenant}` : nomTenant);
      }
    }
  }

  // Suffixe nommant l'espace pour les appartenances : « nom du membre · espace ».
  // Hors de la boucle principale (et non niche dedans) : elle y etait, en
  // O(n^2), et masquait la lecture de cette regle.
  for (const entree of entreesBrutes) {
    if (entree.cible !== "tenant_membership" || !entree.cible_id) continue;
    const nomMembre = nomsCibles.get(`tenant_membership:${entree.cible_id}`);
    const tenantId = objetAudit(entree.detail)?.tenant_id ??
      objetAudit(entree.apres)?.tenant_id ??
      objetAudit(entree.avant)?.tenant_id;
    const nomTenant = typeof tenantId === "string" ? nomsTenants.get(tenantId) : null;
    if (nomMembre && nomTenant) {
      nomsCibles.set(`tenant_membership:${entree.cible_id}`, `${nomMembre} · ${nomTenant}`);
    } else if (nomTenant) {
      nomsCibles.set(`tenant_membership:${entree.cible_id}`, `Membre · ${nomTenant}`);
    }
  }

  const idsSites = [...new Set(
    entreesBrutes
      .filter((entree) =>
        (entree.cible === "sites" || entree.cible === "site_credentials") &&
        entree.cible_id &&
        !nomsCibles.has(`${entree.cible}:${entree.cible_id}`),
      )
      .flatMap((entree) => entree.cible_id ? [entree.cible_id] : []),
  )];
  if (idsSites.length > 0) {
    const { data: sites, error: erreurSites } = await admin
      .from("sites")
      .select("id,name")
      .in("id", idsSites);
    if (erreurSites) {
      console.error("[mgs-admin] Résolution des noms de sites du journal impossible.", erreurSites.message);
    } else {
      for (const site of sites ?? []) {
        if (typeof site.id === "string" && typeof site.name === "string") {
          nomsCibles.set(`sites:${site.id}`, site.name);
          nomsCibles.set(`site_credentials:${site.id}`, site.name);
        }
      }
    }
  }

  const sourcesLibelles = [
    { cible: "lead", table: "leads", colonnes: "id,name", champs: ["name"] },
    { cible: "leads", table: "leads", colonnes: "id,name", champs: ["name"] },
    { cible: "tickets", table: "tickets", colonnes: "id,subject", champs: ["subject"] },
    { cible: "announcement", table: "announcements", colonnes: "id,title", champs: ["title"] },
    { cible: "agency_offer", table: "agency_offers", colonnes: "id,title", champs: ["title"] },
    { cible: "agency_services", table: "agency_services", colonnes: "id,title", champs: ["title"] },
    { cible: "billing_plans", table: "billing_plans", colonnes: "id,name", champs: ["name"] },
    { cible: "billing_invoice", table: "billing_invoices", colonnes: "id,number", champs: ["number"] },
    { cible: "agency_invoices", table: "agency_invoices", colonnes: "id,number", champs: ["number"] },
    { cible: "agency_quotes", table: "agency_quotes", colonnes: "id,number", champs: ["number"] },
    { cible: "agency_requests", table: "agency_requests", colonnes: "id,subject", champs: ["subject"] },
    { cible: "billing_subscription", table: "billing_subscriptions", colonnes: "id,tenant:tenants(name)", champs: [] },
  ] as const;
  await Promise.all(sourcesLibelles.map(async (source) => {
    const ids = [...new Set(
      entreesBrutes
        .filter((entree) =>
          entree.cible === source.cible &&
          entree.cible_id &&
          !nomsCibles.has(`${entree.cible}:${entree.cible_id}`),
        )
        .flatMap((entree) => entree.cible_id ? [entree.cible_id] : []),
    )];
    if (ids.length === 0) return;
    const { data: lignes, error: erreurLibelles } = await admin
      .from(source.table)
      .select(source.colonnes)
      .in("id", ids);
    if (erreurLibelles) {
      console.error("[mgs-admin] Résolution d’une cible du journal impossible.", {
        cible: source.cible,
        erreur: erreurLibelles.message,
      });
      return;
    }
    for (const ligne of lignes ?? []) {
      if (typeof ligne.id !== "string") continue;
      const relationTenant = Object.getOwnPropertyDescriptor(ligne, "tenant")?.value;
      const tenantLie = Array.isArray(relationTenant) ? relationTenant[0] : relationTenant;
      const nom = source.cible === "billing_subscription"
        ? objetAudit(tenantLie)?.name
        : source.champs
          .map((champ) => Object.getOwnPropertyDescriptor(ligne, champ)?.value)
          .find((valeur): valeur is string => typeof valeur === "string" && Boolean(valeur.trim()));
      if (typeof nom === "string" && nom.trim()) {
        nomsCibles.set(`${source.cible}:${ligne.id}`, nom.trim());
      }
    }
  }));

  const entrees = entreesBrutes.map((entree) => ({
    ...entree,
    cible_nom: entree.cible_id
      ? nomsCibles.get(`${entree.cible}:${entree.cible_id}`) ?? null
      : null,
  }));

  // `count` vaut `null` quand PostgREST n'a pas su borner l'annonce. Le repli
  // sur la taille de la page est donc le pire cas, et il reste borne : afficher
  // « au moins N » vaut mieux qu'inventer un total que personne n'a compte.
  const total = count ?? entrees.length;
  // Le nombre de pages est plafonne a la borne acceptee par `page`, parce que
  // `pages` est ce que l'ecran propose de parcourir : annoncer des pages au-dela
  // de `PAGE_MAX_JOURNAL` menerait a un 400 sur un clic parfaitement normal.
  // Plafonner donne une fin de parcours au lieu d'une erreur, et le journal est
  // de toute facon consulte par periodes.
  const pages = Math.min(PAGE_MAX_JOURNAL, Math.max(1, Math.ceil(total / filtres.taille)));

  const charge = {
    entrees,
    pagination: {
      page: filtres.page,
      taille: filtres.taille,
      total,
      pages,
      // La meme signature de tri que les autres listes de la console, pour que
      // l'ecran puisse l'afficher et qu'un test puisse s'y accrocher.
      tri: "at_desc,id_desc" as const,
      // `true` signifie « `total` est un compte exact » ; `false` signifie
      // « `total` est la borne du plan de requete, ou le repli sur la taille de
      // la page ». Meme sens que `total_exact` dans
      // `app/api/admin/agency/requests` : le nom dit ce qu'il est, et l'ecran
      // en deduit « au moins N » quand c'est faux.
      //
      // `count: "planned"` ne compte RIEN : PostgREST lit le nombre de lignes
      // prevu par le plan, qui majore souvent la realite. Annoncer ce nombre
      // comme exact serait le pire des mensonges — il ferait foi en justice, et
      // dans le mauvais sens, vers un nombre superieur au reel. Donc c'est
      // `false` par construction, sans dependre de `count` : la seule maniere
      // d'obtenir un total exact ici serait un `count(*)` sur une table qui ne
      // se purge pas, et c'est un cout qu'on refuse de payer a chaque page
      // consultee.
      total_exact: false,
      ...(filtres.id !== undefined || filtres.acteur || filtres.cible || filtres.action || filtres.q || filtres.depuis || filtres.jusqua
        ? {
            filtre: {
              id: filtres.id ?? null,
              acteur: filtres.acteur ?? null,
              cible: filtres.cible ?? null,
              action: filtres.action ?? null,
              q: filtres.q ?? null,
              depuis: filtres.depuis ?? null,
              jusqua: filtres.jusqua ?? null,
            },
          }
        : {}),
    },
  };

  // Verification de la charge utile AVANT qu'elle ne sorte : le masquage par
  // cle a eu lieu a l'ecriture puis par entree plus haut. Cette passe attrape
  // ce qui aurait survecu — une cle sensible dont la valeur n'est pas la
  // sentinelle, ou un secret technique nu sous une cle neutre (un JWT colle
  // dans une note) — et le remplace par la sentinelle. Le client ne recoit
  // jamais le chemin du champ trouve : il saurait ainsi ou se trouvait le
  // secret, ce qui n'est pas a lui de savoir. Seul le serveur le sait, donc
  // le seul a pouvoir enqueter.
  const assaini = assainirFuitesAudit(charge);
  if (assaini.fuites.length > 0) {
    console.error("[mgs-admin] Champ technique sensible masque a la lecture du journal.", {
      id: filtres.id ?? null,
      fuites: assaini.fuites,
    });
  }
  return NextResponse.json(assaini.valeur);
}

/**
 * 405 — le journal ne repond a aucune methode d'ecriture.
 *
 * Le fichier n'exporte que `GET` : Next.js renvoie deja 405 pour le reste.
 * Ces exports rendent le refus EXPLICITE et testable — avec `Allow: GET` —
 * plutot que de laisser a Next le soin de le produire en implicite. Une
 * lecture qui accepterait une ecriture serait une fabrique d'alibis.
 */
function reponseLectureSeule(): NextResponse {
  return NextResponse.json(
    { error: "Le journal est en lecture seule : seule la méthode GET est acceptée." },
    { status: 405, headers: { Allow: "GET" } },
  );
}

export function POST() {
  return reponseLectureSeule();
}

export function PUT() {
  return reponseLectureSeule();
}

export function PATCH() {
  return reponseLectureSeule();
}

export function DELETE() {
  return reponseLectureSeule();
}
