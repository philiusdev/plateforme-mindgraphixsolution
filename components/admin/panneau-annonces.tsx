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
 *
 * ---------------------------------------------------------------------------
 * CE QUE CE PANNEAU FAIT LUI-MEME
 * ---------------------------------------------------------------------------
 * La liste est servie par `/api/admin/annonces` (pagination, recherche, filtre
 * d'importance cote serveur) : la vue n'attend plus le chargement complet du
 * tableau de bord pour se rafraichir apres une ecriture. La publication, la
 * modification et la suppression passent par cette meme route, qui assainit
 * le corps avant stockage et journalise chaque ecriture.
 *
 * Le corps d'une annonce est du HTML : il est assaini cote client au moment
 * du rendu, en plus de l'etre cote serveur avant stockage. Les deux filtres
 * sont le meme code (`lib/sanitize-annonce.ts`).
 *
 * Les proprietes `onPublier` et `onSupprimer` restent acceptees pour
 * compatibilite avec l'appelant existant, mais ne sont plus invoquees : la
 * double voie d'ecriture (l'ancienne via `/api/admin`, la nouvelle via
 * `/api/admin/annonces`) aurait laisse le corps non assaini par l'une des deux.
 */

import { Badge, Bouton, ChargementConsole, Drawer, EtatVide, Squelette, useToast } from "@/components/ui";
import { useEffect, useState } from "react";

import { compter, displayDate } from "./affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { ETIQUETTE_IMPORTANCE, type Announcement } from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { comportementDefilement } from "./motion";
import { statutAnnonce } from "./annonces-etat";
import { raisonDepuisErreur } from "./raison-erreur";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";
import { estAnnulationStepUp, fetchAvecReauthentification, lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE } from "./reauthentification";
import { nettoyerHtmlAnnonce } from "@/lib/sanitize-annonce";
import styles from "./panneau-annonces.module.css";

type SiteCible = { id: string; name: string; url: string | null; tenant_name: string | null };

function estSiteCible(valeur: unknown): valeur is SiteCible {
  if (!valeur || typeof valeur !== "object") return false;
  const site = valeur as Record<string, unknown>;
  return typeof site.id === "string" &&
    typeof site.name === "string" &&
    (site.url === null || typeof site.url === "string") &&
    (site.tenant_name === null || typeof site.tenant_name === "string");
}

type Destinataire = { id: string; name: string | null };

type AnnonceListe = Announcement & { cible_sites?: Destinataire[] };

type PaginationListe = { page: number; taille: number; total: number; pages: number };

type StatsAnnonces = { total: number | null; en_cours: number | null; ciblees: number | null; urgentes: number | null };

type ReponseListe = {
  annonces: AnnonceListe[];
  pagination: PaginationListe;
  stats: StatsAnnonces;
};

function estDestinataire(valeur: unknown): valeur is Destinataire {
  if (!valeur || typeof valeur !== "object") return false;
  const destinataire = valeur as Record<string, unknown>;
  return typeof destinataire.id === "string" &&
    (destinataire.name === null || typeof destinataire.name === "string");
}

function estAnnonceListe(valeur: unknown): valeur is AnnonceListe {
  if (!valeur || typeof valeur !== "object") return false;
  const annonce = valeur as Record<string, unknown>;
  if (
    typeof annonce.id !== "string" ||
    typeof annonce.title !== "string" ||
    typeof annonce.body !== "string" ||
    (annonce.severity !== "info" && annonce.severity !== "warning" && annonce.severity !== "critical") ||
    typeof annonce.starts_at !== "string" ||
    !(typeof annonce.ends_at === "string" || annonce.ends_at === null) ||
    !(annonce.target_site_ids === null || (Array.isArray(annonce.target_site_ids) && annonce.target_site_ids.every((id) => typeof id === "string")))
  ) {
    return false;
  }
  if (annonce.cible_sites === undefined) return true;
  return Array.isArray(annonce.cible_sites) && annonce.cible_sites.every(estDestinataire);
}

function estNombreOuNull(valeur: unknown): valeur is number | null {
  return valeur === null || (typeof valeur === "number" && Number.isFinite(valeur));
}

function estReponseListe(valeur: unknown): valeur is ReponseListe {
  if (!valeur || typeof valeur !== "object") return false;
  const reponse = valeur as Record<string, unknown>;
  const pagination = reponse.pagination as Record<string, unknown> | null;
  const stats = reponse.stats as Record<string, unknown> | null;
  return (
    Array.isArray(reponse.annonces) &&
    reponse.annonces.every(estAnnonceListe) &&
    pagination !== null &&
    typeof pagination === "object" &&
    Number.isInteger(pagination.page) &&
    Number.isInteger(pagination.taille) &&
    Number.isInteger(pagination.total) &&
    Number.isInteger(pagination.pages) &&
    stats !== null &&
    typeof stats === "object" &&
    estNombreOuNull(stats.total) &&
    estNombreOuNull(stats.en_cours) &&
    estNombreOuNull(stats.ciblees) &&
    estNombreOuNull(stats.urgentes)
  );
}

/** Ce que le formulaire transmet. `fin` est une date-heure locale facultative. */
export type BrouillonAnnonce = {
  titre: string;
  corps: string;
  importance: Announcement["severity"];
  target_site_ids: string[] | null;
  fin?: string | null;
};

/** Valeur initiale du champ date-heure locale a partir d'un ISO. */
function versChampDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (valeur: number) => String(valeur).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function versIsoDatetimeLocal(valeur: string): string | null {
  if (!valeur) return null;
  const date = new Date(valeur);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

const EN_TETE_JSON = { "Content-Type": "application/json" } as const;

export function PanneauAnnonces({
  annonces = [],
  chargement = false,
  busy = false,
  relecture = false,
  erreurLecture = null,
  onReessayer,
  peutGerer = false,
  confirmer,
}: {
  /** Donnees initiales affichees avant la premiere reponse du serveur. */
  annonces?: Announcement[];
  chargement?: boolean;
  busy?: boolean;
  relecture?: boolean;
  erreurLecture?: string | null;
  onReessayer?: () => void;
  peutGerer?: boolean;
  /** @deprecated La publication passe par `/api/admin/annonces` — conservé optionnel pour compatibilité. */
  onPublier?: (brouillon: BrouillonAnnonce) => Promise<boolean>;
  /** @deprecated La suppression passe par `/api/admin/annonces` — conservé optionnel pour compatibilité. */
  onSupprimer?: (annonce: Announcement) => Promise<boolean>;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const { toast } = useToast();
  const [titre, setTitre] = useState("");
  const [corps, setCorps] = useState("");
  const [importance, setImportance] = useState<Announcement["severity"]>("info");
  const [fin, setFin] = useState("");
  const [edition, setEdition] = useState<AnnonceListe | null>(null);
  const [modifierCibles, setModifierCibles] = useState(false);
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
  const [erreurAnnonce, setErreurAnnonce] = useState<{ champ: "titre" | "corps" | "fin" | "portee"; texte: string } | null>(null);
  const [reessaiSites, setReessaiSites] = useState(0);
  const [cibles, setCibles] = useState<Map<string, SiteCible>>(new Map());
  const [maintenant, setMaintenant] = useState<number | null>(null);
  const [releve, setReleve] = useState<ReponseListe | null>(null);
  const [chargementListe, setChargementListe] = useState(true);
  const [erreurListe, setErreurListe] = useState<string | null>(null);
  const [rechercheAnnonce, setRechercheAnnonce] = useState("");
  const [rechercheAnnonceAppliquee, setRechercheAnnonceAppliquee] = useState("");
  const [filtreImportance, setFiltreImportance] = useState<"" | Announcement["severity"]>("");
  const [pageListe, setPageListe] = useState(1);
  const [reessaiListe, setReessaiListe] = useState(0);
  const [mutationEnCours, setMutationEnCours] = useState(false);

  const busyTotal = busy || mutationEnCours;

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
          throw new Error(
            response.status === 401
              ? MESSAGE_SESSION_EXPIREE
              : typeof data?.error === "string"
                ? data.error
                : "Impossible de charger les sites.",
          );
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
          setErreurSites(raisonDepuisErreur(cause, "Impossible de charger les sites."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setChargementSites(false);
      });

    return () => controller.abort();
  }, [pageSites, portee, rechercheAppliquee, reessaiSites]);

  // La liste est servie par le serveur : page, recherche et importance y sont
  // appliques avant d'arriver au navigateur.
  useEffect(() => {
    const controller = new AbortController();

    const query = new URLSearchParams({ page: String(pageListe) });
    if (rechercheAnnonceAppliquee) query.set("q", rechercheAnnonceAppliquee);
    if (filtreImportance) query.set("importance", filtreImportance);
    void fetch(`/api/admin/annonces?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? MESSAGE_SESSION_EXPIREE
              : typeof data?.error === "string"
                ? data.error
                : "Impossible de charger les annonces.",
          );
        }
        if (!estReponseListe(data)) {
          throw new Error("La liste des annonces reçue est invalide.");
        }
        setReleve(data);
        setErreurListe(null);
        if (data.pagination.page !== pageListe) setPageListe(data.pagination.page);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setErreurListe(raisonDepuisErreur(cause, "Impossible de charger les annonces."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setChargementListe(false);
      });

    return () => controller.abort();
  }, [pageListe, rechercheAnnonceAppliquee, filtreImportance, reessaiListe]);

  function rechargerListe() {
    setChargementListe(true);
    setErreurListe(null);
    setReessaiListe((valeur) => valeur + 1);
  }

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
   * « Supprimer ? » se repond « oui » sans etre lue. La suppression definitive
   * exige en plus la ressaisie, comme les autres suppressions de la console :
   * le titre est un texte libre, parfois long, donc seuls les six derniers
   * caracteres de l'identifiant sont a ressaisir (patron des tickets).
   */
  function demanderSuppression(annonce: Announcement) {
    confirmer({
      titre: `Supprimer l’annonce « ${annonce.title} » ?`,
      description: annonce.target_site_ids
        ? `Elle disparaît de ${compter(annonce.target_site_ids.length, "site ciblé", "sites ciblés")}. Cette action ne peut pas être annulée.`
        : "Elle disparaît de tous les sites de la plateforme. Cette action ne peut pas être annulée.",
      libelleConfirmer: `Supprimer l’annonce « ${annonce.title} »`,
      ton: "rouge",
      saisieRequise: {
        libelle: `Saisissez les 6 derniers caractères de l’identifiant de l’annonce : ${annonce.id.slice(-6)}`,
        valeur: annonce.id.slice(-6),
      },
      action: async () => {
        setMutationEnCours(true);
        try {
          const reponse = await fetchAvecReauthentification("/api/admin/annonces", {
            method: "DELETE",
            headers: EN_TETE_JSON,
            body: JSON.stringify({ id: annonce.id }),
          });
          // Échap : aucun code saisi, l'annonce n'est pas supprimée.
          if (estAnnulationStepUp(reponse)) return false;
          const resultat = await reponse.json().catch(() => null);
          if (!reponse.ok) {
            const texteErreur = typeof resultat?.error === "string" ? resultat.error : "Annonce non supprimée.";
            toast(texteErreur, "rouge", lienSiSessionExpiree(texteErreur));
            return false;
          }
          toast(`Annonce « ${annonce.title} » supprimée.`, "vert");
          if (edition?.id === annonce.id) reinitialiserFormulaire();
          rechargerListe();
          return true;
        } catch {
          toast("Annonce non supprimée.", "rouge");
          return false;
        } finally {
          setMutationEnCours(false);
        }
      },
    });
  }

  function reinitialiserFormulaire() {
    setEdition(null);
    setModifierCibles(false);
    setTitre("");
    setCorps("");
    setImportance("info");
    setFin("");
    setPortee("all");
    setCibles(new Map());
    setRechercheSites("");
    setRechercheAppliquee("");
    setPageSites(1);
    setApercuOuvert(false);
  }

  function commencerEdition(annonce: AnnonceListe) {
    setEdition(annonce);
    setTitre(annonce.title);
    // Le corps affiche est le HTML assaini : il est re-assaini a l'enregistrement,
    // donc la valeur ecrite est la valeur rendue.
    setCorps(annonce.body);
    setImportance(annonce.severity);
    setFin(versChampDatetimeLocal(annonce.ends_at));
    setPortee(annonce.target_site_ids ? "selection" : "all");
    setModifierCibles(false);
    const connus = new Map<string, SiteCible>();
    const ids = annonce.target_site_ids ?? [];
    const nomsParId = new Map((annonce.cible_sites ?? []).map((dest) => [dest.id, dest.name]));
    for (const id of ids) {
      connus.set(id, {
        id,
        name: nomsParId.get(id) ?? "Site introuvable",
        url: null,
        tenant_name: null,
      });
    }
    setCibles(connus);
    const champ = document.getElementById("annonce-titre");
    if (champ instanceof HTMLElement) {
      champ.scrollIntoView({ behavior: comportementDefilement(), block: "center" });
      champ.focus({ preventScroll: true });
    }
  }

  // La liste serveur remplace la prop des la premiere reponse ; la prop sert
  // d'amorcage avant que le serveur n'ait repondu.
  const listeAffichee: AnnonceListe[] = releve?.annonces ?? annonces;
  const chargementEffectif = chargement || (chargementListe && releve === null);
  const erreurAffichee = erreurListe ?? erreurLecture;
  // Avant la 1re reponse serveur, aucun total n'est connu : stats reste null
  // et les KPI affichent « — » plutot qu'un zero recompte sur la prop.
  const stats: StatsAnnonces | null = releve?.stats ?? null;
  const annoncesCiblees = stats?.ciblees ?? null;
  const pagination = releve?.pagination ?? null;
  const libellePublication = edition
    ? "Enregistrer les modifications"
    : portee === "all"
      ? "Publier sur tous les sites"
      : `Publier aux ${cibles.size} sites sélectionnés`;

  async function publierBrouillon() {
    const ends_at = versIsoDatetimeLocal(fin);
    const cibleJson = portee === "all" ? null : [...cibles.keys()];
    setMutationEnCours(true);
    try {
      if (edition) {
        const corpsJson: Record<string, unknown> = {
          id: edition.id,
          title: titre.trim(),
          body: corps.trim(),
          severity: importance,
          ends_at,
        };
        if (modifierCibles) corpsJson.target_site_ids = cibleJson;
        const reponse = await fetchAvecReauthentification("/api/admin/annonces", {
          method: "PATCH",
          headers: EN_TETE_JSON,
          body: JSON.stringify(corpsJson),
        });
        // Échap : aucun code saisi, rien n'est enregistré ni publié.
        if (estAnnulationStepUp(reponse)) return;
        const resultat = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          const texteErreur = typeof resultat?.error === "string" ? resultat.error : "Annonce non enregistrée.";
          toast(texteErreur, "rouge", lienSiSessionExpiree(texteErreur));
          return;
        }
        toast(`Annonce « ${titre.trim()} » enregistrée.`, "vert");
      } else {
        const reponse = await fetchAvecReauthentification("/api/admin/annonces", {
          method: "POST",
          headers: EN_TETE_JSON,
          body: JSON.stringify({
            title: titre.trim(),
            body: corps.trim(),
            severity: importance,
            ends_at,
            target_site_ids: cibleJson,
          }),
        });
        // Échap : aucun code saisi, rien n'est publié ni enregistré.
        if (estAnnulationStepUp(reponse)) return;
        const resultat = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          const texteErreur = typeof resultat?.error === "string" ? resultat.error : "Annonce non enregistrée.";
          toast(texteErreur, "rouge", lienSiSessionExpiree(texteErreur));
          return;
        }
        toast(`Annonce « ${titre.trim()} » publiée.`, "vert");
      }
      reinitialiserFormulaire();
      rechargerListe();
    } catch {
      toast("Annonce non enregistrée.", "rouge");
    } finally {
      setMutationEnCours(false);
    }
  }

  function verifierAvantDEnvoyer(): boolean {
    setErreurAnnonce(null);
    if (titre.trim().length < 3 || titre.trim().length > 160) {
      setErreurAnnonce({ champ: "titre", texte: "Le titre doit contenir entre 3 et 160 caractères." });
      document.getElementById("annonce-titre")?.focus();
      return false;
    }
    if (corps.trim().length < 3 || corps.trim().length > 4000) {
      setErreurAnnonce({ champ: "corps", texte: "Le message doit contenir entre 3 et 4000 caractères." });
      document.getElementById("annonce-corps")?.focus();
      return false;
    }
    if (fin && versIsoDatetimeLocal(fin) === null) {
      setErreurAnnonce({ champ: "fin", texte: "La date de fin n’est pas valide." });
      document.getElementById("annonce-fin")?.focus();
      return false;
    }
    if (fin && new Date(fin).getTime() <= Date.now()) {
      setErreurAnnonce({ champ: "fin", texte: "La fin de diffusion doit être postérieure à maintenant." });
      document.getElementById("annonce-fin")?.focus();
      return false;
    }
    if (edition) {
      if (modifierCibles && portee === "selection" && cibles.size === 0) {
        setErreurAnnonce({ champ: "portee", texte: "Sélectionnez au moins un site, ou choisissez « Tous les sites »." });
        (document.getElementById("annonce-portee") ?? document.getElementById("annonce-titre"))?.focus();
        return false;
      }
      return true;
    }
    if (portee === "selection" && cibles.size === 0) {
      setErreurAnnonce({ champ: "portee", texte: "Sélectionnez au moins un site, ou choisissez « Tous les sites »." });
      document.getElementById("annonce-portee")?.focus();
      return false;
    }
    return true;
  }

  return (
    <SuiviDossiers type="announcement" ids={listeAffichee.map((annonce) => annonce.id)}>
    <section className={`console-page ${styles.racine}`}>
      <EnTeteConsole
        surtitre="CONSOLE · RÉGLAGES"
        titre="Annonces"
        compteur={pagination?.total ?? "—"}
        description="Diffusez une information à tous les sites ou limitez-la à un groupe ciblé. Les annonces ciblées ne sont visibles que par les sites sélectionnés."
      />
      {erreurAffichee ? (
        <div className="notice warning" role="alert">
          <p>
            {erreurAffichee} Les annonces affichées correspondent à la dernière lecture réussie.
          </p>
          {erreurAffichee === MESSAGE_SESSION_EXPIREE ? (
            <a className="button-secondary" href="/connexion">
              Se reconnecter
            </a>
          ) : null}
          <Bouton
            variante="secondary"
            type="button"
            chargement={relecture || chargementListe}
            desactive={busyTotal}
            onClick={() => {
              rechargerListe();
              onReessayer?.();
            }}>
            {relecture || chargementListe ? "Lecture en cours…" : "Réessayer la lecture"}
          </Bouton>
        </div>
      ) : null}
      <GrilleKpi>
        <KpiConsole
          icone="annonce"
          ton="bleu"
          libelle="Annonces publiées"
          valeur={stats?.total ?? "—"}
          note={releve ? "total enregistré" : "total en attente de lecture"}
        />
        <KpiConsole icone="check" ton="vert" libelle="En cours" valeur={stats?.en_cours ?? "—"} note={!stats || stats.en_cours === null ? "total en attente de lecture" : "période de publication respectée"} />
        <KpiConsole icone="espaces" ton="orange" libelle="Ciblées" valeur={annoncesCiblees ?? "—"} note={annoncesCiblees === null ? "total en attente de lecture" : "limitées à des sites précis"} />
        <KpiConsole
          icone="alerte"
          ton={stats?.urgentes ? "rouge" : "neutre"}
          libelle="Urgentes"
          valeur={stats?.urgentes ?? "—"}
          note={!stats || stats.urgentes === null ? "total en attente de lecture" : "importance critique, en cours"}
        />
      </GrilleKpi>
      <div className={styles.empilement}>
      {peutGerer ? <PanneauConsole
        titre={edition ? "Modifier l’annonce" : "Publier une annonce"}
        description={edition
          ? `Modification de « ${edition.title} ». L’importance effective décide de la vérification exigée.`
          : "Diffusez une information à tous les sites ou limitez-la à un groupe ciblé. Les annonces ciblées ne sont visibles que par les sites sélectionnés."}>
        <form
          className="stack"
          noValidate
          onSubmit={(evenement) => {
            evenement.preventDefault();
            if (busyTotal || !verifierAvantDEnvoyer()) return;
            setApercuOuvert(true);
          }}>
          {edition ? (
            <p className="notice" role="status">
              Modification en cours de « {edition.title} ».{" "}
              <Bouton variante="text" type="button" onClick={reinitialiserFormulaire}>
                Annuler la modification
              </Bouton>
            </p>
          ) : null}
          <label htmlFor="annonce-titre">Titre</label>
          <input
            id="annonce-titre"
            required
            minLength={3}
            maxLength={160}
            aria-invalid={erreurAnnonce?.champ === "titre"}
            aria-describedby={erreurAnnonce?.champ === "titre" ? "annonce-erreur" : undefined}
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
            aria-invalid={erreurAnnonce?.champ === "corps"}
            aria-describedby={erreurAnnonce?.champ === "corps" ? "annonce-erreur" : undefined}
            value={corps}
            onChange={(evenement) => setCorps(evenement.target.value)}
          />
          <small className="muted">
            HTML limité : strong, em, b, i, br, p, ul, ol, li, code et « a href » en http(s). Tout le reste est supprimé avant stockage.
          </small>
          <label htmlFor="annonce-importance">Importance</label>
          <select
            id="annonce-importance"
            value={importance}
            onChange={(evenement) => setImportance(evenement.target.value as Announcement["severity"])}>
            <option value="info">Information</option>
            <option value="warning">À surveiller</option>
            <option value="critical">Urgent</option>
          </select>
          <label htmlFor="annonce-fin">Fin de diffusion (facultatif)</label>
          <input
            id="annonce-fin"
            type="datetime-local" lang="fr"
            aria-invalid={erreurAnnonce?.champ === "fin"}
            aria-describedby={erreurAnnonce?.champ === "fin" ? "annonce-erreur" : undefined}
            value={fin}
            onChange={(evenement) => setFin(evenement.target.value)}
          />
          <label htmlFor="annonce-portee">Destinataires</label>
          {edition && !modifierCibles ? (
            <div className="stack">
              <p className="muted">
                Destinataires actuels : {edition.target_site_ids
                  ? compter(edition.target_site_ids.length, "site ciblé", "sites ciblés")
                  : "tous les sites de la plateforme"}
              </p>
              <Bouton
                variante="secondary"
                type="button"
                desactive={busyTotal}
                onClick={() => {
                  setModifierCibles(true);
                  setPortee(edition.target_site_ids ? "selection" : "all");
                }}>
                Modifier les destinataires
              </Bouton>
            </div>
          ) : (
            <>
              {edition ? <p className="muted">La sélection choisie remplacera les destinataires actuels.</p> : null}
              <select
                id="annonce-portee"
                aria-invalid={erreurAnnonce?.champ === "portee"}
                aria-describedby={erreurAnnonce?.champ === "portee" ? "annonce-erreur" : undefined}
                value={portee}
                disabled={busyTotal}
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
                      {erreurSites === MESSAGE_SESSION_EXPIREE ? (
                        <>
                          <a className="button-secondary" href="/connexion">
                            Se reconnecter
                          </a>{" "}
                        </>
                      ) : null}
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
                            disabled={busyTotal || (!cibles.has(site.id) && cibles.size >= 100)}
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
                      <Bouton variante="text" onClick={() => setCibles(new Map())}>
                        Tout retirer
                      </Bouton>
                      {Array.from(cibles.values()).map((site) => (
                        <span key={site.id}>
                          {site.name}{" "}
                          <Bouton
                            variante="text"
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
            </>
          )}
          {erreurAnnonce ? <p className="notice warning" role="alert" id="annonce-erreur">{erreurAnnonce.texte}</p> : null}
          <button
            className="ui-bouton"
            disabled={busyTotal}
            type="submit">
            {busyTotal ? "Vérification…" : edition ? "Vérifier avant d’enregistrer" : "Vérifier avant publication"}
          </button>
        </form>
      </PanneauConsole> : null}

      <PanneauConsole
        titre="Historique des annonces"
        description="Les annonces récentes et à venir, avec leur période et les sites qui les reçoivent.">
        <form
          className="stack"
          noValidate
          role="search"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            setChargementListe(true);
            setPageListe(1);
            setRechercheAnnonceAppliquee(rechercheAnnonce.trim());
            setReessaiListe((valeur) => valeur + 1);
          }}>
          <label htmlFor="recherche-annonce">Rechercher une annonce</label>
          <input
            id="recherche-annonce"
            value={rechercheAnnonce}
            maxLength={120}
            placeholder="Titre ou message"
            onChange={(evenement) => setRechercheAnnonce(evenement.target.value)}
          />
          <div className="actions">
            <Bouton variante="secondary" type="submit" chargement={chargementListe}>
              Rechercher
            </Bouton>
            <select
              aria-label="Filtrer par importance"
              value={filtreImportance}
              onChange={(evenement) => {
                setChargementListe(true);
                setFiltreImportance(evenement.target.value as "" | Announcement["severity"]);
                setPageListe(1);
              }}>
              <option value="">Toutes les importances</option>
              <option value="info">Information</option>
              <option value="warning">À surveiller</option>
              <option value="critical">Urgent</option>
            </select>
          </div>
        </form>
        {chargementEffectif ? (
          <Squelette lignes={4} />
        ) : listeAffichee.map((annonce) => {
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
              <div
                className="annonce-corps"
                // Le corps est assaini : la route l'a assaini avant le stockage,
                // et le meme filtre re-passe ici avant le rendu.
                dangerouslySetInnerHTML={{ __html: nettoyerHtmlAnnonce(annonce.body) }}
              />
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
                <div className="actions">
                  <Bouton
                    variante="text"
                    desactive={busyTotal}
                    aria-label={`Modifier l’annonce ${annonce.title}`}
                    onClick={() => commencerEdition(annonce)}>
                    Modifier
                  </Bouton>
                  <Bouton
                    variante="text"
                    desactive={busyTotal}
                    aria-label={`Supprimer l’annonce ${annonce.title}`}
                    onClick={() => demanderSuppression(annonce)}>
                    Supprimer
                  </Bouton>
                </div>
              ) : null}
            </div>
            );
          })}

        {!chargementEffectif && !erreurAffichee && !listeAffichee.length ? (
          <EtatVide
            titre={rechercheAnnonceAppliquee || filtreImportance ? "Aucune annonce ne correspond à cette recherche." : "Aucune annonce enregistrée."}
            description={rechercheAnnonceAppliquee || filtreImportance ? "Modifiez la recherche ou le filtre d’importance." : "Les annonces récentes et à venir apparaîtront ici."}>
            {peutGerer && !rechercheAnnonceAppliquee && !filtreImportance ? (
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

        {pagination && pagination.pages > 1 ? (
          <div className="actions">
            <Bouton
              variante="secondary"
              desactive={chargementListe || pageListe <= 1}
              onClick={() => {
                setChargementListe(true);
                setPageListe((page) => Math.max(1, page - 1));
              }}>
              Précédent
            </Bouton>
            <span className="muted" role="status">
              {compter(pagination.total, "résultat", "résultats")} · page {pagination.page} sur {pagination.pages}
            </span>
            <Bouton
              variante="secondary"
              desactive={chargementListe || pageListe >= pagination.pages}
              onClick={() => {
                setChargementListe(true);
                setPageListe((page) => Math.min(pagination.pages, page + 1));
              }}>
              Suivant
            </Bouton>
          </div>
        ) : null}
      </PanneauConsole>
      </div>
      <Drawer
        open={apercuOuvert}
        title={edition ? "Vérifier les modifications" : "Vérifier l’annonce"}
        description={edition
          ? "Relisez le titre, le message et les destinataires avant d’enregistrer."
          : "Relisez le contenu et les destinataires. Rien n’est publié avant votre confirmation."}
        onClose={() => {
          if (!busyTotal) setApercuOuvert(false);
        }}>
        <div className="stack">
          <p className="notice">
            {edition ? "Modification · Pas encore enregistrée" : "Aperçu du brouillon · Non publié"}
          </p>
          <article className="record">
            <div className="record-title">
              <strong>{titre}</strong>
              <Badge ton={importance === "critical" ? "rouge" : importance === "warning" ? "orange" : "neutre"}>
                {ETIQUETTE_IMPORTANCE[importance]}
              </Badge>
            </div>
            <div
              className="annonce-corps"
              dangerouslySetInnerHTML={{ __html: nettoyerHtmlAnnonce(corps) }}
            />
          </article>
          <div className="record">
            <strong>Destinataires</strong>
            {!edition || modifierCibles ? (
              portee === "all" ? (
                <span>Tous les sites de la plateforme</span>
              ) : (
                <>
                  <span>{compter(cibles.size, "site sélectionné", "sites sélectionnés")}</span>
                  {Array.from(cibles.values()).map((site) => (
                    <small key={site.id}>{site.name}{site.tenant_name ? ` · ${site.tenant_name}` : ""}</small>
                  ))}
                </>
              )
            ) : (
              <span>
                {edition.target_site_ids
                  ? compter(edition.target_site_ids.length, "site ciblé", "sites ciblés")
                  : "Tous les sites de la plateforme"}{" "}
                (inchangés)
              </span>
            )}
          </div>
          <div className="actions">
            <Bouton variante="secondary" desactive={busyTotal} onClick={() => setApercuOuvert(false)}>
              {edition ? "Modifier encore" : "Modifier le brouillon"}
            </Bouton>
            <button
              className="ui-bouton"
              type="button"
              disabled={busyTotal}
              onClick={() => void publierBrouillon()}>
              {busyTotal ? (edition ? "Enregistrement…" : "Publication en cours…") : libellePublication}
            </button>
          </div>
        </div>
      </Drawer>
    </section>
    </SuiviDossiers>
  );
}
