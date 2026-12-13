"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Voir la note sous l'effet
   de lecture : le reglage est le resultat d'une reponse Reseau, jamais d'un
   calcul de rendu. La regle React Compiler ne distingue pas les deux, et
   signale ce motif d'initialisation comme un changement sync d'etat. */

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";

import {
  Badge,
  Confirmation,
  Drawer,
  EtatVide,
  FileMessages,
  Pagination,
  Squelette,
  TableauDonnees,
  Bouton,
  type ColonneTableau,
  type Ton,
} from "@/components/ui";
import { LIBELLE_PRIX_DEVIS } from "@/lib/agency-shared-contract";

import { libelleFacturePrestation, montant } from "./admin-billing";
import { useFileMessages } from "./admin/etats";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./admin/reauthentification";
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
};

type LigneDevis = {
  id: string;
  label: string;
  quantity: number;
  unit_price_cents: number;
  amount_cents: number;
};

type Contrat = { id: string; number: string; status: string; signed_by_name: string; signed_at: string };
type Facture = { id: string; number: string; status: string; total_cents: number; total_lisible?: string };

type Detail = {
  devis: (Devis & { notes: string | null; declined_reason: string | null; lignes?: LigneDevis[] });
  lignes?: LigneDevis[];
  contrat: Contrat | null;
  factures: Facture[];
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

/** Date ecrasee en jour, sans l'heure : « 14/03/2026 » suffit sur un devis. */
function jour(valeur: string | null): string {
  if (!valeur) return "—";
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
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
      setErreurLecture(erreur instanceof Error ? erreur.message : "Les devis sont momentanément indisponibles.");
      setPage(pageLue.current);
      return false;
    } finally {
      if (!controleur.signal.aborted && maSequence === sequence.current) setChargement(false);
    }
  }, [page, taille]);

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
        <Bouton variante="secondary" type="button" onClick={reessayer} chargement={chargement}>
          {chargement ? "Actualisation…" : "Actualiser"}
        </Bouton>
      }
    >
      <FileMessages messages={messages} onEffacer={retirer} />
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
        <EtatVide
          titre="Aucun devis émis"
          description="Un devis apparaît ici dès qu'une demande est chiffrée en lignes depuis la file des demandes."
        />
      ) : (
        <SuiviDossiers type="quote" ids={devis.map((ligne) => ligne.id)}>
          <TableauDonnees colonnes={colonnes} lignes={devis} cleLigne={(l) => l.id} carteMobile={{ titre: (l) => l.number }} />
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
          devisId={ouvert}
          peutGerer={peutGerer}
          peutFacturer={peutFacturer}
          peutGererSuivi={peutGererSuivi}
          onRappele={async () => {
            if (!await charger()) throw new Error("La liste des devis n’a pas pu être actualisée.");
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
  onFermer,
}: {
  devisId: string;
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
  const [confirmer, setConfirmer] = useState<"envoyer" | "encaisser" | "relance-devis" | "relance-facture" | null>(null);

  const [accepte, setAccepte] = useState(true);
  const [signataire, setSignataire] = useState("");
  const [motif, setMotif] = useState("");
  const [fauteDecision, setFauteDecision] = useState<string | null>(null);
  const [lecturePerimee, setLecturePerimee] = useState(false);

  const relire = useCallback(async () => {
    const reponse = await fetch(`/api/admin/agency/devis/${devisId}`, { cache: "no-store" });
    if (!reponse.ok) {
      throw new Error("Ce devis est momentanément indisponible.");
    }
    setDetail((await reponse.json()) as Detail);
  }, [devisId]);

  useEffect(() => {
    void relire().catch((raison: unknown) =>
      ajouter(
        "rouge",
        raison instanceof Error ? raison.message : "Ce devis est momentanément indisponible.",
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
    // Échap : le code n'a pas été saisi. Le devis reste tel quel, aucun message.
    if (estAnnulationStepUp(reponse)) {
      setOccupe(null);
      setConfirmer(null);
      return false;
    }
    if (!reponse.ok) {
      const { error } = (await reponse.json().catch(() => ({}))) as { error?: string };
      ajouter("rouge", error ?? "L'opération n'a pas abouti.");
      setOccupe(null);
      setConfirmer(null);
      return false;
    }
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
    // Échap : le code n'a pas été saisi. Rien n'est envoyé, aucun message.
    if (estAnnulationStepUp(reponse)) {
      setOccupe(null);
      setConfirmer(null);
      return;
    }
    const corps: unknown = await reponse.json().catch(() => null);
    if (!reponse.ok) {
      ajouter("rouge", messageRefusRelance(corps, reponse.status));
      setOccupe(null);
      setConfirmer(null);
      return;
    }
    const message = messageRelanceDetaillee(corps);
    if (!message) {
      ajouter("rouge", messageRefusRelance(corps, reponse.status));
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
          ? `Actualisation impossible : ${erreur.message}`
          : "Actualisation impossible. Réessayez avant toute nouvelle action.",
      );
    } finally {
      setOccupe(null);
    }
  }

  const titre = detail ? `Devis ${detail.devis.number}` : "Devis";
  const description = detail
    ? `Émis le ${jour(detail.devis.issued_at ?? detail.devis.created_at)}${detail.devis.valid_until ? ` · valide jusqu’au ${jour(detail.devis.valid_until)}` : ""}`
    : "Chargement du devis…";

  if (!detail) {
    return (
      <Drawer open title={titre} description={description} onClose={onFermer} closeDisabled={occupe !== null}>
        <div className={styles.detail}>
          {messages.length > 0 ? (
            <>
              <FileMessages messages={messages} onEffacer={retirer} />
              <Bouton type="button" onClick={() => void relire().catch((raison: unknown) =>
                ajouter("rouge", raison instanceof Error ? raison.message : "Ce devis est momentanément indisponible."),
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
  const factureEmise = factures[0];

  async function enregistrerDecision() {
    const verifie = schemaDecision.safeParse({ accepte, signataire, motif });
    if (!verifie.success) {
      setFauteDecision(verifie.error.issues[0]?.message ?? "Décision incomplète.");
      return;
    }
    if (accepte && !signataire.trim()) {
      setFauteDecision("Indiquez qui signe le devis.");
      return;
    }
    setFauteDecision(null);
    await appeler(`/api/admin/agency/devis/${devisId}`, "POST", {
      accepte,
      signataire: accepte ? signataire.trim() : null,
      motif: motif.trim() || null,
    }, "decision");
  }

  return (
    <Drawer open title={titre} description={description} onClose={onFermer} closeDisabled={occupe !== null || confirmer !== null}>
      <section className={styles.detail}>
        <header className={styles.detailEntete}>
          <Badge ton={TON[devis.status]}>{LIBELLE[devis.status]}</Badge>
          <p className={styles.detailTotal}>
            {devis.total_cents === null ? LIBELLE_PRIX_DEVIS : montant(devis.total_cents, devis.currency)}
          </p>
        </header>

        {lignes.length === 0 ? (
          <p className="muted">Ce devis n’a aucune ligne. Il ne peut pas être envoyé : il n’y a rien à faire facturer.</p>
        ) : (
          <TableauDonnees
            lignes={lignes}
            cleLigne={(l) => l.id}
            carteMobile={{ titre: (l) => l.label }}
            colonnes={[
              { cle: "label", titre: "Prestation", rendu: (l) => l.label },
              { cle: "qte", titre: "Quantité", aligne: "droite", rendu: (l) => l.quantity },
              {
                cle: "pu",
                titre: "Prix unitaire",
                aligne: "droite",
                rendu: (l) => montant(l.unit_price_cents, devis.currency),
              },
              {
                cle: "total",
                titre: "Total",
                aligne: "droite",
                rendu: (l) => montant(l.amount_cents, devis.currency),
              },
            ]}
          />
        )}

        {devis.notes ? <p>{devis.notes}</p> : null}
        {devis.declined_reason ? (
          <p className="muted">Motif du refus : {devis.declined_reason}</p>
        ) : null}

        {contrat ? (
          <SuiviDossiers type="contract" ids={[contrat.id]}>
            <p>
              Contrat <strong>{contrat.number}</strong> signé par {contrat.signed_by_name} le{" "}
              {jour(contrat.signed_at)}.
            </p>
            <SelecteurSuivi id={contrat.id} libelle={`le contrat ${contrat.number}`} lectureSeule={!peutGererSuivi} />
          </SuiviDossiers>
        ) : null}

        {factureEmise ? (
          <SuiviDossiers type="agency_invoice" ids={[factureEmise.id]}>
            <p>
              Facture de prestation <strong>{factureEmise.number}</strong> — {libelleFacturePrestation(factureEmise.status)}{" "}
              ({montant(factureEmise.total_cents, devis.currency)}).
            </p>
            <SelecteurSuivi id={factureEmise.id} libelle={`la facture ${factureEmise.number}`} lectureSeule={!peutGererSuivi} />
          </SuiviDossiers>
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

        <div className={styles.actions}>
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

          {devis.status === "envoye" ? (
            <>
              <Bouton type="button" disabled={occupe !== null || lecturePerimee || !peutGerer} title={titreLectureSeuleAgence} onClick={() => setConfirmer("encaisser")} variante="text">
                {confirmer === "encaisser" ? "Confirmer la décision…" : "Enregistrer la décision du client"}
              </Bouton>
            </>
          ) : null}

          {devis.status === "envoye" ? (
            <Bouton
              type="button"
              variante="text"
              chargement={occupe === "relance-devis"}
              disabled={occupe !== null || lecturePerimee || !peutGerer}
              title={titreLectureSeuleAgence}
              onClick={() => setConfirmer("relance-devis")}
            >
              {occupe === "relance-devis" ? "Relance en cours…" : "Relancer"}
            </Bouton>
          ) : null}

          {devis.status === "accepte" && contrat && !factureEmise ? (
            <Bouton
              type="button"
              chargement={occupe === "facture"}
              disabled={occupe !== null || lecturePerimee || !peutFacturer}
              title={titreLectureSeuleFacturation}
              onClick={async () => {
                await appeler(`/api/admin/agency/contrats/${contrat.id}/facture`, "POST", { jours_echeance: 15 }, "facture");
              }}
            >
              {occupe === "facture" ? "Émission…" : "Émettre la facture"}
            </Bouton>
          ) : null}

          {factureEmise && factureEmise.status === "emise" ? (
            <Bouton
              type="button"
              variante="text"
              chargement={occupe === "relance-facture"}
              disabled={occupe !== null || lecturePerimee || !peutFacturer}
              title={titreLectureSeuleFacturation}
              onClick={() => setConfirmer("relance-facture")}
            >
              {occupe === "relance-facture" ? "Relance en cours…" : "Relancer"}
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

        {confirmer === "encaisser" && devis.status === "envoye" ? (
          <div className={styles.decision}>
            <label>
              <input
                type="radio"
                name={`decision-${devisId}`}
                checked={accepte}
                onChange={() => setAccepte(true)}
              />{" "}
              Le client accepte
            </label>
            {accepte ? (
              <label>
                Signataire
                <input
                  type="text"
                  value={signataire}
                  onChange={(e) => setSignataire(e.target.value)}
                  placeholder="Nom et prénom"
                />
              </label>
            ) : (
              <label>
                Motif du refus
                <input type="text" value={motif} onChange={(e) => setMotif(e.target.value)} />
              </label>
            )}
            {fauteDecision ? <p className="muted">{fauteDecision}</p> : null}
            <div className={styles.actions}>
              <Bouton type="button" disabled={occupe !== null || !peutGerer} title={titreLectureSeuleAgence} onClick={() => void enregistrerDecision()}>
                Enregistrer la décision
              </Bouton>
              <Bouton type="button" variante="text" onClick={() => setConfirmer(null)}>
                Annuler
              </Bouton>
            </div>
          </div>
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
