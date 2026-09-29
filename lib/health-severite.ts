/**
 * Severite des constats de la sonde `/api/health`, et statut global qui en decoule.
 *
 * Une sonde sert a dire « quelque chose est casse » au moment ou c'est vrai. Le
 * jour ou elle signale une panne sur un systeme qui fonctionne, l'equipe apprend
 * a la lire sans la lire, et elle ne sert plus a rien. C'est le seul piege d'un
 * monitoring, et il se paie cher : l'alarme permanente disparue, c'est l'alarme
 * qui manquera le jour du vrai incident.
 *
 * Trois niveaux, volontairement distincts. Ce qui les separe n'est pas une
 * question de seuil, c'est la nature meme du constat :
 *
 *   bloquante     la plateforme ne peut plus servir. La base ne repond pas, une
 *                 table attendue n'existe pas : les requetes des clients
 *                 echouent toutes. -> statut « hs », HTTP 503.
 *
 *   a_surveiller  defaillance reelle, mais circonscrite : la plateforme repond
 *                 encore. Une boutique cliente joignable il y a deux heures et
 *                 injoignable maintenant, une adresse jamais renseignee, une base
 *                 en retard d'une migration, une lecture impossible. Cela se
 *                 corrige, donc cela s'affiche, mais ce n'est pas la plateforme
 *                 qui est tombee. -> statut « degrade », HTTP 200.
 *
 *   information   un etat normal du monde, pas un defaut. -> aucun effet sur le
 *                 statut global, uniquement une metrique.
 *
 * Pourquoi l'inactivite est une information et non une defaillance : la
 * question « la plateforme repond-elle ? » et la question « la plateforme a-t-elle
 * ete sollicitee recemment ? » n'ont pas la meme reponse chez une boutique
 * calme. Un site joignable dont l'API n'a pas ete appelee depuis deux heures
 * repond « oui » a la premiere. Compter cela comme une panne revient a crier au
 * secours parce qu'une boutique est fermee le soir, ou n'a pas encore de trafic.
 * Ce que la boutique fait de ses propres horaires ne releve pas de l'etat de
 * sante de la plateforme.
 *
 * Ce module ne connait ni la base, ni les tables : il ne fait que classer et
 * conclure. Les regles de severite sont donc ecrites ici, en un seul endroit, et
 * pas reparties dans la reponse JSON sous forme de booleens a interpreter.
 */

/** Etat global de la plateforme, tel que le lit un humain ou un moniteur. */
export type StatutSante = "ok" | "degrade" | "hs";

/** Poids d'un constat sur l'etat global. Voir la grille en tete de module. */
export type Severite = "bloquante" | "a_surveiller" | "information";

export type Verification = {
  nom: string;
  ok: boolean;
  severite: Severite;
  detail?: string;
};

/**
 * Etat global, derive des seules verifications.
 *
 * Fonction pure, et seul endroit du depot ou un statut est calcule. Le statut
 * ne peut donc pas etre « degrade » avec tous les controles a `ok » : il n'existe
 * aucun autre moyen de le produire, donc aucune variable a avoir oublie d'aligner
 * l'etat du systeme avec celui de ses controles. Une inactivite ne peut plus
 * s'y glisser que si quelqu'un la remet volontairement dans `verifications` avec
 * une severite de defaillance.
 *
 * Un constat `information` en echec ne change rien : c'est le contrat, pas un
 * oubli.
 */
export function statutSante(verifications: Verification[]): StatutSante {
  if (verifications.some((v) => !v.ok && v.severite === "bloquante")) return "hs";
  if (verifications.some((v) => !v.ok && v.severite === "a_surveiller")) return "degrade";
  return "ok";
}

/**
 * Code HTTP : 503 pour « hs », 200 pour tout le reste, « degrade » compris.
 *
 * Volontairement inchange. Un moniteur externe — Vercel, UptimeRobot, un cron,
 * une sonde tierce — interprete 5xx comme « le service est tombe » et declenche
 * une alerte. Passer « degrade » en 503 remplacerait l'alarme fausse « le systeme
 * est degrade » par l'alarme plus grave « le systeme est mort », sur un systeme
 * qui repond. Le code porte la panne, le corps porte le detail : c'est ce
 * partage qui evite la page a 3h du matin pour une boutique sans visiteur.
 */
export function codeHttpSante(statut: StatutSante): 200 | 503 {
  return statut === "hs" ? 503 : 200;
}

/**
 * Grandeur d'activite destinee au resume.
 *
 * Volontairement la seule mesure reprise ici : les defaillances sont, elles,
 * deja decrites par le `detail` de leur verification, et les recopier une
 * seconde fois dans une phrase donnerait deux formulations a tenir a jour.
 */
export type MesuresSonde = {
  /** Boutiques joignables sans appel recent, ou `null` si non mesure. */
  inactives: number | null;
  fenetreActiviteMinutes: number;
};

function pluriel(n: number, singulier: string): string {
  return `${n} ${singulier}${n > 1 ? "s" : ""}`;
}

/**
 * Phrase unique expliquant l'etat, en clair.
 *
 * Elle reprend les constats reellement mesures, jamais une hypothese : si une
 * grandeur n'a pas pu etre mesuree, elle n'est pas annoncee. Le but est qu'un
 * lecteur ne doive pas reconstituer la regle lui-meme — c'est precisement le
 * travail que la sonde doit faire a sa place, sinon la reglederive et le
 * prochain lecteur la reapplique de travers.
 */
export function resumeSante(statut: StatutSante, verifications: Verification[], mesures: MesuresSonde): string {
  // Les causes sont les constats eux-memes, dans les mots de leur `detail` : le
  // resume ne reformule rien, il ne fait que lire ce que la route a mesure. Une
  // seule formulation a tenir a jour, donc rien qui puisse diverger du tableau
  // des verifications.
  const causes = verifications
    .filter((v) => !v.ok && v.severite !== "information")
    .map((v) => v.detail ?? v.nom);
  const { inactives, fenetreActiviteMinutes } = mesures;

  // Inactivite : toujours annoncee, toujours qualifiee. C'est la ligne qui
  // empeche de relire « 1 boutique inactive » comme « 1 boutique cassee ».
  const calme = inactives
    ? ` ${pluriel(inactives, "boutique joignable sans appel depuis plus de")} ${fenetreActiviteMinutes} minutes : inactivite, pas une panne.`
    : "";

  if (statut === "hs") {
    return `Plateforme hors service : ${causes.join(" ; ") || "constat bloquant"}.${calme}`;
  }

  if (statut === "degrade") {
    return `Plateforme degradee : ${causes.join(" ; ") || "controle en echec"}.${calme}`;
  }

  // `statut === "ok"` garantit qu'aucun constat n'a de cause a annoncer :
  // `statutSante` n'aurait pas retourne « ok » sinon. Le resume n'ajoute donc
  // rien sur ce point, il ne peut pas se contredire.
  return `Plateforme operationnelle.${calme}`;
}
