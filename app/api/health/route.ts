import { NextResponse } from "next/server";
import { getAdminClient, configurationServiceDisponible as configurationSondeComplete } from "@/lib/supabase-admin";
import {
  siteEstActif,
  urlEstTestable,
  FENETRE_ACTIVITE_MS,
  DUREE_VALIDITE_PROBE_MS,
  enregistrerProbes,
} from "@/lib/site-availability";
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
 * Derniere migration attendue du depot : 202611200001
 */
const DERNIERE_MIGRATION_ATTENDUE = "202611200001";

/**
 * Tables du schema `public` dont l'absence trahit un deploiement incomplet.
 *
 * La question que repond cette liste n'est pas « quelles tables existe-t-il ? »
 * — elle est deja repondue par la base. Elle est : « le deploiement a-t-il
 * alle au bout ? ». Une table absente signifie qu'une migration n'a pas ete
 * appliquee, donc qu'un ecran qui la lit va planter ou afficher le vide. Seule
 * une table dont on peut nommer l'tete de lecture merite donc d'etre ici : sans
 * elle, la liste s'allonge et cesse de dire quoi que ce soit.
 *
 * Socle multi-tenants et authentification : sans ces tables, aucune requete
 * boutique n'aboutit. Ce sont les sept d'origine.
 *   tenants, sites, site_credentials, tenant_memberships, platform_admins
 *
 * Facturation : une formule ou un abonnement absent ne fait pas planter, mais
 * l'espace ne peut plus se renouveller ni facturer. `billing_invoices` est
 * ajoutee a cette famille : c'est la table que lit l'editeur de factures de
 * l'espace, et une facture perdue ne se rattrape pas.
 *   billing_plans, billing_subscriptions, billing_invoices
 *
 * Espace agence, le produit vendu : catalogue de prestations, demandes, suivi
 * et offres. L'espace agence lit les cinq a chaque rechargement ; sans elles il
 * est vide, et c'est un silence que rien d'autre ne signale.
 *   agency_settings, agency_services, agency_requests,
 *   agency_request_events, agency_offers
 *
 * Support et relation client. `tickets` merite une place a part entiere : c'est
 * la table que 202609290016 a durcie, et son absence signifie que cette
 * migration de securisation n'a pas ete appliquee. `announcements` et `leads`
 * sont les deux canaux d'information et de captation : absents, la console
 * affiche des ecrans vides en ayant l'air de fonctionner.
 *   tickets, announcements, leads
 *
 * Comptes MGS : `mgs_profiles` est le lien entre une commande de boutique et un
 * compte de la plateforme. Elle manque, et le tableau de bord « Mes boutiques »
 * ne trouve plus personne — un resultat vide, jamais une erreur.
 *   mgs_profiles
 *
 * Activite clients : `customer_activity` porte les connexions et actions metier
 * des boutiques branchees sur le backend partage.
 *   customer_activity
 *
 * Exploitation : `api_request_log` est le journal que la sonde de debit
 * ecrit sur CHAQUE requete authentifiee (202609300002,
 * `public.api_requete_admise`). Table absente, la limite de 60 appels par
 * minute n'est plus comptee du tout, et c'est en meme temps le journal qui
 * permet de reconstituer un incident. C'est la seule table de la liste dont
 * l'absence ne s'observe pas a l'ecran.
 *   api_request_log
 *
 * Console d'administration (202610020001). `admin_audit_log` est le journal des
 * modifications d'etat : son absence ne fait pas planter un ecran, elle rend la
 * question « qui a suspendu ce client ? » sans reponse — et cette question laite
 * une piste, pas une illusion de piste. `membres_cache`, elle, se lit sur la
 * route qui resout les membres d'un espace : absente, l'onglet « Admins » de la
 * console echoue entierement.
 *   admin_audit_log, membres_cache
 *
 * Console d'administration (202611010001). `admin_auth_rate_limit_events` porte
 * le compteur d'essais de connexion. Son absence ne casse pas la connexion —
 * les routes continuent volontairement en cas de panne du compteur — mais elle
 * retire la seule limite qui appartienne a la console plutot qu'au prestataire.
 * `admin_security_phrases` contient les empreintes des codes personnels
 * exigés par les actions sensibles.
 *   admin_auth_rate_limit_events
 *
 * Comptes GitHub/Vercel et garde-fous fournisseur (202611070001/002).
 * Le compteur limite les appels inventaire, depots, deploiements, journaux,
 * modifications de comptes et edition collaborative.
 *   admin_provider_accounts, admin_provider_mode, admin_provider_rate_limit_events
 *
 * Cles API des sites (202611160003). `api_keys` est ecrite par
 * POST /api/v1/sites/keys/rotate (rotation atomique) et lue par
 * GET /api/v1/sites/keys : absente, la gestion des cles de l'API v1 tombe en
 * panne silencieuse — la rotation repond 503 et la console n'affiche plus
 * rien.
 *   api_keys
 *
 * Vitrine, brouillon et versions (202611160008). `agency_site_content_versions`
 * est ecrite a chaque publication et lue par GET .../vitrine/historique pour
 * restaurer une version : absente, la promesse « chaque publication laisse une
 * version restaurable » devient fausse sans que la publication elle-meme ne
 * le signale. Le brouillon, lui, vit dans des colonnes de l'unique ligne de
 * `agency_site_content` deja surveillee.
 *   agency_site_content_versions
 *
 * Codes de recuperation du second facteur (202611160010). Sans
 * `admin_recovery_codes`, un administrateur qui perd son second facteur n'a
 * aucun recours legitime : cette table est la difference entre « procedure
 * en dix minutes » et « intervention en base ».
 *   admin_recovery_codes
 */
const TABLE_SANTE = [
  "tenants",
  "sites",
  "site_credentials",
  "tenant_memberships",
  "platform_admins",
  "billing_plans",
  "billing_subscriptions",
  "billing_invoices",
  "agency_site_content",
  "agency_settings",
  "agency_services",
  "agency_requests",
  "agency_request_events",
  "agency_offers",
  "tickets",
  "announcements",
  "leads",
  "mgs_profiles",
  "api_request_log",
  "admin_audit_log",
  "admin_auth_rate_limit_events",
  "admin_provider_accounts",
  "admin_provider_mode",
  "admin_provider_rate_limit_events",
  "admin_security_phrases",
  "admin_security_attempts",
  "admin_security_events",
  "admin_dossier_suivi",
  "admin_notification_state",
  "admin_notification_preferences",
  "membres_cache",
  "customer_activity",
  "vercel_deployment_events",
  "api_keys",
  "agency_site_content_versions",
  "admin_recovery_codes",
] as const;

/**
 * Les seize tables de `faso_mode` que 202609300001 vient de durcir.
 *
 * Elles ne peuvent pas rejoindre `TABLE_SANTE` : la fonction de diagnostic
 * `public.table_manquante` teste `to_regclass('public.' || nom)` (migration
 * 202609290011:22), donc une liste unique ne verrait que le schema `public` et
 * announces `faso_mode` comme manquante en permanence. Deux listes, deux
 * mecanismes, et non un raccourci qui aurait produit un faux positif.
 *
 * Pourquoi ces seize-la et pas d'autres : ce sont exactement les tables du
 * schema, ni une de plus ni une de moins (202609300001, section 1, et la
 * verification 6.5 qui en compte seize pour trente-trois politiques). Elles
 * meritent d'etre surveillees parce que la boutique mobile FaseMode les lit et
 * les ecrit EN DIRECT, avec la cle `anon`, depuis son JavaScript public
 * (`EXPO_PUBLIC_SUPABASE_SCHEMA=faso_mode`, cite en tete de 202609300001) : si
 * l'une manque, la vitrine ne s'affiche plus, et la migration de durcissement
 * qui la protege a pu ne pas s'appliquer sans que la sonde le dise. La
 * plateforme en depend aussi, indirectement : `public.my_mgs_orders()` et
 * `public.my_mgs_stores()` appellent `faso_mode.my_mgs_orders()`.
 */
const TABLES_FASO_MODE = [
  "addresses",
  "admin_gate_attempts",
  "cart_items",
  "ledger_entries",
  "messages",
  "notification_state",
  "notifications",
  "orders",
  "order_items",
  "products",
  "profiles",
  "rfqs",
  "site_settings",
  "stock_items",
  "stock_movements",
  "whatsapp_otp_challenges",
] as const;

/**
 * Les douze tables de `royal_shop`, pour la meme raison que les seize de
 * `faso_mode` : `public.table_manquante` teste `to_regclass('public.' || nom)`
 * et ne verrait donc jamais un autre schema. Le mecanisme de sondage est
 * lui-meme generalise (`sonterTablesSchema`), parce que deux listes appelees de
 * deux facons differentes finissent toujours par diverger.
 *
 * Pourquoi Royal Shop etait absent jusqu'ici : le schema est cree par
 * 202609280003, la plus ancienne migration du dossier apres le socle, et
 * personne n'a reconcile les deux listes. Un deploiement interrompu entre la
 * creation du socle et celle de Royal Shop servait la plateforme en annoncant
 * « aucune table manquante » — un deployer incomplet se declarait complet. Les
 * tables citees sont exactement celles de la migration, ni une de plus ni une
 * de moins.
 */
const TABLES_ROYAL_SHOP = [
  "auth_rate_limit_events",
  "categories",
  "cities",
  "neighborhoods",
  "order_items",
  "orders",
  "payment_methods",
  "payment_proofs",
  "products",
  "profiles",
  "settings",
  "transport_companies",
] as const;

// La fenetre de fraicheur n'est pas ecrite ici : elle vient de
// `lib/site-availability.ts`, comme le tableau de bord. Deux durees differentes
// feraient dire « degrade » a la sonde ce que le tableau de bord appelle
// « en service », ou l'inverse. Meme import pour la fenetre d'activite : la
// sonde et le tableau de bord appellent le meme `siteEstActif`, donc leurs
// nombres d'inactifs ne peuvent pas diverger.

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const FENETRE_ACTIVITE_MINUTES = Math.round(FENETRE_ACTIVITE_MS / 60_000);

/**
 * PostgREST signale une relation absente de son cache par ces deux codes, et
 * par rien d'autre. Les distinguer compte : une relation absente est un
 * deploiement incomplet et se traite comme une table manquante, alors qu'une
 * erreur de transport ne prouve rien sur le deploiement et ne doit pas etre
 * confuse avec lui.
 */
function erreurTableAbsente(erreur: { code?: string } | null): boolean {
  return erreur?.code === "PGRST200" || erreur?.code === "PGRST205";
}

/**
 * Sonde les tables d'un schema client, en parallele.
 *
 * Une interrogation par table, et non une jointure : PostgREST ne sait pas lire
 * plusieurs relations dans une requete, et aucune migration ne peut etre ajoutee
 * ici pour le faire a la place. Le cout est donc une requete par table — d'ou le
 * `Promise.all`, qui les fait partir ensemble et ne coute qu'un aller-retour.
 * Chacune est un `HEAD` sur une ligne au maximum (`limit(1)`, sans `count`) :
 * la verification porte sur l'existence de la relation, pas sur son contenu,
 * et un `count` exact sur `messages` ou `ledger_entries` balaierait la table
 * entiere.
 *
 * Le schema est un parametre et non une constante, parce que deux schemas
 *clients (FaseMode et Royal Shop) ont exactement la meme question a poser. Une
 * fonction par schema aurait deux listes a faire diverger ; ici, ajouter un
 * troisieme client consiste a declarer ses tables et a appeler la meme fonction.
 */
async function sonterTablesSchema(
  supabase: ReturnType<typeof getAdminClient>,
  schema: string,
  tables: readonly string[],
) {
  const sondes = await Promise.all(
    tables.map(async (table) => {
      const { error } = await supabase.schema(schema).from(table).select("*", { head: true }).limit(1);
      return { table, error };
    }),
  );

  const absentes: string[] = [];
  const messages: string[] = [];
  for (const sonde of sondes) {
    if (!sonde.error) continue;
    if (erreurTableAbsente(sonde.error)) absentes.push(sonde.table);
    else messages.push(`${sonde.table} : ${sonde.error.message}`);
  }
  return { absentes, messages };
}

/** Cache bref : la sonde est coûteuse (sondes HTTP), pas faite pour être lue à chaque requête. */
const CACHE_SANTE_MS = 60_000;
type EntreeCache = { genere_at: number; corps: unknown; init: ResponseInit };
let cacheSante: EntreeCache | null = null;

// Helper : cache le corps de la réponse (sauf cas "hs"). Renvoie une Response
// NEUVE a chaque appel — un objet Response deja emis ne peut pas etre rejoue
// en serverless (corps consomme, stream bloque). Le cache retient la charge,
// pas l'objet de reponse.
function retourner(corps: unknown, init: ResponseInit): NextResponse {
  const reponse = NextResponse.json(corps, init);
  // Ne pas cache une veritable panne (status "hs" → ne cache pas).
  if (typeof corps === "object" && corps !== null && "status" in corps && (corps as { status?: string }).status === "hs") {
    return reponse;
  }
  cacheSante = { genere_at: Date.now(), corps, init };
  return reponse;
}

export async function GET() {
  const depart = Date.now();
  if (cacheSante && Date.now() - cacheSante.genere_at < CACHE_SANTE_MS) {
    return NextResponse.json(cacheSante.corps, cacheSante.init);
  }
  if (!configurationSondeComplete()) {
    const verifications: Verification[] = [{
      nom: "configuration serveur",
      ok: false,
      severite: "bloquante",
      detail: "configuration Supabase incomplète",
    }];
    const mesuresVides: MesuresSonde = {
      inactives: null,
      fenetreActiviteMinutes: FENETRE_ACTIVITE_MINUTES,
    };
    return retourner(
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
    return retourner(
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
    // `!erreurTables` compte autant que le compte lui-meme. Sans lui, un appel
    // de `table_manquante` qui echoue (migration 202609290011 non appliquee,
    // RLS surprise, perte de connexion a cet instant) renvoyait `null`, donc
    // zero table manquante, donc `ok: true` : la sonde declarait son propre
    // controle reussi alors qu'elle n'avait rien regarde. Le `detail`
    // « verification impossible » etait ecrit… et jamais lu, puisque
    // `resumeSante` ne recite que les constats en echec. Ne pas avoir pu
    // verifier n'est jamais avoir verifie.
    ok: nbManquantes === 0 && !erreurTables,
    // Bloquante : une table absente signifie un deploiement incomplet, et les
    // ecrans qui la lisent planteront. La plateforme sert de travers, ce qui
    // est plus grave que ne pas servir du tout. Un appel de diagnostic qui,
    // lui, echoue reste bloquant : la base repond mais ne sait plus dire
    // quell'etat elle est, ce qui est le meme deploiement incomplet.
    severite: "bloquante",
    detail: nbManquantes
      ? `${nbManquantes} table(s) manquante(s)`
      : erreurTables
        ? "vérification des tables impossible"
        : undefined,
  });

  // 2 bis. Les tables des boutiques clientes existent-elles ?
  //
  // Meme question que ci-dessus, autre schema, donc autre mecanisme : voir
  // `TABLES_FASO_MODE` et `TABLES_ROYAL_SHOP` pour pourquoi la sonde ne peut
  // pas les passer a `table_manquante`.
  //
  // Les deux schemas sont sondes dans la meme boucle, et pour une raison qui
  // n'est pas seulement la longueur du code : les deux blocs de diagnostic
  //reebillent la MEME severity dans deux endroits distincts, et c'est
  // exactement ainsi qu'un des deux finit par dire « a surveiller » pendant que
  // l'autre dit « bloquante » pour le meme defaut. Un seul calcul, applique
  // deux fois, ne peut pas diverger.
  const SCHEMAS_CLIENTS = [
    { schema: "faso_mode", tables: TABLES_FASO_MODE },
    { schema: "royal_shop", tables: TABLES_ROYAL_SHOP },
  ] as const;

  // Les deux schemas (`SCHEMAS_CLIENTS`, liste fixe) sont sondes ensemble ;
  // les entrees de `verifications` et les journaux restent dans l'ordre de
  // la liste, comme avec la boucle sequentielle.
  const resultatsSchema = await Promise.all(
    SCHEMAS_CLIENTS.map(async ({ schema, tables }) => ({
      schema,
      resultat: await sonterTablesSchema(supabase, schema, tables),
    })),
  );
  for (const { schema, resultat } of resultatsSchema) {
    const { absentes, messages } = resultat;
    if (messages.length > 0) {
      // Au journal, pas dans la reponse : la route est publique. Ces messages
      // disent pourquoi la sonde a echoue, ils ne changent pas le verdict.
      console.error(`[mgs-sante] Vérification des tables ${schema} incomplète (${messages.length} erreur(s)).`);
    }
    verifications.push({
      nom: `tables ${schema}`,
      ok: absentes.length === 0 && messages.length === 0,
      // Deux gravites, parce que deux faits. Une table demontree absente est un
      // deploiement interrompu, exactement comme une table `public` manquante :
      // bloquante. Un controle qui n'a pas abouti ne prouve rien sur le
      // deploiement et ne doit donc pas etre presente comme un echec de
      // disponibilite : « a surveiller », donc « degrade ». Melanger les deux
      // ferait declencher une alerte de panne pour une sonde qui n'a pas reussi a
      // parler, ce qui est l'inverse du role d'un monitoring.
      severite: absentes.length > 0 ? "bloquante" : "a_surveiller",
      detail: absentes.length
        ? `${absentes.length} table(s) manquante(s)`
        : messages.length
          ? "verification impossible"
          : undefined,
    });
  }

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
  //
  // Ce que fait cette comparaison, et pourquoi elle suffit :
  //
  //   * elle porte bien sur la version de la BASE, lue dans
  //     `supabase_migrations.schema_migrations` (migration 202609290011), et non
  //     sur les fichiers du depot. C'est la seule question utile : le fichier
  //     dit ce qu'on a livre, la table dit ce qui tourne reellement ;
  //   * elle est une comparaison de chaines, `>=`, entre deux horodatages de
  //     longueur fixe a douze chiffres. A longueur fixe, l'ordre lexicographique
  //     et l'ordre chronologique coincident, donc aucun `Date.parse` n'est
  //     necessaire — et aucun fuseau, aucune locale, aucune anomalie de
  //     calendrier ne peut la faire mentir ;
  //   * elle tolere une base en avance, ce qui est voulu : une base appliquee
  //     au-dela du depot n'est pas en retard ;
  //   * un appel en echec donne `versions = null`, donc `derniere = null`,
  //     donc `aJour = false` : une version illisible n'est jamais « a jour ».
  //
  // Ce qu'elle ne peut pas faire, et que fait `npm run migrations:verifier` :
  // dire si la constante designe une migration qui existe. Ce controle est
  // statique et vit dans le script ; celui-ci est dynamique et vit ici. Deux
  // verifications, deux Kauraux de defaillance.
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
        ? "lecture de la version des migrations impossible"
        : "base en retard sur une migration attendue",
  });

  // 4. Un privilege echappe-t-il a la RLS ?
  //
  // Le trou que la sonde doit voir : 202609290016 a pose, pour le role
  // `supabase_admin`, un `alter default privileges … revoke all … on tables from
  // anon, authenticated`, encapsule dans un `do $$ … exception when
  // insufficient_privilege then raise warning`. L'instruction exige d'etre
  // membre du role ; executee avec les droits de migration habituels
  // (`postgres`, qui ne l'est pas), elle echoue, l'avertissement est avale, et
  // la migration reussit quand meme — sans que les droits par defaut aient ete
  // revoques. Toute table creee ensuite par `supabase_admin` recupere alors
  // `anon=arwdDxtm, authenticated=arwdDxtm`, donc `TRUNCATE` compris.
  //
  // `TRUNCATE` n'est soumis a aucune politique RLS, et aucune politique ne peut
  // le bloquer : c'est ce qui rend la barre d'audit de 202609290016 — un audit
  // des tables existantes — insuffisante pour les suivantes. Le droit, lui, est
  // dans le JavaScript public de chaque boutique. Une ligne renvoyee ici
  // signifie qu'une table est vidable par n'importe quel visiteur de n'importe
  // quelle boutique, sans se connecter. C'est une perte de donnees en cours,
  // pas une configuration a corriger plus tard : bloquante.
  //
  // L'appel se fait bien par le client de la sonde, et c'est necessaire :
  // `mgs_privileges_dangereux()` (migration 202609300002) est `security
  // definer`, `set search_path = ''`, et son `execute` n'est accorde qu'a
  // `service_role`. `getAdminClient` utilise `SUPABASE_SERVICE_ROLE_KEY`, donc
  // le role PostgreSQL est bien `service_role`. Depuis `anon` ou
  // `authenticated`, l'appel echouerait — et il echouerait de la meme facon si
  // la migration n'etait pas appliquee, ce qui rend la distinction essentielle.
  const { data: privileges, error: erreurPrivileges } = await supabase.rpc("mgs_privileges_dangereux");
  // `returns table (...)` : PostgREST rend un tableau, et `[]` quand rien ne
  // correspond. Le test `Array.isArray` ferme le cas d'une forme inattendue,
  // qui doit compter comme une verification impossible, jamais comme un zero
  // trouve.
  const privilegesDangereux = Array.isArray(privileges) ? privileges : [];
  if (erreurPrivileges) {
    // Detail technique au journal, jamais dans la reponse : cette route est
    // publique et sans authentification, et le message d'erreur de PostgREST
    // peut decrire la base.
    console.error("[mgs-sante] Sonde des privileges dangereux indisponible.");
  } else if (privilegesDangereux.length > 0) {
    // Idem pour les noms de tables et les ACL : ils disent exactement quoi
    // attaquer. Le journal serveur suffit a les retrouver, la reponse publique
    // ne se contente que du compte.
    console.error(
      `[mgs-sante] ${privilegesDangereux.length} couple(s) (table, role) avec ALL ou TRUNCATE hors RLS.`,
      privilegesDangereux,
    );
  }
  verifications.push({
    nom: "privileges hors RLS",
    ok: !erreurPrivileges && privilegesDangereux.length === 0,
    // La gravite suit le fait constate, jamais l'habilite de la sonde a le
    // constater. Une table reellement exposee : bloquante, parce que
    // l'exploitation ne demande ni authentification ni mise en place. Un appel
    // en echec — migration 202609300002 pas encore appliquee, droit absent,
    // reseau coupe : `a_surveiller`, donc « degrade ». Declare sain, ce cas
    // affirmait que les privileges etaient corrects alors qu'on n'en avait rien
    // verifie ; c'est le piege que `lib/health-severite.ts` decrit en tete, et
    // c'est la seule raison pour laquelle cette verification existe.
    severite: privilegesDangereux.length > 0 ? "bloquante" : "a_surveiller",
    // Aucun nom de table, aucun role, aucune ACL : uniquement le nombre. Le
    // compte dit qu'il y a quelque chose a corriger sans dire quoi, et la liste
    // est dans le journal du serveur.
    detail: privilegesDangereux.length
      ? `${privilegesDangereux.length} couple(s) (table, role) avec ALL ou TRUNCATE`
      : erreurPrivileges
        ? "verification impossible"
        : undefined,
  });

  // 5. Les boutiques repondent-elles reellement ?
  //
  // La sonde actualise elle-meme ses mesures. Sinon les sites sans visite
  // recente restent « inconnus » tant que personne n'ouvre le tableau de bord,
  // ce qui degrade artificiellement l'etat de la plateforme.
  //
  // Elle ne confond plus activite et disponibilite : `joignable` vient du test de
  // l'adresse publique, `inactif` d'une absence d'appel recent. Une boutique
  // inactive n'est pas une panne, et n'est plus signalee comme telle.
  // Deux requetes, et non une : la premiere plafonne a 200 lignes, la seconde
  // les compte toutes. Elles partent ensemble, donc la sonde n'y gagne qu'un
  // aller-retour.
  //
  // `sites.total` ne sort pas de `liste.length`. Cette liste est plafonnee, donc
  // a 10 000 boutiques la reponse annoncait 200 boutiques : un chiffre faux,
  // presente comme exact, sans qu'aucune erreur ne le signale.
  //
  // D'ou `count: "exact", head: true` : aucune ligne n'est renvoyee (donc aucun
  // octet de donnees, seulement l'en-tete `Content-Range`), et PostgreSQL repond
  // par un parcours d'index. C'est le cout d'un `count(*)`, pas celui d'un
  // transfert de 10 000 lignes. Les sites archives sont exclus des deux
  // requetes : ils ne sont plus en service et ne doivent ni etre sonder ni
  // degrader la sante globale faute d'une URL active.
  const [echantillon, comptage] = await Promise.all([
    supabase.from("sites").select("id,url,probed_at,reachable,last_seen_at").is("archived_at", null).limit(200),
    supabase.from("sites").select("id", { count: "exact", head: true }).is("archived_at", null),
  ]);
  let sites = echantillon.data;
  const erreurSites = echantillon.error;
  // Un total illisible se dit `null`, comme le reste de la reponse le fait deja
  // pour ses mesures : mieux vaut absent que faux. Reprendre `liste.length`
  // remplacerait un chiffre faux par un autre, tous deux presentes comme exacts.
  const total = erreurSites || comptage.error ? null : comptage.count;
  if (comptage.error) {
    // Au journal, jamais dans la reponse : la route est publique (voir en tete).
    console.error("[mgs-sante] Comptage des boutiques indisponible.");
  }
  // Ce qui suit (`injoignables`, `sans_adresse`, `non_verifies`, `tests_perimes`, `inactives`)
  // se lit sur l'echantillon de 200 lignes, donc sur un echantillon et non sur
  // la totalite des boutiques. Le plafond le dit ici plutot que de le laisser
  // croire : ces quatre nombres sont exacts, mais parmi 200 boutiques, et
  // 10 000 boutiques en font 200 fois plus. Seul `total` est un compte exact.
  const liste = sites ?? [];
  let erreurProbe = false;
  if (!erreurSites && liste.length > 0) {
    try {
      const probes = await enregistrerProbes(
        liste.map((site) => ({
          id: site.id,
          url: site.url,
          probed_at: site.probed_at,
          reachable: site.reachable,
        })),
      );
      const parSite = new Map(probes.map((probe) => [probe.siteId, probe]));
      sites = liste.map((site) => {
        const probe = parSite.get(site.id);
        if (!probe) return site;
        return {
          ...site,
          probed_at: probe.testeAt,
          reachable: probe.etat === "joignable" ? true : probe.etat === "injoignable" ? false : null,
        };
      });
    } catch {
      erreurProbe = true;
      console.error("[mgs-sante] Actualisation des tests de joignabilité impossible.");
    }
  }
  const sitesMesures = sites ?? [];
  const maintenant = Date.now();
  const injoignables = sitesMesures.filter((site) => site.reachable === false).length;
  const sansAdresse = sitesMesures.filter((site) => !urlEstTestable(site.url)).length;
  const nonVerifies = sitesMesures.filter(
    (site) => site.reachable === null && urlEstTestable(site.url),
  ).length;
  // Un test de joignabilite non renouvele ne rend pas le chiffre faux, il le
  // rend ancien. On le compte donc comme une mesure de la freshness, sans le
  // confondre avec une panne : les probes sont rafraichies par la console a
  // chaque ouverture, et la sonde refuse deliberement de tester (voir ci-dessus).
  // En faire un « degrade » recreerait l'alarme que cette route corrige, pour une
  // raison qui n'est meme pas un defaut.
  const testsPerimes = sitesMesures.filter(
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
    ok: erreurSites
      ? false
      : !erreurProbe && injoignables === 0 && sansAdresse === 0 && nonVerifies === 0,
    severite: "a_surveiller",
    detail: erreurSites
      ? "lecture impossible"
      : erreurProbe
        ? "actualisation des tests impossible"
        : injoignables || sansAdresse || nonVerifies
        ? [
            injoignables ? `${injoignables} injoignable(s)` : null,
            sansAdresse ? `${sansAdresse} sans adresse publique testable` : null,
            nonVerifies ? `${nonVerifies} sans mesure de joignabilité` : null,
            testsPerimes ? `${testsPerimes} test(s) de joignabilité à renouveler` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : undefined,
  });

  // 6. Combien de boutiques sont simplement calmes ?
  //
  // Ce bloc n'entre pas dans `verifications` et n'a aucun effet sur `status` :
  // c'est une metrique d'activite, pas un controle. Elle est comptee sur les
  // boutiques joignables, avec la meme definition que `idle_sites` du tableau de
  // bord (joignable ET sans appel recent), pour que les deux pages racontent la
  // meme chose.
  const joignables = sitesMesures.filter((site) => site.reachable === true);
  const inactives = erreurSites
    ? null
    : joignables.filter((site) => !siteEstActif(site.last_seen_at, maintenant)).length;

  const statut = statutSante(verifications);

  return retourner(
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
        : { total, injoignables, sans_adresse: sansAdresse, non_verifies: nonVerifies, tests_perimes: testsPerimes },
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
