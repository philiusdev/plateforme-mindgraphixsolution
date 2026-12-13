"use client";

import { useCallback, useEffect, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";
import type { Extension } from "@codemirror/state";

import styles from "./edition-sources.module.css";

/**
 * Editeur de fichiers commun aux deux sources que le Centre sait modifier
 * hors des sites : les dossiers locaux existants et les depots des comptes
 * GitHub personnels. La source est un adaptateur ; l'ecran, la navigation,
 * la detection des modifications et le controle de version sont les memes.
 *
 * La version (empreinte locale ou SHA GitHub) lue avec le fichier repart avec
 * l'ecriture : si quelqu'un a modifie le fichier entre-temps, le serveur
 * refuse et l'ecran propose de recharger, sans rien ecraser.
 */

export type EntreeSource = { nom: string; chemin: string; type: "dossier" | "fichier" };

export type FichierSource = {
  contenu: string;
  version: string | null;
  /** Message affiche au-dessus du fichier (secrets masques, branche lue...). */
  avertissement?: string | null;
  /** Vrai quand enregistrer ce contenu serait faux (secrets masques). */
  lectureSeule?: boolean;
};

export type AdaptateurSource = {
  lister(chemin: string): Promise<EntreeSource[]>;
  lire(chemin: string): Promise<FichierSource>;
  /** Absent : source en lecture seule pour ce role. */
  ecrire?(chemin: string, contenu: string, version: string | null, message: string): Promise<{ version: string | null; info?: string } | null>;
};

const LANGAGES: Record<string, () => Extension> = {
  js: () => javascript(),
  jsx: () => javascript({ jsx: true }),
  mjs: () => javascript(),
  cjs: () => javascript(),
  ts: () => javascript({ typescript: true }),
  tsx: () => javascript({ typescript: true, jsx: true }),
  css: () => css(),
  json: () => json(),
  md: () => markdown(),
  mdx: () => markdown(),
  html: () => html(),
};

function langage(chemin: string): Extension[] {
  const extension = chemin.split(".").pop()?.toLowerCase() ?? "";
  const fabrique = LANGAGES[extension];
  return fabrique ? [fabrique()] : [];
}

function parent(chemin: string): string {
  return chemin.split("/").slice(0, -1).join("/");
}

/**
 * Confirmation native conservee UNIQUEMENT pour l'abandon de modifications
 * locales non enregistrees (ouvrir un autre fichier, fermer l'editeur) :
 * tant que rien n'est enregistre, seule la copie en memoire est perdue et
 * aucune ecriture serveur n'a lieu. L'enregistrement lui-meme n'est jamais
 * confirme par ce chemin.
 */
function confirmerPerteBrouillonLocal(message: string): boolean {
  return window.confirm(message);
}

export function EditeurSource({
  titre,
  sousTitre,
  adaptateur,
  demanderMessage = false,
  actions,
  onClose,
}: {
  titre: string;
  sousTitre?: string;
  adaptateur: AdaptateurSource;
  /** Vrai pour un depot : chaque enregistrement est un commit avec message. */
  demanderMessage?: boolean;
  actions?: React.ReactNode;
  onClose: () => void;
}) {
  const [dossier, setDossier] = useState("");
  const [entrees, setEntrees] = useState<EntreeSource[]>([]);
  const [chargementDossier, setChargementDossier] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cheminOuvert, setCheminOuvert] = useState<string | null>(null);
  const [fichier, setFichier] = useState<FichierSource | null>(null);
  const [texte, setTexte] = useState("");
  const [message, setMessage] = useState("");
  const [nouveauChemin, setNouveauChemin] = useState("");
  const [enregistrement, setEnregistrement] = useState(false);
  const [themeSombre] = useState(() =>
    typeof document === "undefined" ? true : document.documentElement.dataset.theme !== "light",
  );

  const modifie = fichier !== null && texte !== fichier.contenu;

  const chargerDossier = useCallback(async (chemin: string) => {
    setChargementDossier(true);
    setErreur(null);
    try {
      setEntrees(await adaptateur.lister(chemin));
      setDossier(chemin);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Dossier illisible.");
    } finally {
      setChargementDossier(false);
    }
  }, [adaptateur]);

  useEffect(() => {
    // Premier affichage de la source : le chargement est un effet externe.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void chargerDossier("");
  }, [chargerDossier]);

  async function ouvrir(chemin: string) {
    if (modifie && !confirmerPerteBrouillonLocal("Abandonner les modifications non enregistrées ?")) return;
    setErreur(null);
    setInfo(null);
    try {
      const lu = await adaptateur.lire(chemin);
      setCheminOuvert(chemin);
      setFichier(lu);
      setTexte(lu.contenu);
      setMessage(`Modifie ${chemin.split("/").pop()}`);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Fichier illisible.");
    }
  }

  function creer() {
    const chemin = nouveauChemin.trim().replace(/^\/+/, "");
    if (!chemin) {
      document.getElementById("nouveau-fichier-source")?.focus();
      return;
    }
    const complet = dossier ? `${dossier}/${chemin}` : chemin;
    setCheminOuvert(complet);
    setFichier({ contenu: "", version: null, avertissement: "Nouveau fichier : il sera créé à l’enregistrement." });
    setTexte("");
    setMessage(`Ajoute ${chemin.split("/").pop()}`);
    setNouveauChemin("");
  }

  async function enregistrer() {
    if (!adaptateur.ecrire || !cheminOuvert || !fichier) return;
    setEnregistrement(true);
    setErreur(null);
    setInfo(null);
    try {
      const resultat = await adaptateur.ecrire(cheminOuvert, texte, fichier.version, message.trim());
      if (!resultat) return; // Annulation silencieuse : le fichier reste tel quel, aucun message.
      setFichier({ contenu: texte, version: resultat.version });
      setInfo(resultat.info ?? "Enregistré.");
      if (parent(cheminOuvert) === dossier) void chargerDossier(dossier);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Enregistrement impossible.");
    } finally {
      setEnregistrement(false);
    }
  }

  const peutEnregistrer = Boolean(adaptateur.ecrire) && fichier !== null && !fichier.lectureSeule &&
    (modifie || fichier.version === null) && (!demanderMessage || message.trim().length >= 3);

  return (
    <section className={styles.editeur} aria-label={titre}>
      <header className={styles.entete}>
        <div>
          <strong>{titre}</strong>
          {sousTitre && <p className="muted">{sousTitre}</p>}
        </div>
        <div className={styles.actions}>
          {actions}
          <button type="button" className="ui-bouton-fantome" onClick={() => {
            if (!modifie || confirmerPerteBrouillonLocal("Fermer sans enregistrer ?")) onClose();
          }}>
            Fermer
          </button>
        </div>
      </header>
      {erreur && <p className="notice error" role="alert">{erreur}</p>}
      {info && <p className="notice" role="status">{info}</p>}
      <div className={styles.corps}>
        <nav className={styles.arbre} aria-label="Fichiers">
          <div className={styles.fil}>
            <button type="button" className="ui-bouton-fantome" onClick={() => void chargerDossier("")}>racine</button>
            {dossier && dossier.split("/").map((segment, index, segments) => (
              <button
                key={segments.slice(0, index + 1).join("/")}
                type="button"
                className="ui-bouton-fantome"
                onClick={() => void chargerDossier(segments.slice(0, index + 1).join("/"))}>
                / {segment}
              </button>
            ))}
          </div>
          {chargementDossier ? (
            <p className="muted" role="status">Lecture…</p>
          ) : (
            <ul>
              {dossier && (
                <li>
                  <button type="button" onClick={() => void chargerDossier(parent(dossier))}>..</button>
                </li>
              )}
              {entrees.map((entree) => (
                <li key={entree.chemin}>
                  <button
                    type="button"
                    className={entree.chemin === cheminOuvert ? styles.actif : undefined}
                    onClick={() => void (entree.type === "dossier" ? chargerDossier(entree.chemin) : ouvrir(entree.chemin))}>
                    {entree.type === "dossier" ? "▸ " : ""}{entree.nom}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {adaptateur.ecrire && (
            <form className={styles.nouveau} noValidate onSubmit={(event) => { event.preventDefault(); creer(); }}>
              <input
                id="nouveau-fichier-source"
                aria-label="Nouveau fichier dans ce dossier"
                placeholder="nouveau-fichier.ts"
                value={nouveauChemin}
                maxLength={200}
                onChange={(event) => setNouveauChemin(event.target.value)}
              />
              <button type="submit" className="ui-bouton-fantome" disabled={!nouveauChemin.trim()}>Créer</button>
            </form>
          )}
        </nav>
        <div className={styles.zone}>
          {cheminOuvert && fichier ? (
            <>
              <div className={styles.barre}>
                <code>{cheminOuvert}</code>
                {modifie && <span className={styles.modifie}>modifié</span>}
                <button type="button" className="ui-bouton-fantome" onClick={() => void ouvrir(cheminOuvert)}>
                  Actualiser
                </button>
              </div>
              {fichier.avertissement && <p className="notice warning" role="status">{fichier.avertissement}</p>}
              <CodeMirror
                className={styles.code}
                value={texte}
                height="460px"
                theme={themeSombre ? oneDark : "light"}
                extensions={langage(cheminOuvert)}
                readOnly={!adaptateur.ecrire || fichier.lectureSeule}
                onChange={setTexte}
              />
              {adaptateur.ecrire && !fichier.lectureSeule && (
                <div className={styles.enregistrer}>
                  {demanderMessage && (
                    <input
                      aria-label="Message du commit"
                      value={message}
                      maxLength={120}
                      onChange={(event) => setMessage(event.target.value)}
                    />
                  )}
                  <button type="button" className="ui-bouton" disabled={!peutEnregistrer || enregistrement} onClick={() => void enregistrer()}>
                    {enregistrement ? "Enregistrement…" : demanderMessage ? "Commiter" : "Enregistrer sur le disque"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="muted">Choisissez un fichier à gauche.</p>
          )}
        </div>
      </div>
    </section>
  );
}
