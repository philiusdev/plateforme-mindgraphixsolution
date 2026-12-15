"use client";

import { useCallback, useEffect, useState } from "react";

import { displayDate, Horodatage } from "./affichage";
import styles from "./base-de-donnees-production.module.css";

/**
 * Base de donnees de production, en lecture seule.
 *
 * Deux lectures reelles depuis `mgs-vps`, relaees par la console :
 * les sauvegardes quotidiennes du VPS (`/api/admin/sauvegardes`,
 * `platform_admins.manage`) et les migrations appliquees
 * (`/api/admin/systeme`, `security.view`). Aucun bouton de
 * declenchement n'est propose : les sauvegardes sont automatiques sur
 * le VPS et les migrations s'appliquent a chaque deploiement.
 *
 * Chaque carte affiche son erreur telle quelle (403 sans permission,
 * backend injoignable) : jamais de zero ni de date inventes quand une
 * lecture manque.
 */

type Sauvegarde = {
  nom: string;
  date: string | null;
  taille_bytes: number;
  sha256_present: boolean;
};

type ReponseSauvegardes = {
  sauvegardes: Sauvegarde[];
  avertissements: string[];
};

type MigrationsSysteme = {
  nombre: number | null;
  derniere_creation: string | null;
};

type ReponseSysteme = {
  // Absent chez un ancien backend : la carte degrade en « Non renseigné ».
  migrations?: MigrationsSysteme | null;
  avertissements?: string[];
};

function messageErreur(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const erreur = (payload as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
    if (erreur && typeof erreur === "object" && "message" in erreur) {
      const message = (erreur as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return fallback;
}

async function lireJson<T>(chemin: string, fallback: string): Promise<T> {
  const reponse = await fetch(chemin, { cache: "no-store", headers: { accept: "application/json" } });
  const corps = await reponse.json().catch(() => null);
  if (!reponse.ok) throw new Error(messageErreur(corps, fallback));
  return corps as T;
}

/** Une taille en octets, dite en Ko/Mo/Go — « — » quand elle est illisible. */
function formaterTaille(tailleBytes: number | null | undefined): string {
  if (typeof tailleBytes !== "number" || !Number.isFinite(tailleBytes) || tailleBytes < 0) return "—";
  const unites = ["octets", "Ko", "Mo", "Go"];
  let valeur = tailleBytes;
  let unite = 0;
  while (valeur >= 1024 && unite < unites.length - 1) {
    valeur /= 1024;
    unite += 1;
  }
  const formatee = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(valeur);
  return `${formatee} ${unites[unite]}`;
}

export function BaseDeDonneesProduction({
  canViewSauvegardes = false,
  canViewSysteme = false,
}: {
  /** Sauvegardes : `platform_admins.manage` (proprietaire seul) cote serveur. */
  canViewSauvegardes?: boolean;
  /** Migrations via systeme : `security.view` cote relais et API. */
  canViewSysteme?: boolean;
} = {}) {
  const [sauvegardes, setSauvegardes] = useState<ReponseSauvegardes | null>(null);
  const [erreurSauvegardes, setErreurSauvegardes] = useState<string | null>(null);
  const [systeme, setSysteme] = useState<ReponseSysteme | null>(null);
  const [erreurSysteme, setErreurSysteme] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  // Horloge a l'ouverture puis a chaque lecture terminee : jamais appelee pendant le rendu (react-hooks/purity).
  const [maintenant, setMaintenant] = useState(() => Date.now());

  const lire = useCallback(async () => {
    setChargement(true);
    const [sauvegardesResultat, systemeResultat] = await Promise.allSettled([
      canViewSauvegardes
        ? lireJson<ReponseSauvegardes>("/api/admin/sauvegardes", "Les sauvegardes sont indisponibles.")
        : Promise.resolve(null),
      canViewSysteme
        ? lireJson<ReponseSysteme>("/api/admin/systeme", "Les migrations sont indisponibles.")
        : Promise.resolve(null),
    ]);
    if (sauvegardesResultat.status === "fulfilled") {
      setSauvegardes({
        sauvegardes: Array.isArray(sauvegardesResultat.value?.sauvegardes)
          ? sauvegardesResultat.value.sauvegardes
          : [],
        avertissements: Array.isArray(sauvegardesResultat.value?.avertissements)
          ? sauvegardesResultat.value.avertissements
          : [],
      });
      setErreurSauvegardes(null);
    } else {
      setSauvegardes(null);
      setErreurSauvegardes(
        sauvegardesResultat.reason instanceof Error
          ? sauvegardesResultat.reason.message
          : "Les sauvegardes sont indisponibles.",
      );
    }
    if (systemeResultat.status === "fulfilled") {
      setSysteme(
        systemeResultat.value && typeof systemeResultat.value === "object" ? systemeResultat.value : {},
      );
      setErreurSysteme(null);
    } else {
      setSysteme(null);
      setErreurSysteme(
        systemeResultat.reason instanceof Error
          ? systemeResultat.reason.message
          : "Les migrations sont indisponibles.",
      );
    }
    setMaintenant(Date.now());
    setChargement(false);
  }, [canViewSauvegardes, canViewSysteme]);

  useEffect(() => {
    /** Le chargement demarre hors de la passe de rendu de l'effet (react-hooks/set-state-in-effect). */
    const id = window.setTimeout(() => void lire(), 0);
    return () => window.clearTimeout(id);
  }, [lire]);

  // Tri par date descendante : la derniere sauvegarde est la plus recente,
  // jamais la premiere de la liste serveur. Dates illisibles en fin de liste.
  const sauvegardesTriees = [...(sauvegardes?.sauvegardes ?? [])].sort((gauche, droite) => {
    const instant = (valeur: string | null) => {
      const date = valeur ? Date.parse(valeur) : Number.NaN;
      return Number.isFinite(date) ? date : null;
    };
    const gaucheInstant = instant(gauche.date);
    const droiteInstant = instant(droite.date);
    if (gaucheInstant === null && droiteInstant === null) return 0;
    if (gaucheInstant === null) return 1;
    if (droiteInstant === null) return -1;
    return droiteInstant - gaucheInstant;
  });
  const derniere = sauvegardesTriees[0] ?? null;
  const derniereAgeMs = derniere?.date ? maintenant - Date.parse(derniere.date) : null;
  const derniereAncienne =
    derniereAgeMs !== null && Number.isFinite(derniereAgeMs) && derniereAgeMs > 48 * 60 * 60 * 1000;
  const migrations = systeme && "migrations" in systeme ? systeme.migrations ?? null : null;
  const avertissementsSysteme = Array.isArray(systeme?.avertissements) ? systeme.avertissements : [];

  return (
    <section className={styles.bloc} aria-labelledby="base-de-donnees-production">
      <div className={styles.entete}>
        <div>
          <h3 id="base-de-donnees-production" className={styles.titre}>Base de données de production</h3>
          <p className={styles.note}>
            Sauvegardes quotidiennes du VPS et migrations appliquées, en lecture seule.
            Aucun déclenchement ne part de cette console.
          </p>
        </div>
        <button type="button" className={styles.actionFantome} onClick={() => void lire()} disabled={chargement}>
          {chargement ? "Actualisation…" : "Actualiser"}
        </button>
      </div>

      <div className={styles.grille}>
        <article className={styles.carte}>
          <h4>Sauvegardes</h4>
          <p className={styles.note}>
            Sauvegardes automatiques quotidiennes sur le VPS, avec empreinte SHA-256 quand elle est présente.
            Lecture seule : aucune sauvegarde ne se déclenche depuis la console.
          </p>
          {!canViewSauvegardes ? (
            <p className="notice warning" role="note">Réservé aux propriétaires de la plateforme.</p>
          ) : chargement && !sauvegardes && !erreurSauvegardes ? (
            <p className={styles.run}>Lecture des sauvegardes…</p>
          ) : erreurSauvegardes ? (
            <>
              <p className="notice error" role="alert">{erreurSauvegardes}</p>
              <button type="button" className={styles.actionFantome} onClick={() => void lire()} disabled={chargement}>
                Réessayer
              </button>
            </>
          ) : derniere ? (
            <>
              <p className={styles.run}>
                Dernière sauvegarde : <code>{derniere.nom}</code>
                {sauvegardesTriees.length > 1 ? <> · {sauvegardesTriees.length} sauvegardes au total</> : null}
              </p>
              <p className={styles.run}>
                <Horodatage valeur={derniere.date} />
                {derniere.date ? <> ({displayDate(derniere.date)})</> : null}
                {" · "}{formaterTaille(derniere.taille_bytes)}
                {" · "}SHA-256 : {derniere.sha256_present ? "présent" : "absent"}
              </p>
              {!derniere.sha256_present ? (
                <p className="notice warning" role="status">Empreinte SHA-256 absente pour la dernière sauvegarde.</p>
              ) : null}
              {derniereAncienne ? (
                <p className="notice warning" role="status">Dernière sauvegarde datant de plus de 48 h.</p>
              ) : null}
              <ul className={styles.liste}>
                {sauvegardesTriees.slice(0, 5).map((sauvegarde) => (
                  <li key={sauvegarde.nom}>
                    <code>{sauvegarde.nom}</code>{" "}
                    <Horodatage valeur={sauvegarde.date} />
                    {" · "}{formaterTaille(sauvegarde.taille_bytes)}
                    {" · "}SHA-256 {sauvegarde.sha256_present ? "présent" : "absent"}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className={styles.run}>Aucune sauvegarde lisible pour l’instant.</p>
          )}
          {sauvegardes && sauvegardes.avertissements.length > 0 ? (
            <p className="notice warning" role="status">
              Avertissements du serveur : {sauvegardes.avertissements.join(" · ")}
            </p>
          ) : null}
        </article>

        <article className={styles.carte}>
          <h4>Migrations</h4>
          <p className={styles.note}>
            Migrations appliquées automatiquement à chaque déploiement de la plateforme.
          </p>
          {!canViewSysteme ? (
            <p className="notice warning" role="note">Réservé aux rôles disposant du droit de consultation de sécurité.</p>
          ) : chargement && !systeme && !erreurSysteme ? (
            <p className={styles.run}>Lecture des migrations…</p>
          ) : erreurSysteme ? (
            <>
              <p className="notice error" role="alert">{erreurSysteme}</p>
              <button type="button" className={styles.actionFantome} onClick={() => void lire()} disabled={chargement}>
                Réessayer
              </button>
            </>
          ) : !migrations ? (
            <p className={styles.run}>Migrations : Non renseigné</p>
          ) : migrations.nombre === null ? (
            <p className={styles.run}>Migrations : Non renseigné</p>
          ) : (
            <>
              <p className={styles.run}>
                {migrations.nombre} migration{migrations.nombre === 1 ? "" : "s"} appliquée{migrations.nombre === 1 ? "" : "s"}
              </p>
              <p className={styles.run}>
                Dernière migration :{" "}
                {migrations.derniere_creation ? (
                  <>
                    <Horodatage valeur={migrations.derniere_creation} />
                    {" "}({displayDate(migrations.derniere_creation)})
                  </>
                ) : (
                  "Non renseignée"
                )}
              </p>
            </>
          )}
          {!erreurSysteme && avertissementsSysteme.length > 0 ? (
            <p className="notice warning" role="status">
              Avertissements du serveur : {avertissementsSysteme.join(" · ")}
            </p>
          ) : null}
        </article>
      </div>
    </section>
  );
}
