import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getAdminClient } from "@/lib/supabase-admin";
import { budgetTient, ecouleMs, journaliser, ouvrirBudget, LIMITE_EXECUTION_MS, MARGE_REPONSE_MS } from "@/lib/observabilite";

/**
 * Renouvellement des abonnements, une fois par jour.
 *
 * Cette route est le SEUL moteur de facturation recurrente de la plateforme.
 * Sans elle, `billing_subscriptions.current_period_end` n'avance jamais : aucune
 * facture n'est emise a l'echeance d'une periode, l'espace reste « abonne » pour
 * toujours, et la plateforme ne rapporte rien de ce qu'elle a vendu. La
 * fonction SQL `public.renew_subscriptions()` fait le travail ; cette route
 * l'appelle, la mesure, et dit ce qui s'est passe.
 *
 * Elle vit dans `app/api/v1/`, qui est un contrat public, sans passer par
 * `authenticateSite()` : c'est la meme exception que `v1/maintenance`, et pour
 * la meme raison — elle n'est appelable que par la tache planifiee de Vercel.
 * La protection est donc la meme, au caractere pres : `CRON_SECRET` compare en
 * temps constant, et un secret absent refuse tout le monde plutot que de
 * laisser la route ouverte.
 *
 * Une tache par jour suffit : une periode est mensuelle ou annuelle, et
 * `vercel.json` ne declare que des frequences quotidiennes (voir le commentaire
 * de `v1/maintenance` sur ce que Vercel fait des sous-frequences).
 *
 * Le budget de temps est une precaution, pas une mesure
 * ---------------------------------------------------
 * `renew_subscriptions()` fait tout en une seule transaction SQL. Si elle
 * deborde, la plateforme coupe la fonction, la transaction est annulee, et AUCUN
 * renouvellement n'est applique : le passage suivant reprendra le meme etat,
 * sans double facture. Un passage coupe coute donc une journee de facturation,
 * pas des ecritures a moitie faites.
 *
 * Ce que la route ne peut pas faire, et qui compte pour le cout : elle ne
 * decoupe pas le travail par lots. Un lot coupe au milieu laisserait des
 * abonnements renouvelles et d'autres echus, sans etat intermediaire consultable
 * — donc des factures emises pour une periode que personne n'a vue passer. La
 * fonction a donc choisi l'integralite ou le report, et cette route annonce le
 * budget plutot que de pretendre repartir le travail.
 */

export const dynamic = "force-dynamic";

/**
 * La limite est ecrite ici, et non laissee au defaut : le budget de temps se
 * calcule sur elle. C'est le meme motif que dans `v1/maintenance`, et pour la
 * meme raison — c'est ici qu'on regarde quand le cron ne passe plus.
 */
export const maxDuration = 60;

/**
 * Budget de temps accorde au passage SQL : la limite de la plateforme moins la
 * marge de reponse, comme partout dans le depot.
 *
 * Le nombre suppose une boucle d'abonnements echus, pas un balayage de table :
 * quelques secondes sur une base de taille normale. Le compteur
 * `abonnements_echus` de la reponse dit si ce nombre tient encore, avant que la
 * limite ne morde.
 */
const BUDGET_RENOUVELLEMENT_MS = LIMITE_EXECUTION_MS - MARGE_REPONSE_MS;

/** Prefixe des lignes de journal de cette tache, comme partout dans le depot. */
const PREFIXE = "mgs-renouvellement";

/** Jours avant echeance accordes a la facture emise. Aligne sur `creer_facture()`. */
const JOURS_ECHEANCE = 15;

/**
 * Comparaison a temps constant, identique a celle de `v1/maintenance`.
 *
 * Reprise telle quelle plutot que reecrite : deux implementations de la meme
 * comparaison finissent par divergir, et celle qui reste en `===` est celle que
 * personne ne relit.
 */
function autorise(request: Request) {
  const secret = process.env.CRON_SECRET;
  // Un secret absent ne doit pas desactiver la protection : au pire la route
  // refuse tout le monde tant qu'il n'est pas configure.
  if (!secret) return false;

  const fourni = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const attendu = Buffer.from(secret, "utf8");
  const recu = Buffer.from(fourni, "utf8");
  // timingSafeEqual exige deux tampons de meme longueur : comparer d'abord les
  // longueurs evite de lever, et ne fuit rien de utile.
  if (attendu.length !== recu.length) return false;
  return timingSafeEqual(attendu, recu);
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

  const budget = ouvrirBudget(BUDGET_RENOUVELLEMENT_MS);
  const supabase = getAdminClient();

  const { data, error } = await supabase.rpc("renew_subscriptions", { p_jours_echeance: JOURS_ECHEANCE });
  const dureeMs = ecouleMs(budget);

  // Un echec n'est pas « rien a faire ». La fonction annule sa transaction
  // entiere en levant : aucun abonnement n'a bouge, et la facture de la periode
  // suivante n'a pas ete emise. Il faut donc le dire comme une panne, pour que
  // la supervision ne confonde pas « rien n'a echoue » et « rien n'a ete a
  // faire ».
  if (error) {
    console.error("[mgs-renouvellement] Passage interrompu.", {
      duree_ms: dureeMs,
      budget_restant_ms: budget.limiteMs - dureeMs,
      erreur: error.message,
    });
    return NextResponse.json(
      {
        error: "Renouvellement interrompu. Aucun abonnement n’a été modifié.",
        duree_ms: dureeMs,
        budget_ms: BUDGET_RENOUVELLEMENT_MS,
      },
      { status: 503 },
    );
  }

  // supabase-js rend une fonction JSONB sous forme de liste d'une ligne.
  const bilan = ((Array.isArray(data) ? data[0] : data) ?? {}) as {
    abonnements_echus?: number;
    renouveles?: number;
    factures_emises?: number;
    resilies?: number;
    passes_en_retard?: number;
    reprises_de_retard?: number;
    conflits?: number;
    refuses?: number;
    factures?: string[];
  };

  const nombre = (valeur: number | undefined) => valeur ?? 0;
  const compte = {
    abonnements_echus: nombre(bilan.abonnements_echus),
    renouveles: nombre(bilan.renouveles),
    factures_emises: nombre(bilan.factures_emises),
    resilies: nombre(bilan.resilies),
    passes_en_retard: nombre(bilan.passes_en_retard),
    reprises_de_retard: nombre(bilan.reprises_de_retard),
    conflits: nombre(bilan.conflits),
    refuses: nombre(bilan.refuses),
  };

  const journal = { ...compte, duree_ms: dureeMs, budget_ms: BUDGET_RENOUVELLEMENT_MS, numeros: bilan.factures ?? [] };

  // Deux niveaux, et non un seul. Un abonnement echu qui n'a pas ete renouvele
  // est un client qui ne sera pas facture : c'est de l'argent qui ne rentre pas,
  // et rien d'autre dans le systeme ne le dira. Un conflit et un refus se
  // regardent de la meme facon, mais pas comme un « rien a echouer » — qui est
  // la seule situation reellement normale.
  if (compte.refuses > 0 || compte.conflits > 0) {
    console.warn("[mgs-renouvellement] Renouvellement partiel.", journal);
  } else {
    journaliser(PREFIXE, "Renouvellement termine.", journal);
  }

  // La marge sert a deux choses : eclairer avant que la limite de la plateforme
  // ne morde, et garder de la place pour serialiser la reponse, qui porte la
  // liste des factures emises.
  const tendu = !budgetTient(budget, dureeMs, MARGE_REPONSE_MS);

  return NextResponse.json({
    ok: true,
    ...compte,
    factures: bilan.factures ?? [],
    duree_ms: dureeMs,
    budget_ms: BUDGET_RENOUVELLEMENT_MS,
    ...(tendu ? { budget_tendu: true } : {}),
  });
}