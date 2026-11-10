/**
 * Onglet « Annonces ».
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Publier une annonce et la lire sont deux gestes qui n'ont rien en commun, mais
 * qui occupaient la meme colonne du composant d'ecran, a cote des sept autres.
 * Le formulaire lui-meme est le seul endroit du tableau de bord ou l'on saisit du
 * texte libre : son etat local — trois champs, deux a vider apres publication —
 * n'a aucune raison d'etre porte par l'ecran, qui ne connait ni le titre d'une
 * annonce ni son importance.
 *
 * La suppression, elle, merite une boite de confirmation : une annonce s'adresse a
 * tous les clients connectes, et une phrase tapee en trois secondes se supprime
 * aussi facilement qu'elle s'ecrit. L'ancien `window.confirm` etait la seule
 * confirmation de l'ecran, et il disparait au profit de la primitive.
 */

import { Badge, Bouton, ChargementConsole, Drawer, EtatVide, Squelette } from "@/components/ui";
import { useEffect, useState } from "react";

import { compter, displayDate } from "./affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { ETIQUETTE_IMPORTANCE, type Announcement } from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { comportementDefilement } from "./motion";
import { statutAnnonce } from "./annonces-etat";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

type SiteCible = { id: string; name: string; url: string | null; tenant_name: string | null };

function estSiteCible(valeur: unknown): valeur is SiteCible {
  if (!valeur || typeof valeur !== "object") return false;
  const site = valeur as Record<string, unknown>;
  return typeof site.id === "string" &&
    typeof site.name === "string" &&
    (site.url === null || typeof site.url === "string") &&
    (site.tenant_name === null || typeof site.tenant_name === "string");
}

/** Ce que le formulaire transmet. */
export type BrouillonAnnonce = {
  titre: string;
  corps: string;
  importance: Announcement["severity"];
  target_site_ids: string[] | null;
};

export function PanneauAnnonces({
  annonces = [],
  chargement = false,
  busy = false,
  relecture = false,
  erreurLecture = null,
  onReessayer,
  peutGerer = false,
  onPublier,
  onSupprimer,
  confirmer,
}: {
  annonces?: Announcement[];
  chargement?: boolean;
  busy?: boolean;
  relecture?: boolean;
  erreurLecture?: string | null;
  onReessayer?: () => void;
  peutGerer?: boolean;
  /** Rend `true` quand l'annonce a ete publiee : le formulaire ne se vide qu'alors. */
  onPublier: (brouillon: BrouillonAnnonce) => Promise<boolean>;
  onSupprimer: (annonce: Announcement) => Promise<boolean>;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const [titre, setTitre] = useState("");
  const [corps, setCorps] = useState("");
  const [importance, setImportance] = useState<Announcement["severity"]>("info");
  const [apercuOuvert, setApercuOuvert] = useState(false);
  const [portee, setPortee] = useState<"all" | "selection">("all");
  const [rechercheSites, setRechercheSites] = useState("");
  const [rechercheAppliquee, setRechercheAppliquee] = useState("");
  const [pageSites, setPageSites] = useState(1);
  const [sites, setSites] = useState<SiteCible[]>([]);
  const [totalSites, setTotalSites] = useState(0);
  const [pagesSites, setPagesSites] = useState(1);
  const [chargementSites, setChargementSites] = useState(false);
  const [erreurSites, setErreurSites] = useState<string | null>(null);
  const [reessaiSites, setReessaiSites] = useState(0);
  const [cibles, setCibles] = useState<Map<string, SiteCible>>(new Map());
  const [maintenant, setMaintenant] = useState<number | null>(null);

  useEffect(() => {
    const initialisation = window.setTimeout(() => setMaintenant(Date.now()), 0);
    const horloge = window.setInterval(() => setMaintenant(Date.now()), 60_000);
    return () => {
      window.clearTimeout(initialisation);
      window.clearInterval(horloge);
    };
  }, []);

  useEffect(() => {
    if (portee !== "selection") return;
    const controller = new AbortController();

    const query = new URLSearchParams({ page: String(pageSites) });
    if (rechercheAppliquee) query.set("q", rechercheAppliquee);
    void fetch(`/api/admin/annonces/sites?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(typeof data?.error === "string" ? data.error : "Impossible de charger les sites.");
        }
        const pagination = data?.pagination;
        if (!Array.isArray(data?.sites) || !data.sites.every(estSiteCible) ||
          !Number.isInteger(pagination?.total) ||
          !Number.isInteger(pagination?.pages) || !Number.isInteger(pagination?.page)) {
          throw new Error("La liste des sites reçue est invalide.");
        }
        setSites(data.sites);
        setTotalSites(pagination.total);
        setPagesSites(pagination.pages);
        if (pagination.page !== pageSites) setPageSites(pagination.page);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setErreurSites(cause instanceof Error ? cause.message : "Impossible de charger les sites.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setChargementSites(false);
      });

    return () => controller.abort();
  }, [pageSites, portee, rechercheAppliquee, reessaiSites]);

  function basculerCible(site: SiteCible, selectionnee: boolean) {
    setCibles((actuelles) => {
      const prochaines = new Map(actuelles);
      if (selectionnee) {
        if (prochaines.size >= 100) return actuelles;
        prochaines.set(site.id, site);
      } else {
        prochaines.delete(site.id);
      }
      return prochaines;
    });
  }

  /**
   * Supprimer passe par la boite, qui execute.
   *
   * La demande porte l'annonce, pas son identifiant : c'est ce qui permet au
   * titre de l'annonce de nommer l'annonce dans la question — une confirmation
   * « Supprimer ? » se repond « oui » sans etre lue.
   */
  function demanderSuppression(annonce: Announcement) {
    confirmer({
      titre: `Supprimer l’annonce « ${annonce.title} » ?`,
      description: annonce.target_site_ids
        ? `Elle disparaît de ${compter(annonce.target_site_ids.length, "site ciblé", "sites ciblés")}. Cette action ne peut pas être annulée.`
        : "Elle disparaît de tous les sites de la plateforme. Cette action ne peut pas être annulée.",
      libelleConfirmer: `Supprimer l’annonce « ${annonce.title} »`,
      ton: "rouge",
      action: () => onSupprimer(annonce),
    });
  }

  const annoncesCiblees = annonces.filter((annonce) => annonce.target_site_ids).length;
  const annoncesAvecEtat = maintenant === null
    ? null
    : annonces.map((annonce) => ({ annonce, etat: statutAnnonce(annonce, maintenant) }));
  const annoncesUrgentes = annoncesAvecEtat?.filter(
    ({ annonce, etat }) => etat.enCours && annonce.severity === "critical",
  ).length ?? null;
  const annoncesActives = annoncesAvecEtat?.filter(({ etat }) => etat.enCours).length ?? null;
  const libellePublication = portee === "all"
    ? "Publier sur tous les sites"
    : `Publier aux ${cibles.size} sites sélectionnés`;

  async function publierBrouillon() {
    const publiee = await onPublier({
      titre,
      corps,
      importance,
      target_site_ids: portee === "all" ? null : [...cibles.keys()],
    });
    if (!publiee) return;
    setTitre("");
    setCorps("");
    setImportance("info");
    setPortee("all");
    setCibles(new Map());
    setApercuOuvert(false);
  }

  return (
    <SuiviDossiers type="announcement" ids={annonces.map((annonce) => annonce.id)}>
    <section className="console-page">
      <EnTeteConsole
        surtitre="Console · Communication"
        titre="Annonces"
        compteur={annonces.length}
        description="Diffusez une information à tous les sites ou limitez-la à un groupe ciblé. Les annonces ciblées ne sont visibles que par les sites sélectionnés."
      />
      {erreurLecture ? (
        <div className="notice warning" role="alert">
          <p>
            {erreurLecture} Les annonces affichées correspondent à la dernière lecture réussie.
          </p>
          {onReessayer ? (
            <Bouton
              variante="secondary"
              type="button"
              chargement={relecture}
              desactive={busy}
              onClick={onReessayer}>
              {relecture ? "Lecture en cours…" : "Réessayer la lecture"}
            </Bouton>
          ) : null}
        </div>
      ) : null}
      <GrilleKpi>
        <KpiConsole icone="annonce" ton="bleu" libelle="Annonces récentes" valeur={annonces.length} note="jusqu’aux 20 dernières dates de début" />
        <KpiConsole icone="check" ton="vert" libelle="En cours" valeur={annoncesActives ?? "—"} note={annoncesActives === null ? "calcul de la période" : "période de publication respectée"} />
        <KpiConsole icone="espaces" ton="orange" libelle="Ciblées" valeur={annoncesCiblees} note="limitées à des sites précis" />
        <KpiConsole
          icone="alerte"
          ton={annoncesUrgentes === null ? "neutre" : annoncesUrgentes ? "rouge" : "neutre"}
          libelle="Urgentes"
          valeur={annoncesUrgentes ?? "—"}
          note={annoncesUrgentes === null ? "calcul de la période" : "importance critique, en cours"}
        />
      </GrilleKpi>
      <div className="panel-grid">
      {peutGerer ? <PanneauConsole
        titre="Publier une annonce"
        description="Diffusez une information à tous les sites ou limitez-la à un groupe ciblé. Les annonces ciblées ne sont visibles que par les sites sélectionnés.">
        <form
          className="stack"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            if (busy || (portee === "selection" && cibles.size === 0)) return;
            setApercuOuvert(true);
          }}>
          <label htmlFor="annonce-titre">Titre</label>
          <input
            id="annonce-titre"
            required
            minLength={3}
            maxLength={160}
            value={titre}
            onChange={(evenement) => setTitre(evenement.target.value)}
          />
          <label htmlFor="annonce-corps">Message</label>
          <textarea
            id="annonce-corps"
            required
            minLength={3}
            maxLength={4000}
            rows={5}
            value={corps}
            onChange={(evenement) => setCorps(evenement.target.value)}
          />
          <label htmlFor="annonce-importance">Importance</label>
          <select
            id="annonce-importance"
            value={importance}
            onChange={(evenement) => setImportance(evenement.target.value as Announcement["severity"])}>
            <option value="info">Information</option>
            <option value="warning">À surveiller</option>
            <option value="critical">Urgent</option>
          </select>
          <label htmlFor="annonce-portee">Destinataires</label>
          <select
            id="annonce-portee"
            value={portee}
            disabled={busy}
            onChange={(evenement) => {
              const prochainePortee = evenement.target.value as "all" | "selection";
              setPortee(prochainePortee);
              if (prochainePortee === "selection") {
                setChargementSites(true);
                setErreurSites(null);
              }
            }}>
            <option value="all">Tous les sites de la plateforme</option>
            <option value="selection">Choisir des sites précis</option>
          </select>
          {portee === "selection" ? (
            <div className="stack" aria-label="Sélection des sites destinataires">
              <p className="muted">
                {cibles.size}/100 sites sélectionnés. La recherche porte sur le nom du site ou son adresse.
              </p>
              <div className="stack">
                <label htmlFor="recherche-sites-annonce">Rechercher des sites</label>
                <input
                  id="recherche-sites-annonce"
                  value={rechercheSites}
                  maxLength={120}
                  onChange={(evenement) => setRechercheSites(evenement.target.value)}
                  placeholder="Nom du site ou adresse"
                />
                <Bouton
                  variante="secondary"
                  desactive={chargementSites}
                  onClick={() => {
                    setChargementSites(true);
                    setErreurSites(null);
                    setRechercheAppliquee(rechercheSites.trim());
                    setPageSites(1);
                    setReessaiSites((valeur) => valeur + 1);
                  }}>
                  Rechercher
                </Bouton>
              </div>
              {erreurSites ? (
                <p className="notice warning" role="alert">
                  {erreurSites}{" "}
                  <Bouton
                    variante="text"
                    onClick={() => {
                      setChargementSites(true);
                      setErreurSites(null);
                      setReessaiSites((valeur) => valeur + 1);
                    }}>
                    Réessayer
                  </Bouton>
                </p>
              ) : null}
              {chargementSites ? (
                <ChargementConsole
                  variante="ligne"
                  titre="Chargement des sites"
                  description="Lecture du catalogue des espaces publiés…"
                />
              ) : null}
              {!chargementSites && !erreurSites ? (
                <>
                  <p className="muted" role="status">
                    {compter(totalSites, "résultat", "résultats")} · page {pageSites} sur {pagesSites}
                  </p>
                  {sites.map((site) => (
                    <label className="record" key={site.id}>
                      <input
                        type="checkbox"
                        checked={cibles.has(site.id)}
                        disabled={busy || (!cibles.has(site.id) && cibles.size >= 100)}
                        onChange={(evenement) => basculerCible(site, evenement.target.checked)}
                      />
                      <span>
                        <strong>{site.name}</strong>
                        <small>{site.tenant_name ?? "Client"}{site.url ? ` · ${site.url}` : ""}</small>
                      </span>
                    </label>
                  ))}
                  {!sites.length ? <p className="muted">Aucun site ne correspond à cette recherche.</p> : null}
                  <div className="actions">
                    <Bouton
                      variante="secondary"
                      desactive={pageSites <= 1 || chargementSites}
                      onClick={() => {
                        setChargementSites(true);
                        setPageSites((page) => Math.max(1, page - 1));
                      }}>
                      Précédent
                    </Bouton>
                    <Bouton
                      variante="secondary"
                      desactive={pageSites >= pagesSites || chargementSites}
                      onClick={() => {
                        setChargementSites(true);
                        setPageSites((page) => Math.min(pagesSites, page + 1));
                      }}>
                      Suivant
                    </Bouton>
                  </div>
                </>
              ) : null}
              {cibles.size ? (
                <div className="record">
                  <strong>Destinataires retenus</strong>
                  <Bouton variante="text" danger onClick={() => setCibles(new Map())}>
                    Tout retirer
                  </Bouton>
                  {Array.from(cibles.values()).map((site) => (
                    <span key={site.id}>
                      {site.name}{" "}
                      <Bouton
                        variante="text"
                        danger
                        aria-label={`Retirer ${site.name} des destinataires`}
                        onClick={() => basculerCible(site, false)}>
                        Retirer
                      </Bouton>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          <button className="ui-bouton" disabled={busy || (portee === "selection" && cibles.size === 0)} type="submit">
            Vérifier avant publication
          </button>
        </form>
      </PanneauConsole> : null}

      <PanneauConsole
        titre="Historique des annonces"
        description="Les annonces récentes et à venir, avec leur période et leur périmètre de diffusion.">
        {chargement ? (
          <Squelette lignes={4} />
        ) : (
          annonces.map((annonce) => {
            const etat = maintenant === null ? null : statutAnnonce(annonce, maintenant);
            return (
            <div className="record" key={annonce.id}>
              <div className="record-title">
                <strong>{annonce.title}</strong>
                {etat ? (
                  <Badge ton={etat.ton}>{etat.libelle}</Badge>
                ) : (
                  <Badge ton="neutre">État en cours de vérification</Badge>
                )}
                <Badge ton={annonce.severity === "critical" ? "rouge" : annonce.severity === "warning" ? "orange" : "neutre"}>
                  {ETIQUETTE_IMPORTANCE[annonce.severity]}
                </Badge>
              </div>
              <p>{annonce.body}</p>
              <small>
                {displayDate(annonce.starts_at)}
                {annonce.ends_at ? ` · Fin ${displayDate(annonce.ends_at)}` : ""}
                {" · "}
                {annonce.target_site_ids
                  ? `Ciblée sur ${compter(annonce.target_site_ids.length, "site", "sites")}`
                  : "Tous les sites"}
              </small>
              <SelecteurSuivi id={annonce.id} libelle={`l’annonce ${annonce.title}`} lectureSeule={!peutGerer} />
              {peutGerer ? (
                <Bouton
                  variante="text"
                  danger
                  desactive={busy}
                  aria-label={`Supprimer l’annonce ${annonce.title}`}
                  onClick={() => demanderSuppression(annonce)}>
                  Supprimer
                </Bouton>
              ) : null}
            </div>
            );
          })
        )}

        {!chargement && !annonces.length ? (
          <EtatVide
            titre="Aucune annonce enregistrée."
            description="Les annonces récentes et à venir apparaîtront ici.">
            {peutGerer ? (
              <Bouton
                variante="secondary"
                onClick={() => {
                  const champ = document.getElementById("annonce-titre");
                  if (!(champ instanceof HTMLElement)) return;
                  champ.focus({ preventScroll: true });
                  champ.scrollIntoView({ behavior: comportementDefilement(), block: "center" });
                }}>
                Écrire la première annonce
              </Bouton>
            ) : null}
          </EtatVide>
        ) : null}
      </PanneauConsole>
      </div>
      <Drawer
        open={apercuOuvert}
        title="Vérifier l’annonce"
        description="Relisez le contenu et les destinataires. Rien n’est publié avant votre confirmation."
        onClose={() => {
          if (!busy) setApercuOuvert(false);
        }}>
        <div className="stack">
          <p className="notice">
            Aperçu du brouillon · Non publié
          </p>
          <article className="record">
            <div className="record-title">
              <strong>{titre}</strong>
              <Badge ton={importance === "critical" ? "rouge" : importance === "warning" ? "orange" : "neutre"}>
                {ETIQUETTE_IMPORTANCE[importance]}
              </Badge>
            </div>
            <p>{corps}</p>
          </article>
          <div className="record">
            <strong>Destinataires</strong>
            {portee === "all" ? (
              <span>Tous les sites de la plateforme</span>
            ) : (
              <>
                <span>{compter(cibles.size, "site sélectionné", "sites sélectionnés")}</span>
                {Array.from(cibles.values()).map((site) => (
                  <small key={site.id}>{site.name}{site.tenant_name ? ` · ${site.tenant_name}` : ""}</small>
                ))}
              </>
            )}
          </div>
          <div className="actions">
            <Bouton variante="secondary" desactive={busy} onClick={() => setApercuOuvert(false)}>
              Modifier le brouillon
            </Bouton>
            <button
              className="ui-bouton"
              type="button"
              disabled={busy}
              onClick={() => void publierBrouillon()}>
              {busy ? "Publication en cours…" : libellePublication}
            </button>
          </div>
        </div>
      </Drawer>
    </section>
    </SuiviDossiers>
  );
}