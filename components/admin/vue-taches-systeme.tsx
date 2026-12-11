"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Les donnees et l'etat de chargement
   proviennent de la requete reseau declenchee par la relecture, pas d'un calcul d'etat. */

/**
 * Taches en arriere-plan et mesures systeme, dans l'onglet developpement.
 *
 * Les deux vues sont en lecture seule et vivent sur leurs propres relais :
 * `GET /api/admin/jobs` (`development.view`) pour les files et les taches
 * recentes, `GET /api/admin/systeme` (`security.view`) pour la charge, la
 * memoire, le disque et le diagnostic des connexions fournisseurs.
 * Le parent ne monte la vue systeme que pour un role
 * qui porte `security.view` ; le relais garde la meme permission. Un champ
 * absent se lit « Non renseigne » : aucune jauge n'est remplie sans mesure.
 */

import { useCallback, useEffect, useState } from "react";

import { Badge, Bouton, ChargementConsole, EtatVide } from "@/components/ui";

import { displayDate } from "./affichage";
import {
  detailEquipeVercel,
  detailOrganisationGithub,
  erreurFournisseur,
  etatFournisseur,
  formaterOctets,
  formaterUptime,
  ligneCompteFournisseur,
  nombreOuNonRenseigne,
  nombreReelOuNonRenseigne,
  pourcentage,
  tonEtatTache,
  tronquerTexte,
  valeurTexte,
  type FournisseursSysteme,
  type ReponseJobs,
  type ReponseSysteme,
} from "./console-pro";
import { CarteConsole, GrilleCartes, PanneauConsole } from "./console-ui";
import styles from "./vue-taches-systeme.module.css";

function messageErreurServeur(corps: unknown, repli: string): string {
  if (corps && typeof corps === "object" && "error" in corps) {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
  }
  return repli;
}

function Avertissements({ valeurs }: { valeurs?: string[] }) {
  if (!valeurs || valeurs.length === 0) return null;
  return (
    <div className="notice warning" role="status">
      <ul className={styles.avertissements}>
        {valeurs.map((valeur, index) => (
          <li key={`${valeur}-${index}`}>{valeur}</li>
        ))}
      </ul>
    </div>
  );
}

function BoutonActualiser({
  chargement,
  onActualiser,
}: {
  chargement: boolean;
  onActualiser: () => void;
}) {
  return (
    <Bouton
      type="button"
      variante="secondary"
      onClick={onActualiser}
      desactive={chargement}>
      Actualiser
    </Bouton>
  );
}

/* ========================================================================= *
 * TACHES
 * ========================================================================= */

export function VueTaches() {
  const [donnees, setDonnees] = useState<ReponseJobs | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [tentative, setTentative] = useState(0);

  const charger = useCallback(async (signal: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/jobs", {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(
          messageErreurServeur(corps, "Les tâches en arrière-plan sont momentanément indisponibles."),
        );
        return;
      }
      setDonnees(corps as ReponseJobs);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur("Les tâches en arrière-plan sont momentanément indisponibles.");
    } finally {
      if (!signal.aborted) setChargement(false);
    }
  }, []);

  useEffect(() => {
    const controleur = new AbortController();
    void charger(controleur.signal);
    return () => controleur.abort();
  }, [charger, tentative]);

  const files = donnees && Array.isArray(donnees.files) ? donnees.files : null;
  const recents = donnees && Array.isArray(donnees.recents) ? donnees.recents : null;

  return (
    <PanneauConsole
      id="vue-taches"
      titre="Tâches en arrière-plan"
      description="Files d'attente et tâches récentes du serveur, en lecture seule. Aucune relance ne peut être demandée depuis cette vue."
      actions={
        <BoutonActualiser
          chargement={chargement}
          onActualiser={() => setTentative((valeur) => valeur + 1)}
        />
      }>
      <Avertissements valeurs={donnees?.avertissements} />
      {erreur ? (
        <div className="notice warning" role="alert">
          <p>{erreur}</p>
          <Bouton
            type="button"
            variante="secondary"
            onClick={() => setTentative((valeur) => valeur + 1)}>
            Réessayer
          </Bouton>
        </div>
      ) : null}
      {chargement && !donnees ? (
        <ChargementConsole
          variante="ligne"
          titre="Lecture des tâches"
          description="Comptage des files et des tâches récentes…"
        />
      ) : null}

      {donnees ? (
        <>
          <p className="muted">
            Relevé le{" "}
            {donnees.genere_le ? displayDate(donnees.genere_le) : "Non renseigné"}
          </p>

          {files === null ? (
            <p className="muted">Files : Non renseigné</p>
          ) : files.length === 0 ? (
            <EtatVide titre="Aucune file renseignée." />
          ) : (
            <GrilleCartes>
              {files.map((file, index) => (
                <CarteConsole
                  key={`${valeurTexte(file.name)}-${index}`}
                  titre={valeurTexte(file.name)}>
                  <dl className={styles.compteurs}>
                    <div>
                      <dt>En attente</dt>
                      <dd>{nombreOuNonRenseigne(file.en_attente)}</dd>
                    </div>
                    <div>
                      <dt>Actives</dt>
                      <dd>{nombreOuNonRenseigne(file.actifs)}</dd>
                    </div>
                    <div>
                      <dt>Échouées</dt>
                      <dd>{nombreOuNonRenseigne(file.echoues)}</dd>
                    </div>
                  </dl>
                </CarteConsole>
              ))}
            </GrilleCartes>
          )}

          {recents === null ? (
            <p className="muted">Tâches récentes : Non renseigné</p>
          ) : recents.length === 0 ? (
            <EtatVide titre="Aucune tâche récente." />
          ) : (
            <div className="table-wrap">
              <table>
                <caption className="visually-hidden">Tâches récentes en arrière-plan</caption>
                <thead>
                  <tr>
                    <th scope="col">Tâche</th>
                    <th scope="col">État</th>
                    <th scope="col">Créée le</th>
                    <th scope="col">Échouée le</th>
                    <th scope="col">Erreur</th>
                  </tr>
                </thead>
                <tbody>
                  {recents.map((tache) => (
                    <tr key={tache.id}>
                      <td>{valeurTexte(tache.name)}</td>
                      <td>
                        <Badge ton={tonEtatTache(tache.state)}>
                          {valeurTexte(tache.state)}
                        </Badge>
                      </td>
                      <td>{tache.cree_le ? displayDate(tache.cree_le) : "Non renseigné"}</td>
                      <td>
                        {tache.echoue_le ? displayDate(tache.echoue_le) : "Non renseigné"}
                      </td>
                      <td>
                        <span title={valeurTexte(tache.erreur)}>
                          {tronquerTexte(tache.erreur, 120)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </PanneauConsole>
  );
}

/* ========================================================================= *
 * SYSTEME
 * ========================================================================= */

function Jauge({
  libelle,
  pct,
  detail,
}: {
  libelle: string;
  pct: number | null;
  detail: string;
}) {
  return (
    <div className={styles.jauge}>
      <div className={styles.jaugeEntete}>
        <strong>{libelle}</strong>
        <span>{detail}</span>
      </div>
      {pct !== null ? (
        <div
          className={styles.jaugePiste}
          role="progressbar"
          aria-label={libelle}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}>
          <span
            className={
              pct >= 90
                ? `${styles.jaugeRemplissage} ${styles.jaugeRemplissageRouge}`
                : pct >= 75
                  ? `${styles.jaugeRemplissage} ${styles.jaugeRemplissageOrange}`
                  : styles.jaugeRemplissage
            }
            style={{ width: `${pct}%` }}
          />
        </div>
      ) : detail === "Non renseigné" ? (
        <p className="muted">Non renseigné</p>
      ) : null}
    </div>
  );
}

type FournisseurAffichable = {
  acces?: boolean | null;
  erreur?: string | null;
  compte?: string | null;
} | null | undefined;

function LigneFournisseur({
  nom,
  fournisseur,
  detail,
}: {
  nom: string;
  fournisseur: FournisseurAffichable;
  detail: string;
}) {
  const etat = etatFournisseur(fournisseur);
  const compte = ligneCompteFournisseur(fournisseur?.compte);
  const erreur = erreurFournisseur(fournisseur);
  return (
    <CarteConsole
      titre={nom}
      actions={<Badge ton={etat.ton}>{etat.libelle}</Badge>}>
      {compte ? <p className={styles.fournisseurDetail}>{compte}</p> : null}
      <p className={styles.fournisseurDetail}>{detail}</p>
      {erreur ? <p className={styles.fournisseurErreur}>{erreur}</p> : null}
    </CarteConsole>
  );
}

/**
 * Connexions fournisseurs (Vercel, GitHub) lues dans `/v1/admin/systeme`.
 * Sans le champ `fournisseurs` (ancien backend), la section se degrade
 * en « Fournisseurs : Non renseigne » ; elle ne remplace jamais l'erreur
 * globale de chargement de la vue, qui prime en amont.
 */
function ConnexionsFournisseurs({
  fournisseurs,
}: {
  fournisseurs?: FournisseursSysteme | null;
}) {
  if (!fournisseurs || typeof fournisseurs !== "object") {
    return (
      <div className={styles.fournisseurs}>
        <h4 className={styles.fournisseursTitre}>Connexions fournisseurs</h4>
        <p className="muted">Fournisseurs : Non renseigné</p>
      </div>
    );
  }
  const vercel = fournisseurs.vercel ?? null;
  const github = fournisseurs.github ?? null;
  return (
    <div className={styles.fournisseurs}>
      <h4 className={styles.fournisseursTitre}>Connexions fournisseurs</h4>
      <GrilleCartes>
        <LigneFournisseur
          nom="Vercel"
          fournisseur={vercel}
          detail={detailEquipeVercel(vercel)}
        />
        <LigneFournisseur
          nom="GitHub"
          fournisseur={github}
          detail={detailOrganisationGithub(github)}
        />
      </GrilleCartes>
    </div>
  );
}

export function VueSysteme() {
  const [donnees, setDonnees] = useState<ReponseSysteme | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [tentative, setTentative] = useState(0);

  const charger = useCallback(async (signal: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/systeme", {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(
          messageErreurServeur(corps, "Les mesures système sont momentanément indisponibles."),
        );
        return;
      }
      setDonnees(corps as ReponseSysteme);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur("Les mesures système sont momentanément indisponibles.");
    } finally {
      if (!signal.aborted) setChargement(false);
    }
  }, []);

  useEffect(() => {
    const controleur = new AbortController();
    void charger(controleur.signal);
    return () => controleur.abort();
  }, [charger, tentative]);

  const charge1 = donnees?.charge_moyenne?.[0] ?? null;
  const charge5 = donnees?.charge_moyenne?.[1] ?? null;
  const charge15 = donnees?.charge_moyenne?.[2] ?? null;
  const coeurs =
    donnees && typeof donnees.coeurs === "number" && donnees.coeurs > 0
      ? donnees.coeurs
      : null;
  const pctCharge = coeurs !== null ? pourcentage(charge1, coeurs) : null;

  const memoire = donnees?.memoire ?? null;
  const memoireUtilisee =
    memoire &&
    typeof memoire.totale_bytes === "number" &&
    typeof memoire.disponible_bytes === "number"
      ? Math.max(0, memoire.totale_bytes - memoire.disponible_bytes)
      : null;
  const pctMemoire = memoire
    ? pourcentage(memoireUtilisee, memoire.totale_bytes)
    : null;

  const disque = donnees?.disque ?? null;
  const disqueUtilise =
    disque &&
    typeof disque.total_bytes === "number" &&
    typeof disque.libre_bytes === "number"
      ? Math.max(0, disque.total_bytes - disque.libre_bytes)
      : null;
  const pctDisque =
    disque && typeof disque.pct_utilise === "number" && Number.isFinite(disque.pct_utilise)
      ? Math.min(100, Math.max(0, Math.round(disque.pct_utilise)))
      : pourcentage(disqueUtilise, disque?.total_bytes);

  return (
    <PanneauConsole
      id="vue-systeme"
      titre="Charge du serveur"
      description="Charge CPU, mémoire et disque relevées sur le serveur. Une mesure absente se lit « Non renseigné »."
      actions={
        <BoutonActualiser
          chargement={chargement}
          onActualiser={() => setTentative((valeur) => valeur + 1)}
        />
      }>
      <Avertissements valeurs={donnees?.avertissements} />
      {erreur ? (
        <div className="notice warning" role="alert">
          <p>{erreur}</p>
          <Bouton
            type="button"
            variante="secondary"
            onClick={() => setTentative((valeur) => valeur + 1)}>
            Réessayer
          </Bouton>
        </div>
      ) : null}
      {chargement && !donnees ? (
        <ChargementConsole
          variante="ligne"
          titre="Lecture des mesures système"
          description="Charge, mémoire et disque du serveur…"
        />
      ) : null}

      {donnees ? (
        <>
        <div className={styles.jauges}>
          <div className={styles.jaugeBloc}>
            <Jauge
              libelle="Charge CPU (1 min)"
              pct={pctCharge}
              detail={
                coeurs !== null
                  ? `${nombreReelOuNonRenseigne(charge1)} / ${coeurs} cœur(s)`
                  : nombreReelOuNonRenseigne(charge1)
              }
            />
            <p className="muted">
              Moyenne 5 min : {nombreReelOuNonRenseigne(charge5)} · Moyenne 15 min :{" "}
              {nombreReelOuNonRenseigne(charge15)}
            </p>
          </div>

          <div className={styles.jaugeBloc}>
            <Jauge
              libelle="Mémoire"
              pct={pctMemoire}
              detail={
                memoireUtilisee !== null && memoire?.totale_bytes != null
                  ? `${formaterOctets(memoireUtilisee)} utilisée sur ${formaterOctets(memoire.totale_bytes)}`
                  : "Non renseigné"
              }
            />
            <p className="muted">
              Disponible : {formaterOctets(memoire?.disponible_bytes)} · Swap libre :{" "}
              {formaterOctets(memoire?.swap_libre_bytes)} sur{" "}
              {formaterOctets(memoire?.swap_totale_bytes)}
            </p>
          </div>

          <div className={styles.jaugeBloc}>
            <Jauge
              libelle="Disque"
              pct={pctDisque}
              detail={
                disqueUtilise !== null && disque?.total_bytes != null
                  ? `${formaterOctets(disqueUtilise)} utilisée sur ${formaterOctets(disque.total_bytes)}`
                  : disque?.total_bytes != null
                    ? `${formaterOctets(disque.total_bytes)} au total`
                    : "Non renseigné"
              }
            />
            <p className="muted">
              Libre : {formaterOctets(disque?.libre_bytes)}
              {pctDisque !== null ? ` · ${pctDisque} % utilisé` : ""}
            </p>
          </div>

          <dl className={styles.meta}>
            <div>
              <dt>En service depuis</dt>
              <dd>{formaterUptime(donnees.uptime_sec)}</dd>
            </div>
            <div>
              <dt>Relevé le</dt>
              <dd>{donnees.genere_le ? displayDate(donnees.genere_le) : "Non renseigné"}</dd>
            </div>
          </dl>
        </div>
        <ConnexionsFournisseurs fournisseurs={donnees.fournisseurs} />
        </>
      ) : null}
    </PanneauConsole>
  );
}
