import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase-admin";
import { siteEstActif, FENETRE_ACTIVITE_MS, DUREE_VALIDITE_PROBE_MS } from "@/lib/site-availability";
import {
  statutSante,
  codeHttpSante,
  resumeSante,
  type Verification,
  type MesuresSonde,
} from "@/lib/health-severite";

// Une sonde de sante qui repond toujours « ok » ne sert a rien : elle rassure
// au moment precis ou la panne est en cours. Celle-ci teste reellement la base,
// les tables attendues et la joignabilite des boutiques.
//
// Elle distingue aussi deux choses qu'un monitoring confond trop vite : une
// panne et une absence d'activite. La regle de severite (ce qui vaut « hs »,
// ce qui vaut « degrade », ce qui n'est qu'une information) vit dans
// `lib/health-severite.ts`, avec sa justification. Ici on ne fait que mesurer.
//
// Volontairement sans authentification, comme toute sonde. Elle ne renvoie
// donc aucune donnee sensible : ni adresse, ni cle, ni nom de site.

/**
 * Derniere migration attendue. Si la base est en dessous, le deploiement est
 * incomplet.
 *
 * Cette valeur doit nommer une migration QUI EXISTE dans
 * `supabase/migrations/`, et la derniere d'entre elles. Deux fautes sont
 * possibles et toutes les deux sont invisibles sans cette verification :
 * laisser un numero anterieur laisse passer un deploiement a moitie applique ;
 * ecrire un numero qui n'a jamais ete livre declare tout le monde sain sur une
 * base qui ne l'est pas. `npm run migrations:verifier` compare les deux.
 *
 * Derniere migration du depot : 202609290017_agence_commune_et_bouton_flottant.sql
 */
const DERNIERE_MIGRATION_ATTENDUE = "202609290017";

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
// « en service », ou l'inverse. Meme import pour la fenetre d'activite : la
// sonde et le tableau de bord appellent le meme `siteEstActif`, donc leurs
// nombres d'inactifs ne peuvent pas diverger.

export const dynamic = "force-dynamic";

const FENETRE_ACTIVITE_MINUTES = Math.round(FENETRE_ACTIVITE_MS / 60_000);

export async function GET() {
  const depart = Date.now();
  const supabase = getAdminClient();
  const verifications: Verification[] = [];

  const mesuresVides: MesuresSonde = { inactives: null, fenetreActiviteMinutes: FENETRE_ACTIVITE_MINUTES };

  // 1. La base repond-elle ?
  const { error: erreurBase } = await supabase.rpc("user_id_par_email", { p_email: "sonde@exemple.invalid" });
  const baseJoignable = !erreurBase;
  verifications.push({
    nom: "base de donnees",
    ok: baseJoignable,
    // Bloquante : sans base, aucune requete boutique n'aboutit. C'est la panne
    // de la plateforme elle-meme, pas celle d'un client.
    severite: "bloquante",
    detail: baseJoignable ? undefined : "la base ne repond pas",
  });

  // Sans base, inutile de continuer : tout le reste serait faux. Les blocs de
  // mesures sont renvoyes a `null` plutot qu'absents, pour que la forme de la
  // reponse ne depende pas du moment ou la panne est survenue : un client qui
  // lit `sites.total` ne doit pas decouvrir un `undefined` au pire moment.
  if (!baseJoignable) {
    return NextResponse.json(
      {
        status: "hs",
        resume: resumeSante("hs", verifications, mesuresVides),
        duree_ms: Date.now() - depart,
        verifications,
        sites: null,
        activite: null,
      },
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
    // Bloquante : une table absente signifie un deploiement incomplet, et les
    // ecrans qui la lisent planteront. La plateforme sert de travers, ce qui
    // est plus grave que ne pas servir du tout.
    severite: "bloquante",
    detail: nbManquantes
      ? `${nbManquantes} manquante(s) : ${manquantes}`
      : erreurTables
        ? `verification impossible : ${erreurTables.message}`
        : undefined,
  });

  // 3. La base est-elle a jour des migrations ?
  // Defaillance reelle mais circonscrite : une base en retard n'empeche pas de
  // servir, elle sert l'ancien schema. Le detail compte, l'alerte d'indisponibilite
  // non — c'est un « a surveiller », donc « degrade ».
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
    severite: "a_surveiller",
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
  // l'adresse publique, `inactif` d'une absence d'appel recent. Une boutique
  // inactive n'est pas une panne, et n'est plus signalee comme telle.
  const { data: sites, error: erreurSites } = await supabase
    .from("sites")
    .select("id,url,probed_at,reachable,last_seen_at")
    .limit(200);
  const liste = sites ?? [];
  const maintenant = Date.now();
  const injoignables = liste.filter((site) => site.reachable === false).length;
  const inconnus = liste.filter((site) => site.reachable === null).length;
  // Un test de joignabilite non renouvele ne rend pas le chiffre faux, il le
  // rend ancien. On le compte donc comme une mesure de la freshness, sans le
  // confondre avec une panne : les probes sont rafraichies par la console a
  // chaque ouverture, et la sonde refuse deliberement de tester (voir ci-dessus).
  // En faire un « degrade » recreerait l'alarme que cette route corrige, pour une
  // raison qui n'est meme pas un defaut.
  const testsPerimes = liste.filter(
    (site) => site.url && (!site.probed_at || maintenant - Date.parse(site.probed_at) > DUREE_VALIDITE_PROBE_MS),
  ).length;
  verifications.push({
    nom: "boutiques joignables",
    // « a_surveiller » et non bloquante : une boutique cliente tombee, ou dont
    // l'adresse n'a jamais ete renseignee, est une defaillance reelle qui
    // concerne un client reel — donc elle doit etre vue et corrigee. Mais elle
    // ne dit rien de l'etat de la plateforme, qui continue de repondre : c'est
    // ce qui la distingue d'une panne, et la raison pour laquelle le statut
    // s'arrete a « degrade ».
    ok: erreurSites ? false : injoignables === 0 && inconnus === 0,
    severite: "a_surveiller",
    detail: erreurSites
      ? "lecture impossible"
      : injoignables || inconnus
        ? [
            injoignables ? `${injoignables} injoignable(s)` : null,
            inconnus ? `${inconnus} sans adresse connue` : null,
            testsPerimes ? "test a renouveler" : null,
          ]
            .filter(Boolean)
            .join(", ")
        : undefined,
  });

  // 5. Combien de boutiques sont simplement calmes ?
  //
  // Ce bloc n'entre pas dans `verifications` et n'a aucun effet sur `status` :
  // c'est une metrique d'activite, pas un controle. Elle est comptee sur les
  // boutiques joignables, avec la meme definition que `idle_sites` du tableau de
  // bord (joignable ET sans appel recent), pour que les deux pages racontent la
  // meme chose.
  const joignables = liste.filter((site) => site.reachable === true);
  const inactives = erreurSites
    ? null
    : joignables.filter((site) => !siteEstActif(site.last_seen_at, maintenant)).length;

  const statut = statutSante(verifications);

  return NextResponse.json(
    {
      status: statut,
      resume: resumeSante(statut, verifications, {
        inactives,
        fenetreActiviteMinutes: FENETRE_ACTIVITE_MINUTES,
      }),
      duree_ms: Date.now() - depart,
      // Les controles : ce qui est casse, avec la severite qui a decide du
      // statut. Un statut « degrade » implique forcement au moins un `ok: false`
      // ici, puisque `status` est une fonction de ce tableau.
      verifications,
      // Les mesures : ce qui est observe, sans jugement. Elles n'ont jamais
      // d'effet sur le statut.
      sites: erreurSites
        ? null
        : { total: liste.length, injoignables, sans_adresse: inconnus, tests_perimes: testsPerimes },
      activite:
        inactives === null
          ? null
          : {
              fenetre_minutes: FENETRE_ACTIVITE_MINUTES,
              actives: joignables.length - inactives,
              inactives,
            },
    },
    // 503 uniquement pour « hs ». Le code HTTP mesure la panne de la plateforme ;
    // le corps porte le reste. Voir `codeHttpSante`.
    { status: codeHttpSante(statut) },
  );
}
