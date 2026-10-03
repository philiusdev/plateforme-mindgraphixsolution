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
 * du parent, il ne connait pas l'API. Il tient une chose en propre — la liste des
 * espaces, dont la barre de filtres est partagee avec trois autres onglets et ne
 * peut donc pas etre redefinie ici.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChampRecherche, EtatVide, Pagination, Squelette, TableauDonnees, type ColonneTableau } from "@/components/ui";

import styles from "../admin-dashboard.module.css";
import { displayDate, etatSiteBadge } from "./affichage";
import { ConfigurationEmails } from "./configuration-emails";
import { ProvisionnerSite } from "./provisionner-site";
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
  onProvisioned: () => void;
  peutConfigurerEmails: boolean;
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
  onProvisioned,
  peutConfigurerEmails,
  onStatutEspace,
  confirmer,
}: PropsPanneauSites) {
  const [identifiantsRenouveles, setIdentifiantsRenouveles] = useState<{ nom: string; key: string; secret: string } | null>(null);
  const [rotationEnCours, setRotationEnCours] = useState<string | null>(null);
  const [erreurRotation, setErreurRotation] = useState<string | null>(null);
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

  async function renouvelerIdentifiants(site: Site) {
    setRotationEnCours(site.id);
    setErreurRotation(null);
    setIdentifiantsRenouveles(null);
    try {
      const response = await fetch("/api/admin/sites/credential", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ site_id: site.id }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.credential?.key !== "string" || typeof data.credential.secret !== "string") {
        throw new Error(typeof data?.error === "string" ? data.error : "Les identifiants n’ont pas été renouvelés.");
      }
      setIdentifiantsRenouveles({ nom: site.name, key: data.credential.key, secret: data.credential.secret });
    } catch (cause) {
      setErreurRotation(cause instanceof Error ? cause.message : "Les identifiants n’ont pas été renouvelés.");
    } finally {
      setRotationEnCours(null);
    }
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
          <a href={site.url} target="_blank" rel="noreferrer noopener">
            {site.url.replace(/^https?:\/\//, "")}
          </a>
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
        <button
          className="text-button"
          type="button"
          disabled={busy}
          onClick={() => setEdition({ site, champ: "nom", valeur: site.name })}>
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
          disabled={busy || rotationEnCours !== null}
          onClick={() => confirmer({
            titre: `Renouveler les identifiants de « ${site.name} » ?`,
            description: "Les anciennes clés seront révoquées immédiatement. Vous devrez mettre à jour le site avec les nouvelles clés affichées ensuite.",
            libelleConfirmer: "Renouveler les clés",
            ton: "rouge",
            action: () => renouvelerIdentifiants(site),
          })}
        >
          {rotationEnCours === site.id ? "Renouvellement…" : "Renouveler les clés"}
        </button>
        </>
      ),
    },
  ];

  return (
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
          onClear={() => onFiltres({ saisie: "", etat: "" })}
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
      {erreurRotation ? <p className="notice warning" role="alert">{erreurRotation}</p> : null}
      {identifiantsRenouveles ? (
        <div className="notice warning" role="status">
          <strong>Nouvelle clé de « {identifiantsRenouveles.nom} » — copiez-la maintenant.</strong>
          <p>Les identifiants précédents ont été révoqués.</p>
          <textarea
            readOnly
            rows={3}
            value={`MGS_SITE_KEY=${identifiantsRenouveles.key}\nMGS_SITE_SECRET=${identifiantsRenouveles.secret}`}
            onFocus={(event) => event.currentTarget.select()}
          />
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
      <ProvisionnerSite onProvisioned={onProvisioned} />
      <ConfigurationEmails autorise={peutConfigurerEmails} />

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
  );
}
