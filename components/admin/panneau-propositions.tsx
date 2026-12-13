"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { Badge, Bouton, EtatVide, Squelette } from "@/components/ui";

import styles from "./panneau-propositions.module.css";
import { EnTeteConsole, PanneauConsole } from "./console-ui";
import { displayDate, nombre } from "./affichage";

/**
 * Onglet « Propositions » : remonter une correction a l'equipe.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CET ECRAN EXISTE
 * ---------------------------------------------------------------------------
 * Les remarques sur la console — « ce bouton n'a rien donne », « cet en-tete
 * ment », « il manque tel ecran » — arrivaient par message direct, et la
 * moitie se perdaient entre deux sessions. Elles vivent maintenant ici : une
 * entree structuree, un statut, et Philippe (le compte proprietaire) qui
 * tranche — « traitee » ou « refusee ».
 *
 * ---------------------------------------------------------------------------
 * CE QUE CHACUN VOIT, ET C'EST LE SERVEUR QUI DECIDE
 * ---------------------------------------------------------------------------
 * Le proprietaire recoit toutes les lignes et leurs auteurs ; tout autre
 * administrateur du registre ne recoit que les siennes, plus un `total` — le
 * nombre global de propositions, sans texte ni auteur pour les autres.
 * Cet ecran ne filtre RIEN lui-meme : ce qu'il affiche est exactement ce que
 * `/api/admin/propositions` a voulu lui livrer. Cacher des colonnes cote
 * navigateur ferait croire a un controle, alors qu'il n'y aurait que du
 * maquillage.
 *
 * Contrat appele :
 *   GET  /api/admin/propositions
 *        -> { propositions: Proposition[], total: number, est_proprietaire: boolean }
 *   POST /api/admin/propositions { categorie, titre, description }
 *        -> 201 { proposition } | 400 { error }
 *   PATCH /api/admin/propositions/<id> { statut: "traitee" | "refusee" }
 *        -> { proposition } | 404 { error } (proprietaire uniquement)
 */

type Proposition = {
  id: string;
  author_email: string;
  categorie: string;
  titre: string;
  description: string;
  statut: string;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
};

type ReponseListe = {
  propositions: Proposition[];
  total: number;
  est_proprietaire: boolean;
};

type StatutDecision = "traitee" | "refusee";

/** Les cinq categories du contrat serveur, dans l'ordre d'affichage. */
const CATEGORIES = [
  { valeur: "défaut", libelle: "Défaut" },
  { valeur: "incohérence", libelle: "Incohérence" },
  { valeur: "confusion", libelle: "Confusion" },
  { valeur: "manquante", libelle: "Manquante" },
  { valeur: "autre", libelle: "Autre" },
] as const;

const LIBELLES_CATEGORIE: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((categorie) => [categorie.valeur, categorie.libelle]),
);

const LIBELLES_STATUT: Record<string, string> = {
  ouverte: "Ouverte",
  traitee: "Traitée",
  refusee: "Refusée",
};

const TONS_STATUT: Record<string, "orange" | "vert" | "rouge"> = {
  ouverte: "orange",
  traitee: "vert",
  refusee: "rouge",
};

const LONGUEURS = {
  titreMin: 3,
  titreMax: 140,
  descriptionMin: 10,
  descriptionMax: 4000,
} as const;

function estProposition(valeur: unknown): valeur is Proposition {
  if (!valeur || typeof valeur !== "object") return false;
  const candidate = valeur as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.author_email === "string" &&
    typeof candidate.categorie === "string" &&
    typeof candidate.titre === "string" &&
    typeof candidate.description === "string" &&
    typeof candidate.statut === "string" &&
    typeof candidate.created_at === "string"
  );
}

/** Reponse illisible : rien n'est invente, la liste reste vide et le dit. */
function lireReponseListe(corps: unknown): ReponseListe | null {
  if (!corps || typeof corps !== "object") return null;
  const candidat = corps as Record<string, unknown>;
  const propositions = Array.isArray(candidat.propositions)
    ? candidat.propositions.filter(estProposition)
    : [];
  const total = typeof candidat.total === "number" && Number.isFinite(candidat.total)
    ? candidat.total
    : propositions.length;
  return {
    propositions,
    total,
    est_proprietaire: candidat.est_proprietaire === true,
  };
}

function messageErreur(corps: unknown, repli: string): string {
  if (corps && typeof corps === "object" && "error" in corps) {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
  }
  return repli;
}

/** Va lire la liste ; rend ce que le serveur a voulu livrer, ou leve. */
async function recupererPropositions(signal: AbortSignal): Promise<ReponseListe> {
  const reponse = await fetch("/api/admin/propositions", {
    cache: "no-store",
    signal,
  });
  const corps: unknown = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    throw new Error(messageErreur(corps, "Les propositions sont momentanément indisponibles."));
  }
  const lue = lireReponseListe(corps);
  if (!lue) throw new Error("La réponse du serveur est illisible.");
  return lue;
}

function estAbortion(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "AbortError";
}

export function PanneauPropositions() {
  const [donnees, setDonnees] = useState<ReponseListe | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  const [categorie, setCategorie] = useState<string>("défaut");
  const [titre, setTitre] = useState("");
  const [description, setDescription] = useState("");
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const [messageFormulaire, setMessageFormulaire] = useState<{ ton: "success" | "error"; texte: string } | null>(null);

  const [ligneOuverte, setLigneOuverte] = useState<string | null>(null);
  const [decisionArmee, setDecisionArmee] = useState<{ id: string; statut: StatutDecision } | null>(null);
  const [decisionEnCours, setDecisionEnCours] = useState<string | null>(null);
  const [messageDecision, setMessageDecision] = useState<{ ton: "success" | "error"; texte: string } | null>(null);

  const arret = useRef<AbortController | null>(null);

  useEffect(() => {
    const controleur = new AbortController();
    arret.current = controleur;
    async function monter() {
      try {
        const lue = await recupererPropositions(controleur.signal);
        setDonnees(lue);
        setErreur(null);
      } catch (cause) {
        if (estAbortion(cause)) return;
        setErreur(cause instanceof Error ? cause.message : "Les propositions sont momentanément indisponibles.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }
    void monter();
    return () => controleur.abort();
  }, []);

  /** Relecture silencieuse : l'ecran garde ses lignes le temps de la reponse. */
  const recharger = useCallback(() => {
    arret.current?.abort();
    const controleur = new AbortController();
    arret.current = controleur;
    setErreur(null);
    void (async () => {
      try {
        const lue = await recupererPropositions(controleur.signal);
        setDonnees(lue);
      } catch (cause) {
        if (estAbortion(cause)) return;
        setErreur(cause instanceof Error ? cause.message : "Les propositions sont momentanément indisponibles.");
      } finally {
        // « Réessayer » repasse la liste en chargement visible : sans cette
        // sortie, une relecture reussie laissait le squelette a la place des
        // lignes, indefiniment.
        if (!controleur.signal.aborted) setChargement(false);
      }
    })();
  }, []);

  /** « Reessayer » apres une erreur : la liste repasse en chargement visible. */
  const reessayer = useCallback(() => {
    setChargement(true);
    setErreur(null);
    recharger();
  }, [recharger]);

  async function envoyer(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    setMessageFormulaire(null);
    const titreNettoye = titre.trim();
    const descriptionNettoyee = description.trim();
    if (titreNettoye.length < LONGUEURS.titreMin) {
      setMessageFormulaire({ ton: "error", texte: `Titre trop court (${LONGUEURS.titreMin} caractères minimum).` });
      document.getElementById("proposition-titre")?.focus();
      return;
    }
    if (descriptionNettoyee.length < LONGUEURS.descriptionMin) {
      setMessageFormulaire({ ton: "error", texte: `Description trop courte (${LONGUEURS.descriptionMin} caractères minimum).` });
      document.getElementById("proposition-description")?.focus();
      return;
    }
    setEnvoiEnCours(true);
    try {
      const reponse = await fetch("/api/admin/propositions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ categorie, titre: titreNettoye, description: descriptionNettoyee }),
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        throw new Error(messageErreur(corps, "La proposition n’a pas pu être envoyée."));
      }
      setTitre("");
      setDescription("");
      setCategorie("défaut");
      setMessageFormulaire({ ton: "success", texte: "Proposition envoyée. Philippe la verra dans sa liste." });
      recharger();
    } catch (cause) {
      setMessageFormulaire({
        ton: "error",
        texte: cause instanceof Error ? cause.message : "La proposition n’a pas pu être envoyée.",
      });
      document.getElementById("proposition-titre")?.focus();
    } finally {
      setEnvoiEnCours(false);
    }
  }

  async function trancher(id: string, statut: StatutDecision) {
    setDecisionEnCours(id);
    setMessageDecision(null);
    try {
      const reponse = await fetch(`/api/admin/propositions/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ statut }),
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        throw new Error(messageErreur(corps, "La décision n’a pas pu être enregistrée."));
      }
      setMessageDecision({
        ton: "success",
        texte: statut === "traitee" ? "Proposition marquée traitée." : "Proposition refusée.",
      });
      setDecisionArmee(null);
      recharger();
    } catch (cause) {
      setMessageDecision({
        ton: "error",
        texte: cause instanceof Error ? cause.message : "La décision n’a pas pu être enregistrée.",
      });
    } finally {
      setDecisionEnCours(null);
    }
  }

  const propositions = donnees?.propositions ?? [];
  const estProprietaire = donnees?.est_proprietaire === true;
  const total = donnees?.total ?? propositions.length;

  return (
    <div className={styles.zone}>
      <EnTeteConsole
        surtitre="CONSOLE · RÉGLAGES"
        titre="Suggestions"
        description="Remontez vos remarques, suggestions et défauts repérés — Philippe voit tout, les autres voient leurs propres propositions."
      />

      <div className={styles.rangee}>
        <PanneauConsole
          titre="Nouvelle proposition"
          description="Une phrase claire vaut mieux qu’un signalement flou : dites ce que vous avez vu, où, et ce que vous attendiez."
          className={styles.formulaireCarte}>
          <form className={styles.formulaire} noValidate onSubmit={(evenement) => void envoyer(evenement)}>
            <div className={styles.champ}>
              <label className={styles.libelle} htmlFor="proposition-categorie">Catégorie</label>
              <select
                id="proposition-categorie"
                className={styles.controle}
                value={categorie}
                onChange={(evenement) => setCategorie(evenement.target.value)}>
                {CATEGORIES.map((option) => (
                  <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
                ))}
              </select>
            </div>

            <div className={styles.champ}>
              <label className={styles.libelle} htmlFor="proposition-titre">Titre</label>
              <input
                id="proposition-titre"
                className={styles.controle}
                type="text"
                value={titre}
                maxLength={LONGUEURS.titreMax}
                minLength={LONGUEURS.titreMin}
                required
                aria-invalid={messageFormulaire?.ton === "error" && titre.trim().length < LONGUEURS.titreMin}
                aria-describedby={messageFormulaire?.ton === "error" && titre.trim().length < LONGUEURS.titreMin ? "proposition-titre-aide proposition-erreur" : "proposition-titre-aide"}
                placeholder="Ex. le bouton « Actualiser » ne répond pas"
                onChange={(evenement) => setTitre(evenement.target.value)}
              />
              <p className={styles.aide} id="proposition-titre-aide">{titre.trim().length}/{LONGUEURS.titreMax} caractères</p>
            </div>

            <div className={styles.champ}>
              <label className={styles.libelle} htmlFor="proposition-description">Description</label>
              <textarea
                id="proposition-description"
                className={styles.controle}
                value={description}
                minLength={LONGUEURS.descriptionMin}
                maxLength={LONGUEURS.descriptionMax}
                required
                rows={5}
                aria-invalid={messageFormulaire?.ton === "error" && description.trim().length < LONGUEURS.descriptionMin}
                aria-describedby={messageFormulaire?.ton === "error" && description.trim().length < LONGUEURS.descriptionMin ? "proposition-description-aide proposition-erreur" : "proposition-description-aide"}
                placeholder="Ce que vous avez vu, où, et ce que vous attendiez à la place."
                onChange={(evenement) => setDescription(evenement.target.value)}
              />
              <p className={styles.aide} id="proposition-description-aide">
                {description.trim().length}/{LONGUEURS.descriptionMax} caractères — {LONGUEURS.descriptionMin} minimum
              </p>
            </div>

            {messageFormulaire ? (
              <p className={messageFormulaire.ton === "success" ? "notice success" : "notice error"} role={messageFormulaire.ton === "error" ? "alert" : "status"} id={messageFormulaire.ton === "error" ? "proposition-erreur" : undefined}>
                {messageFormulaire.texte}
              </p>
            ) : null}

            <Bouton type="submit" chargement={envoiEnCours}>
              {envoiEnCours ? "Envoi…" : "Envoyer la proposition"}
            </Bouton>
          </form>
        </PanneauConsole>

        <PanneauConsole
          titre={estProprietaire ? "Toutes les propositions" : "Vos propositions"}
          description={
            estProprietaire
              ? "Philippe — vous — voyez chaque proposition, son auteur et son statut. Touchez une ligne pour lire le détail et trancher."
              : `Vous voyez les vôtres. Philippe voit les ${nombre(total)} propositions de la plateforme.`
          }
          className={styles.listeCarte}>
          {chargement ? (
            <Squelette lignes={5} colonnes={estProprietaire ? 6 : 5} titre="Chargement des propositions" />
          ) : erreur ? (
            <EtatVide titre="Les propositions sont indisponibles." description={erreur}>
              <Bouton variante="secondary" taille="small" onClick={reessayer}>Réessayer</Bouton>
            </EtatVide>
          ) : propositions.length === 0 ? (
            <EtatVide
              titre={estProprietaire ? "Aucune proposition pour l’instant." : "Vous n’avez rien proposé pour l’instant."}
              description={
                estProprietaire
                  ? "La liste est vide : personne n’a encore signalé de correction ou d’amélioration."
                  : `Il existe ${nombre(total)} proposition${total > 1 ? "s" : ""} sur la plateforme — Philippe les voit toutes. La vôtre apparaîtra ici après envoi.`
              }
            />
          ) : (
            <>
              {!estProprietaire ? (
                <p className="notice" role="status">
                  {propositions.length} proposition{propositions.length > 1 ? "s" : ""} à votre nom — {nombre(total)} au total sur la plateforme, visibles par Philippe.
                </p>
              ) : null}
              {messageDecision ? (
                <p className={messageDecision.ton === "success" ? "notice success" : "notice error"} role="status">
                  {messageDecision.texte}
                </p>
              ) : null}
              <div className={styles.tableEnveloppe}>
                <table className={styles.tableau}>
                  <caption className="visually-hidden">
                    {estProprietaire
                      ? "Suggestions de tous les administrateurs"
                      : "Mes suggestions"}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" className={styles.colIndex}>#</th>
                      <th scope="col">Date</th>
                      <th scope="col">Catégorie</th>
                      <th scope="col">Titre</th>
                      <th scope="col">Statut</th>
                      {estProprietaire ? <th scope="col">Auteur</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {propositions.map((proposition, index) => {
                      const ouverte = ligneOuverte === proposition.id;
                      const detailId = `proposition-detail-${proposition.id}`;
                      return [
                        <tr key={proposition.id} className={styles.ligne}>
                          <td data-label="#" className={styles.colIndex}>{String(index + 1).padStart(2, "0")}</td>
                          <td data-label="Date" className={styles.date}>{displayDate(proposition.created_at)}</td>
                          <td data-label="Catégorie"><Badge ton="neutre">{LIBELLES_CATEGORIE[proposition.categorie] ?? proposition.categorie}</Badge></td>
                          <td data-label="Titre" className={styles.titreCellule}>
                            <button
                              type="button"
                              className={styles.titreBouton}
                              aria-expanded={ouverte}
                              aria-controls={detailId}
                              onClick={() => {
                                setLigneOuverte(ouverte ? null : proposition.id);
                                setDecisionArmee(null);
                              }}>
                              <span className={styles.chevron} aria-hidden="true">{ouverte ? "▾" : "▸"}</span>
                              {proposition.titre}
                            </button>
                          </td>
                          <td data-label="Statut">
                            <Badge ton={TONS_STATUT[proposition.statut] ?? "neutre"}>
                              {LIBELLES_STATUT[proposition.statut] ?? proposition.statut}
                            </Badge>
                          </td>
                          {estProprietaire ? <td data-label="Auteur" className={styles.auteur}>{proposition.author_email}</td> : null}
                        </tr>,
                        ouverte ? (
                          <tr key={`${proposition.id}-detail`} className={styles.ligneDetail}>
                            <td colSpan={estProprietaire ? 6 : 5}>
                              <div id={detailId} className={styles.detail}>
                                <p className={styles.detailDescription}>{proposition.description}</p>
                                <p className={styles.detailMeta}>
                                  Proposée par {proposition.author_email} le {displayDate(proposition.created_at)}
                                  {proposition.resolved_at
                                    ? ` — ${LIBELLES_STATUT[proposition.statut] ?? proposition.statut} le ${displayDate(proposition.resolved_at)}${proposition.resolved_by ? ` par ${proposition.resolved_by}` : ""}`
                                    : null}
                                </p>
                                {estProprietaire && proposition.statut === "ouverte" ? (
                                  decisionArmee?.id === proposition.id ? (
                                    <div className={styles.decisionArmee} role="alertdialog" aria-label="Confirmer la décision">
                                      <p>
                                        Marquer cette proposition « {decisionArmee.statut === "traitee" ? "traitée" : "refusée"} » ?
                                      </p>
                                      <div className={styles.decisionActions}>
                                        <Bouton
                                          variante="secondary"
                                          taille="small"
                                          chargement={decisionEnCours === proposition.id}
                                          onClick={() => void trancher(proposition.id, decisionArmee.statut)}>
                                          Confirmer
                                        </Bouton>
                                        <Bouton
                                          variante="ghost"
                                          taille="small"
                                          onClick={() => setDecisionArmee(null)}>
                                          Annuler
                                        </Bouton>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className={styles.decisionActions}>
                                      <Bouton
                                        variante="secondary"
                                        taille="small"
                                        onClick={() => setDecisionArmee({ id: proposition.id, statut: "traitee" })}>
                                        Marquer traitée
                                      </Bouton>
                                      <Bouton
                                        variante="danger"
                                        taille="small"
                                        onClick={() => setDecisionArmee({ id: proposition.id, statut: "refusee" })}>
                                        Marquer refusée
                                      </Bouton>
                                    </div>
                                  )
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ) : null,
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </PanneauConsole>
      </div>
    </div>
  );
}
