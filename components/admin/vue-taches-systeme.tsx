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
 * La carte OpenRouter (reglage de la cle de l'assistant IA) n'existe que pour
 * le proprietaire : elle est montee seulement avec la prop dediee et lue au
 * meme cycle de chargement que les mesures.
 */

import { useCallback, useEffect, useState } from "react";

import { Badge, Bouton, ChargementConsole, Confirmation, EtatVide } from "@/components/ui";
import { estSessionNonFraiche } from "@/lib/admin-step-up-partage";

import { displayDate, libelleEtatTache } from "./affichage";
import {
  corpsMiseAJourOpenRouter,
  detailEquipeVercel,
  detailOrganisationGithub,
  erreurFournisseur,
  etatFournisseur,
  etatOpenRouter,
  formaterOctets,
  formaterUptime,
  ligneCompteFournisseur,
  ligneSourceFournisseur,
  lireReponseOpenRouter,
  modeleOpenRouter,
  nombreOuNonRenseigne,
  nombreReelOuNonRenseigne,
  nonRenseigneAccorde,
  pourcentage,
  tonEtatTache,
  tronquerTexte,
  valeurTexte,
  type FournisseursSysteme,
  type ReponseJobs,
  type ReponseOpenRouter,
  type ReponseSysteme,
  type SourceFournisseurSysteme,
} from "./console-pro";
import { CarteConsole, GrilleCartes, PanneauConsole } from "./console-ui";
import { CauseFournisseur } from "./cause-fournisseur";
import type { DemandeConfirmation } from "./etats";
import {
  estAnnulationStepUp,
  fetchAvecReauthentification,
  MESSAGE_SESSION_EXPIREE,
} from "./reauthentification";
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
                          {libelleEtatTache(tache.state)}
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
  source?: SourceFournisseurSysteme | null;
} | null | undefined;

function LigneFournisseur({
  nom,
  fournisseur,
  detail,
  onVoirComptes,
}: {
  nom: string;
  fournisseur: FournisseurAffichable;
  detail: string;
  /** Ouvre les Comptes fournisseurs, ou le jeton se remplace ; absent = aucun lien. */
  onVoirComptes?: () => void;
}) {
  const etat = etatFournisseur(fournisseur);
  const compte = ligneCompteFournisseur(fournisseur?.compte);
  const source = ligneSourceFournisseur(fournisseur);
  const erreur = erreurFournisseur(fournisseur);
  return (
    <CarteConsole
      titre={nom}
      actions={
        <span className={styles.badgeEtat}>
          <Badge ton={etat.ton}>{etat.libelle}</Badge>
        </span>
      }>
      {compte ? <p className={styles.fournisseurCompte}>{compte}</p> : null}
      {source ? <p className={styles.fournisseurDetail}>{source}</p> : null}
      <p className={styles.fournisseurDetail}>{detail}</p>
      {erreur ? (
        <p className={styles.fournisseurErreur}>
          <CauseFournisseur
            cause={{ code: null, message: erreur }}
            onVoirConnexions={onVoirComptes}
            libelleLien="Voir les Comptes fournisseurs"
          />
        </p>
      ) : null}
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
  onOuvrirComptesFournisseurs,
}: {
  fournisseurs?: FournisseursSysteme | null;
  /** Ouvre la vue des Comptes fournisseurs du fournisseur designe. */
  onOuvrirComptesFournisseurs?: (fournisseur: "github" | "vercel") => void;
}) {
  if (!fournisseurs || typeof fournisseurs !== "object") {
    return (
      <div className={styles.fournisseurs}>
        <h4 className={styles.fournisseursTitre}>Connexions fournisseurs</h4>
        <p className="muted">Fournisseurs : {nonRenseigneAccorde("Fournisseurs")}</p>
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
          onVoirComptes={onOuvrirComptesFournisseurs ? () => onOuvrirComptesFournisseurs("vercel") : undefined}
        />
        <LigneFournisseur
          nom="GitHub"
          fournisseur={github}
          detail={detailOrganisationGithub(github)}
          onVoirComptes={onOuvrirComptesFournisseurs ? () => onOuvrirComptesFournisseurs("github") : undefined}
        />
      </GrilleCartes>
    </div>
  );
}

/**
 * Reglage de la cle OpenRouter de l'assistant IA de l'editeur, reserve au
 * proprietaire : le parent ne monte cette carte qu'avec `peutGererOpenRouter`.
 * L'etat vient du relais GET lu au cycle de chargement de `VueSysteme` ; une
 * reponse absente ou ancienne se degrade en « Non renseigne ». La cle tapee
 * ne vit que dans le champ mot de passe de cette carte : elle n'est jamais
 * affichee, jamais relue, et elle est videe des l'acceptation par le serveur.
 * En cas de refus (400 cle invalide), le message du serveur s'affiche tel
 * quel et le champ est conserve pour correction.
 */
function CarteOpenRouter({
  reponse,
  confirmer,
  surReponseRelue,
  onRelire,
}: {
  reponse: ReponseOpenRouter | null;
  confirmer?: (demande: DemandeConfirmation) => void;
  surReponseRelue: (nouvelle: ReponseOpenRouter) => void;
  onRelire: () => void;
}) {
  const modeleRelu = modeleOpenRouter(reponse);
  const [modele, setModele] = useState(modeleRelu ?? "");
  const [nouvelleCle, setNouvelleCle] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [erreurCle, setErreurCle] = useState(false);
  const [succes, setSucces] = useState<string | null>(null);
  // Repli sans `confirmer` du parent : la meme boite, en local, plutot que
  // le `window.confirm` natif sur une ecriture serveur.
  const [confirmationEffacementOuverte, setConfirmationEffacementOuverte] = useState(false);

  useEffect(() => {
    setModele(modeleRelu ?? "");
  }, [modeleRelu]);

  const etat = etatOpenRouter(reponse);
  const aEnvoyer = corpsMiseAJourOpenRouter({
    cle: nouvelleCle,
    modele,
    modeleActuel: modeleRelu,
  });

  function confirmerRelue(nouvelle: ReponseOpenRouter) {
    surReponseRelue(nouvelle);
    setSucces(
      `Configuration enregistrée : ${etatOpenRouter(nouvelle).libelle} · Modèle : ${valeurTexte(modeleOpenRouter(nouvelle))}`,
    );
  }

  async function envoyer(methode: "PUT" | "DELETE"): Promise<void> {
    setEnCours(true);
    setErreur(null);
    setErreurCle(false);
    setSucces(null);
    try {
      const reponseServeur = await fetchAvecReauthentification(
        "/api/admin/systeme/openrouter",
        methode === "PUT"
          ? {
              method: "PUT",
              credentials: "same-origin",
              cache: "no-store",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(aEnvoyer),
            }
          : { method: "DELETE", credentials: "same-origin", cache: "no-store" },
      );
      // Échap dans le dialogue du code personnel : rien n'est fait, rien n'est dit.
      if (estAnnulationStepUp(reponseServeur)) return;
      const corps: unknown = await reponseServeur.json().catch(() => null);
      if (!reponseServeur.ok) {
        const codeServeur =
          corps && typeof corps === "object" && "code" in corps && typeof (corps as { code?: unknown }).code === "string"
            ? (corps as { code: string }).code
            : null;
        // Session non fraiche (403 SESSION_NON_FRAICHE) : la cle tapee n'est
        // pas en cause, la sortie est la reconnexion, pas le champ cle.
        if (estSessionNonFraiche(reponseServeur.status, codeServeur)) {
          setErreur(MESSAGE_SESSION_EXPIREE);
          return;
        }
        setErreur(
          messageErreurServeur(
            corps,
            methode === "PUT"
              ? "L'enregistrement de la configuration a échoué."
              : "L'effacement de la clé du centre a échoué.",
          ),
        );
        setErreurCle(methode === "PUT");
        document.getElementById(methode === "PUT" ? "openrouter-cle" : "openrouter-modele")?.focus();
        return;
      }
      // Acceptation du serveur : la cle tapee est videe, jamais conservee.
      setNouvelleCle("");
      const relue = lireReponseOpenRouter(corps);
      if (relue) {
        confirmerRelue(relue);
      } else {
        onRelire();
      }
    } catch {
      setErreur(
        methode === "PUT"
          ? "L'enregistrement de la configuration a échoué."
          : "L'effacement de la clé du centre a échoué.",
      );
      setErreurCle(methode === "PUT");
      document.getElementById(methode === "PUT" ? "openrouter-cle" : "openrouter-modele")?.focus();
    } finally {
      setEnCours(false);
    }
  }

  function effacer() {
    if (enCours) return;
    if (confirmer) {
      confirmer({
        titre: "Effacer la clé du centre ?",
        description:
          "La clé OpenRouter enregistrée depuis le centre de contrôle sera supprimée. Le serveur retombera sur la clé de son environnement, ou sur « Aucune clé » s'il n'y en a pas. Cette action est irréversible depuis cet écran.",
        libelleConfirmer: "Effacer la clé du centre",
        ton: "rouge",
        action: async () => {
          await envoyer("DELETE");
        },
      });
      return;
    }
    setConfirmationEffacementOuverte(true);
  }

  return (
    <CarteConsole
      titre="Assistant IA (OpenRouter)"
      actions={
        <span className={styles.badgeEtat}>
          <Badge ton={etat.ton}>{etat.libelle}</Badge>
        </span>
      }>
      <p className={styles.fournisseurDetail}>
        Clé et modèle de l’assistant IA de l’éditeur. La clé n’est jamais affichée : seul
        un masque est relu. Laisser le champ de clé vide garde la clé en place ; seul un
        modèle différent est renvoyé.
      </p>
      <dl className={styles.meta}>
        <div>
          <dt>État de la clé</dt>
          <dd className={styles.metaValeurMono}>{etat.libelle}</dd>
        </div>
        <div>
          <dt>Modèle</dt>
          <dd className={styles.metaValeurMono}>{valeurTexte(modeleRelu)}</dd>
        </div>
      </dl>
      <form
        noValidate
        className={styles.openRouterForm}
        onSubmit={(evenement) => {
          evenement.preventDefault();
          if (!enCours && Object.keys(aEnvoyer).length > 0) void envoyer("PUT");
        }}>
        <label htmlFor="openrouter-modele">
          <span>Modèle de l’assistant IA</span>
          <input
            id="openrouter-modele"
            type="text"
            autoComplete="off"
            value={modele}
            onChange={(evenement) => setModele(evenement.target.value)}
            placeholder="Modèle OpenRouter"
          />
        </label>
        <label htmlFor="openrouter-cle">
          <span>Nouvelle clé OpenRouter</span>
          <input
            id="openrouter-cle"
            type="password"
            autoComplete="off"
            aria-invalid={erreurCle}
            aria-describedby={erreurCle ? "openrouter-erreur" : undefined}
            value={nouvelleCle}
            onChange={(evenement) => setNouvelleCle(evenement.target.value)}
            placeholder="Saisie uniquement — jamais affichée ensuite"
          />
        </label>
        <div className={styles.openRouterActions}>
          <Bouton
            type="submit"
            variante="primary"
            chargement={enCours}
            desactive={Object.keys(aEnvoyer).length === 0}>
            {enCours ? "Enregistrement…" : "Enregistrer"}
          </Bouton>
          {reponse?.source === "centre" ? (
            <Bouton
              type="button"
              variante="danger"
              desactive={enCours}
              onClick={effacer}>
              Effacer la clé du centre
            </Bouton>
          ) : null}
        </div>
      </form>
      {erreur ? (
        <p className="notice error" role="alert" id="openrouter-erreur">
          {erreur}
          {erreur === MESSAGE_SESSION_EXPIREE ? (
            <>
              {" "}
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {succes ? (
        <p className="notice success" role="status">
          {succes}
        </p>
      ) : null}
      <Confirmation
        ouvert={confirmationEffacementOuverte}
        titre="Effacer la clé du centre ?"
        description="La clé OpenRouter enregistrée depuis le centre de contrôle sera supprimée. Le serveur retombera sur la clé de son environnement, ou sur « Aucune clé » s’il n’y en a pas. Cette action est irréversible depuis cet écran."
        libelleConfirmer="Effacer la clé du centre"
        ton="rouge"
        enCours={enCours}
        onConfirmer={() => {
          void envoyer("DELETE").finally(() => setConfirmationEffacementOuverte(false));
        }}
        onAnnuler={() => setConfirmationEffacementOuverte(false)}
      />
    </CarteConsole>
  );
}

export function VueSysteme({
  peutGererOpenRouter = false,
  confirmer,
  onOuvrirComptesFournisseurs,
}: {
  /** Proprietaire seul (`platform_admins.manage`) : sans ce droit, aucune carte OpenRouter n'est montee ni lue. */
  peutGererOpenRouter?: boolean;
  confirmer?: (demande: DemandeConfirmation) => void;
  /** Ouvre les Comptes fournisseurs depuis une erreur de connexion fournisseur. */
  onOuvrirComptesFournisseurs?: (fournisseur: "github" | "vercel") => void;
} = {}) {
  const [donnees, setDonnees] = useState<ReponseSysteme | null>(null);
  const [openRouter, setOpenRouter] = useState<ReponseOpenRouter | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [tentative, setTentative] = useState(0);

  const charger = useCallback(async (signal: AbortSignal) => {
    setChargement(true);
    setErreur(null);

    // OpenRouter lu au meme cycle que les mesures, sans aucun nouveau
    // polling : proprietaire seul, et une reponse absente ou ancienne
    // (ancien backend) degrade la carte en « Non renseigne ».
    const chargerOpenRouter = async () => {
      if (!peutGererOpenRouter) {
        setOpenRouter(null);
        return;
      }
      try {
        const reponse = await fetch("/api/admin/systeme/openrouter", {
          credentials: "same-origin",
          cache: "no-store",
          signal,
        });
        const corps: unknown = await reponse.json().catch(() => null);
        if (signal.aborted) return;
        setOpenRouter(reponse.ok ? lireReponseOpenRouter(corps) : null);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        if (!signal.aborted) setOpenRouter(null);
      }
    };

    const chargerSysteme = async () => {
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
    };

    await Promise.all([chargerOpenRouter(), chargerSysteme()]);
  }, [peutGererOpenRouter]);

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
        <ConnexionsFournisseurs
          fournisseurs={donnees.fournisseurs}
          onOuvrirComptesFournisseurs={onOuvrirComptesFournisseurs}
        />
        </>
      ) : null}
      {peutGererOpenRouter ? (
        <CarteOpenRouter
          reponse={openRouter}
          confirmer={confirmer}
          surReponseRelue={setOpenRouter}
          onRelire={() => setTentative((valeur) => valeur + 1)}
        />
      ) : null}
    </PanneauConsole>
  );
}
