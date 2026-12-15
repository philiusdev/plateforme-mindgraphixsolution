"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as EvenementClavier } from "react";

import { Badge, ChampRecherche, EtatVide, FileMessages, Squelette, type MessageBandeau } from "@/components/ui";
import { placeholderRechercheGlobale } from "@/lib/admin-search-access";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";
import styles from "./admin-recherche.module.css";

/**
 * Recherche globale de la console : une saisie, toute la plateforme.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CE COMPOSANT COMBLE
 * ---------------------------------------------------------------------------
 * Il y avait sept onglets et sept champs de recherche : trouver un client
 * supposait de savoir dans quel onglet il se trouve, donc de le savoir deja.
 * Cette barre repond a la seule question qui compte — « ou est ce que je
 * cherche ? » — et chaque resultat mene a l'onglet concerne.
 *
 * ---------------------------------------------------------------------------
 * LE COMPOSANT NE CONNAIT PAS LA CONSOLE
 * ---------------------------------------------------------------------------
 * Il ne change aucun onglet : il appelle `onOuvrir`. La console est rendue
 * depuis `/`, son etat d'onglet vit dans `components/admin-dashboard.tsx`, et
 * ce fichier n'a pas le droit de le modifier. Tout ce qui est donc passe par
 * la prop : ce que le resultat est (`ResultatRecherche`) et ce que le parent
 * en fait. Le composant peut donc etre monte dans un autre ecran sans changer
 * une ligne — et le snippet d'integration tient en trois lignes.
 *
 * Le raccourci `/` est une PROPOSITION, pas un fait acquis : un autre agent
 * l'ajoute au meme moment sur la console, et deux gestionnaires de la meme
 * touche feraient deux va-et-vient du focus. Il est donc actif par defaut
 * (ce composant, seul dans son onglet, doit repondre a `/`) et se desactive
 * d'une prop quand le parent le fournit lui-meme — `raccourci={false}`.
 *
 * ---------------------------------------------------------------------------
 * LE CLAVIER
 * ---------------------------------------------------------------------------
 * Les fleches parcourent la liste, `Entree` ouvre, `Echap` ferme. Le focus est
 * REELLEMENT pose sur le resultat — pas seulement marque — parce que la
 * primitive `ChampRecherche` ne prend pas `aria-activedescendant` : on ne peut
 * pas annoncer un resultat actif a un lecteur d'ecran si l'element actif
 * n'existe pas. Le focus reel et `role="status"` qui annoncent le decompte
 * donnent le meme confort sans mentir sur la structure du champ.
 *
 * ---------------------------------------------------------------------------
 * HONNETETE DES ETATS
 * ---------------------------------------------------------------------------
 * Comme le reste de la console : une reponse illisible est une panne et se dit
 * comme telle, un terme trop court n'est pas « aucun resultat » mais « pas
 * encore de recherche », et le nombre affiche est celui que la route a
 * reellement pu prouver. Une famille tronquee affiche « au moins N » : jamais
 * un nombre que la base n'a pas compte.
 *
 * Contrat appele, celui de `app/api/admin/recherche` :
 *
 *   GET /api/admin/recherche?q=<terme>
 *      -> 400 { error }                              terme de moins de 2 caracteres
 *      -> 503 { error }                              aucune famille lisible
 *      -> 200 { q, limite, total, total_exact, groupes }
 *         `groupes[i]` porte `famille`, `libelle`, `lisible`, `total`,
 *         `total_exact`, `tronque` et `resultats`, chaque resultat portant
 *         `famille`, `id`, `titre`, `detail` et `onglet`.
 *
 * Les groupes autorises sont renvoyes dans un ordre fixe. Les familles
 * interdites au role ne sont ni cherchees ni presentees.
 */

/** Les sept familles, dans l'ordre ou la route les renvoie. */
const FAMILLES = ["sites", "espaces", "activite", "devis", "tickets", "demandes", "factures"] as const;
type Famille = (typeof FAMILLES)[number];

/** Les onglets que cette recherche sait ouvrir. Les memes qu Cote serveur. */
const ONGLETS = ["sites", "support", "agency", "billing", "client_activity"] as const;
type Onglet = (typeof ONGLETS)[number];

/** Un resultat, tel que l'ecran le consomme et tel qu'il est passe au parent. */
export type ResultatRecherche = {
  famille: Famille;
  id: string;
  /** Nom de la boutique, nom de l'espace, sujet du ticket, numero de facture. */
  titre: string;
  /** Ce qui complete : URL, e-mail, espace. Peut etre vide. */
  detail: string;
  /** Onglet ou ce resultat doit s'ouvrir. */
  onglet: Onglet;
  /** Terme de la recherche qui a produit ce resultat (reponse `q` du serveur). */
  terme?: string;
};

type Groupe = {
  famille: Famille;
  libelle: string;
  /** `false` si la route n'a pas pu lire cette famille. Ce n'est pas « vide ». */
  lisible: boolean;
  total: number | null;
  total_exact: boolean;
  tronque: boolean;
  resultats: ResultatRecherche[];
};

type Reponse = {
  q: string;
  limite: number;
  total: number | null;
  total_exact: boolean;
  groupes: Groupe[];
};

/**
 * Nombre de groupes affiches d'un coup.
 *
 * Sept groupes de six lignes feraient quarante-deux lignes a faire defiler sous un
 * champ, c'est-a-dire une liste ou plus rien n'est lisible. Trois groupes
 * couvrent le cas ordinaire — on cherche un client, il est dans une famille —
 * et les autres sont a un clic derriere. Ce n'est pas une limite de donnees :
 * toutes les familles autorisees par le role sont demandees et renvoyees.
 */
const GROUPES_AFFICHES = 3;

/** Terme le plus court que la route accepte. Le composant ne part pas avant. */
const TERME_MIN = 2;

function estFamille(valeur: unknown): valeur is Famille {
  return typeof valeur === "string" && (FAMILLES as readonly string[]).includes(valeur);
}

function estOnglet(valeur: unknown): valeur is Onglet {
  return typeof valeur === "string" && (ONGLETS as readonly string[]).includes(valeur);
}

function texte(valeur: unknown): string | null {
  return typeof valeur === "string" ? valeur : null;
}

function nombreOuNull(valeur: unknown): number | null {
  return typeof valeur === "number" && Number.isFinite(valeur) ? valeur : null;
}

/**
 * Lecture de la reponse, qui peut refuser.
 *
 * La reponse vient d'un `fetch` : c'est du JSON que personne n'a verifie. Une
 * forme inattendue est traitee comme une panne — « la recherche n'a pas
 * repondu » — et non comme « aucun resultat », parce que c'est la seule
 * difference entre un ecran honnete et un ecran qui ment. Chaque champ est
 * relu plutot que caste.
 */
function lireReponse(corps: unknown): { ok: true; reponse: Reponse } | { ok: false; message: string } {
  if (!corps || typeof corps !== "object") {
    return { ok: false, message: "La recherche n’a pas répondu." };
  }
  const enveloppe = corps as Record<string, unknown>;
  const groupes = enveloppe.groupes;
  if (!Array.isArray(groupes)) {
    return { ok: false, message: "La recherche n’a pas renvoyé de résultats exploitables." };
  }

  const lus: Groupe[] = [];
  for (const brut of groupes) {
    if (!brut || typeof brut !== "object") continue;
    const groupe = brut as Record<string, unknown>;
    const famille = groupe.famille;
    if (!estFamille(famille)) continue;
    const resultatsBruts = groupe.resultats;
    const resultats: ResultatRecherche[] = [];
    if (Array.isArray(resultatsBruts)) {
      for (const item of resultatsBruts) {
        if (!item || typeof item !== "object") continue;
        const resultat = item as Record<string, unknown>;
        const id = texte(resultat.id);
        const titre = texte(resultat.titre);
        const onglet = resultat.onglet;
        // Sans identifiant ni titre, le resultat n'ouvre rien : il est plutot
        // absent qu'inutilisable.
        if (!id || !titre || !estOnglet(onglet)) continue;
        resultats.push({
          famille,
          id,
          titre,
          detail: texte(resultat.detail) ?? "",
          onglet,
          terme: texte(enveloppe.q) ?? "",
        });
      }
    }
    const total = nombreOuNull(groupe.total);
    lus.push({
      famille,
      libelle: texte(groupe.libelle) ?? famille,
      lisible: groupe.lisible === true,
      total,
      total_exact: groupe.total_exact === true,
      tronque: groupe.tronque === true,
      resultats,
    });
  }

  const total = nombreOuNull(enveloppe.total);
  return {
    ok: true,
    reponse: {
      q: texte(enveloppe.q) ?? "",
      limite: nombreOuNull(enveloppe.limite) ?? 6,
      total,
      total_exact: enveloppe.total_exact === true,
      groupes: lus,
    },
  };
}

/** Une reponse non-2xx, traduite en phrase que l'operateur peut traiter. */
function erreurDeReponse(reponse: Response, corps: unknown) {
  if (reponse.status === 401) return MESSAGE_SESSION_EXPIREE;
  if (reponse.status === 403) {
    const message = corps && typeof corps === "object" ? (corps as Record<string, unknown>).error : null;
    return typeof message === "string" && message.trim() ? message : "Cette recherche n’est pas accessible à votre compte.";
  }
  const message = corps && typeof corps === "object" ? (corps as Record<string, unknown>).error : null;
  return typeof message === "string" && message.trim() ? message : "La recherche n’a pas abouti.";
}

/** Le champ de saisie de la primitive, pour le raccourci clavier. */
function champDe(racine: HTMLElement | null): HTMLInputElement | null {
  return racine?.querySelector<HTMLInputElement>(".ui-recherche input") ?? null;
}

function raisonDe(erreur: unknown) {
  if (erreur instanceof Error && erreur.message) return erreur.message;
  return "La recherche n’a pas abouti.";
}

export function AdminRecherche({
  onOuvrir,
  role,
  /** `false` quand le parent installe lui-meme le raccourci `/`. */
  raccourci = true,
  /** Touche du raccourci global. `/` parce qu'elle ne parasite aucune saisie. */
  touche = "/",
  delaiMs = 250,
  libelle = "Rechercher dans toute la plateforme",
}: {
  onOuvrir: (resultat: ResultatRecherche) => void;
  /** Role courant, deja connu du parent : le placeholder n'en derive que les familles autorisees, sans nouvel appel. */
  role?: NiveauAdministration;
  raccourci?: boolean;
  touche?: string;
  delaiMs?: number;
  libelle?: string;
}) {
  const [saisie, setSaisie] = useState("");
  const [reponse, setReponse] = useState<Reponse | null>(null);
  const [chargement, setChargement] = useState(false);
  const [messages, setMessages] = useState<MessageBandeau[]>([]);
  /** Rang du resultat survole ou focus, dans la liste a plat. -1 : aucun. */
  const [actif, setActif] = useState(-1);
  const [toutVisible, setToutVisible] = useState(false);

  const idListe = useId();
  const racine = useRef<HTMLDivElement>(null);
  const boutons = useRef<(HTMLButtonElement | null)[]>([]);
  /** Le champ que le raccourci doit viser. Pose une fois que la racine existe. */
  const champ = useRef<HTMLInputElement | null>(null);

  // ---------------------------------------------------------------------------
  // La lecture
  // ---------------------------------------------------------------------------
  // Deux protections, et non une : un `AbortController` coupe la requete que le
  // navigateur n'a pas encore envoyee, et un numero de sequence ecarte les
  // reponses hors ordre. Sans le second, deux recherches consecutives peuvent
  // revenir dans l'ordre inverse et la liste affiche la premiere demande — celle
  // que l'operateur a deja remplacee par un mot plus long.
  const sequence = useRef(0);
  const arretEnCours = useRef<AbortController | null>(null);
  const terme = saisie.trim();
  /** Le terme pour lequel la reponse affichee a ete obtenue. */
  const termeAffiche = reponse?.q ?? "";

  /**
   * La lecture elle-meme, isolee dans un `useCallback`.
   *
   * `useCallback` puis `useEffect` qui l'appelle, et non l'inverse : c'est la
   * forme que le reste de la console utilise, et elle a un avantage concret —
   * l'effet ne fait qu'une chose (declencher) et ne touche aucun etat, donc
   * aucune cascade de rendus ne part du corps de l'effet. `rafraichir` reste
   * appelable directement, ce qui compte pour le rechargement manuel.
   */
  const rafraichir = useCallback(async (termeRecherche: string) => {
    arretEnCours.current?.abort();
    const arret = new AbortController();
    arretEnCours.current = arret;
    const mien = ++sequence.current;
    setChargement(true);
    setMessages([]);

    try {
      const reponseReseau = await fetch(`/api/admin/recherche?q=${encodeURIComponent(termeRecherche)}`, {
        cache: "no-store",
        signal: arret.signal,
      });
      const corps = await reponseReseau.json().catch(() => null);
      if (!reponseReseau.ok) throw new Error(erreurDeReponse(reponseReseau, corps));
      const lecture = lireReponse(corps);
      if (!lecture.ok) throw new Error(lecture.message);
      if (mien !== sequence.current) return;
      setReponse(lecture.reponse);
      setActif(-1);
      setToutVisible(false);
    } catch (erreur) {
      if (mien !== sequence.current) return;
      if (erreur instanceof DOMException && erreur.name === "AbortError") return;
      // La reponse d'avant disparait : garder la liste d'un terme qui n'est
      // plus celui affiche se lirait comme « ce resultat ne correspond pas ».
      setReponse(null);
      const texte = raisonDe(erreur);
      setMessages((courants) => [{ id: Date.now(), ton: "orange", texte, lien: lienSiSessionExpiree(texte) }, ...courants]);
    } finally {
      if (mien === sequence.current) setChargement(false);
    }
  }, []);

  useEffect(() => {
    // En dessous du minimum, aucune requete : la route refuserait, et le
    // message d'erreur d'un terme trop court n'apprend rien a l'operateur. La
    // remise a zero est faite par `saisir`, cote gestionnaire d'evenement, et
    // non ici : poser un etat depuis le corps de l'effet declenche un rendu de
    // plus a chaque frappe.
    if (terme.length < TERME_MIN) return;
    // 250 ms sans frappe avant la requete : une requete par frappe saturait
    // la route et le reseau sur connexion lente.
    const minuteur = setTimeout(() => {
      void rafraichir(terme);
    }, 250);
    return () => {
      clearTimeout(minuteur);
      arretEnCours.current?.abort();
    };
  }, [rafraichir, terme]);

  /** Saisie, et remise a zero des resultats qui ne la concernent plus. */
  const saisir = useCallback((valeur: string) => {
    setSaisie(valeur);
    if (valeur.trim().length < TERME_MIN) {
      sequence.current += 1;
      arretEnCours.current?.abort();
      setReponse(null);
      setChargement(false);
      setActif(-1);
      setToutVisible(false);
    }
  }, []);

  const groupes = useMemo(() => reponse?.groupes ?? [], [reponse]);

  // Les groupes qui ont quelque chose a montrer, dans l'ordre de la route. Une
  // famille illisible n'est pas vide : elle reste dans la liste pour que le
  // lecteur sache que la route l'a essayee.
  const groupesVisibles = useMemo(() => groupes.filter((groupe) => groupe.resultats.length > 0 || !groupe.lisible), [groupes]);
  const groupesAffiches = useMemo(
    () => (toutVisible ? groupesVisibles : groupesVisibles.slice(0, GROUPES_AFFICHES)),
    [groupesVisibles, toutVisible],
  );
  const groupesMasques = groupesVisibles.length - groupesAffiches.length;

  // La liste a plat, dans l'ordre de lecture : c'est elle que les fleches
  // parcourent, et elle ne peut pas diverger de ce qui est affiche puisque
  // c'est le meme objet.
  const liste = useMemo(
    () => groupesAffiches.flatMap((groupe) => groupe.resultats),
    [groupesAffiches],
  );
  // Rang de chaque resultat dans cette liste a plat. Une table plutot qu'un
  // `indexOf` dans le rendu : le rendu passe sur chaque ligne a chaque frappe, et
  // chercher la position par identite serait un parcours de la liste par ligne.
  const rangs = useMemo(() => new Map(liste.map((resultat, rang) => [resultat, rang])), [liste]);

  const ouvert = liste.length > 0;
  const totalAffiche = liste.length;

  /** Les groupes non vides et le total connu, pour la ligne de resume. */
  const resume = useMemo(() => {
    if (chargement) return "Recherche en cours.";
    if (termeAffiche.length < TERME_MIN) return "";
    if (!reponse) return "Aucun résultat à afficher.";
    const total = reponse.total;
    if (total === null) return `Au moins ${totalAffiche} résultats dans les sections accessibles à votre rôle.`;
    if (total === 0) return "Aucun résultat.";
    return total === 1 ? "1 résultat." : `${total} résultats.`;
  }, [chargement, termeAffiche, reponse, totalAffiche]);

  const effacerMessage = useCallback((id: number) => {
    setMessages((courants) => courants.filter((message) => message.id !== id));
  }, []);

  const ouvrir = useCallback(
    (resultat: ResultatRecherche) => {
      setActif(-1);
      saisir("");
      onOuvrir(resultat);
    },
    [onOuvrir, saisir],
  );

  // ---------------------------------------------------------------------------
  // Le champ, pour le raccourci
  // ---------------------------------------------------------------------------
  // La primitive `ChampRecherche` garde son `input` dans une reference interne et
  // n'accepte pas de `ref` : on ne peut donc pas la viser autrement que par son
  // rendu. Le selecteur porte la classe racine de la primitive (`ui-recherche`),
  // qui fait partie de son contrat de rendu au meme titre que ses classes CSS.
  // S'il ne trouve rien, le raccourci ne fait rien — il ne casse rien.
  const viserLeChamp = useCallback(() => {
    if (champ.current) return;
    champ.current = champDe(racine.current);
  }, []);

  useEffect(() => {
    if (!raccourci) return;
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key !== touche) return;
      if (evenement.ctrlKey || evenement.metaKey || evenement.altKey) return;
      const cible = evenement.target;
      if (cible instanceof HTMLElement) {
        // Dans un champ de saisie, `/` est un caractere, pas un raccourci : le
        // prendre la reviendrait a interdire d'ecrire une adresse.
        if (cible.isContentEditable) return;
        const tag = cible.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      }
      evenement.preventDefault();
      viserLeChamp();
      champ.current?.focus();
      champ.current?.select();
    }
    document.addEventListener("keydown", surTouche);
    return () => document.removeEventListener("keydown", surTouche);
  }, [raccourci, touche, viserLeChamp]);

  // ---------------------------------------------------------------------------
  // Fermeture au clic dehors
  // ---------------------------------------------------------------------------
  // Un clic dans la page doit fermer la liste. Sans cela, elle reste posee sur
  // l'onglet que le clic vient d'ouvrir, et l'operateur doit d'abord cliquer
  // dans le vide pour la faire disparaitre.
  useEffect(() => {
    if (!ouvert) return;
    function surClic(evenement: MouseEvent) {
      const cible = evenement.target;
      if (cible instanceof Node && racine.current?.contains(cible)) return;
      setActif(-1);
    }
    document.addEventListener("mousedown", surClic);
    return () => document.removeEventListener("mousedown", surClic);
  }, [ouvert]);

  // ---------------------------------------------------------------------------
  // Navigation au clavier
  // ---------------------------------------------------------------------------
  function poserFocus(rang: number) {
    setActif(rang);
    const bouton = boutons.current[rang];
    if (!bouton) return;
    bouton.focus();
    // `nearest` et non `center` : la liste doit suivre le focus sans sauter
    // sous le curseur, sinon le survol part de la ligne survolee.
    bouton.scrollIntoView({ block: "nearest" });
  }

  function surToucheClavier(evenement: EvenementClavier<HTMLDivElement>) {
    const cible = evenement.target;
    const surBouton = cible instanceof HTMLElement && cible.tagName === "BUTTON";

    if (evenement.key === "Escape") {
      evenement.preventDefault();
      if (ouvert) {
        // Le panneau se ferme, le texte reste : on l'efface d'un clic sur la
        // croix du champ si l'on veut repartir de zero. Effacer le texte en
        // meme temps punirait l'operateur d'une frappe pour avoir change d'avis.
        setActif(-1);
        champ.current?.focus();
      } else {
        champ.current?.blur();
      }
      return;
    }

    if (evenement.key === "ArrowDown") {
      evenement.preventDefault();
      if (!liste.length) return;
      poserFocus(Math.min(actif + 1, liste.length - 1));
      return;
    }

    if (evenement.key === "ArrowUp") {
      evenement.preventDefault();
      if (!liste.length) return;
      if (actif <= 0) {
        // Depuis le premier resultat, on remonte dans le champ : c'est la
        // sortie de la liste, sinon il faut viser un bouton pour y revenir.
        setActif(-1);
        champ.current?.focus();
        return;
      }
      poserFocus(actif - 1);
      return;
    }

    if (evenement.key === "Home" && !surBouton) {
      if (!liste.length) return;
      evenement.preventDefault();
      poserFocus(0);
      return;
    }

    if (evenement.key === "End" && !surBouton) {
      if (!liste.length) return;
      evenement.preventDefault();
      poserFocus(liste.length - 1);
      return;
    }

    if (evenement.key === "Enter") {
      // Un bouton recoit deja son `Entree` du navigateur : le traiter ici
      // ouvrirait le resultat deux fois.
      if (surBouton) return;
      if (!liste.length) return;
      evenement.preventDefault();
      ouvrir(liste[actif >= 0 ? actif : 0]);
    }
  }

  return (
    <div className={styles.recherche} ref={racine} onKeyDown={surToucheClavier}>
      <ChampRecherche
        valeur={saisie}
        onChange={saisir}
        libelle={libelle}
        placeholder={placeholderRechercheGlobale(role)}
        delaiMs={delaiMs}
        onClear={() => saisir("")}
      />

      {/* Le decompte est annonce, et la region est montee des le premier rendu : une
          region montee apres coup ne dit rien a un lecteur d'ecran. */}
      <p className="visually-hidden" role="status">
        {resume}
      </p>

      <FileMessages messages={messages} onEffacer={effacerMessage} />

      {chargement ? (
        <div className={styles.panneau}>
          <Squelette lignes={3} colonnes={1} />
        </div>
      ) : null}

      {!chargement && termeAffiche.length >= TERME_MIN && reponse && groupesVisibles.length === 0 ? (
        <div className={styles.panneau}>
          <EtatVide
            titre="Aucun résultat"
            description={`Aucune famille ne contient « ${termeAffiche} ». Élargissez le terme, ou vérifiez l’orthographe.`}
          />
        </div>
      ) : null}

      {ouvert ? (
        <div className={styles.panneau} id={idListe} role="region" aria-label="Résultats de la recherche">
          {groupesAffiches.map((groupe) => (
            <section key={groupe.famille} className={styles.famille} aria-label={groupe.libelle}>
              <h2 className={styles.familleTitre}>
                {groupe.libelle}
                {groupe.lisible ? (
                  <Badge ton={groupe.tronque ? "orange" : "neutre"}>
                    {groupe.tronque
                      ? `${groupe.resultats.length} résultats au moins`
                      : `${groupe.total ?? groupe.resultats.length} résultat${(groupe.total ?? groupe.resultats.length) > 1 ? "s" : ""}`}
                  </Badge>
                ) : (
                  <Badge ton="orange">non lisible</Badge>
                )}
              </h2>

              {groupe.lisible ? (
                <ul className={styles.liste}>
                  {groupe.resultats.map((resultat) => {
                    const rang = rangs.get(resultat) ?? -1;
                    return (
                      <li key={`${resultat.famille}-${resultat.id}`}>
                        <button
                          type="button"
                          className={styles.resultat}
                          data-actif={rang === actif ? "oui" : undefined}
                          tabIndex={rang === actif ? 0 : -1}
                          ref={(nœud) => {
                            boutons.current[rang] = nœud;
                          }}
                          onClick={() => ouvrir(resultat)}
                          onMouseEnter={() => setActif(rang)}>
                          <span className={styles.titre}>{resultat.titre}</span>
                          {resultat.detail ? <span className={styles.detail}>{resultat.detail}</span> : null}
                          {resultat.famille === "factures" ? (
                            <span className={styles.detail}>Ouvrir la facturation filtrée</span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.illisible}>
                  Cette partie de la plateforme n’a pas répondu. Les autres familles restent visibles.
                </p>
              )}
            </section>
          ))}

          {groupesMasques > 0 ? (
            <button type="button" className={styles.plus} onClick={() => setToutVisible(true)}>
              {groupesMasques} autre{groupesMasques > 1 ? "s" : ""} famille{groupesMasques > 1 ? "s" : ""} — tout afficher
            </button>
          ) : null}

          <p className={styles.aide}>
            <kbd>↑</kbd> <kbd>↓</kbd> pour parcourir, <kbd>Entrée</kbd> pour ouvrir, <kbd>Échap</kbd> pour fermer.
          </p>
        </div>
      ) : null}

      {!chargement && ouvert ? (
        <p className={styles.resume}>
          {reponse?.total_exact && reponse.total !== null
            ? `${reponse.total} résultat${reponse.total > 1 ? "s" : ""} dans la plateforme.`
            : `${totalAffiche} résultat${totalAffiche > 1 ? "s" : ""} au moins : affinez le terme pour en compter.`}
        </p>
      ) : null}
    </div>
  );
}
