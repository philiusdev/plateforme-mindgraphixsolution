import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase-admin";
import { siteEstActif, DUREE_VALIDITE_PROBE_MS } from "@/lib/site-availability";

// Une sonde de sante qui repond toujours « ok » ne sert a rien : elle rassure
// au moment precis ou la panne est en cours. Celle-ci teste reellement la base,
// les tables attendues et la freshness des sites, et distingue « service
// degrade » de « service tombe ».
//
// Volontairement sans authentification, comme toute sonde. Elle ne renvoie
// donc aucune donnee sensible : ni adresse, ni cle, ni nom de site.

/** Derniere migration attendue. Si la base est en dessous, le deploiement est incomplet. */
const DERNIERE_MIGRATION_ATTENDUE = "202609290014";

const TABLE_SANTE = [
  "tenants",
  "sites",
  "site_credentials",
  "tenant_memberships",
  "platform_admins",
  "billing_plans",
  "billing_subscriptions",
] as const;

// La fenetre de fraicheur n'est pas ecrite ici : elle vient de
// `lib/site-availability.ts`, comme le tableau de bord. Deux durees differentes
// feraient dire « degrade » a la sonde ce que le tableau de bord appelle
// « en service », ou l'inverse.

export const dynamic = "force-dynamic";

export async function GET() {
  const depart = Date.now();
  const supabase = getAdminClient();
  // `bloquant` distingue une panne reelle d'un diagnostic qu'on n'a pas reussi a
  // faire. Seul un controle bloquant peut mettre le service en « hs » : une sonde
  // qui tombe en panne parce que sa loupe est cassee alerte a chaque coup, et une
  // alerte permanente finit par etre ignoree.
  const verifications: { nom: string; ok: boolean; detail?: string; bloquant: boolean }[] = [];

  // 1. La base repond-elle ?
  const { error: erreurBase } = await supabase.rpc("user_id_par_email", { p_email: "sonde@exemple.invalid" });
  const baseJoignable = !erreurBase;
  verifications.push({
    nom: "base de donnees",
    ok: baseJoignable,
    bloquant: true,
    detail: baseJoignable ? undefined : "la base ne repond pas",
  });

  // Sans base, inutile de continuer : tout le reste serait faux.
  if (!baseJoignable) {
    return NextResponse.json(
      { status: "hs", duree_ms: Date.now() - depart, verifications },
      { status: 503 },
    );
  }

  // 2. Les tables attendues existent-elles toutes ?
  // `information_schema` reste lisible meme quand une table manque : c'est la
  // seule maniere de diagnostiquer une migration partielle.
  //
  // Comme `derniere_migration`, cette fonction renvoie une table, donc supabase-js
  // la rend sous forme de liste. La lire comme un objet donnait toujours
  // « aucune manquante » : ce controle affirmait une reussite sans avoir rien
  // verifie, y compris en presence d'une table absente.
  const { data: tables, error: erreurTables } = await supabase.rpc("table_manquante", { p_tables: TABLE_SANTE.join(",") });
  const manquantes = ((tables as { manquantes?: string }[] | null)?.[0]?.manquantes ?? "").trim();
  const nbManquantes = manquantes ? manquantes.split(",").length : 0;
  verifications.push({
    nom: "tables",
    ok: nbManquantes === 0,
    bloquant: true,
    detail: nbManquantes
      ? `${nbManquantes} manquante(s) : ${manquantes}`
      : erreurTables
        ? `verification impossible : ${erreurTables.message}`
        : undefined,
  });

  // 3. La base est-elle a jour des migrations ?
  // Information de coherence, pas panne : une base en retard n'empeche pas de
  // servir. Le controle reste affiche pour etre vu, mais ne fait pas basculer le
  // statut global.
  //
  // `derniere_migration()` renvoie une fonction scalaire, mais supabase-js
  // execute toujours en POST et rend la colonne sous forme de LISTE. Lire
  // `data.version` renvoyait donc toujours `undefined`, et la sonde annoncait
  // « aucune version » alors que la base etait a jour. Le cast TypeScript
  // rendait l'erreur invisible : il affirmait un objet la ou il y a un tableau.
  const { data: versions, error: erreurMigration } = await supabase.rpc("derniere_migration");
  const derniere = (versions as { version?: string }[] | null)?.[0]?.version ?? null;
  const aJour = Boolean(derniere && derniere >= DERNIERE_MIGRATION_ATTENDUE);
  verifications.push({
    nom: "migrations",
    ok: aJour,
    bloquant: false,
    detail: aJour
      ? undefined
      : erreurMigration
        ? `version non lisible : ${erreurMigration.message}`
        : `base en ${derniere || "aucune version"}, ${DERNIERE_MIGRATION_ATTENDUE} attendue`,
  });

  // 4. Les boutiques repondent-elles reellement ?
  //
  // La sonde ne lance pas de test : un test peut mettre 8 secondes par boutique,
  // et une page d'etat qui met 16 secondes a repondre ne sert a rien pendant un
  // incident. Elle lit le resultat du dernier test enregistre par la console
  // (migration 202609290013), et se contente de dire quand il est trop vieux.
  //
  // Elle ne confond plus activite et disponibilite : `joignable` vient du test de
  // l'adresse publique, `inactif` d'un absence d'appel recent. Une boutique sans
  // visite n'est pas une panne, et n'est plus signalee comme telle.
  const { data: sites, error: erreurSites } = await supabase
    .from("sites")
    .select("id,url,probed_at,reachable,last_seen_at")
    .limit(200);
  const liste = sites ?? [];
  const maintenant = Date.now();
  const injoignables = liste.filter((site) => site.reachable === false).length;
  const inconnus = liste.filter((site) => site.reachable === null).length;
  const sansVisite = liste.filter((site) => site.reachable === true && !siteEstActif(site.last_seen_at, maintenant)).length;
  const testPerime = liste.some(
    (site) => site.url && (!site.probed_at || maintenant - Date.parse(site.probed_at) > DUREE_VALIDITE_PROBE_MS),
  );
  const sitesHorsLigne = erreurSites ? null : injoignables;
  verifications.push({
    nom: "boutiques joignables",
    // Une boutique qui ne repond pas n'est pas la panne de la plateforme, mais
    // c'est la seule information de cette page qui concerne un client reel. Elle
    // est donc signalee, sans mettre la sonde en echec.
    ok: erreurSites ? false : injoignables === 0 && inconnus === 0,
    bloquant: false,
    detail: erreurSites
      ? "lecture impossible"
      : injoignables || inconnus
        ? [
            injoignables ? `${injoignables} injoignable(s)` : null,
            inconnus ? `${inconnus} sans adresse connue` : null,
            testPerime ? "test a renouveler" : null,
          ]
            .filter(Boolean)
            .join(", ")
        : undefined,
  });

  const enPanne = verifications.filter((v) => !v.ok && v.bloquant);
  const sitesMuets = sansVisite > 0 || injoignables > 0;
  const statut = enPanne.length > 0 ? "hs" : verifications.some((v) => !v.ok) || sitesMuets ? "degrade" : "ok";

  return NextResponse.json(
    {
      status: statut,
      duree_ms: Date.now() - depart,
      sites: sitesHorsLigne === null
        ? null
        : { total: liste.length, injoignables, sans_adresse: inconnus, en_attente_de_visite: sansVisite },
      verifications,
    },
    // Une sonde « degradee » reste un HTTP 200 : la plateforme sert, ce sont les
    // boutiques qui ne repondent pas ou n'ont pas de visiteur.
    { status: statut === "hs" ? 503 : 200 },
  );
}
