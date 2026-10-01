import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Identites des membres d'espace, resolues une fois pour toutes.
 *
 * ---------------------------------------------------------------------------
 * LE COUT QU'ON SUPPRIME
 * ---------------------------------------------------------------------------
 * L'onglet « Admins » lisait `tenant_memberships`, puis resolvait chaque
 * `user_id` par un appel HTTP a l'API d'administration de Supabase : une
 * requete par personne, par vagues de douze. Une page de cent espaces a deux
 * cents membres valait vingt mille allers-retours pour une reponse de cent
 * lignes. C'etait le seul cout du depot qui ne tendait vers aucune constante,
 * et il ne tenait ni a la taille de la base ni a un index : aucun index ne
 * rend `auth.users` adressable depuis PostgREST, qui ne voit pas le schema
 * d'authentification.
 *
 * ---------------------------------------------------------------------------
 * LE CHEMIN RETENU
 * ---------------------------------------------------------------------------
 * Une lecture groupee de `membres_cache` — une requete pour toute la page —
 * puis, pour les seules identites absentes du cache, l'API d'administration,
 * en vagues bornees. Chaque reussite est ecrite dans le cache, donc le cout
 * d'une identite est paye UNE FOIS et plus jamais : la deuxieme ouverture de
 * l'onglet ne coute plus un seul aller-retour.
 *
 * C'est la raison pour laquelle le plafond d'appels peut rester bas sans
 * risque de mentir : une identite non resolue n'est pas perdue, elle est
 * simplement reportee. Les identites deja resolues quittent le lot des
 * absentes a la lecture suivante, donc le cache se remplit toujours dans le
 * meme sens et le plafond ne peut pas « figer » un registre a moitie vide.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UNE TABLE ET NON UN CACHE EN MEMOIRE
 * ---------------------------------------------------------------------------
 * Un cache en memoire ne vit que le temps d'une instance. Sur une plateforme
 * deployee, chaque fonction serverless a sa propre memoire : le cache serait
 * froid a chaque requete, donc inutile. Une table est partagee par toutes les
 * instances et survit a un redeloiement. C'est la meme raison qui fait que la
 * presence d'un site vit en base (`lib/site-presence.ts`) et pas dans un objet
 * module.
 *
 * ---------------------------------------------------------------------------
 * L'ETAT DE CONFIRMATION, ET LA CONTRAINTE DE LA TABLE
 * ---------------------------------------------------------------------------
 * L'onglet distingue trois etats par personne : adresse inconnue, adresse
 * connue mais compte jamais active, adresse connue et compte active. Les deux
 * derniers viennent de `auth.users`, donc ils ne se reconstruisent pas — et
 * `membres_cache` ne porte, pour l'identite, qu'une colonne de texte libre.
 * La distinction y est donc notee dans `label`, et nulle part ailleurs.
 *
 * On note l'etat plutot que de ne garder que l'adresse parce que l'autre
 * choix perd une information sans le dire : un cache qui ne retient que
 * l'adresse fait disparaitre la mention « compte non active » de tous les
 * membres des la deuxieme ouverture, sans qu'aucune erreur ne soit levee. Une
 * information qui disparait silencieusement est pire qu'un encodage lisible.
 * Une colonne dediee resterait le bon choix ; elle se pose par migration,
 * donc hors de portee de cette route.
 */

/**
 * Identifiants lus dans le cache par tranche.
 *
 * La lecture passe par un `in`, donc par une chaine de requete : cent
 * identifiants font environ 3,8 ko d'URL, ce qui reste sous la taille que
 * PostgREST et les proxys acceptent de recevoir. Au-dela, le risque n'est pas
 * un resultat faux mais une requete refusee — donc un cache apparemment vide,
 * et le retour involontaire au chemin par defaut.
 */
export const IDENTITES_PAR_LECTURE_CACHE = 100;

/**
 * Appels a l'API d'administration par requete, tous membres confondus.
 *
 * C'est un plafond GLOBAL et non un plafond par espace : c'est le total qui
 * fixe le temps de reponse, puisque les vagues sont sequentielles.
 *
 * Le nombre 120 vient de la page par defaut. La console affiche vingt espaces
 * a la fois (`TAILLE_PAGE_PAR_DEFAUT`), et un espace reels porte un
 * responsable, un administrateur et quelques clients : six personnes par
 * espace sont deja un cas de figure genereux, et cela fait exactement cent
 * vingt identites. La page que l'operateur ouvre le plus souvent se resout
 * donc en entier, cache vide ou pas.
 *
 * Un plafond plus bas afficherait « identite non resolue » a tort sur cette
 * page ; un plafond plus haut reproduirait le defaut que ce module existe pour
 * supprimer, car les vingt mille appels du code d'avant n'etaient rien d'autre
 * que l'absence de plafond. Cent vingt, c'est dix vagues de douze.
 *
 * Ce qui se passe au-dela est visible dans la reponse : la ligne porte
 * `identite: "non_resolue"`, elle reste lisible, et elle sera resolue a la
 * lecture suivante puisque les reussites precedentes sont en cache.
 */
export const PLAFOND_APPELS_IDENTITE = 120;

/**
 * Identites resolues par vague.
 *
 * Douze, comme avant : c'est le budget de requetes en vol retenu par la sonde
 * de joignabilite (`lib/site-availability.ts`), et une vague plus large ne
 * ferait que transformer une limite en rafale.
 */
export const IDENTITES_PAR_VAGUE = 12;

/** Etats possibles d'une identite, tels que l'onglet doit savoir les nommer. */
export type EtatIdentite = "connue" | "inconnue" | "non_resolue";

/** Ce que l'onglet sait d'une personne. */
export type IdentiteMembre = {
  email: string | null;
  confirmed: boolean | null;
  etat: EtatIdentite;
};

const LIBELLE_CONFIRME = "confirme";
const LIBELLE_NON_CONFIRME = "non_confirme";

/** Une identite dont l'appel a echoue : elle est inconnue, pas absente. */
function nonResolue(): IdentiteMembre {
  return { email: null, confirmed: null, etat: "non_resolue" };
}

/** Decoupe une liste en tranches de taille fixe. */
function parTranches<T>(valeurs: T[], taille: number): T[][] {
  const tranches: T[][] = [];
  for (let debut = 0; debut < valeurs.length; debut += taille) {
    tranches.push(valeurs.slice(debut, debut + taille));
  }
  return tranches;
}

type LigneCache = { user_id: string; email: string | null; label: string | null };

/**
 * Les identites d'une liste de membres d'espace, par `user_id`.
 *
 * Contrat : la carteReturned porte une ENTREE pour chaque identite resolue
 * ou tentee. Une identite non resolue y figure quand meme, avec l'etat
 * `non_resolue`, parce qu'une ligne d'onglet sans adresse reste lisible —
 * l'ecran ecrit alors que l'identite n'a pas ete obtenue — alors qu'une ligne
 * absente ferait disparaitre la personne du registre.
 *
 * Aucune erreur n'est levee : un registre illisible vaut un registre vide, et
 * une identite illisible vaut une identite inconnue. Les deux se voient, et
 * aucune ne fait tomber la section.
 */
export async function resoudreIdentites(
  supabase: SupabaseClient<any, any, any>,
  comptes: string[],
): Promise<Map<string, IdentiteMembre>> {
  const identites = new Map<string, IdentiteMembre>();
  const demandes = [...new Set(comptes.filter(Boolean))];
  if (!demandes.length) return identites;

  // -- 1. Le cache, en lecture groupee ---------------------------------------
  //
  // Une requete par tranche d'identifiants. La table peut ne pas exister
  // encore — la migration 202610020001 n'est pas forcement appliquee sur la
  // base au moment ou l'onglet s'ouvre — et l'onglet doit rester utilisable
  // dans ce cas. L'echec est donc note, jamais propage, et il ne desactive que
  // l'ecriture : le cache relu dans la meme requete reste valable.
  let cacheEcriture = true;
  const lus = await Promise.all(
    parTranches(demandes, IDENTITES_PAR_LECTURE_CACHE).map(async (tranche) => {
      const { data, error } = await supabase
        .from("membres_cache")
        .select("user_id,email,label")
        .in("user_id", tranche);
      if (error) {
        cacheEcriture = false;
        console.error("[mgs-admin] Cache des identites illisible.", { code: error.code, message: error.message });
        return [] as LigneCache[];
      }
      return (data ?? []) as LigneCache[];
    }),
  );

  for (const ligne of lus.flat()) {
    // Une entree de cache vaut pour une adresse, quelle qu'elle soit : une
    // ligne sans adresse est une reponse deja obtenue, pas une identite a
    // reconduire vers l'API.
    identites.set(ligne.user_id, {
      email: ligne.email,
      confirmed: ligne.label === LIBELLE_NON_CONFIRME ? false : ligne.label === LIBELLE_CONFIRME ? true : null,
      etat: "connue",
    });
  }

  // -- 2. Les absentes, bornees ----------------------------------------------
  const absentes = demandes.filter((id) => !identites.has(id));
  if (!absentes.length) return identites;

  const retenues = absentes.slice(0, PLAFOND_APPELS_IDENTITE);
  if (retenues.length < absentes.length) {
    console.error("[mgs-admin] Plafond d'appels d'identite atteint.", {
      demandees: absentes.length,
    });
  }

  const resolues: LigneCache[] = [];
  for (let debut = 0; debut < retenues.length; debut += IDENTITES_PAR_VAGUE) {
    const vague = retenues.slice(debut, debut + IDENTITES_PAR_VAGUE);
    const reponses = await Promise.allSettled(
      vague.map(async (id) => {
        const { data, error } = await supabase.auth.admin.getUserById(id);
        if (error) throw error;
        // Un compte absent se dit « adresse inconnue », pas « non confirme » :
        // `confirmed` vaut null et l'ecran le distingue d'un compte actif.
        if (!data.user) return { id, email: null, confirmed: null };
        // `email_confirmed_at` est la meme colonne que celle que lisait
        // `admin_roster` : la lecture n'a pas change de sens, seulement de
        // point d'entree.
        return { id, email: data.user.email ?? null, confirmed: Boolean(data.user.email_confirmed_at) };
      }),
    );

    reponses.forEach((reponse, i) => {
      const id = vague[i];
      if (reponse.status === "rejected") {
        // Un echec n'efface rien : la ligne reste au registre, avec son etat
        // `non_resolue`. Le journal du serveur suffit a voir que l'identite
        // n'a pas suivi, et la lecture suivante retentera.
        identites.set(id, nonResolue());
        console.error("[mgs-admin] Identite de membre illisible.", { membre: id, raison: reponse.reason });
        return;
      }
      const valeur = reponse.value;
      if (valeur.email === null) {
        identites.set(id, { email: null, confirmed: null, etat: "inconnue" });
        return;
      }
      const confirmed = valeur.confirmed === true;
      identites.set(id, { email: valeur.email, confirmed, etat: "connue" });
      resolues.push({
        user_id: id,
        email: valeur.email,
        label: confirmed ? LIBELLE_CONFIRME : LIBELLE_NON_CONFIRME,
      });
    });
  }

  // -- 3. Le cache, en ecriture ------------------------------------------------
  //
  // Seules les reussites sont ecrites. Un echec d'appel, un compte absent et
  // un depassement de plafond ne sont JAMAIS memorises : une absence
  // memorisee serait reappliquee a chaque lecture, donc pour toujours, alors
  // qu'elle ne vaut que pour celle-ci.
  if (cacheEcriture && resolues.length) {
    const maintenant = new Date().toISOString();
    const ecritures = await Promise.all(
      parTranches(resolues, IDENTITES_PAR_LECTURE_CACHE).map((tranche) =>
        supabase
          .from("membres_cache")
          .upsert(
            tranche.map((ligne) => ({ ...ligne, maj_le: maintenant })),
            // `ignoreDuplicates` : deux ouvertures simultanees peuvent
            // resoudre la meme personne, et la seconde ecriture n'apporte rien
            // de neuf. Elle ne doit pas non plus ecraser une ligne fraichement
            // ecrite par une resolution plus recente.
            { onConflict: "user_id", ignoreDuplicates: true },
          ),
      ),
    );
    for (const resultat of ecritures) {
      if (resultat.error) {
        console.error("[mgs-admin] Cache des identites non ecrit.", {
          code: resultat.error.code,
          message: resultat.error.message,
        });
      }
    }
  }

  return identites;
}
