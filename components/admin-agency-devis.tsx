"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Voir la note sous l'effet
   de lecture : le reglage est le resultat d'une reponse Reseau, jamais d'un
   calcul de rendu. La regle React Compiler ne distingue pas les deux, et
   signale ce motif d'initialisation comme un changement sync d'etat. */

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

import {
  Badge,
  Confirmation,
  EtatVide,
  FileMessages,
  Squelette,
  TableauDonnees,
  type ColonneTableau,
  type Ton,
} from "@/components/ui";
import { LIBELLE_PRIX_DEVIS } from "@/lib/agency-shared-contract";

import { montant } from "./admin-billing";
import { useFileMessages } from "./admin/etats";

import styles from "./admin-agency-devis.module.css";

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
  devis: Devis & { notes: string | null; declined_reason: string | null };
  lignes: LigneDevis[];
  contrat: Contrat | null;
  factures: Facture[];
};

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

export function AdminAgencyDevis() {
  const [devis, setDevis] = useState<Devis[] | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const { messages, ajouter, retirer } = useFileMessages();

  const charger = useCallback(async () => {
    const reponse = await fetch("/api/admin/agency/devis", { cache: "no-store" });
    if (!reponse.ok) {
      throw new Error("Les devis sont momentanément indisponibles.");
    }
    const corps = (await reponse.json()) as { devis?: Devis[] };
    setDevis(corps.devis ?? []);
  }, []);

  useEffect(() => {
    void charger().catch((raison: unknown) =>
      ajouter(
        "rouge",
        raison instanceof Error ? raison.message : "Les devis sont momentanément indisponibles.",
      ),
    );
  }, [charger, ajouter]);

  if (devis === null) return <Squelette lignes={5} />;

  if (devis.length === 0) {
    return (
      <EtatVide
        titre="Aucun devis émis"
        description="Un devis apparaît ici dès qu'une demande est chiffrée en lignes depuis la file des demandes."
      />
    );
  }

  const colonnes: ColonneTableau<Devis>[] = [
    { cle: "number", titre: "Numéro", rendu: (l) => <strong>{l.number}</strong> },
    { cle: "status", titre: "État", rendu: (l) => <Badge ton={TON[l.status]}>{LIBELLE[l.status]}</Badge> },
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
        <button type="button" className="ui-lien" onClick={() => setOuvert(l.id)}>
          {ouvert === l.id ? "Refermer" : "Ouvrir"}
        </button>
      ),
    },
  ];

  return (
    <div className={styles.liste}>
      <FileMessages messages={messages} onEffacer={retirer} />
      <TableauDonnees colonnes={colonnes} lignes={devis} cleLigne={(l) => l.id} />
      {ouvert ? (
        <DevisDetail
          devisId={ouvert}
          onRappele={async () => {
            await charger();
          }}
          onFermer={() => setOuvert(null)}
        />
      ) : null}
    </div>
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
  onRappele,
  onFermer,
}: {
  devisId: string;
  onRappele: () => Promise<void>;
  onFermer: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const { messages, ajouter, retirer } = useFileMessages();
  const [confirmer, setConfirmer] = useState<"envoyer" | "encaisser" | null>(null);

  const [accepte, setAccepte] = useState(true);
  const [signataire, setSignataire] = useState("");
  const [motif, setMotif] = useState("");
  const [fauteDecision, setFauteDecision] = useState<string | null>(null);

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
    try {
      const reponse = await fetch(chemin, {
        method: methode,
        headers: { "Content-Type": "application/json" },
        body: corps === undefined ? undefined : JSON.stringify(corps),
      });
      if (!reponse.ok) {
        const { error } = (await reponse.json().catch(() => ({}))) as { error?: string };
        ajouter("rouge", error ?? "L'opération n'a pas abouti.");
        return false;
      }
      await relire();
      await onRappele();
      return true;
    } catch {
      ajouter("rouge", "La connexion a été interrompue.");
      return false;
    } finally {
      setOccupe(null);
      setConfirmer(null);
    }
  }

  if (!detail) {
    if (messages.length > 0) {
      return (
        <>
          <FileMessages messages={messages} onEffacer={retirer} />
          <button type="button" onClick={() => void relire().catch(() => undefined)}>
            Réessayer
          </button>
        </>
      );
    }
    return <Squelette lignes={4} />;
  }

  const { devis, lignes, contrat, factures } = detail;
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
    <section className={styles.detail}>
      <header className={styles.detailEntete}>
        <div>
          <h3>{devis.number}</h3>
          <p className="muted">
            Émis le {jour(devis.issued_at ?? devis.created_at)}
            {devis.valid_until ? ` · valide jusqu’au ${jour(devis.valid_until)}` : ""}
          </p>
        </div>
        <div>
          <Badge ton={TON[devis.status]}>{LIBELLE[devis.status]}</Badge>
          <p className={styles.detailTotal}>
            {devis.total_cents === null ? LIBELLE_PRIX_DEVIS : montant(devis.total_cents, devis.currency)}
          </p>
        </div>
      </header>

      {lignes.length === 0 ? (
        <p className="muted">Ce devis n’a aucune ligne. Il ne peut pas être envoyé : il n’y a rien à faire facturer.</p>
      ) : (
        <TableauDonnees
          lignes={lignes}
          cleLigne={(l) => l.id}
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
        <p>
          Contrat <strong>{contrat.number}</strong> signé par {contrat.signed_by_name} le{" "}
          {jour(contrat.signed_at)}.
        </p>
      ) : null}

      {factureEmise ? (
        <p>
          Facture <strong>{factureEmise.number}</strong> — {factureEmise.status === "payee" ? "payée" : "émise, non encaissée"}{" "}
          ({montant(factureEmise.total_cents, devis.currency)}).
        </p>
      ) : null}

      <FileMessages messages={messages} onEffacer={retirer} />

      <div className={styles.actions}>
        {devis.status === "brouillon" ? (
          <button
            type="button"
            disabled={lignes.length === 0 || occupe !== null}
            onClick={() => setConfirmer("envoyer")}
          >
            Envoyer au client
          </button>
        ) : null}

        {devis.status === "envoye" ? (
          <>
            <button type="button" disabled={occupe !== null} onClick={() => setConfirmer("encaisser")} className="ui-lien">
              {confirmer === "encaisser" ? "Confirmer la décision…" : "Enregistrer la décision du client"}
            </button>
          </>
        ) : null}

        {devis.status === "accepte" && contrat && !factureEmise ? (
          <button
            type="button"
            disabled={occupe !== null}
            onClick={async () => {
              await appeler(`/api/admin/agency/contrats/${contrat.id}/facture`, "POST", { jours_echeance: 15 }, "facture");
            }}
          >
            {occupe === "facture" ? "Émission…" : "Émettre la facture"}
          </button>
        ) : null}

        {factureEmise && factureEmise.status === "emise" ? (
          <button type="button" disabled={occupe !== null} onClick={() => setConfirmer("encaisser")}>
            {occupe === "encaisser" ? "Enregistrement…" : "Enregistrer l’encaissement"}
          </button>
        ) : null}

        <button type="button" className="ui-lien" onClick={onFermer}>
          Fermer
        </button>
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
            <button type="button" disabled={occupe !== null} onClick={() => void enregistrerDecision()}>
              Enregistrer la décision
            </button>
            <button type="button" className="ui-lien" onClick={() => setConfirmer(null)}>
              Annuler
            </button>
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
    </section>
  );
}