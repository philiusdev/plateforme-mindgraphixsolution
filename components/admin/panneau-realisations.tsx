"use client";

import { useCallback, useEffect, useState } from "react";

import { Badge, Bouton } from "@/components/ui";
import { urlHttpExterne } from "@/lib/http-url";

import { EnTeteConsole } from "./console-ui";
import { libelleOnglet, surtitreOnglet, type Site, type Tab } from "./contrat";
import styles from "./panneau-realisations.module.css";

type Univers = "boutique" | "maquis" | "ecole";

type Realisation = {
  slug: string;
  nom: string;
  categorie: string;
  description: string;
  tags: string[];
  url: string;
  univers: Univers;
  apercu: { titre: string; texte: string; marque: string };
};

/** La vitrine de l'agence, volontairement distincte de la gestion des sites clients. */
const REALISATIONS: Realisation[] = [
  {
    slug: "boutique-sya",
    nom: "Boutique Sya",
    categorie: "Boutique en ligne",
    description: "Boutique mobile avec catalogue, panier et commandes par WhatsApp.",
    tags: ["Catalogue", "Commande WhatsApp"],
    url: "https://boutique-sya.vercel.app/",
    univers: "boutique",
    apercu: { marque: "SYA.", titre: "Le style d’ici, livré chez vous.", texte: "Sélection mode & maison" },
  },
  {
    slug: "maquis-kadi",
    nom: "Maquis Kadi",
    categorie: "Menu local",
    description: "Menu local avec commande WhatsApp et choix sur place ou livraison.",
    tags: ["Menu", "Commande WhatsApp"],
    url: "https://maquis-kadi.vercel.app/",
    univers: "maquis",
    apercu: { marque: "KADI", titre: "La braise, comme on l’aime.", texte: "Grillades & jus maison" },
  },
  {
    slug: "ecole-horizon",
    nom: "École Horizon",
    categorie: "Site d’école",
    description: "Site d’école avec calendrier, tarifs indicatifs et pré-inscription.",
    tags: ["Calendrier", "Pré-inscription"],
    url: "https://ecole-horizon-one.vercel.app/",
    univers: "ecole",
    apercu: { marque: "HORIZON", titre: "Apprendre, grandir, réussir.", texte: "École primaire, collège & formations" },
  },
];

function normaliserUrl(url: string | null | undefined): string {
  return (url ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

function trouverSite(realisation: Realisation, sites: Site[]): Site | null {
  const cible = normaliserUrl(realisation.url);
  return (
    sites.find((site) => site.tenant?.slug?.trim().toLowerCase() === realisation.slug) ??
    sites.find((site) => normaliserUrl(site.url) === cible) ??
    null
  );
}

function etatRealisation(site: Site | null): { libelle: string; ton: "vert" | "rouge" | "orange" | "neutre" } {
  if (!site) return { libelle: "Suivi indisponible", ton: "neutre" };
  if (site.archived_at) return { libelle: "Archivé", ton: "orange" };
  if (site.joignable === "joignable") return { libelle: "En ligne", ton: "vert" };
  if (site.joignable === "injoignable") return { libelle: "Hors ligne", ton: "rouge" };
  return { libelle: "Non testé", ton: "neutre" };
}

async function chargerSites(signal: AbortSignal): Promise<Site[]> {
  // Le panneau a sa propre lecture pour ne pas hériter des filtres de l'onglet Sites.
  // shortcut: première page de 100 sites triés par nom, filtrer par slug côté serveur si le parc dépasse 100 sites.
  const parametres = new URLSearchParams({
    sections: "sites",
    sites_page: "1",
    sites_taille: "100",
    sites_archive: "tous",
    sites_tri: "name",
    sites_sens: "asc",
  });
  const reponse = await fetch(`/api/admin?${parametres.toString()}`, { cache: "no-store", signal });
  if (reponse.status === 401) throw new Error("Session expirée. Reconnectez-vous pour voir les réalisations.");
  const corps: unknown = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    const message =
      corps && typeof corps === "object" && typeof (corps as { error?: unknown }).error === "string"
        ? (corps as { error: string }).error
        : "Les réalisations sont momentanément indisponibles.";
    throw new Error(message);
  }
  const sites = (corps as { sites?: { lignes?: unknown } } | null)?.sites?.lignes;
  return Array.isArray(sites) ? (sites as Site[]) : [];
}

export function PanneauRealisations({
  relecture = 0,
  onNavigate,
}: {
  relecture?: number;
  onNavigate?: (onglet: Tab) => void;
} = {}) {
  const [sites, setSites] = useState<Site[] | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);

  const recharger = useCallback(() => setTentative((valeur) => valeur + 1), []);

  useEffect(() => {
    const controleur = new AbortController();
    async function lire() {
      try {
        const lues = await chargerSites(controleur.signal);
        if (!controleur.signal.aborted) {
          setSites(lues);
          setErreur(null);
        }
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        if (!controleur.signal.aborted) {
          setSites((precedents) => precedents ?? []);
          setErreur(cause instanceof Error ? cause.message : "Les réalisations sont momentanément indisponibles.");
        }
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }
    void lire();
    return () => controleur.abort();
  }, [relecture, tentative]);

  return (
    <div className={`console-page ${styles.panneau}`}>
      <EnTeteConsole
        surtitre={surtitreOnglet("realisations")}
        titre={libelleOnglet("realisations")}
        compteur={REALISATIONS.length}
        description="Les sites vitrines conçus par l’agence, présentés ensemble avec leur aperçu, leur adresse publique et leur état de disponibilité."
        actions={
          onNavigate ? (
            <Bouton variante="secondary" onClick={() => onNavigate("sites")}>
              Gérer dans Sites
            </Bouton>
          ) : null
        }
      />

      {erreur ? (
        <div className={styles.erreur} role="alert">
          <div>
            <strong>Impossible de vérifier les sites en ligne.</strong>
            <p>{erreur}</p>
          </div>
          <Bouton variante="secondary" onClick={recharger}>
            Réessayer
          </Bouton>
        </div>
      ) : null}

      {chargement && sites === null ? (
        <div className={styles.grille} aria-busy="true" aria-label="Chargement des réalisations">
          {REALISATIONS.map((realisation) => (
            <div className={`${styles.carte} ${styles.carteChargement}`} key={realisation.slug} aria-hidden="true">
              <div className={styles.apercu} />
              <div className={styles.corps}>
                <span className={styles.placeholderLigne} />
                <span className={styles.placeholderTitre} />
                <span className={styles.placeholderLigne} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.grille}>
          {REALISATIONS.map((realisation) => {
            const site = sites ? trouverSite(realisation, sites) : null;
            const etat = etatRealisation(sites ? site : null);
            const lien = urlHttpExterne(realisation.url);
            return (
              <article className={`${styles.carte} ${styles[realisation.univers]}`} key={realisation.slug}>
                <div className={styles.apercu}>
                  <div className={styles.apercuBarre} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <span>{new URL(realisation.url).hostname}</span>
                  </div>
                  <div className={styles.apercuSite} aria-hidden="true">
                    <div className={styles.apercuEntete}>
                      <strong>{realisation.apercu.marque}</strong>
                      <span>Menu</span>
                    </div>
                    <p className={styles.apercuTitre}>{realisation.apercu.titre}</p>
                    <p className={styles.apercuTexte}>{realisation.apercu.texte}</p>
                    <span className={styles.apercuBouton}>Découvrir</span>
                  </div>
                </div>

                <div className={styles.corps}>
                  <div className={styles.meta}>
                    <span className={styles.categorie}>{realisation.categorie}</span>
                    {sites ? <Badge ton={etat.ton}>{etat.libelle}</Badge> : <Badge ton="neutre">Vérification…</Badge>}
                  </div>
                  <h3>{realisation.nom}</h3>
                  <p className={styles.description}>{realisation.description}</p>
                  <ul className={styles.tags} aria-label="Spécialités du site">
                    {realisation.tags.map((tag) => (
                      <li key={tag}>{tag}</li>
                    ))}
                  </ul>
                  <div className={styles.pied}>
                    <code className={styles.adresse}>{new URL(realisation.url).hostname}</code>
                    <div className={styles.actions}>
                      {lien ? (
                        <a className={styles.lienSite} href={lien} target="_blank" rel="noopener noreferrer">
                          Ouvrir le site <span aria-hidden="true">↗</span>
                        </a>
                      ) : null}
                      {onNavigate ? (
                        <button type="button" className={styles.lienGestion} onClick={() => onNavigate("sites")}>
                          Voir dans Sites
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
