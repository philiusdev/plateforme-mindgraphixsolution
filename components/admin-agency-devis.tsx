"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Voir la note sous l'effet
   de lecture : le reglage est le resultat d'une reponse Reseau, jamais d'un
   calcul de rendu. La regle React Compiler ne distingue pas les deux, et
   signale ce motif d'initialisation comme un changement sync d'etat. */

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";

import {
  Badge,
  ChampRecherche,
  Confirmation,
  Drawer,
  EtatVide,
  FileMessages,
  Pagination,
  Squelette,
  TableauDonnees,
  Bouton,
  SelecteurModeAffichage,
  type ColonneTableau,
  type ModeAffichage,
  type Ton,
} from "@/components/ui";
import { LIBELLE_PRIX_DEVIS } from "@/lib/agency-shared-contract";

import { libelleFacturePrestation, montant } from "./admin-billing";
import { bornerRecherche } from "./admin/contrat";
import {
  construireLienWhatsAppDevis,
  messageErreurPdf,
  messageNotificationEnvoiDevis,
  nomFichierPdfDevis,
} from "./admin/devis-transmission";
import { useFileMessages } from "./admin/etats";
import { raisonDepuisErreur } from "./admin/raison-erreur";
import { estAnnulationStepUp, fetchAvecReauthentification, lienSiSessionExpiree } from "./admin/reauthentification";
import { messageRefusRelance, messageRelanceDetaillee } from "./admin/relance-facture";
import { SelecteurSuivi, SuiviDossiers } from "./admin/suivi-dossiers";

import styles from "./admin-agency-devis.module.css";
import { PanneauConsole } from "./admin/console-ui";

/**
 * Devis, contrats et factures d'une demande, cote agence.
 *
 * Cet ecran complete la file des demandes : celle-la suit l'avancement d'un
 * dossier, celle-ci suit ce que l'agence a propose et ce qu'elle a encaisse.
 *
 * Trois exigences'y tiennent, toutes nées d'un defaut constate ailleurs :
 *
 *  1. Un montant n'est jamais calcule ici. Le total vient de l'API, qui
 *     l'obtient de la fonction qui additionne les lignes du devis. Un total
 *     recalcule dans le navigateur afficherait un chiffre coherent tant que les
 *     lignes ne changent pas, et faux des la premiere edition.
 *
 *  2. Une panne n'est jamais presentee comme une liste vide. `devis` vaut
 *     `null` tant que la lecture n'a pas abouti. Le confondre avec une liste
 *     vide ferait croire a l'agent qu'aucun devis n'existe, alors qu'on ne sait
 *     simplement pas.
 *
 *  3. Le bouton indisponible dit pourquoi. Un devis envoye ne peut plus
 *     changer de montant, et un devis sans lignes n'a pas de total a
 *     presenter : dans les deux cas l'ecran grise l'action et explique la
 *     regle, plutot que de laisser cliquer pour echouer ensuite.
 */

type StatutDevis = "brouillon" | "envoye" | "accepte" | "refuse" | "expire" | "remplace";

type Devis = {
  id: string;
  request_id: string;
  number: string;
  status: StatutDevis;
  currency: string;
  total_cents: number | null;
  total_lisible: string;
  valid_until: string | null;
  issued_at: string | null;
  created_at: string;
  // Champs enrichis du lot backend parallele : tous optionnels a la lecture.
  // Absents chez un backend ancien, l'ecran retombe sur le rendu actuel.
  sous_total_cents?: number | null;
  remise_globale_pct?: number | null;
  remise_globale_cents?: number | null;
  total_tva_cents?: number | null;
  total_ttc_cents?: number | null;
  conditions_paiement?: string | null;
  delai_livraison_jours?: number | null;
  acompte_pct?: number | null;
};

type LigneDevis = {
  id: string;
  label: string;
  quantity: number;
  unit_price_cents: number;
  /** Net apres remise de ligne quand le backend enrichi repond ; brut sinon. */
  amount_cents: number;
  montant_brut_cents?: number | null;
  remise_pct?: number | null;
  taux_tva_pct?: number | null;
};

type Contrat = { id: string; number: string; status: string; signed_by_name: string; signed_at: string };
type Facture = {
  id: string;
  number: string;
  status: string;
  contract_id: string;
  currency: string;
  total_cents: number;
  due_at: string | null;
  total_lisible?: string;
};

type Detail = {
  devis: (Devis & {
    notes: string | null;
    declined_reason: string | null;
    lignes?: LigneDevis[];
    // Bloc demandeur du detail backend : `presenterDevis(devis, lignes,
    // demandeLiee)` le pose dans le devis, relu sur la demande liee.
    demande?: { requester_name?: string | null; requester_email?: string | null; requester_phone?: string | null } | null;
  });
  lignes?: LigneDevis[];
  contrat: Contrat | null;
  factures: Facture[];
  // Trajets defensifs des formes anciennes du detail : jamais prioritaires
  // sur le bloc demandeur du devis quand il est present.
  demande?: { requester_name?: string | null; requester_email?: string | null; requester_phone?: string | null } | null;
  requester_name?: string | null;
  requester_email?: string | null;
  requester_phone?: string | null;
};

type PaginationDevis = {
  page: number;
  taille: number;
  total: number;
  pages: number;
};

const TAILLE_DEFAUT = 20;

/** Ton d'un etat de devis. Un refus et une expiration se lisent differemment. */
const TON: Record<StatutDevis, Ton> = {
  brouillon: "neutre",
  envoye: "bleu",
  accepte: "vert",
  refuse: "rouge",
  expire: "orange",
  remplace: "neutre",
};

const LIBELLE: Record<StatutDevis, string> = {
  brouillon: "Brouillon",
  envoye: "Envoyé",
  accepte: "Accepté",
  refuse: "Refusé",
  expire: "Expiré",
  remplace: "Remplacé",
};

const schemaDecision = z.object({
  accepte: z.boolean(),
  signataire: z.string().trim().min(1, "Indiquez qui signe.").max(120).or(z.literal("")),
  motif: z.string().trim().max(1000),
});

/** Pourcentage lu tel quel, virgule francaise : « 12,5 % ». */
function formaterPct(valeur: number): string {
  return `${String(valeur).replace(".", ",")} %`;
}

/**
 * Validite reprise pour une duplication : jours entre emission et fin de
 * validite relues du devis source, bornees a ce que la creation accepte.
 * Sans ces deux dates, le defaut du formulaire (14 jours) s'applique.
 */
function joursValiditeSource(devis: Devis): number {
  if (!devis.issued_at || !devis.valid_until) return 14;
  const jours = Math.round((new Date(devis.valid_until).getTime() - new Date(devis.issued_at).getTime()) / 86_400_000);
  return Number.isFinite(jours) ? Math.min(365, Math.max(1, jours)) : 14;
}

/** Date ecrasee en jour, sans l'heure : « 14/03/2026 » suffit sur un devis. */
function jour(valeur: string | null): string {
  if (!valeur) return "—";
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

function ApercuSignatureContrat({ contrat }: { contrat: Contrat }) {
  const [signatureVisible, setSignatureVisible] = useState(false);
  const [signatureIndisponible, setSignatureIndisponible] = useState(false);

  if (!contrat.signed_at) return null;

  return (
    <div className={styles.signature}>
      <Bouton
        type="button"
        variante="secondary"
        aria-expanded={signatureVisible}
        onClick={() => setSignatureVisible(!signatureVisible)}
      >
        {signatureVisible ? "Masquer la signature" : "Afficher la signature"}
      </Bouton>
      {signatureVisible ? (
        signatureIndisponible ? (
          <p className="muted" role="status">La signature est momentanément indisponible.</p>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- Le flux prive reste sur le relais same-origin, sans optimiseur.
          <img
            className={styles.signatureImage}
            src={`/api/admin/agency/contrats/${encodeURIComponent(contrat.id)}/signature`}
            alt={`Signature du contrat ${contrat.number}`}
            loading="lazy"
            decoding="async"
            onError={() => setSignatureIndisponible(true)}
          />
        )
      ) : null}
    </div>
  );
}

export function AdminAgencyDevis({
  peutGerer = true,
  peutFacturer = true,
  peutGererSuivi = true,
  devisAOuvrir = null,
}: {
  /** Faux = lecture seule pour l'envoi et la decision du devis : ces ecritures exigent `agency.manage`. */
  peutGerer?: boolean;
  /**
   * Devis cree depuis la file des demandes : il est ouvert des son arrivee,
   * et la liste repart de la premiere page, la ou le serveur range les devis
   * les plus recents. Consomme une seule fois par identifiant.
   */
  devisAOuvrir?: string | null;
  /**
   * Faux = pas de facturation : l'emission de la facture d'un contrat et son
   * encaissement exigent `billing.manage`, pas `agency.manage` — un role
   * `accounting` garde donc ces deux gestes.
   */
  peutFacturer?: boolean;
  /** Faux = suivi de dossier en lecture seule : la route de suivi exige `dossier_tracking.manage`. */
  peutGererSuivi?: boolean;
} = {}) {
  const [modeAffichage, setModeAffichage] = useState<ModeAffichage>("grille");
  const [devis, setDevis] = useState<Devis[] | null>(null);
  const [page, setPage] = useState(1);
  const [taille, setTaille] = useState(TAILLE_DEFAUT);
  const [pagination, setPagination] = useState<PaginationDevis>({
    page: 1,
    taille: TAILLE_DEFAUT,
    total: 0,
    pages: 1,
  });
  const [chargement, setChargement] = useState(true);
  const [recherche, setRecherche] = useState("");
  const [erreurLecture, setErreurLecture] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const { messages, retirer } = useFileMessages();
  const sequence = useRef(0);
  const annulation = useRef<AbortController | null>(null);
  const pageLue = useRef(1);

  const charger = useCallback(async (): Promise<boolean> => {
    annulation.current?.abort();
    const controleur = new AbortController();
    annulation.current = controleur;
    const maSequence = ++sequence.current;
    setChargement(true);
    setErreurLecture(null);
    try {
      const parametres = new URLSearchParams({
        page: String(page),
        taille: String(taille),
      });
      if (recherche.trim()) parametres.set("q", recherche.trim());
      const reponse = await fetch(`/api/admin/agency/devis?${parametres}`, {
        cache: "no-store",
        signal: controleur.signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const erreur = corps && typeof corps === "object" ? (corps as Record<string, unknown>).error : null;
        throw new Error(typeof erreur === "string" ? erreur : "Les devis sont momentanément indisponibles.");
      }
      if (!corps || typeof corps !== "object") {
        throw new Error("La liste des devis a renvoyé une réponse illisible.");
      }
      const resultat = corps as Record<string, unknown>;
      const paginationRecue =
        resultat.pagination && typeof resultat.pagination === "object"
          ? (resultat.pagination as Record<string, unknown>)
          : null;
      const pageRecue = paginationRecue?.page;
      const tailleRecue = paginationRecue?.taille;
      const totalRecu = paginationRecue?.total;
      const pagesRecues = paginationRecue?.pages;
      if (
        !Array.isArray(resultat.devis) ||
        typeof pageRecue !== "number" ||
        !Number.isInteger(pageRecue) ||
        typeof tailleRecue !== "number" ||
        !Number.isInteger(tailleRecue) ||
        typeof totalRecu !== "number" ||
        !Number.isInteger(totalRecu) ||
        typeof pagesRecues !== "number" ||
        !Number.isInteger(pagesRecues)
      ) {
        throw new Error("La liste des devis n’a pas renvoyé de pagination exploitable.");
      }
      const paginationValide: PaginationDevis = {
        page: pageRecue,
        taille: tailleRecue,
        total: totalRecu,
        pages: pagesRecues,
      };
      if (maSequence !== sequence.current) return false;
      setDevis(resultat.devis as Devis[]);
      setPagination(paginationValide);
      pageLue.current = paginationValide.page;
      if (page > paginationValide.pages) setPage(paginationValide.pages);
      return true;
    } catch (erreur) {
      if (controleur.signal.aborted || maSequence !== sequence.current) return false;
      setErreurLecture(raisonDepuisErreur(erreur, "Les devis sont momentanément indisponibles."));
      setPage(pageLue.current);
      return false;
    } finally {
      if (!controleur.signal.aborted && maSequence === sequence.current) setChargement(false);
    }
  }, [page, taille, recherche]);

  useEffect(() => {
    void charger();
    return () => {
      annulation.current?.abort();
    };
  }, [charger]);

  // Ouverture d'un devis cree depuis la file des demandes : le tiroir de
  // detail existant prend le relais, sans que l'agent ait a retrouver le
  // numero dans la liste. La garde par identifiant consomme l'ouverture une
  // seule fois : un changement de page ensuite ne rouvre pas le tiroir ferme.
  const devisOuvertConsomme = useRef<string | null>(null);
  useEffect(() => {
    if (!devisAOuvrir || devisOuvertConsomme.current === devisAOuvrir) return;
    devisOuvertConsomme.current = devisAOuvrir;
    setOuvert(devisAOuvrir);
    if (page === 1) {
      void charger();
    } else {
      setPage(1);
    }
  }, [devisAOuvrir, page, charger]);

  const reessayer = () => {
    void charger();
  };

  const colonnes: ColonneTableau<Devis>[] = [
    { cle: "number", titre: "Numéro", rendu: (l) => <strong>{l.number}</strong> },
    {
      cle: "status",
      titre: "État",
      rendu: (l) => (
        <>
          <Badge ton={TON[l.status]}>{LIBELLE[l.status]}</Badge>
          <SelecteurSuivi id={l.id} libelle={`le devis ${l.number}`} lectureSeule={!peutGererSuivi} />
        </>
      ),
    },
    {
      cle: "total",
      titre: "Montant",
      aligne: "droite",
      rendu: (l) => (l.total_cents === null ? LIBELLE_PRIX_DEVIS : montant(l.total_cents, l.currency)),
    },
    { cle: "validite", titre: "Valide jusqu’au", rendu: (l) => jour(l.valid_until) },
    {
      cle: "actions",
      titre: "",
      aligne: "droite",
      rendu: (l) => (
        <Bouton
          type="button"
          variante="text"
          aria-haspopup="dialog"
          aria-label={`Voir le détail du devis ${l.number}`}
          onClick={() => setOuvert(l.id)}>
          Voir
        </Bouton>
      ),
    },
  ];

  return (
    <PanneauConsole
      className={styles.liste}
      titre="Devis, contrats et factures"
      description="Suivi commercial de l’agence : chaque devis chiffré devient un contrat, puis une facture."
      actions={
        <>
          <SelecteurModeAffichage value={modeAffichage} onChange={setModeAffichage} />
          <Bouton variante="secondary" type="button" onClick={reessayer} chargement={chargement}>
            {chargement ? "Actualisation…" : "Actualiser"}
          </Bouton>
        </>
      }
    >
      <FileMessages messages={messages} onEffacer={retirer} />
      <ChampRecherche
        valeur={recherche}
        libelle="Rechercher un devis"
        placeholder="Rechercher par numéro…"
        onChange={(valeur) => {
          setRecherche(bornerRecherche(valeur));
          setPage(1);
        }}
      />
      {erreurLecture ? (
        <p className="notice warning" role="alert">
          {erreurLecture} {devis !== null ? "La dernière liste lue reste affichée." : ""}
        </p>
      ) : null}
      {devis === null ? (
        chargement ? (
          <Squelette lignes={5} />
        ) : (
          <div className="stack">
            <p className="muted">La liste des devis est inconnue : la dernière lecture a échoué.</p>
            <Bouton type="button" onClick={reessayer}>Réessayer</Bouton>
          </div>
        )
      ) : devis.length === 0 ? (
        recherche.trim() ? (
          <EtatVide
            titre="Aucun devis trouvé"
            description={`Aucun devis ne correspond à « ${recherche.trim()} ». Vérifiez le numéro recherché ou effacez la recherche.`}
          />
        ) : (
          <EtatVide
            titre="Aucun devis émis"
            description="Un devis apparaît ici dès qu’une demande est chiffrée en lignes. Les demandes se traitent dans « Messages », canal « Demandes » : chiffrez-en une pour créer son premier devis."
          />
        )
      ) : (
        <SuiviDossiers type="quote" ids={devis.map((ligne) => ligne.id)}>
          <TableauDonnees colonnes={colonnes} lignes={devis} cleLigne={(l) => l.id} modeAffichage={modeAffichage} carteMobile={{ titre: (l) => l.number, colonnes: ["status", "total", "validite", "actions"] }} />
          <Pagination
            page={pagination.page}
            pages={pagination.pages}
            total={pagination.total}
            taille={taille}
            libelle="devis"
            onPage={setPage}
            onTaille={(nouvelleTaille) => {
              setPage(1);
              setTaille(nouvelleTaille);
            }}
          />
        </SuiviDossiers>
      )}
      {ouvert ? (
        <DevisDetail
          key={ouvert}
          devisId={ouvert}
          peutGerer={peutGerer}
          peutFacturer={peutFacturer}
          peutGererSuivi={peutGererSuivi}
          onRappele={async () => {
            if (!await charger()) throw new Error("La liste des devis n’a pas pu être actualisée.");
          }}
          onDuplique={(nouvelId) => {
            setOuvert(nouvelId);
            void charger();
          }}
          onFermer={() => setOuvert(null)}
        />
      ) : null}
    </PanneauConsole>
  );
}

/**
 * Detail d'un devis, et les trois decisions qui le concernent.
 *
 * Charger le detail a la demande et non dans la liste : un devis emporte ses
 * lignes, son contrat et ses factures, et la liste n'en a besoin d'aucun. Les
 * charger pour cent devis en feraitautant de lecture que l'ecran.
 */
function DevisDetail({
  devisId,
  peutGerer = true,
  peutFacturer = true,
  peutGererSuivi = true,
  onRappele,
  onDuplique,
  onFermer,
}: {
  devisId: string;
  /** Nouveau brouillon cree par duplication : le tiroir bascule dessus, numero donne par le serveur. */
  onDuplique?: (nouvelId: string) => void;
  /** Faux = lecture seule pour l'envoi et la decision du devis (`agency.manage`). */
  peutGerer?: boolean;
  /** Faux = pas de facturation : emission et encaissement de la facture exigent `billing.manage`. */
  peutFacturer?: boolean;
  /** Faux = suivi de dossier en lecture seule (`dossier_tracking.manage`). */
  peutGererSuivi?: boolean;
  onRappele: () => Promise<void>;
  onFermer: () => void;
}) {
  const titreLectureSeuleAgence = peutGerer ? undefined : "Lecture seule : le droit de gestion de l’agence est requis.";
  const titreLectureSeuleFacturation = peutFacturer ? undefined : "Lecture seule : le droit de facturation est requis.";
  const [detail, setDetail] = useState<Detail | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const { messages, ajouter, retirer } = useFileMessages();
  const [confirmer, setConfirmer] = useState<"envoyer" | "decision" | "encaisser" | "emettre-facture" | "relance-devis" | "relance-facture" | null>(null);

  const [accepte, setAccepte] = useState(true);
  const [signataire, setSignataire] = useState("");
  const [motif, setMotif] = useState("");
  const [fauteDecision, setFauteDecision] = useState<string | null>(null);
  const [lecturePerimee, setLecturePerimee] = useState(false);
  // Horloge a l'ouverture puis a chaque relecture : jamais appelee pendant le rendu (react-hooks/purity).
  const [maintenant, setMaintenant] = useState(() => Date.now());

  const relire = useCallback(async () => {
    const reponse = await fetch(`/api/admin/agency/devis/${devisId}`, { cache: "no-store" });
    if (!reponse.ok) {
      throw new Error("Ce devis est momentanément indisponible.");
    }
    setDetail((await reponse.json()) as Detail);
    setMaintenant(Date.now());
  }, [devisId]);

  useEffect(() => {
    void relire().catch((raison: unknown) =>
      ajouter(
        "rouge",
        raisonDepuisErreur(raison, "Ce devis est momentanément indisponible."),
      ),
    );
  }, [relire, ajouter]);

  async function appeler(
    chemin: string,
    methode: "PATCH" | "POST",
    corps: unknown,
    clef: string,
  ): Promise<boolean> {
    setOccupe(clef);
    let reponse: Response;
    try {
      reponse = await fetchAvecReauthentification(chemin, {
        method: methode,
        headers: { "Content-Type": "application/json" },
        body: corps === undefined ? undefined : JSON.stringify(corps),
      });
    } catch {
      setLecturePerimee(true);
      ajouter("orange", "La réponse du serveur n’a pas été reçue. Actualisez le devis avant de réessayer : l’opération a peut-être été enregistrée.");
      setOccupe(null);
      setConfirmer(null);
      return false;
    }
    // Échap : le code n'a pas été saisi. Le devis reste tel quel ; sur
    // l'envoi, un message orange explicite dit que rien n'a été envoyé.
    if (estAnnulationStepUp(reponse)) {
      if (clef === "envoyer") ajouter("orange", "Annulé : rien n’a été envoyé.");
      setOccupe(null);
      setConfirmer(null);
      return false;
    }
    if (!reponse.ok) {
      const { error } = (await reponse.json().catch(() => ({}))) as { error?: string };
      const texteErreur = error ?? "L'opération n'a pas abouti.";
      ajouter("rouge", texteErreur, lienSiSessionExpiree(texteErreur));
      setOccupe(null);
      setConfirmer(null);
      return false;
    }
    // Envoi du devis seulement : la reponse porte l'etat de la notification
    // e-mail au client, annonce avant la relecture comme pour les relances.
    // Les autres operations gardent leur silence actuel sur le corps de
    // reponse, qu'elles ne lisent toujours pas.
    const notification =
      clef === "envoyer" ? messageNotificationEnvoiDevis(await reponse.json().catch(() => null)) : null;
    if (notification) ajouter(notification.ton, notification.texte);
    try {
      await relire();
      await onRappele();
      setLecturePerimee(false);
    } catch {
      setLecturePerimee(true);
      ajouter("orange", "L’opération est confirmée, mais les données affichées n’ont pas pu être actualisées. Fermez puis rouvrez le devis avant toute nouvelle action.");
    } finally {
      setOccupe(null);
      setConfirmer(null);
    }
    return true;
  }

  /**
   * Relance par courriel, sur le patron de la relance de facture d'abonnement :
   * confirmation avant l'envoi, rejeu step-up via `fetchAvecReauthentification`,
   * motif du refus affiche tel quel quand le relais repond en erreur (fenetre
   * anti-spam comprise), succes annonce seulement sur `ok: true` avec le nombre
   * de destinataires et la date renvoyes, puis relecture du devis par le GET
   * existant — aucun statut n'est change localement.
   */
  async function relancer(chemin: string, clef: "relance-devis" | "relance-facture") {
    if (occupe !== null) return;
    if (clef === "relance-devis" && !peutGerer) return;
    if (clef === "relance-facture" && !peutFacturer) return;
    setOccupe(clef);
    let reponse: Response;
    try {
      reponse = await fetchAvecReauthentification(chemin, { method: "POST" });
    } catch {
      setLecturePerimee(true);
      ajouter("orange", "La réponse du serveur n’a pas été reçue. Actualisez le devis avant de réessayer : la relance a peut-être été envoyée.");
      setOccupe(null);
      setConfirmer(null);
      return;
    }
    // Échap : le code n'a pas été saisi. Rien n'est envoyé, et un message
    // orange explicite le dit au lieu de laisser le silence complet.
    if (estAnnulationStepUp(reponse)) {
      ajouter("orange", "Annulé : rien n’a été envoyé.");
      setOccupe(null);
      setConfirmer(null);
      return;
    }
    const corps: unknown = await reponse.json().catch(() => null);
    if (!reponse.ok) {
      const texteRefus = messageRefusRelance(corps, reponse.status);
      ajouter("rouge", texteRefus, lienSiSessionExpiree(texteRefus));
      setOccupe(null);
      setConfirmer(null);
      return;
    }
    const message = messageRelanceDetaillee(corps);
    if (!message) {
      const texteRefus = messageRefusRelance(corps, reponse.status);
      ajouter("rouge", texteRefus, lienSiSessionExpiree(texteRefus));
      setOccupe(null);
      setConfirmer(null);
      return;
    }
    ajouter("vert", message);
    try {
      await relire();
      await onRappele();
      setLecturePerimee(false);
    } catch {
      setLecturePerimee(true);
      ajouter("orange", "La relance est confirmée, mais les données affichées n’ont pas pu être actualisées. Fermez puis rouvrez le devis avant toute nouvelle action.");
    } finally {
      setOccupe(null);
      setConfirmer(null);
    }
  }

  async function actualiserDetail() {
    setOccupe("actualisation");
    try {
      await relire();
      await onRappele();
      setLecturePerimee(false);
    } catch (erreur) {
      setLecturePerimee(true);
      ajouter(
        "orange",
        erreur instanceof Error
          ? `Actualisation impossible : ${raisonDepuisErreur(erreur, "Actualisation impossible. Réessayez avant toute nouvelle action.")}`
          : "Actualisation impossible. Réessayez avant toute nouvelle action.",
      );
    } finally {
      setOccupe(null);
    }
  }

  const titre = detail ? `Devis ${detail.devis.number}` : "Devis";
  const description = detail
    ? `${detail.devis.status === "brouillon" ? `Créé le ${jour(detail.devis.created_at)}` : `Émis le ${jour(detail.devis.issued_at ?? detail.devis.created_at)}`}${detail.devis.valid_until ? ` · valide jusqu’au ${jour(detail.devis.valid_until)}` : ""}`
    : "Chargement du devis…";

  if (!detail) {
    return (
      <Drawer open size="wide" title={titre} description={description} onClose={onFermer} closeDisabled={occupe !== null}>
        <div className={styles.detail}>
          {messages.length > 0 ? (
            <>
              <FileMessages messages={messages} onEffacer={retirer} />
              <Bouton type="button" onClick={() => void relire().catch((raison: unknown) =>
                ajouter("rouge", raisonDepuisErreur(raison, "Ce devis est momentanément indisponible.")),
              )}>
                Réessayer
              </Bouton>
            </>
          ) : (
            <Squelette lignes={4} />
          )}
        </div>
      </Drawer>
    );
  }

  const { devis, contrat, factures } = detail;
  const lignes = devis.lignes ?? detail.lignes ?? [];
  // Facture de ce devis : celle de son contrat, jamais la premiere de la
  // liste (un devis precede peut avoir la sienne, rattachee a son contrat).
  const factureEmise = contrat ? factures.find((facture) => facture.contract_id === contrat.id) : undefined;
  const facturesDuContrat = contrat ? factures.filter((facture) => facture.contract_id === contrat.id) : [];
  const autresFacturesDuContrat = Math.max(0, facturesDuContrat.length - 1);

  async function enregistrerDecision() {
    const verifie = schemaDecision.safeParse({ accepte, signataire, motif });
    if (!verifie.success) {
      setFauteDecision(verifie.error.issues[0]?.message ?? "Décision incomplète.");
      document.getElementById(accepte ? `devis-signataire-${devisId}` : `devis-motif-${devisId}`)?.focus();
      return;
    }
    if (accepte && !signataire.trim()) {
      setFauteDecision("Indiquez qui signe le devis.");
      document.getElementById(`devis-signataire-${devisId}`)?.focus();
      return;
    }
    if (!accepte && !motif.trim()) {
      setFauteDecision("Indiquez le motif du refus.");
      document.getElementById(`devis-motif-${devisId}`)?.focus();
      return;
    }
    setFauteDecision(null);
    await appeler(`/api/admin/agency/devis/${devisId}`, "POST", {
      accepte,
      signataire: accepte ? signataire.trim() : null,
      motif: motif.trim() || null,
    }, "decision");
  }

  // Colonnes enrichies seulement si le backend les a renvoyees sur au moins
  // une ligne : un devis ancien garde exactement le tableau actuel.
  const colonnesLignes: ColonneTableau<LigneDevis>[] = [
    { cle: "label", titre: "Prestation", rendu: (l) => l.label },
    { cle: "qte", titre: "Quantité", aligne: "droite", rendu: (l) => l.quantity },
    {
      cle: "pu",
      titre: "Prix unitaire",
      aligne: "droite",
      rendu: (l) => montant(l.unit_price_cents, devis.currency),
    },
    ...(lignes.some((l) => typeof l.montant_brut_cents === "number")
      ? [
          {
            cle: "brut",
            titre: "Brut",
            aligne: "droite" as const,
            rendu: (l: LigneDevis) =>
              typeof l.montant_brut_cents === "number" ? montant(l.montant_brut_cents, devis.currency) : "—",
          },
        ]
      : []),
    ...(lignes.some((l) => typeof l.remise_pct === "number")
      ? [
          {
            cle: "remise",
            titre: "Remise",
            aligne: "droite" as const,
            rendu: (l: LigneDevis) => (typeof l.remise_pct === "number" ? formaterPct(l.remise_pct) : "—"),
          },
        ]
      : []),
    ...(lignes.some((l) => typeof l.taux_tva_pct === "number")
      ? [
          {
            cle: "tva",
            titre: "TVA",
            aligne: "droite" as const,
            rendu: (l: LigneDevis) => (typeof l.taux_tva_pct === "number" ? formaterPct(l.taux_tva_pct) : "—"),
          },
        ]
      : []),
    {
      cle: "total",
      titre: "Total",
      aligne: "droite",
      rendu: (l) => montant(l.amount_cents, devis.currency),
    },
  ];

  const totauxEnrichis =
    typeof devis.sous_total_cents === "number" ||
    typeof devis.remise_globale_cents === "number" ||
    typeof devis.total_tva_cents === "number" ||
    typeof devis.total_ttc_cents === "number";

  /**
   * Duplication : un nouveau brouillon cree par le POST existant, lignes
   * copiees depuis ce devis. Aucun nouvel endpoint, et le numero du nouveau
   * devis vient du serveur — jamais d'un compteur local. Les champs enrichis
   * ne sont recopies que s'ils existent sur la source : un devis cree chez
   * un backend ancien est duplique dans l'ancien format.
   */
  async function dupliquerDevis() {
    setOccupe("dupliquer");
    let reponse: Response;
    try {
      reponse = await fetchAvecReauthentification("/api/admin/agency/devis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request_id: devis.request_id,
          lignes: lignes.map((ligne, index) => ({
            label: ligne.label,
            quantity: ligne.quantity,
            unit_price_cents: ligne.unit_price_cents,
            sort_order: index,
            ...(typeof ligne.remise_pct === "number" ? { remise_pct: ligne.remise_pct } : {}),
            ...(typeof ligne.taux_tva_pct === "number" ? { taux_tva_pct: ligne.taux_tva_pct } : {}),
          })),
          jours_validite: joursValiditeSource(devis),
          notes: devis.notes ?? null,
          ...(typeof devis.remise_globale_pct === "number"
            ? { remise_globale_pct: devis.remise_globale_pct }
            : {}),
          ...(devis.conditions_paiement?.trim()
            ? { conditions_paiement: devis.conditions_paiement.trim() }
            : {}),
          ...(typeof devis.delai_livraison_jours === "number"
            ? { delai_livraison_jours: devis.delai_livraison_jours }
            : {}),
          ...(typeof devis.acompte_pct === "number" ? { acompte_pct: devis.acompte_pct } : {}),
        }),
      });
    } catch {
      setLecturePerimee(true);
      ajouter("orange", "La réponse du serveur n’a pas été reçue. Actualisez le devis avant de réessayer : l’opération a peut-être été enregistrée.");
      setOccupe(null);
      return;
    }
    if (estAnnulationStepUp(reponse)) {
      setOccupe(null);
      return;
    }
    const corps = (await reponse.json().catch(() => null)) as Record<string, unknown> | null;
    if (!reponse.ok) {
      const erreur = corps?.error;
      const texteDuplication = typeof erreur === "string" ? erreur : "La duplication n’a pas abouti.";
      ajouter("rouge", texteDuplication, lienSiSessionExpiree(texteDuplication));
      setOccupe(null);
      return;
    }
    const nouveau =
      corps?.devis && typeof corps.devis === "object" ? (corps.devis as Record<string, unknown>) : null;
    const nouvelId = typeof nouveau?.id === "string" ? nouveau.id : "";
    const numero = typeof nouveau?.number === "string" && nouveau.number ? nouveau.number : "DEV-…";
    ajouter(
      "vert",
      `Nouveau brouillon ${numero} créé depuis ${devis.number}. Il reste en brouillon : envoyez-le quand vous êtes prêt.`,
    );
    setOccupe(null);
    if (nouvelId && onDuplique) {
      onDuplique(nouvelId);
      return;
    }
    try {
      await relire();
      await onRappele();
    } catch {
      setLecturePerimee(true);
    }
  }

  /**
   * Telechargement du PDF : lecture seule relaiee en flux binaire (garde
   * `agency.view` du relais console, la meme que le detail de ce tiroir — pas
   * `peutGerer`, qui reserve l'envoi et la decision). Le nom du fichier vient
   * du `Content-Disposition` du backend. Un refus s'affiche dans le patron
   * d'erreur du tiroir, avec le motif du backend quand il est lisible.
   */
  async function telechargerPdf() {
    if (occupe !== null) return;
    setOccupe("pdf");
    try {
      const reponse = await fetch(`/api/admin/agency/devis/${devisId}/pdf`, { cache: "no-store" });
      if (!reponse.ok) {
        ajouter("rouge", messageErreurPdf(await reponse.json().catch(() => null), reponse.status));
        return;
      }
      const blob = await reponse.blob();
      const url = URL.createObjectURL(blob);
      const lien = document.createElement("a");
      lien.href = url;
      lien.download = nomFichierPdfDevis(reponse.headers.get("content-disposition"), devis.number);
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      ajouter("rouge", "Le PDF du devis n’a pas pu être téléchargé. Réessayez dans un instant.");
    } finally {
      setOccupe(null);
    }
  }

  // Demandeur affiche en en-tete : bloc du devis d'abord (detail backend),
  // trajet de repli ensuite, toujours tel que renvoye, jamais complete.
  const nomDemandeur =
    devis.demande?.requester_name?.trim() || detail.demande?.requester_name?.trim() || detail.requester_name?.trim() || "";
  const emailDemandeur =
    devis.demande?.requester_email?.trim() || detail.demande?.requester_email?.trim() || detail.requester_email?.trim() || "";
  const telDemandeur =
    devis.demande?.requester_phone?.trim() || detail.demande?.requester_phone?.trim() || detail.requester_phone?.trim() || "";

  // Lien WhatsApp construit depuis les donnees deja lues : numero du
  // demandeur seulement s'il est expose, nom du demandeur sinon celui du
  // signataire du contrat. Sans numero, `null` et bouton desactive.
  const lienWhatsAppDevis = construireLienWhatsAppDevis({
    telephone: telDemandeur || null,
    nom: nomDemandeur || contrat?.signed_by_name || null,
    numero: devis.number,
    montantTexte: devis.total_cents === null ? null : montant(devis.total_cents, devis.currency),
  });

  return (
    <Drawer open size="wide" title={titre} description={description} onClose={onFermer} closeDisabled={occupe !== null || confirmer !== null}>
      <section className={styles.detail}>
        <header className={styles.detailEntete}>
          <Badge ton={TON[devis.status]}>{LIBELLE[devis.status]}</Badge>
          <p className={styles.detailTotal}>
            Total TTC : {devis.total_cents === null ? LIBELLE_PRIX_DEVIS : montant(devis.total_cents, devis.currency)}
          </p>
        </header>

        {nomDemandeur || emailDemandeur || telDemandeur ? (
          <div className={styles.demandeur}>
            <h3 className={styles.titreSection}>Demandeur</h3>
            <dl className={styles.dl}>
              {nomDemandeur ? (
                <div className={styles.dlLigne}>
                  <dt>Nom</dt>
                  <dd>{nomDemandeur}</dd>
                </div>
              ) : null}
              {emailDemandeur ? (
                <div className={styles.dlLigne}>
                  <dt>E-mail</dt>
                  <dd>{emailDemandeur}</dd>
                </div>
              ) : null}
              {telDemandeur ? (
                <div className={styles.dlLigne}>
                  <dt>Téléphone</dt>
                  <dd>{telDemandeur}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        ) : null}

        {lignes.length === 0 ? (
          <p className="muted">Ce devis n’a aucune ligne : Dupliquer et Envoyer au client sont indisponibles, il n’y a rien à faire facturer ni à copier.</p>
        ) : (
          <TableauDonnees
            lignes={lignes}
            cleLigne={(l) => l.id}
            carteMobile={{ titre: (l) => l.label, colonnes: colonnesLignes.map((c) => c.cle).filter((cle) => cle !== "label") }}
            colonnes={colonnesLignes}
          />
        )}

        {totauxEnrichis ||
        devis.conditions_paiement?.trim() ||
        typeof devis.delai_livraison_jours === "number" ||
        typeof devis.acompte_pct === "number" ? (
          <div className={styles.totaux}>
            <h3 className={styles.titreSection}>Totaux et conditions</h3>
            <dl className={styles.dl}>
              {typeof devis.sous_total_cents === "number" ? (
                <div className={styles.dlLigne}>
                  <dt>Sous-total</dt>
                  <dd className={styles.montantDl}>{montant(devis.sous_total_cents, devis.currency)}</dd>
                </div>
              ) : null}
              {typeof devis.remise_globale_cents === "number" ? (
                <div className={styles.dlLigne}>
                  <dt>
                    Remise globale
                    {typeof devis.remise_globale_pct === "number" ? ` (${formaterPct(devis.remise_globale_pct)})` : ""}
                  </dt>
                  <dd className={styles.montantDl}>−{montant(devis.remise_globale_cents, devis.currency)}</dd>
                </div>
              ) : null}
              {typeof devis.total_tva_cents === "number" ? (
                <div className={styles.dlLigne}>
                  <dt>Total TVA</dt>
                  <dd className={styles.montantDl}>{montant(devis.total_tva_cents, devis.currency)}</dd>
                </div>
              ) : null}
              {devis.conditions_paiement?.trim() ? (
                <div className={styles.dlLigne}>
                  <dt>Conditions de paiement</dt>
                  <dd>{devis.conditions_paiement.trim()}</dd>
                </div>
              ) : null}
              {typeof devis.delai_livraison_jours === "number" ? (
                <div className={styles.dlLigne}>
                  <dt>Délai de livraison</dt>
                  <dd>
                    {devis.delai_livraison_jours} jour{devis.delai_livraison_jours > 1 ? "s" : ""} ouvrable
                    {devis.delai_livraison_jours > 1 ? "s" : ""}
                  </dd>
                </div>
              ) : null}
              {typeof devis.acompte_pct === "number" ? (
                <div className={styles.dlLigne}>
                  <dt>Acompte</dt>
                  <dd>{formaterPct(devis.acompte_pct)}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        ) : null}

        {devis.notes ? (
          <div className={styles.notes}>
            <h3 className={styles.titreSection}>Notes</h3>
            <p className={styles.notesTexte}>{devis.notes}</p>
          </div>
        ) : null}
        {devis.declined_reason ? (
          <p className="muted">Motif du refus : {devis.declined_reason}</p>
        ) : null}

        {contrat ? (
          <SuiviDossiers type="contract" ids={[contrat.id]}>
            <div className={styles.carteDocument}>
              <p className={styles.carteTitre}>
                Contrat <strong>{contrat.number}</strong>
              </p>
              <p className={styles.carteLigne}>
                Signé par {contrat.signed_by_name} le {jour(contrat.signed_at)}.
              </p>
              <ApercuSignatureContrat key={contrat.id} contrat={contrat} />
              <SelecteurSuivi id={contrat.id} libelle={`le contrat ${contrat.number}`} lectureSeule={!peutGererSuivi} />
            </div>
          </SuiviDossiers>
        ) : null}

        {factureEmise ? (
          <SuiviDossiers type="agency_invoice" ids={[factureEmise.id]}>
            <div className={styles.carteDocument}>
              <p className={styles.carteTitre}>
                Facture de prestation <strong>{factureEmise.number}</strong>
              </p>
              <p className={styles.carteLigne}>
                {libelleFacturePrestation(factureEmise.status)} ({montant(factureEmise.total_cents, factureEmise.currency)})
                {factureEmise.due_at ? (
                  <>
                    {" "}· échéance le {jour(factureEmise.due_at)}
                    {new Date(factureEmise.due_at).getTime() < maintenant ? " (échue)" : ""}
                  </>
                ) : null}
                {autresFacturesDuContrat > 0 ? <> · + {autresFacturesDuContrat} autres factures</> : null}.
              </p>
              <SelecteurSuivi id={factureEmise.id} libelle={`la facture ${factureEmise.number}`} lectureSeule={!peutGererSuivi} />
            </div>
          </SuiviDossiers>
        ) : contrat ? (
          <p className="muted">
            Aucune facture pour ce contrat pour le moment : si une facture d’un devis précédent est connue ailleurs, elle ne
            concerne pas ce contrat. Émettez celle-ci avec « Émettre la facture » ci-dessous.
          </p>
        ) : null}

        <FileMessages messages={messages} onEffacer={retirer} />
        {lecturePerimee ? (
          <p className="notice warning" role="alert">
            Les données de ce devis ne sont peut-être plus à jour. Aucune autre action n’est autorisée avant actualisation.
            {" "}
            <Bouton
              type="button"
              chargement={occupe === "actualisation"}
              disabled={occupe !== null}
              onClick={() => void actualiserDetail()}
            >
              {occupe === "actualisation" ? "Actualisation…" : "Actualiser le devis"}
            </Bouton>
          </p>
        ) : null}

        {!peutGerer ? (
          <p className="muted">
            Lecture seule : l’envoi du devis et l’enregistrement de la décision du client exigent le droit de gestion de l’agence.
          </p>
        ) : null}
        {!peutFacturer ? (
          <p className="muted">
            Lecture seule : l’émission de la facture et son encaissement exigent le droit de facturation.
          </p>
        ) : null}

        {devis.status === "brouillon" ||
        (devis.status === "accepte" && contrat && !factureEmise) ||
        (factureEmise && factureEmise.status === "emise") ? (
          <div className={styles.actionPrincipale}>
            {devis.status === "brouillon" ? (
              <Bouton
                type="button"
                disabled={lignes.length === 0 || occupe !== null || lecturePerimee || !peutGerer}
                title={titreLectureSeuleAgence}
                onClick={() => setConfirmer("envoyer")}
              >
                Envoyer au client
              </Bouton>
            ) : null}

            {devis.status === "accepte" && contrat && !factureEmise ? (
              <Bouton
                type="button"
                chargement={occupe === "facture"}
                disabled={occupe !== null || lecturePerimee || !peutFacturer}
                title={titreLectureSeuleFacturation}
                onClick={() => setConfirmer("emettre-facture")}
              >
                {occupe === "facture" ? "Émission…" : "Émettre la facture"}
              </Bouton>
            ) : null}

            {factureEmise && factureEmise.status === "emise" ? (
              <Bouton
                type="button"
                chargement={occupe === "encaisser"}
                disabled={occupe !== null || lecturePerimee || !peutFacturer}
                title={titreLectureSeuleFacturation}
                onClick={() => setConfirmer("encaisser")}
              >
                {occupe === "encaisser" ? "Enregistrement…" : "Enregistrer l’encaissement"}
              </Bouton>
            ) : null}
          </div>
        ) : null}

        <div className={styles.zone}>
          <h3 className={styles.zoneTitre}>Partager et copier</h3>
          <div className={styles.actions}>
            <Bouton
              type="button"
              variante="secondary"
              chargement={occupe === "pdf"}
              disabled={occupe !== null || lecturePerimee}
              onClick={() => void telechargerPdf()}
            >
              {occupe === "pdf" ? "Téléchargement…" : "Télécharger le PDF"}
            </Bouton>

            {lienWhatsAppDevis ? (
              <Bouton
                variante="secondary"
                href={lienWhatsAppDevis}
                target="_blank"
                rel="noreferrer noopener"
                title="Ouvre la conversation WhatsApp avec le message du devis prêt à envoyer : joignez-y à la main le PDF téléchargé."
              >
                Envoyer par WhatsApp
              </Bouton>
            ) : (
              <Bouton
                type="button"
                variante="secondary"
                disabled
                title="Aucun numéro de téléphone n’est connu pour ce devis : la conversation WhatsApp ne peut pas être ouverte."
              >
                Envoyer par WhatsApp
              </Bouton>
            )}

            <Bouton
              type="button"
              variante="secondary"
              chargement={occupe === "dupliquer"}
              disabled={lignes.length === 0 || occupe !== null || lecturePerimee || !peutGerer}
              title={titreLectureSeuleAgence}
              onClick={() => void dupliquerDevis()}
            >
              {occupe === "dupliquer" ? "Duplication…" : "Dupliquer"}
            </Bouton>
          </div>
        </div>

        {devis.status === "envoye" || (factureEmise && factureEmise.status === "emise") ? (
          <div className={styles.zone}>
            <h3 className={styles.zoneTitre}>Décision et relances</h3>
            <div className={styles.actions}>
              {devis.status === "envoye" ? (
                <>
                  <Bouton type="button" disabled={occupe !== null || lecturePerimee || !peutGerer} title={titreLectureSeuleAgence} onClick={() => setConfirmer("decision")} variante="secondary">
                    {confirmer === "decision" ? "Confirmer la décision…" : "Enregistrer la décision du client"}
                  </Bouton>
                </>
              ) : null}

              {devis.status === "envoye" ? (
                <Bouton
                  type="button"
                  variante="secondary"
                  chargement={occupe === "relance-devis"}
                  disabled={occupe !== null || lecturePerimee || !peutGerer}
                  title={titreLectureSeuleAgence}
                  onClick={() => setConfirmer("relance-devis")}
                >
                  {occupe === "relance-devis" ? "Relance en cours…" : "Relancer le devis"}
                </Bouton>
              ) : null}

              {factureEmise && factureEmise.status === "emise" ? (
                <Bouton
                  type="button"
                  variante="secondary"
                  chargement={occupe === "relance-facture"}
                  disabled={occupe !== null || lecturePerimee || !peutFacturer}
                  title={titreLectureSeuleFacturation}
                  onClick={() => setConfirmer("relance-facture")}
                >
                  {occupe === "relance-facture" ? "Relance en cours…" : "Relancer la facture"}
                </Bouton>
              ) : null}
            </div>
          </div>
        ) : null}

        {confirmer === "envoyer" ? (
          <Confirmation
            ouvert
            titre={`Envoyer ${devis.number} au client ?`}
            description="Le montant devient visible du client et ne pourra plus être modifié."
            libelleConfirmer="Envoyer"
            enCours={occupe === "envoyer"}
            onConfirmer={() => void appeler(`/api/admin/agency/devis/${devisId}`, "PATCH", undefined, "envoyer")}
            onAnnuler={() => setConfirmer(null)}
          />
        ) : null}

        {confirmer === "decision" && devis.status === "envoye" ? (
          <form className={styles.decision} noValidate onSubmit={(evenement) => { evenement.preventDefault(); void enregistrerDecision(); }}>
            <label>
              <input
                type="radio"
                name={`decision-${devisId}`}
                checked={accepte}
                onChange={() => setAccepte(true)}
              />{" "}
              Le client accepte
            </label>
            <label>
              <input
                type="radio"
                name={`decision-${devisId}`}
                checked={!accepte}
                onChange={() => setAccepte(false)}
              />{" "}
              Le client refuse
            </label>
            {accepte ? (
              <label htmlFor={`devis-signataire-${devisId}`}>
                Signataire
                <input
                  id={`devis-signataire-${devisId}`}
                  type="text"
                  value={signataire}
                  maxLength={120}
                  aria-invalid={fauteDecision !== null}
                  aria-describedby={fauteDecision ? `devis-faute-${devisId}` : undefined}
                  onChange={(e) => { setSignataire(e.target.value); setFauteDecision(null); }}
                  placeholder="Nom et prénom"
                />
              </label>
            ) : (
              <label htmlFor={`devis-motif-${devisId}`}>
                Motif du refus
                <input id={`devis-motif-${devisId}`} type="text" value={motif} maxLength={1000} aria-invalid={fauteDecision !== null} aria-describedby={fauteDecision ? `devis-faute-${devisId}` : undefined} onChange={(e) => { setMotif(e.target.value); setFauteDecision(null); }} />
              </label>
            )}
            {fauteDecision ? <p className="notice warning" role="alert" id={`devis-faute-${devisId}`}>{fauteDecision}</p> : null}
            <div className={styles.actions}>
              <Bouton type="submit" chargement={occupe === "decision"} disabled={occupe !== null || !peutGerer} title={titreLectureSeuleAgence}>
                {occupe === "decision" ? "Enregistrement…" : "Enregistrer la décision"}
              </Bouton>
              <Bouton type="button" variante="text" onClick={() => setConfirmer(null)}>
                Annuler
              </Bouton>
            </div>
          </form>
        ) : null}

        {confirmer === "emettre-facture" && contrat ? (
          <Confirmation
            ouvert
            titre={`Émettre la facture du contrat ${contrat.number} ?`}
            description="La facture sera émise pour ce contrat avec une échéance à 15 jours : le client aura jusqu’au 15e jour pour régler."
            libelleConfirmer="Émettre la facture"
            enCours={occupe === "facture"}
            onConfirmer={() => void appeler(`/api/admin/agency/contrats/${contrat.id}/facture`, "POST", { jours_echeance: 15 }, "facture")}
            onAnnuler={() => setConfirmer(null)}
          />
        ) : null}

        {confirmer === "encaisser" && factureEmise ? (
          <Confirmation
            ouvert
            titre={`Enregistrer l’encaissement de ${factureEmise.number} ?`}
            description="La facture et la demande seront marquées payées dans la même opération."
            libelleConfirmer="Encaisser"
            ton="vert"
            enCours={occupe === "encaisser"}
            onConfirmer={() => void appeler(`/api/admin/agency/factures/${factureEmise.id}`, "PATCH", {}, "encaisser")}
            onAnnuler={() => setConfirmer(null)}
          />
        ) : null}

        {confirmer === "relance-devis" ? (
          <Confirmation
            ouvert
            titre={`Relancer le devis ${devis.number} ?`}
            description="Un e-mail de relance sera envoyé au client pour ce devis. Vérifiez que le client n’a pas déjà répondu avant de confirmer."
            libelleConfirmer="Envoyer la relance"
            enCours={occupe === "relance-devis"}
            onConfirmer={() => void relancer(`/api/admin/agency/devis/${devisId}/relance`, "relance-devis")}
            onAnnuler={() => setConfirmer(null)}
          />
        ) : null}

        {confirmer === "relance-facture" && factureEmise ? (
          <Confirmation
            ouvert
            titre={`Relancer la facture de prestation ${factureEmise.number} ?`}
            description="Un e-mail de relance sera envoyé au client pour cette facture. Vérifiez que le règlement n’a pas déjà été reçu avant de confirmer."
            libelleConfirmer="Envoyer la relance"
            enCours={occupe === "relance-facture"}
            onConfirmer={() => void relancer(`/api/admin/agency/factures/${factureEmise.id}/relance`, "relance-facture")}
            onAnnuler={() => setConfirmer(null)}
          />
        ) : null}
      </section>
    </Drawer>
  );
}
