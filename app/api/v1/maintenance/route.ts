import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  LIMITE_EXECUTION_MS,
  MARGE_REPONSE_MS,
  budgetTient,
  ecouleMs,
  journaliser,
  ouvrirBudget,
  resteMs,
} from "@/lib/observabilite";

/**
 * Maintenance periodique, appelee par une tache Vercel Cron.
 *
 * Elle supprime les journaux d'appels au-dela de la duree de conservation, et
 * signale les espaces dont l'identifiant de site n'a jamais ete rempli, qui
 * empechent le tableau de bord de les relier a un espace.
 *
 * Protection : l'en-tete `Authorization: Bearer <CRON_SECRET>` compare en temps
 * constant. Sans ce secret, la route renvoie 401 — la comparaison par chaine
 * directe (`===`) se laisse deviner octet par octet, et une purge accessible
 * a tous est une effacement de donnees accessible a tous.
 *
 * Une seule tache planifiee
 * -------------------------
 * `vercel.json` ne declare qu'un cron, le plus tot possible dans la nuit. Il y
 * en avait quatre : les sous-frequences ne sont disponibles que sur les plans
 * payants, et Vercel ne les refuse pas sur l'offre gratuite — il les executes
 * une fois par jour. Une configuration qui annonce quatre purges et n'en fait
 * qu'une ment sur sa propre capacite : le reliquat mesure par la reponse
 * GROWIT pendant des jours sans que rien ne signale que personne ne le regarde.
 * Declarer le cron le plus bas et pretendre le reste est donc la seule chose
 * honnete a faire tant que le partitionnement du journal n'a pas change le
 * volume a purger.
 *
 * La purge est une course, pas un appel
 * ------------------------------------
 * `purger_journaux` ne fait qu'un passage : lots de 10 000 lignes, arret a
 * 5 000 000 lignes ou a 50 secondes. Appelee une fois, elle laisse un retard
 * que rien ne resorbe, et le retard se mesure ici : a mille boutiques et
 * soixante requetes par minute et par boutique, le journal recoit 60 000
 * lignes par minute, soit 86 400 000 lignes par jour — et non par mois, comme
 * le compte `202610020001` (section 8) l'ecrit — donc environ 2,6 milliards
 * de lignes sur trente jours de conservation. Un passage mesure en retire
 * 1 750 000 en 50 secondes (`202610010001`, section 3). La retention ne
 * rattrape jamais un journal qui grossit plus vite qu'elle ne le vide, et les
 * un cron par jour de `vercel.json` ne suffirait pas non plus : le lever
 * de ce volume-la reste le partitionnement du journal, decide et refuse dans
 * `202610020001` (section 8).
 *
 * Ce que cette route corrige donc, et ce qu'elle ne corrige pas
 * -------------------------------------------------------------
 * Elle corrige l'appel : la fonction est rappellee tant qu'elle supprime
 * quelque chose, sous un budget de temps et un plafond de passages explicites.
 * Elle ne corrige pas la fonction, qui est deja par lots et deja plafonnee, et
 * elle ne pretend pas rattraper l'ecart de volume : ce qui ne rentre pas dans
 * le budget est mesure, annonce dans la reponse, et c'est ce qui doit alerter.
 *
 * Pourquoi la boucle ne peut pas etre plus ambitieuse
 * ---------------------------------------------------
 * La limite d'execution d'une fonction serverless est de 60 secondes et
 * `purger_journaux` en consomme jusqu'a 50 sur un seul passage : il ne reste
 * donc de la place que pour les passages qui rendent la main tot. Un passage
 * n'est relance que si sa duree observee tient encore dans le budget restant,
 * marge de reponse comprise ; la fonction ne prenant pas de duree en parametre,
 * aucune prevision plus fine n'est possible depuis l'application. Au-dela,
 * relancer ne servirait a rien : une fonction tuee a 60 secondes annule la
 * transaction en cours, donc le travail deja fait par le passage coupe — une
 * purge annulee est moins avancee qu'une purge partielle.
 */

export const dynamic = "force-dynamic";

/**
 * Duree d'execution demandee a la plateforme.
 *
 * Elle est ecrite ici, et pas laissee au defaut, parce que `BUDGET_PURGE_MS`
 * se calcule sur `LIMITE_EXECUTION_MS` : les deux doivent dire la meme chose. Si
 * le defaut de la plateforme changeait, la boucle tournerait jusqu'a un budget
 * calcule sur une limite qui n'est plus la sienne, et la purge serait tuee en
 * plein passage — donc annulee, donc moins avancee qu'avant. La valeur est donc
 * declaree, ce qui fait de ce fichier l'endroit ou l'on regarde en cas de
 * deconnexion inexpliquee du cron.
 */
export const maxDuration = 60;

const JOURS_CONSERVATION = 30;
const MS_PAR_JOUR = 24 * 60 * 60 * 1000;
// URL active de la vitrine, aussi enregistree sur son unique ligne `sites`.
const URL_SITE_MGS = "https://site-vitrine-mindgraphixsolution.vercel.app";

/** Prefixe des lignes de journal de cette tache, comme partout dans le depot. */
const PREFIXE = "mgs-maintenance";

/**
 * Budget de la boucle de purge : la limite d'execution de la plateforme moins
 * la reserve de fin de tache. La boucle s'arrete de toute facon a l'iteration
 * suivante, donc ce budget borne le temps ou elle planifie, pas la duree d'un
 * passage en cours.
 */
const BUDGET_PURGE_MS = LIMITE_EXECUTION_MS - MARGE_REPONSE_MS;

/**
 * Plafond de passages par execution.
 *
 * Garde-fou, pas levier : le budget de temps arrete la boucle bien avant, et
 * chaque passage est une transaction qui rend la main. Six laisse de quoi
 * vider un arriere de plusieurs dizaines de millions de lignes quand la base
 * va vite, sans jamais faire confiance a un nombre de passages illimite.
 */
const PASSAGES_MAX = 6;

function autorise(request: Request) {
  const secret = process.env.CRON_SECRET;
  // Un secret absent ne doit pas desactiver la protection : au pire la route
  // refuse tout le monde tant qu'il n'est pas configure.
  if (!secret) return false;

  const fourni = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const attendu = Buffer.from(secret, "utf8");
  const recu = Buffer.from(fourni, "utf8");
  // timingSafeEqual exige deuxtampons de meme longueur : comparer d'abord les
  // longueurs evite de lever, et ne fuit rien de utile.
  if (attendu.length !== recu.length) return false;
  return timingSafeEqual(attendu, recu);
}

// CRC utilise quand aucun secret n'est configure, uniquement pour le journal.
function empreinte(source: string) {
  return createHmac("sha256", "mgs-maintenance").update(source).digest("hex").slice(0, 8);
}

export async function GET(request: Request) {
  if (!autorise(request)) {
    return NextResponse.json(
      {
        error: "Non autorisé.",
        ...(process.env.CRON_SECRET ? {} : { detail: "CRON_SECRET n'est pas configuré sur le déploiement." }),
      },
      { status: 401 },
    );
  }

  const supabase = getAdminClient();

  // Seuil unique, calcule une fois et reutilise par la boucle ET par les deux
  // mesures qui suivent. Calcule deux fois, il glisserait de quelques
  // millisecondes entre la purge et le comptage, et les deux chiffres se
  // contrediraient sur les lignes situees a cheval.
  const seuil = new Date(Date.now() - JOURS_CONSERVATION * MS_PAR_JOUR).toISOString();

  // Boucle de purge : rappeler la fonction tant qu'elle supprime, sous budget
  // de temps et plafond de passages. `purger_journaux` emet un `warning` SQL
  // quand un plafond l'interrompt, mais PostgREST ne renvoie pas les notices a
  // l'appelant : la seule chose observable depuis ici est le nombre de lignes
  // supprimees, et c'est donc sur lui que la boucle se fonde.
  const budget = ouvrirBudget(BUDGET_PURGE_MS);
  let total = 0;
  let passages = 0;
  let dureePassagePrecedente = 0;
  let arret: "rien_a_purger" | "budget_de_duree" | "plafond_de_passages" | "erreur" = "rien_a_purger";
  let passageEnErreur = false;

  for (;;) {
    if (passages >= PASSAGES_MAX) {
      arret = "plafond_de_passages";
      break;
    }
    // Premier passage : il ne depend d'aucune duree observee, et le plafond
    // interne de `purger_journaux` (50 s) est precisement ce qui le tient dans
    // la limite de la plateforme. Les suivants ne partent que si le precedent a
    // rendu la main assez tot pour qu'un appel de meme dureur tienne encore.
    if (passages > 0 && !budgetTient(budget, dureePassagePrecedente, MARGE_REPONSE_MS)) {
      arret = "budget_de_duree";
      break;
    }

    const debutPassage = Date.now();
    const { data, error } = await supabase.rpc("purger_journaux", { p_jours: JOURS_CONSERVATION });
    const dureePassage = Date.now() - debutPassage;
    passages += 1;

    if (error) {
      passageEnErreur = true;
      arret = "erreur";
      console.error("[mgs-maintenance] Passage de purge interrompu.", {
        passage: passages,
        duree_ms: dureePassage,
        deja_supprimees: total,
        erreur: error.message,
      });
      break;
    }

    const supprimees = Number((data?.[0] as { supprimees?: number } | undefined)?.supprimees ?? 0);
    total += supprimees;
    dureePassagePrecedente = dureePassage;
    journaliser(PREFIXE, "Passage de purge termine.", {
      passage: passages,
      supprimees: supprimees,
      duree_ms: dureePassage,
      cumulees: total,
      budget_restant_ms: resteMs(budget),
    });

    // Zero ligne : la fonction a retire un lot vide, donc il n'y a plus rien a
    // supprimer. C'est la seule sortie normale, et la boucle s'y arrete sans
    // lancer un appel qui ne servirait a rien.
    if (supprimees === 0) break;
  }

  // Ce qui reste au-dela de la duree de conservation. C'est la mesure qui
  // rend la purge observable : `purger_journaux` ne dit pas ce qu'elle n'a pas
  // su supprimer, et un arriere de dizaines de millions de lignes ne se voit
  // dans aucune autre reponse du systeme.
  //
  // Le journal porte `api_request_log_created_at_idx`, donc les deux lectures
  // sont des parcours d'index bornes, pas des balayages de table.
  const { data: plusAnciens, error: erreurAncien } = await supabase
    .from("api_request_log")
    .select("created_at")
    .lt("created_at", seuil)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (erreurAncien) {
    console.error("[mgs-maintenance] Lecture du plus ancien journal hors retention impossible.", erreurAncien.message);
  }
  const plusAncien = plusAnciens?.created_at ?? null;

  // Le compte exact, en `head` : la seule chose faite de ces lignes est leur
  // nombre, donc aucune colonne ne descend, et PostgREST s'appuie sur le meme
  // index que la lecture precedente. C'est la mesure la plus couteuse de la
  // tache — elle se paie une fois, apres la purge, sur une table dont la
  // taille est precisement ce que l'on surveille. Si elle echoue, le nombre
  // vaut `null` et l'indicateur d'incompletude se rabat sur le motif d'arret :
  // mieux vaut un indicateur approximatif qu'un `0` qui dirait n'importe quoi.
  const { count: lignesRestantes, error: erreurComptage } = await supabase
    .from("api_request_log")
    .select("id", { count: "exact", head: true })
    .lt("created_at", seuil);
  if (erreurComptage) {
    console.error("[mgs-maintenance] Comptage des journaux hors retention impossible.", erreurComptage.message);
  }

  // La purge est incomplete s'il reste des lignes a supprimer. La mesure prime
  // sur le motif d'arret parce qu'elle est la verite : une boucle arretee par
  // son plafond peut avoir vide la file juste avant, et une boucle finie parce
  // qu'il ne restait rien peut avoir laisse passer une ligne si l'horloge de la
  // base et celle de l'application different de quelques secondes.
  const incomplete =
    lignesRestantes === null
      ? arret !== "rien_a_purger"
      : lignesRestantes > 0;

  const dureePurgeMs = ecouleMs(budget);
  const agePlusAncienJours =
    plusAncien === null ? null : Math.max(0, Math.floor((Date.now() - Date.parse(plusAncien)) / MS_PAR_JOUR));

  const bilan = {
    passages,
    duree_ms: dureePurgeMs,
    arret,
    incomplete,
    lignes_restantes: lignesRestantes,
    plus_ancien_hors_conservation: plusAncien,
    plus_ancien_age_jours: agePlusAncienJours,
    budget_ms: BUDGET_PURGE_MS,
  };
  const journal = { ...bilan, journaux_supprimes: total };
  if (incomplete) {
    // Niveau `warn` et non `log` : c'est le seul evenement de cette tache qui
    // doit remonter dans une revue de journaux, et le niveau est ce qui
    // permet de le retrouver sans relire chaque ligne de purge.
    console.warn("[mgs-maintenance] Purge incomplete : des journaux hors retention subsistent.", journal);
  } else {
    journaliser(PREFIXE, "Purge terminee.", journal);
  }

  if (passageEnErreur) {
    return NextResponse.json(
      { error: "Purge interrompue.", journaux_supprimes: total, retention_jours: JOURS_CONSERVATION, purge: bilan },
      { status: 503 },
    );
  }

  // Les demandes sont partagees entre plusieurs espaces. La purge de 24 mois
  // est strictement rattachee au site vitrine MGS, jamais a toute la table.
  // Les lignes historiques sans site_id restent intactes : leur provenance
  // est inconnue et ne doit pas etre devinee.
  const { data: sitesMgs, error: erreurSiteMgs } = await supabase
    .from("sites")
    .select("id")
    .in("url", [URL_SITE_MGS, `${URL_SITE_MGS}/`])
    .limit(2);
  if (erreurSiteMgs || sitesMgs?.length !== 1) {
    console.error("[mgs-maintenance] Site MGS introuvable ou ambigu; aucune demande n'a ete purgee.", {
      erreur: erreurSiteMgs?.message ?? null,
      correspondances: sitesMgs?.length ?? 0,
    });
    return NextResponse.json(
      {
        error: "Le site MGS doit être identifié sans ambiguïté avant la purge des demandes.",
        journaux_supprimes: total,
        purge: bilan,
      },
      { status: 503 },
    );
  }

  const { data: demandesPurgeeData, error: erreurPurgeDemandes } = await supabase.rpc(
    "purger_demandes_expirees",
    { p_site_id: sitesMgs[0].id },
  );
  if (erreurPurgeDemandes) {
    console.error("[mgs-maintenance] Purge des demandes MGS impossible.", erreurPurgeDemandes.message);
    return NextResponse.json(
      {
        error: "La purge des demandes MGS a échoué.",
        journaux_supprimes: total,
        purge: bilan,
      },
      { status: 503 },
    );
  }

  const demandesPurgee = Array.isArray(demandesPurgeeData) ? demandesPurgeeData[0] : null;
  if (
    !demandesPurgee ||
    typeof demandesPurgee.supprimees !== "number" ||
    typeof demandesPurgee.reste_a_purger !== "boolean"
  ) {
    console.error("[mgs-maintenance] Résultat de purge des demandes MGS invalide.", demandesPurgeeData);
    return NextResponse.json(
      { error: "La purge des demandes MGS a renvoyé un résultat invalide.", journaux_supprimes: total },
      { status: 503 },
    );
  }

  if (demandesPurgee.reste_a_purger) {
    console.warn("[mgs-maintenance] Des demandes MGS hors conservation restent à purger.", {
      supprimees: demandesPurgee.supprimees,
      plus_ancienne: demandesPurgee.plus_ancienne ?? null,
    });
  } else {
    journaliser(PREFIXE, "Purge des demandes MGS terminee.", {
      supprimees: demandesPurgee.supprimees,
      retention_mois: 24,
    });
  }

  const { data: activitesPurgeesData, error: erreurPurgeActivites } = await supabase.rpc(
    "purger_activites_clients",
    { p_jours: 90 },
  );
  if (erreurPurgeActivites) {
    console.error("[mgs-maintenance] Purge des activites clients impossible.", erreurPurgeActivites.message);
    return NextResponse.json(
      {
        error: "La purge des activités clients a échoué.",
        journaux_supprimes: total,
        purge: bilan,
      },
      { status: 503 },
    );
  }

  const activitesPurgees = Array.isArray(activitesPurgeesData) ? activitesPurgeesData[0] : null;
  if (
    !activitesPurgees ||
    typeof activitesPurgees.supprimees !== "number" ||
    typeof activitesPurgees.reste_a_purger !== "boolean"
  ) {
    console.error("[mgs-maintenance] Resultat de purge des activites clients invalide.", activitesPurgeesData);
    return NextResponse.json(
      { error: "La purge des activités clients a renvoyé un résultat invalide.", journaux_supprimes: total },
      { status: 503 },
    );
  }
  if (activitesPurgees.reste_a_purger) {
    console.warn("[mgs-maintenance] Des activites clients hors retention restent a purger.", activitesPurgees);
  } else {
    journaliser(PREFIXE, "Purge des activites clients terminee.", {
      supprimees: activitesPurgees.supprimees,
      retention_jours: 90,
    });
  }

  // Espaces sans identifiant de site : signale, jamais modifie. Completer cette
  // colonne est une decision de donnee metier, pas une tache de maintenance.
  //
  // Un `count: 'exact', head: true` et non un `select(...).is('client_id', null)`
  // suivi d'un `.length` : la seule chose faite de ces lignes etait leur
  // nombre, donc les octets de chaque `id`, `name` et `tenant_id` etaient
  // transferes, mis en JSON et traverses en memoire pour etre jetes. En
  // `head`, PostgREST ne renvoie aucune ligne et ne demande que la premiere
  // colonne de l'index, ce que `sites_sans_client_id_idx` sert directement --
  // 5 pages d'index au lieu de 336 pages de table pour 20 000 espaces mesures.
  // La cle de la reponse ne change pas.
  const { count: sitesSansIdentifiant, error: erreurComptageSites } = await supabase
    .from("sites")
    .select("id", { count: "exact", head: true })
    .is("client_id", null);
  if (erreurComptageSites) {
    console.error("[mgs-maintenance] Comptage des sites sans identifiant impossible.", erreurComptageSites.message);
  }

  return NextResponse.json({
    ok: true,
    journaux_supprimes: total,
    retention_jours: JOURS_CONSERVATION,
    purge: bilan,
    demandes_mgs_supprimees: demandesPurgee.supprimees,
    demandes_mgs_hors_conservation_restantes: demandesPurgee.reste_a_purger,
    demandes_mgs_plus_ancienne_hors_conservation: demandesPurgee.plus_ancienne ?? null,
    retention_demandes_mgs_mois: 24,
    activites_clients_supprimees: activitesPurgees.supprimees,
    activites_clients_hors_retention_restantes: activitesPurgees.reste_a_purger,
    retention_activites_clients_jours: 90,
    sites_sans_identifiant: sitesSansIdentifiant ?? 0,
    empreinte: empreinte(String(total)),
  });
}