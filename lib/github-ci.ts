/**
 * Rollup de l'état CI d'un commit GitHub, pour l'affichage dans la vue détail
 * d'un site (la vue GitHub du panneau Développement).
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UNE FONCTION PURE
 * ---------------------------------------------------------------------------
 * La route « sites/integrations » interroge l'API GitHub (check-runs et la
 * vérification combinée des statuses) et doit répondre à une seule question :
 * « cette pull request est-elle fusionnable ? » Inférer cela depuis deux
 * sources brutes directement dans le composant serait fragile et non testable ;
 * la règle tient en une fonction pure, couverte par la suite de tests.
 *
 * Les verdicts sont ceux de GitHub :
 *   - check-runs « queued »/« in_progress »/« waiting » → en cours ;
 *   - conclusion failure/cancelled/timed_out/action_required/stale → échec ;
 *   - success/neutral/skipped → ok (une CI skippée n'est pas un échec) ;
 *   - commit statuses : pending → en cours ; success → ok ; failure/error → échec.
 * Si AUCUNE source ne rapporte rien (projet sans CI), le verdict est « aucune »,
 * ce qui est différent d'« en cours » indéfiniment.
 */

export type EtatCi = "reussie" | "en_cours" | "echec" | "aucune";

type CheckRunBrut = { status?: unknown; conclusion?: unknown };
type StatusBrut = { state?: unknown };

export function agregerCi(
  checkRuns: readonly CheckRunBrut[],
  statuses: readonly StatusBrut[] = [],
): EtatCi {
  let echecs = 0;
  let enCours = 0;
  let ok = 0;

  for (const run of checkRuns) {
    if (!run || typeof run !== "object") continue;
    const status = typeof run.status === "string" ? run.status.toLowerCase() : "completed";
    const conclusion = typeof run.conclusion === "string" ? run.conclusion.toLowerCase() : null;
    if (status !== "completed") {
      enCours += 1;
      continue;
    }
    if (conclusion === "failure" || conclusion === "cancelled" || conclusion === "timed_out" || conclusion === "action_required" || conclusion === "stale") {
      echecs += 1;
    } else {
      // success, neutral, skipped, skipped… ou valeur inconnue post-completion : jamais un échec.
      ok += 1;
    }
  }

  for (const status of statuses) {
    if (!status || typeof status !== "object") continue;
    const state = typeof status.state === "string" ? status.state.toLowerCase() : null;
    if (state === "pending") enCours += 1;
    else if (state === "success") ok += 1;
    else if (state === "failure" || state === "error") echecs += 1;
  }

  if (echecs > 0) return "echec";
  if (enCours > 0) return "en_cours";
  if (ok > 0) return "reussie";
  return "aucune";
}

export const LIBELLES_CI: Record<EtatCi, string> = {
  reussie: "CI verte",
  en_cours: "CI en cours",
  echec: "CI échouée",
  aucune: "Pas de CI",
};

export function tonCi(etat: EtatCi): "vert" | "orange" | "rouge" | "neutre" {
  switch (etat) {
    case "reussie": return "vert";
    case "en_cours": return "orange";
    case "echec": return "rouge";
    default: return "neutre";
  }
}
