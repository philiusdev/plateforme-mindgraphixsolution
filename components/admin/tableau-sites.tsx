/**
 * Onglet « Clients & sites ».
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * C'etait le plus long des sept panneaux : la barre de filtres, le tableau des
 * boutiques, la pagination et la liste des espaces qui les portent — donc deux
 * jeux de filtres et deux paginations dans un seul composant de neuf onglets.
 * Une colonne aussi longue, qui ne detient aucun etat propre et ne s'ecrit
 * nulle part ailleurs, rend le reste de l'ecran difficile a relire.
 *
 * Le panneau ne fait qu'assembler : la recherche, le tri et les bornes viennent
 * du parent, il ne connait pas l'API. Les deux seules ecritures qu'il declenche
 * passent donc par lui aussi — le renouvellement des cles et la creation d'un
 * projet. C'etait la seule exception, et elle coutait cher : un `fetch` dans le
 * panneau ignorait l'expiration de session et la relecture des sections, donc
 * une session morte y affichait un echec la ou elle aurait du proposer de se
 * reconnecter.
 *
 * Le provisionnement, lui, n'est pas dans ce fichier : c'est un panneau frere,
 * monte par l'ecran. Il etait ici, entre le tableau et sa propre pagination.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChampRecherche, EtatVide, Pagination, Squelette, TableauDonnees, type ColonneTableau } from "@/components/ui";

import styles from "../admin-dashboard.module.css";
import { displayDate, etatSiteBadge } from "./affichage";
import {
  bornerRecherche,
  ETATS_SITE,
  prochainTri,
  TAILLES_PAGE,
  type FiltresEspaces,
  type FiltresSites,
  type Page,
  type Site,
  type Tenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { ListeEspaces } from "./liste-espaces";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

/** Une paire cle/secret fraiche, et le site auquel elle appartient. */
export type IdentifiantsRenouveles = { nom: string; key: string; secret: string };

/** Ce que la route de deploiement rend une fois le projet cree. */
export type ProjetCree = {
  github_repository: string;
  vercel_project: string;
  website_url: string;
};

export type PropsPanneauSites = {
  sites: Site[];
  pagination: Page;
  filtres: FiltresSites;
  onFiltres: (patch: Partial<FiltresSites>) => void;
  espaces: Tenant[];
  paginationEspaces: Page;
  filtresEspaces: FiltresEspaces;
  onFiltresEspaces: (patch: Partial<FiltresEspaces>) => void;
  busy: boolean;
  /** Premiere lecture des sections de cet onglet : le tableau est un squelette. */
  chargement: boolean;
  onRenommer: (site: Site, name: string) => Promise<boolean>;
  onAdresse: (site: Site, url: string) => Promise<boolean>;
  onTypeSite: (site: Site, type: Site["site_type"]) => void;
  /** Renouvellement des cles : la paire rendue n'est_plus disponible apres. */
  onRenouvelerCles: (site: Site) => Promise<IdentifiantsRenouveles | null>;
  /** Creation du projet d'un site qui n'en a pas, avec ses identifiants. */
  onCreerProjet: (site: Site) => Promise<{ projet: ProjetCree; identifiants: IdentifiantsRenouveles } | null>;
  onStatutEspace: (espace: Tenant, statut: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
};

/**
 * Les sites, leurs colonnes triables, et les espaces qui les portent.
 *
 * Deux colonnes sont triables : « Boutique » par nom, « Dernier appel » par
 * date de dernier appel. Elles portent des valeurs que la ligne affiche
 * reellement — l'API accepte aussi un tri par date de creation des sites, mais
 * elle ne renvoie pas cette colonne : un en-tete « trie » sur une valeur absente
 * donnerait un ordre qu'aucune ligne ne permet de verifier.
 *
 * Le choix de la colonne et celui du sens sont deux decisions, donc deux etats
 * distincts : le composant de tri les enchaine, et un premier clic sur une
 * colonne donne toujours l'ordre croissant, parce que c'est l'ordre de lecture
 * d'une liste nommee.
 */
export function PanneauSites({
  sites,
  pagination,
  filtres,
  onFiltres,
  espaces,
  paginationEspaces,
  filtresEspaces,
  onFiltresEspaces,
  busy,
  chargement,
  onRenommer,
  onAdresse,
  onTypeSite,
  onRenouvelerCles,
  onCreerProjet,
  onStatutEspace,
  confirmer,
}: PropsPanneauSites) {
  const [identifiantsRenouveles, setIdentifiantsRenouveles] = useState<IdentifiantsRenouveles | null>(null);
  const [projetCree, setProjetCree] = useState<{ site: Site; projet: ProjetCree } | null>(null);
  const [copie, setCopie] = useState<"renouveles" | "projet" | null>(null);
  const [actionEnCours, setActionEnCours] = useState<string | null>(null);
  const [edition, setEdition] = useState<{ site: Site; champ: "nom" | "adresse"; valeur: string } | null>(null);
  const [sauvegardeEdition, setSauvegardeEdition] = useState(false);
  const [erreurEdition, setErreurEdition] = useState<string | null>(null);
  const dialogueEdition = useRef<HTMLDialogElement>(null);
  const filtre = filtres.saisie || filtres.etat;

  useEffect(() => {
    const dialogue = dialogueEdition.current;
    if (edition && dialogue && !dialogue.open) dialogue.showModal();
  }, [edition]);

  function fermerEdition() {
    dialogueEdition.current?.close();
    setEdition(null);
    setSauvegardeEdition(false);
    setErreurEdition(null);
  }

  async function enregistrerEdition(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!edition || sauvegardeEdition) return;
    setSauvegardeEdition(true);
    setErreurEdition(null);
    try {
      const enregistre =
        edition.champ === "nom"
          ? await onRenommer(edition.site, edition.valeur.trim())
          : await onAdresse(edition.site, edition.valeur.trim());
      if (enregistre) fermerEdition();
    } catch (cause) {
      setErreurEdition(cause instanceof Error ? cause.message : "La modification n’a pas été enregistrée.");
    } finally {
      setSauvegardeEdition(false);
    }
  }

  /**
   * Copier un couple d'identifiants.
   *
   * Le presse-papiers est refuse par le navigateur hors du geste de
   * l'utilisateur : l'echec est donc dit, et les valeurs restent affichees, parce
   * qu'elles ne sont plus recuperables autrement. La copie reussie rend le bouton
   * « Copié » — l'ecran ne peut pas dire « c'est dans le presse-papiers » sans
   * l'avoir ecrit.
   */
  async function copierIdentifiants(origine: "renouveles" | "projet", identifiants: IdentifiantsRenouveles) {
    try {
      await navigator.clipboard.writeText(`MGS_SITE_KEY=${identifiants.key}\nMGS_SITE_SECRET=${identifiants.secret}`);
      setCopie(origine);
    } catch {
      setCopie(null);
    }
  }

  async function renouvelerIdentifiants(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    try {
      setIdentifiantsRenouveles(await onRenouvelerCles(site));
    } finally {
      setActionEnCours(null);
    }
  }

  async function creerProjet(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    try {
      const resultat = await onCreerProjet(site);
      if (resultat) {
        setProjetCree({ site, projet: resultat.projet });
        if (resultat.identifiants.key) setIdentifiantsRenouveles(resultat.identifiants);
      }
    } finally {
      setActionEnCours(null);
    }
  }

  /**
   * Un site dont le projet n'a jamais ete cree, et pour lequel la creation a du
   * sens : le gabarit Next.js ne fait pas une application mobile, donc un site de
   * ce type n'aurait jamais de projet a creer depuis cet ecran.
   */
  function projetPossible(site: Site): boolean {
    return site.deploiement === null && !site.url && site.site_type !== "application";
  }

  const colonnes: ColonneTableau<Site>[] = [
    {
      cle: "boutique",
      titre: "Boutique",
      rendu: (site) => (
        <>
          <strong>{site.name}</strong>
          <small>{site.tenant?.name ?? "Client"} · {site.tenant?.slug ?? ""}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "name",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "name", "name")),
    },
    { cle: "etat", titre: "État", rendu: (site) => etatSiteBadge(site) },
    {
      cle: "adresse",
      titre: "Adresse publique",
      rendu: (site) =>
        site.url ? (
          <>
            <a href={site.url} target="_blank" rel="noreferrer noopener">
              {site.url.replace(/^https?:\/\//, "")}
            </a>
            {site.deploiement ? (
              <small>
                <a href={`https://github.com/${site.deploiement.github_repository}`} target="_blank" rel="noreferrer noopener">
                  Dépôt GitHub
                </a>
                {" · "}
                {site.deploiement.statut === "queued" ? "premier déploiement lancé" : "projet configuré"}
              </small>
            ) : null}
          </>
        ) : (
          <span className="muted">Adresse inconnue</span>
        ),
    },
    {
      cle: "appel",
      titre: "Dernier appel",
      rendu: (site) => (
        <>
          <span className={site.actif ? "" : "muted"}>{site.actif ? "Actif" : "En attente de visite"}</span>
          <small>Dernier appel {displayDate(site.last_seen_at)}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "last_seen_at",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "last_seen_at", "name")),
    },
    { cle: "version", titre: "Version", rendu: (site) => site.template_version },
    {
      cle: "type",
      titre: "Type de site",
      rendu: (site) => (
        <select
          aria-label={`Type du site ${site.name}`}
          value={site.site_type}
          disabled={busy}
          onChange={(event) => onTypeSite(site, event.target.value as Site["site_type"])}
        >
          <option value="boutique">Boutique e-commerce</option>
          <option value="vitrine">Site vitrine</option>
          <option value="application">Application / mobile</option>
          <option value="custom">Plateforme / personnalisé</option>
        </select>
      ),
    },
    {
      cle: "acces",
      titre: "Accès",
      rendu: (site) => (
        <>
        <SelecteurSuivi id={site.id} libelle={`le site ${site.name}`} />
        {/* `.actions` est le regroupement d'actions en ligne que le reste de la
            console utilise. Sans lui, les boutons se collent : les cellules sont
            en `white-space: nowrap`, et trois libelles bout a bout se lisaient
            « RenommerModifier l'adresseRenouveler les cles ». Il rend aussi la
            rangee pliable, la colonne ne saccadant plus sur un poste etroit. */}
        <div className={styles.actionsCellule}>
          {projetPossible(site) ? (
            <button
              className="text-button"
              type="button"
              disabled={busy || actionEnCours !== null}
              onClick={() => confirmer({
                titre: `Créer le projet GitHub/Vercel de « ${site.name} » ?`,
                description: site.url
                  ? `Le dépôt, le projet Vercel et ses accès seront créés à partir du nom du site. Son adresse publique sera remplacée par celle du projet Vercel, et ses clés techniques seront renouvelées.`
                  : "Le dépôt, le projet Vercel et ses accès seront créés à partir du nom du site, et ses clés techniques seront renouvelées.",
                libelleConfirmer: "Créer le projet",
                action: () => creerProjet(site),
              })}
            >
              {actionEnCours === site.id ? "Création du projet…" : "Créer le projet"}
            </button>
          ) : null}
          <button
            className="text-button"
            type="button"
            disabled={busy}
            onClick={() => setEdition({ site, champ: "nom", valeur: site.name })}
          >
            Renommer
          </button>
          <button
            className="text-button"
            type="button"
            disabled={busy}
            onClick={() => setEdition({ site, champ: "adresse", valeur: site.url ?? "" })}
          >
            Modifier l’adresse
          </button>
          <button
            className="text-button"
            type="button"
            disabled={busy || actionEnCours !== null}
            onClick={() => confirmer({
              titre: `Renouveler les identifiants de « ${site.name} » ?`,
              description: "Les anciennes clés seront révoquées immédiatement. Vous devrez mettre à jour le site avec les nouvelles clés affichées ensuite.",
              libelleConfirmer: "Renouveler les clés",
              ton: "rouge",
              action: () => renouvelerIdentifiants(site),
            })}
          >
            {actionEnCours === site.id ? "Renouvellement…" : "Renouveler les clés"}
          </button>
        </div>
        </>
      ),
    },
  ];

  return (
    <SuiviDossiers type="site" ids={sites.map((site) => site.id)}>
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Clients et sites</h2>
          <p className="muted">État de liaison, activité récente et accès des boutiques.</p>
        </div>
      </div>

      <div className={styles.barre} data-champ-recherche="sites">
        <ChampRecherche
          valeur={filtres.saisie}
          onChange={(valeur) => onFiltres({ saisie: bornerRecherche(valeur) })}
          libelle="Rechercher un site"
          placeholder="Nom de la boutique ou adresse publique"
          /* La croix n'efface que ce qu'elle efface. Elle effacait aussi le filtre
             d'etat : un clic pour vider un champ effacait un filtre pose ailleurs,
             que l'operateur ne voyait pas disparaitre. */
          onClear={() => onFiltres({ saisie: "" })}
        />
        <div className={styles.champ}>
          <label htmlFor="etat-sites">État</label>
          <select id="etat-sites" value={filtres.etat} onChange={(evenement) => onFiltres({ etat: evenement.target.value })}>
            {ETATS_SITE.map((option) => (
              <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
            ))}
          </select>
        </div>
      </div>

      {chargement ? (
        <Squelette lignes={filtres.taille > 20 ? 10 : 6} colonnes={7} />
      ) : (
        <TableauDonnees colonnes={colonnes} lignes={sites} cleLigne={(site) => site.id} resume="boutiques affichées">
          <EtatVide
            titre={filtre ? "Aucun site ne correspond à cette recherche." : "Aucun site enregistré."}
            description={filtre ? "Le nom, l’adresse publique ou l’état filterrent la liste côté serveur." : undefined}>
            {filtre ? (
              <button className="text-button" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
                Effacer la recherche et le filtre
              </button>
            ) : null}
          </EtatVide>
        </TableauDonnees>
      )}

      {/* La pagination suit immediatement le tableau qu'elle regit : sans elle, un
          formulaire de provisionnement s'interposait entre le tableau et sa page,
          et la liste ne paraissait plus rattachee a la page affichee. */}
      <Pagination
        page={pagination.page}
        pages={pagination.pages}
        total={pagination.total}
        taille={pagination.taille}
        libelle="sites"
        onPage={(page) => onFiltres({ page })}
        onTaille={(taille) => onFiltres({ taille })}
        tailles={TAILLES_PAGE}
      />

      {projetCree ? (
        <div className="notice success" role="status">
          <strong>Projet créé pour « {projetCree.site.name} »</strong>
          <p>
            <a href={projetCree.projet.github_repository} target="_blank" rel="noreferrer">Dépôt GitHub</a>
            {" · "}
            <a href={projetCree.projet.vercel_project} target="_blank" rel="noreferrer">Projet Vercel</a>
            {" · "}
            <a href={projetCree.projet.website_url} target="_blank" rel="noreferrer">Site prévu</a>
          </p>
          <button className="text-button" type="button" onClick={() => setProjetCree(null)}>Fermer ce message</button>
        </div>
      ) : null}

      {identifiantsRenouveles ? (
        <div className="notice warning" role="status">
          <strong>Nouvelle clé de « {identifiantsRenouveles.nom} » — copiez-la maintenant.</strong>
          <p>Les identifiants précédents ont été révoqués et ne sont plus affichables.</p>
          <textarea
            readOnly
            rows={3}
            value={`MGS_SITE_KEY=${identifiantsRenouveles.key}\nMGS_SITE_SECRET=${identifiantsRenouveles.secret}`}
            onFocus={(event) => event.currentTarget.select()}
          />
          <div className="actions">
            <button
              className="text-button"
              type="button"
              onClick={() => void copierIdentifiants("renouveles", identifiantsRenouveles)}>
              {copie === "renouveles" ? "Copié" : "Copier les identifiants"}
            </button>
            <button className="text-button" type="button" onClick={() => setIdentifiantsRenouveles(null)}>
              Masquer
            </button>
          </div>
        </div>
      ) : null}

      <dialog
        ref={dialogueEdition}
        className={styles.editionSite}
        aria-labelledby="edition-site-titre"
        onClose={() => {
          setEdition(null);
          setSauvegardeEdition(false);
          setErreurEdition(null);
        }}
        onCancel={(evenement) => {
          if (sauvegardeEdition) evenement.preventDefault();
        }}>
        {edition ? (
          <form className={styles.formulaireEdition} onSubmit={(evenement) => void enregistrerEdition(evenement)}>
            <h2 id="edition-site-titre">
              {edition.champ === "nom" ? "Renommer le site" : "Modifier l’adresse publique"}
            </h2>
            <p className="muted">{edition.site.name} · {edition.site.tenant?.name ?? "Client"}</p>
            <label htmlFor="edition-site-valeur">
              {edition.champ === "nom" ? "Nom affiché" : "Adresse publique"}
            </label>
            <input
              autoFocus
              id="edition-site-valeur"
              type={edition.champ === "nom" ? "text" : "url"}
              required={edition.champ === "nom"}
              minLength={edition.champ === "nom" ? 2 : undefined}
              maxLength={edition.champ === "nom" ? 120 : 2048}
              placeholder={edition.champ === "adresse" ? "https://exemple.com (laisser vide pour effacer)" : undefined}
              value={edition.valeur}
              onChange={(evenement) => {
                setEdition({ ...edition, valeur: evenement.target.value });
                setErreurEdition(null);
              }}
              disabled={sauvegardeEdition}
            />
            {erreurEdition ? <p className="notice warning" role="alert">{erreurEdition}</p> : null}
            {edition.champ === "adresse" ? (
              <p className="muted">Utilisez une adresse HTTP ou HTTPS. Laissez le champ vide pour retirer l’adresse.</p>
            ) : null}
            <div className={styles.actionsEdition}>
              <button className="ui-bouton-fantome" type="button" onClick={fermerEdition} disabled={sauvegardeEdition}>
                Annuler
              </button>
              <button className="ui-bouton" type="submit" disabled={sauvegardeEdition} aria-busy={sauvegardeEdition}>
                {sauvegardeEdition ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>

      <div className="tenant-list">
        <h3>Accès aux clients</h3>
        <ListeEspaces
          suffixe="sites"
          filtres={filtresEspaces}
          onFiltres={onFiltresEspaces}
          pagination={paginationEspaces}
          lignes={espaces}
          busy={busy}
          onStatut={onStatutEspace}
          confirmer={confirmer}
        />
      </div>
    </section>
    </SuiviDossiers>
  );
}