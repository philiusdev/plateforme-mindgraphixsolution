import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase-admin";
import { siteEstEnLigne } from "@/lib/site-presence";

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
// `lib/site-presence.ts`, comme le tableau de bord. Deux durees differentes
// feraient dire « degrade » a la sonde ce que le tableau de bord appelle
// « en ligne », ou l'inverse.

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

  // 4. Les sites appellent-ils reellement l'API ?
  // `last_seen_at` est rafraichi par `authenticateSite` a chaque requete site
  // reussie : c'est la preuve de vie, pas un battement de coeur facultatif.
  const { data: sites, error: erreurSites } = await supabase
    .from("sites")
    .select("id,last_seen_at")
    .limit(200);
  const liste = sites ?? [];
  const maintenant = Date.now();
  const horsLigne = liste.filter((site) => !siteEstEnLigne(site.last_seen_at, maintenant)).length;
  const sitesHorsLigne = erreurSites ? null : horsLigne;
  verifications.push({
    nom: "sites joignables",
    // Un site muet n'est pas une panne de la plateforme : on le signale sans
    // mettre la sonde en echec, sinon le moindre site arrete ferait tomber la
    // page d'etat sans raison.
    ok: erreurSites ? false : horsLigne === 0,
    bloquant: false,
    detail: erreurSites ? "lecture impossible" : horsLigne ? `${horsLigne} sans appel recent` : undefined,
  });

  const enPanne = verifications.filter((v) => !v.ok && v.bloquant);
  const sitesMuets = sitesHorsLigne !== null && sitesHorsLigne > 0;
  const statut = enPanne.length > 0 ? "hs" : verifications.some((v) => !v.ok) || sitesMuets ? "degrade" : "ok";

  return NextResponse.json(
    {
      status: statut,
      duree_ms: Date.now() - depart,
      sites: sitesHorsLigne === null ? null : { total: liste.length, hors_ligne: horsLigne },
      verifications,
    },
    // Une sonde « degradee » reste un HTTP 200 : la plateforme sert, ce sont les
    // sites connectes qui ne donnent pas signe de vie.
    { status: statut === "hs" ? 503 : 200 },
  );
}
