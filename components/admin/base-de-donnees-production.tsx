"use client";

import { useCallback, useEffect, useState } from "react";

import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import type { DemandeConfirmation } from "./etats";
import styles from "./base-de-donnees-production.module.css";

/**
 * Base de donnees de production, pilotee depuis le centre de controle.
 *
 * Aucune ecriture SQL ne part du serveur de la console : les deux gestes
 * lancent un workflow GitHub du depot de la plateforme, avec confirmation
 * manuelle dans le workflow lui-meme. La carte affiche l'etat des derniers
 * runs pour que l'operateur verifie le resultat plutot que de faire confiance
 * au clic.
 *
 * Le franchissement du portillon est reserve au proprietaire (permission
 * `production.deploy`), sous code personnel, et journalise.
 */

type RunWorkflow = {
  id: number;
  statut: string | null;
  conclusion: string | null;
  declenche_par: string | null;
  branche: string | null;
  cree_le: string | null;
  url: string | null;
};

type EtatRuns = {
  depot: string;
  migrations: RunWorkflow[];
  sauvegarde: RunWorkflow[];
  github?: { configure: boolean; portee_workflow: boolean | null };
};

const FORMAT_DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

function libelleRun(run: RunWorkflow): string {
  const quand = run.cree_le ? FORMAT_DATE.format(new Date(run.cree_le)) : `#${run.id}`;
  const geste = `${quand} · ${run.declenche_par ?? "système"}`;
  const CONCLUSIONS: Record<string, string> = {
    success: "réussi", failure: "échoué", cancelled: "annulé", timed_out: "délai dépassé",
    action_required: "action requise", startup_failure: "échec au démarrage", blocked: "bloqué",
  };
  const STATUTS: Record<string, string> = {
    completed: "terminé", in_progress: "en cours", queued: "en file", waiting: "en attente",
    pending: "en attente", requested: "demandé",
  };
  const etat = run.statut === "completed"
    ? CONCLUSIONS[run.conclusion ?? ""] ?? run.conclusion ?? "terminé"
    : STATUTS[run.statut ?? ""] ?? run.statut ?? "en file";
  return `${geste} — ${etat}`;
}

export function BaseDeDonneesProduction({
  confirmer,
  canProduction,
}: {
  confirmer: (demande: DemandeConfirmation) => void;
  canProduction: boolean;
}) {
  const [etat, setEtat] = useState<EtatRuns | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [actionEnCours, setActionEnCours] = useState<"migrations" | "sauvegarde" | null>(null);
  const [relancePolling, setRelancePolling] = useState(0);

  const lireRuns = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/development/base-de-donnees", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const corps = (await reponse.json().catch(() => null)) as EtatRuns & { error?: unknown } | null;
      if (!reponse.ok) {
        throw new Error(corps && typeof corps.error === "string" ? corps.error : "L’état des workflows est indisponible.");
      }
      setEtat({ depot: corps?.depot ?? "", migrations: corps?.migrations ?? [], sauvegarde: corps?.sauvegarde ?? [] });
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "L’état des workflows est indisponible.");
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    /** Le chargement demarre hors de la passe de rendu de l'effet (react-hooks/set-state-in-effect). */
    const id = window.setTimeout(() => void lireRuns(), 0);
    return () => window.clearTimeout(id);
  }, [lireRuns]);

  /**
   * Après un lancement réussi, la carte suit l'exécution du workflow :
   * 6 lectures espacées de 5 s (30 s au total), jusqu'à ce que le run
   * apparaisse comme terminé — ou que le budget de 30 s soit épuisé.
   */
  useEffect(() => {
    if (relancePolling === 0) return;
    let compte = 0;
    const intervalle = window.setInterval(() => {
      compte += 1;
      if (compte > 6) {
        window.clearInterval(intervalle);
        return;
      }
      void lireRuns();
    }, 5_000);
    return () => window.clearInterval(intervalle);
  }, [relancePolling, lireRuns]);

  const lancer = (action: "appliquer_migrations" | "sauvegarde_complete") => {
    const estMigrations = action === "appliquer_migrations";
    setActionEnCours(estMigrations ? "migrations" : "sauvegarde");
    confirmer({
      titre: estMigrations
        ? "Appliquer les migrations sur la base de production ?"
        : "Lancer une sauvegarde complète de la production ?",
      description: estMigrations
        ? "Le workflow « Base de données MGS » va vérifier la connexion, lister l’état des migrations et appliquer celles qui manquent sur la base partagée. Toute la chaîne — plateforme, Faso Mode, Royal Shop — en est affectée. Vérifiez d’abord dans vos migrations qu’aucun fichier n’est en attente sans validation."
        : "Le workflow « Sauvegarde production » produit un pg_dump complet (comptes, commandes, tickets, journaux) publié en artifact privé du dépôt, téléchargeable pendant 30 jours. Aucune écriture sur la base n’est effectuée.",
      libelleConfirmer: estMigrations ? "Appliquer les migrations" : "Lancer la sauvegarde",
      ton: estMigrations ? "rouge" : "neutre",
      ...(estMigrations
        ? {
            saisieRequise: {
              libelle: "Saisissez « migrer » pour confirmer",
              valeur: "migrer",
            },
          }
        : {}),
      action: async () => {
        setErreur(null);
        try {
          const reponse = await fetchAvecReauthentification("/api/admin/development/base-de-donnees", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action }),
          });
          // Échap : aucun code saisi, rien n'est lancé et rien n'est dit.
          if (estAnnulationStepUp(reponse)) return;
          const corps = (await reponse.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
          if (!reponse.ok) {
            throw new Error(corps && typeof corps.error === "string" ? corps.error : "Le lancement a échoué.");
          }
          // Le workflow vient d'être déclenché : l'état va bientôt changer.
          setRelancePolling((valeur) => valeur + 1);
        } catch (cause) {
          setErreur(cause instanceof Error ? cause.message : "Le lancement a échoué.");
        } finally {
          setActionEnCours(null);
        }
      },
    });
  };

  const dernierMigration = etat?.migrations[0] ?? null;
  const derniereSauvegarde = etat?.sauvegarde[0] ?? null;

  return (
    <section className={styles.bloc} aria-labelledby="base-de-donnees-production">
      <div className={styles.entete}>
        <div>
          <h3 id="base-de-donnees-production" className={styles.titre}>Base de données de production</h3>
          <p className={styles.note}>
            Réparations et sauvegardes passent par les workflows protégés du dépôt, jamais par un SQL direct depuis ce serveur.
            {etat?.depot ? <> Dépôt : <code>{etat.depot}</code>.</> : null}
          </p>
        </div>
        <button type="button" className={styles.actionFantome} onClick={() => void lireRuns()} disabled={chargement}>
          {chargement ? "Actualisation…" : "Actualiser l’état"}
        </button>
      </div>

      {erreur ? <p className="notice error" role="alert">{erreur}</p> : null}

      {etat?.github?.portee_workflow === false ? (
        <p className="notice warning" role="status">
          Le jeton GitHub serveur (MGS_GITHUB_TOKEN) n’a pas la portée <code>workflow</code> :
          les lancements de workflows échoueront. Ajoutez-la dans Vercel — projet plateforme →
          Settings → Environment Variables → MGS_GITHUB_TOKEN — ou créez un jeton dédié avec cette portée.
        </p>
      ) : etat?.github?.portee_workflow === null ? (
        <p className="notice warning" role="status">
          La portée du jeton GitHub ne peut pas être lue (jeton fine-grained ou GitHub App).
          Les lancements fonctionneront si le jeton autorise l’action sur le dépôt ; en cas d’échec, utilisez le message d’erreur affiché.
        </p>
      ) : null}

      <div className={styles.grille}>
        <article className={styles.carte}>
          <h4>Appliquer les migrations</h4>
          <p className={styles.note}>
            Lance le workflow « Base de données MGS » avec <code>appliquer_migrations_production=true</code>. À utiliser après un push contenant des migrations.
          </p>
          {dernierMigration ? (
            <p className={styles.run}>
              Dernier run :{" "}
              {dernierMigration.url
                ? <a href={dernierMigration.url} target="_blank" rel="noreferrer noopener">{libelleRun(dernierMigration)}</a>
                : libelleRun(dernierMigration)}
            </p>
          ) : (
            <p className={styles.run}>Aucun run lu pour l’instant.</p>
          )}
          {canProduction ? (
            <button
              type="button"
              className={styles.actionRouge}
              disabled={actionEnCours !== null}
              onClick={() => lancer("appliquer_migrations")}>
              {actionEnCours === "migrations" ? "Lancement…" : "Appliquer les migrations"}
            </button>
          ) : (
            <p className={styles.roleRequis}>Réservé au propriétaire de la plateforme.</p>
          )}
        </article>

        <article className={styles.carte}>
          <h4>Sauvegarde complète</h4>
          <p className={styles.note}>
            Lance le workflow « Sauvegarde production » : pg_dump complet publié en artifact privé du dépôt, conservé 30 jours.
          </p>
          {derniereSauvegarde ? (
            <p className={styles.run}>
              Dernier run :{" "}
              {derniereSauvegarde.url
                ? <a href={derniereSauvegarde.url} target="_blank" rel="noreferrer noopener">{libelleRun(derniereSauvegarde)}</a>
                : libelleRun(derniereSauvegarde)}
            </p>
          ) : (
            <p className={styles.run}>Aucune sauvegarde lue pour l’instant.</p>
          )}
          {canProduction ? (
            <button
              type="button"
              className={styles.actionSecondaire}
              disabled={actionEnCours !== null}
              onClick={() => lancer("sauvegarde_complete")}>
              {actionEnCours === "sauvegarde" ? "Lancement…" : "Lancer une sauvegarde complète"}
            </button>
          ) : (
            <p className={styles.roleRequis}>Réservé au propriétaire de la plateforme.</p>
          )}
        </article>
      </div>
    </section>
  );
}
