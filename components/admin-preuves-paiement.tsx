"use client";

const LIBELLES_STATUT_PREUVE: Record<string, string> = {
  en_attente: "En attente",
  validee: "Validée",
  rejetee: "Rejetée",
};

import { useCallback, useEffect, useRef, useState } from "react";

import { Bouton, ChampRecherche, Confirmation, EtatVide, Squelette } from "@/components/ui";
import { construireParametresFactures, normaliserRechercheFactures } from "./admin/recherche-factures";
import {
  construireCorpsComptoir,
  erreurSaisieComptoir,
  extraireBase64,
  montantSaisiCents,
} from "@/lib/preuve-comptoir-form";
import { formaterMontant } from "@/lib/agency-shared-contract";
import { PanneauConsole } from "./admin/console-ui";
import { exporterListeCsv } from "./admin/export-csv";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./admin/reauthentification";
import styles from "./admin-preuves-paiement.module.css";

/**
 * Panneau « Preuves de paiement » pour l'onglet Facturation.
 *
 * A : un client depose un recu (Wave / Orange Money) depuis son espace,
 * pour une facture qu'il doit regler.
 * B : en personne a l'agence, le reglement est enregistre avec la meme preuve.
 *
 * L'admin verifie le fichier contre sa consultation, accepte (la facture est
 * marquee payee) ou rejette (avec motif obligatoire). La preuve reste dans le
 * bucket prive ; le bouton « Voir le fichier » ouvre l'original.
 */

type Preuve = {
  id: string;
  tenant_id: string;
  tenant_name: string;
  /** `null` quand le serveur ne le renvoie pas : l'ecran garde alors son affichage habituel. */
  invoice_kind: "billing_invoices" | "agency_invoices" | null;
  invoice_number: string;
  amount_declared: number;
  amount_invoice: number | null;
  transaction_ref: string;
  file_name: string | null;
  mime_type: string;
  file_bytes: number;
  source: "site" | "agence";
  status: "en_attente" | "validee" | "rejetee";
  declared_by: string;
  created_at: string;
  rejection_reason: string | null;
};

/** Une facture impayee affichee dans le panneau Facturation, cible possible du comptoir. */
export type FactureImpayeeComptoir = {
  id: string;
  number: string;
  amount_cents: number;
  currency?: string;
  tenant?: { name?: string } | null;
  invoiceKind?: string;
};

const TAILLE_FICHIER_MAX_OCTETS = 5 * 1024 * 1024;

/**
 * Lecture defensive d'une preuve renvoyee par le serveur.
 *
 * Les depots clients pour factures agence arrivent dans la meme liste et la
 * meme forme que les preuves d'abonnement : un champ absent ne doit ni faire
 * disparaitre la ligne ni inventer une valeur. Seul l'identifiant est
 * indispensable ; le reste retombe sur un rendu neutre (« — », source par le
 * site, etat affiche tel quel).
 */
function normaliserPreuve(brut: unknown): Preuve | null {
  if (!brut || typeof brut !== "object") return null;
  const ligne = brut as Record<string, unknown>;
  const id = typeof ligne.id === "string" ? ligne.id : "";
  if (!id) return null;
  const texteOu = (valeur: unknown, defaut: string) =>
    typeof valeur === "string" && valeur.trim() ? valeur.trim() : defaut;
  const nombreOu = (valeur: unknown, defaut: number) =>
    typeof valeur === "number" && Number.isFinite(valeur) ? valeur : defaut;
  const statutBrut = texteOu(ligne.status, "en_attente");
  return {
    id,
    tenant_id: texteOu(ligne.tenant_id, ""),
    tenant_name: texteOu(ligne.tenant_name, "—"),
    invoice_kind:
      ligne.invoice_kind === "agency_invoices" || ligne.invoice_kind === "billing_invoices"
        ? ligne.invoice_kind
        : null,
    invoice_number: texteOu(ligne.invoice_number, "Facture non indiquee"),
    amount_declared: nombreOu(ligne.amount_declared, 0),
    amount_invoice:
      typeof ligne.amount_invoice === "number" && Number.isFinite(ligne.amount_invoice) ? ligne.amount_invoice : null,
    transaction_ref: texteOu(ligne.transaction_ref, "—"),
    file_name: typeof ligne.file_name === "string" ? ligne.file_name : null,
    mime_type: texteOu(ligne.mime_type, ""),
    file_bytes: nombreOu(ligne.file_bytes, 0),
    source: ligne.source === "agence" ? "agence" : "site",
    status:
      statutBrut === "validee" || statutBrut === "rejetee" ? statutBrut : "en_attente",
    declared_by: texteOu(ligne.declared_by, ""),
    created_at: texteOu(ligne.created_at, ""),
    rejection_reason:
      typeof ligne.rejection_reason === "string" && ligne.rejection_reason.trim()
        ? ligne.rejection_reason.trim()
        : null,
  };
}

/** Lit un fichier justificatif en data URL : le comptoir recoit le fichier en base64 dans le JSON. */
function lireFichierEnBase64(fichier: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(typeof lecteur.result === "string" ? lecteur.result : "");
    lecteur.onerror = () => reject(new Error("Lecture du fichier impossible."));
    lecteur.readAsDataURL(fichier);
  });
}

type Statut = "en_attente" | "validees" | "rejetees";

function euro(centimes: number, devise = "XOF"): string {
  return formaterMontant(centimes, devise);
}

function dateFr(valeur: string): string {
  const d = new Date(valeur);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(d);
}

export function PanneauPreuvesPaiement({
  peutGerer,
  facturesImpayees = [],
}: {
  peutGerer: boolean;
  /**
   * Factures impayees de la page affichee dans l'onglet Argent : sans
   * recherche au comptoir, elles alimentent le selecteur. Avec une
   * recherche, le selecteur ne montre que les resultats serveur
   * (`factures_q`, meme lecture que la liste), donc une facture hors
   * page courante reste encaissable sans changer de page.
   */
  facturesImpayees?: FactureImpayeeComptoir[];
}) {
  const [statut, setStatut] = useState<Statut>("en_attente");
  const [preuves, setPreuves] = useState<Preuve[]>([]);
  // Total serveur par statut, seulement s'il arrive dans la reponse : le relais
  // actuel ne renvoie que `{ preuves }` plafonnees a 50, sans total.
  const [totalPreuves, setTotalPreuves] = useState<number | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupeId, setOccupeId] = useState<string | null>(null);
  const [preuveAValider, setPreuveAValider] = useState<Preuve | null>(null);
  const [motif, setMotif] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);
  const [succes, setSucces] = useState<string | null>(null);
  // Saisie comptoir : un reglement recu en personne, facture cible parmi les
  // impayees affichees, montant pre-rempli a celui de la facture.
  const [comptoirFactureId, setComptoirFactureId] = useState("");
  const [comptoirMontant, setComptoirMontant] = useState("");
  const [comptoirReference, setComptoirReference] = useState("");
  const [comptoirFichier, setComptoirFichier] = useState<File | null>(null);
  const [comptoirOccupe, setComptoirOccupe] = useState(false);
  // Recherche serveur des impayees pour le comptoir : meme lecture que la
  // liste des impayees (`factures_q`), deboncee comme elle. Avec une
  // recherche, le selecteur ne montre que ses resultats ; sans recherche,
  // il montre la page affichee du panneau. `tentativeComptoir` relance la
  // meme recherche depuis le bouton Reessayer apres une panne de lecture.
  const [rechercheComptoir, setRechercheComptoir] = useState("");
  const [resultatsComptoir, setResultatsComptoir] = useState<FactureImpayeeComptoir[]>([]);
  const [totalComptoir, setTotalComptoir] = useState<number | null>(null);
  const [rechercheComptoirEnCours, setRechercheComptoirEnCours] = useState(false);
  const [panneRechercheComptoir, setPanneRechercheComptoir] = useState<string | null>(null);
  const [filtreIgnoreComptoir, setFiltreIgnoreComptoir] = useState(false);
  const [tentativeComptoir, setTentativeComptoir] = useState(0);
  // Derniere recherche dont la reponse est arrivee : tant que le terme
  // saisi differe, la lecture est encore en attente (delai de debounce
  // compris), meme si aucun appel reseau n'est parti.
  const [termeLuComptoir, setTermeLuComptoir] = useState("");
  const sequenceComptoir = useRef(0);

  useEffect(() => {
    const recherche = normaliserRechercheFactures(rechercheComptoir);
    const minuteur = setTimeout(() => {
      if (!recherche) {
        sequenceComptoir.current += 1;
        setResultatsComptoir([]);
        setTotalComptoir(null);
        setPanneRechercheComptoir(null);
        setFiltreIgnoreComptoir(false);
        setTermeLuComptoir("");
        setRechercheComptoirEnCours(false);
        return;
      }
      const maSequence = ++sequenceComptoir.current;
      setRechercheComptoirEnCours(true);
      const parametres = construireParametresFactures({ page: 1, taille: 50, recherche });
      void (async () => {
        try {
          const reponse = await fetch(`/api/admin?${parametres.toString()}`, { cache: "no-store" });
          const corps = await reponse.json().catch(() => null);
          if (maSequence !== sequenceComptoir.current) return;
          if (!reponse.ok) {
            setResultatsComptoir([]);
            setTotalComptoir(null);
            setFiltreIgnoreComptoir(false);
            setTermeLuComptoir(recherche);
            setPanneRechercheComptoir(
              typeof corps?.error === "string" && corps.error.trim()
                ? corps.error
                : `La recherche des factures impayées n’a pas abouti (code ${reponse.status}).`,
            );
            return;
          }
          const lignes = Array.isArray(corps?.billing?.factures_impayees)
            ? (corps.billing.factures_impayees as unknown[])
            : [];
          const trouvees = lignes.flatMap((ligne) => {
            if (!ligne || typeof ligne !== "object") return [];
            const facture = ligne as Record<string, unknown>;
            if (
              typeof facture.id !== "string"
              || typeof facture.number !== "string"
              || typeof facture.amount_cents !== "number"
              || !Number.isFinite(facture.amount_cents)
            ) return [];
            const tenant = facture.tenant && typeof facture.tenant === "object"
              ? (facture.tenant as Record<string, unknown>)
              : null;
            return [{
              id: facture.id,
              number: facture.number,
              amount_cents: facture.amount_cents,
              currency: typeof facture.currency === "string" ? facture.currency : undefined,
              tenant: { name: typeof tenant?.name === "string" ? tenant.name : undefined },
            }];
          });
          setResultatsComptoir(trouvees);
          const paginationComptoir = corps?.billing?.factures_impayees_pagination;
          setTotalComptoir(
            typeof paginationComptoir?.total === "number" && Number.isFinite(paginationComptoir.total)
              ? paginationComptoir.total
              : null,
          );
          setTermeLuComptoir(recherche);
          // Detection defensive, sans accent ni casse : si aucune ligne
          // trouvee ne contient le terme cherche (numero ou nom d'espace)
          // alors que toutes portent un nom d'espace, le serveur a ignore
          // `factures_q` et renvoye sa premiere page non filtreee. Le
          // selecteur retombe alors sur la page affichee du panneau, et le
          // libelle le dit au lieu de promettre une recherche dans toute
          // la base. Un nom d'espace absent ne prouve rien : on fait alors
          // confiance au serveur.
          const sansAccents = (valeur: string) => valeur.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
          const termeLocal = sansAccents(recherche);
          setFiltreIgnoreComptoir(
            trouvees.length > 0
            && trouvees.every((facture) => Boolean(facture.tenant?.name))
            && !trouvees.some((facture) =>
              sansAccents(facture.number).includes(termeLocal)
              || sansAccents(facture.tenant?.name ?? "").includes(termeLocal)),
          );
          setPanneRechercheComptoir(null);
        } catch {
          if (maSequence !== sequenceComptoir.current) return;
          setResultatsComptoir([]);
          setTotalComptoir(null);
          setFiltreIgnoreComptoir(false);
          setTermeLuComptoir(recherche);
          setPanneRechercheComptoir("La recherche des factures impayées n’a pas pu être lue. Vérifiez la connexion, puis réessayez.");
        } finally {
          if (maSequence === sequenceComptoir.current) setRechercheComptoirEnCours(false);
        }
      })();
    }, 300);
    return () => clearTimeout(minuteur);
  }, [rechercheComptoir, tentativeComptoir]);

  const rechercheNormaliseeComptoir = normaliserRechercheFactures(rechercheComptoir);
  // Avec une recherche appliquee par le serveur, le selecteur ne montre
  // que ses resultats ; sans recherche (ou filtre ignore, voir la
  // detection ci-dessus), il montre la page affichee du panneau.
  const facturesComptoir = !rechercheNormaliseeComptoir || filtreIgnoreComptoir
    ? facturesImpayees
    : resultatsComptoir;
  const rechercheComptoirEnAttente = rechercheComptoirEnCours
    || (Boolean(rechercheNormaliseeComptoir) && termeLuComptoir !== rechercheNormaliseeComptoir);
  const rechercheComptoirVide = Boolean(rechercheNormaliseeComptoir)
    && !rechercheComptoirEnAttente
    && !panneRechercheComptoir
    && !filtreIgnoreComptoir
    && resultatsComptoir.length === 0;

  function effacerRechercheComptoir() {
    setRechercheComptoir("");
    setTotalComptoir(null);
    setComptoirFactureId("");
    setComptoirMontant("");
  }

  const sequence = useRef(0);

  const lire = useCallback(async () => {
    const mien = ++sequence.current;
    setChargement(true);
    setTotalPreuves(null);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/agency/facturation/preuves?statut=${statut}&taille=50`, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (mien !== sequence.current) return;
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "Impossible de lire les preuves.");
        setPreuves([]);
        return;
      }
      setPreuves(
        ((Array.isArray(corps?.preuves) ? corps.preuves : []) as unknown[])
          .map(normaliserPreuve)
          .filter((p): p is Preuve => Boolean(p)),
      );
      const totalBrut = corps?.pagination?.total ?? corps?.total ?? corps?.preuves_total;
      setTotalPreuves(typeof totalBrut === "number" && Number.isFinite(totalBrut) ? totalBrut : null);
    } catch {
      if (mien !== sequence.current) return;
      setErreur("Connexion impossible. Réessayez.");
      setPreuves([]);
    } finally {
      if (mien === sequence.current) setChargement(false);
    }
  }, [statut]);

  useEffect(() => {
    const id = setTimeout(() => {
      void lire();
    }, 0);
    return () => clearTimeout(id);
  }, [lire, reload]);

  async function valider(p: Preuve) {
    setOccupeId(p.id);
    setErreur(null);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/agency/facturation/preuves/${p.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "valider" }),
      });
      // Échap ou voile fermé : le code personnel n'a pas été saisi, aucune
      // validation n'a eu lieu. L'écran ne doit pas afficher d'erreur.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "Validation impossible.");
        return;
      }
      setReload((v) => v + 1);
    } catch {
      // Reseau coupe pendant l'appel : la preuve reste en attente, l'ecran
      // doit le dire plutot que laisser le bouton muet.
      setErreur("Connexion impossible. La preuve n’a pas été validée.");
    } finally {
      setOccupeId(null);
    }
  }

  async function rejeter(p: Preuve) {
    const raison = (motif[p.id] ?? "").trim();
    if (!raison || raison.length < 3) { setErreur("Précisez le motif du rejet."); return; }
    setOccupeId(p.id);
    setErreur(null);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/agency/facturation/preuves/${p.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rejeter", raison }),
      });
      // Échap ou voile fermé : aucun rejet n'a été enregistré.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "Rejet impossible.");
        return;
      }
      setReload((v) => v + 1);
    } catch {
      setErreur("Connexion impossible. La preuve n’a pas été rejetée.");
    } finally {
      setOccupeId(null);
    }
  }

  /**
   * Reglement au comptoir : le fichier part en base64 dans le JSON, comme le
   * contrat comptoir l'a toujours attendu ; aucun televersement direct
   * n'existe dans cette console. Le serveur refuse un montant different de
   * la facture (422), un fichier deja depose ou une facture non payable :
   * son message s'affiche tel quel.
   */
  async function enregistrerComptoir(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!peutGerer || comptoirOccupe) return;
    const facture = facturesComptoir.find((f) => f.id === comptoirFactureId) ?? null;
    const montantCents = montantSaisiCents(comptoirMontant);
    const saisieIncomplete = erreurSaisieComptoir({
      factureId: comptoirFactureId,
      reference: comptoirReference,
      montantCents,
      aFichier: comptoirFichier !== null,
    });
    if (saisieIncomplete || !facture || !comptoirFichier || montantCents === null) {
      setErreur(saisieIncomplete ?? "Choisissez la facture à payer et joignez le fichier justificatif.");
      document.getElementById(!comptoirFactureId ? "comptoir-facture" : montantCents === null ? "comptoir-montant" : comptoirReference.trim().length < 3 || comptoirReference.trim().length > 120 ? "comptoir-reference" : "comptoir-fichier")?.focus();
      setSucces(null);
      return;
    }

    let dataBase64: string;
    try {
      dataBase64 = extraireBase64(await lireFichierEnBase64(comptoirFichier));
    } catch {
      setErreur("Le fichier justificatif n’a pas pu être lu. Choisissez-le à nouveau.");
      document.getElementById("comptoir-fichier")?.focus();
      setSucces(null);
      return;
    }
    if (!dataBase64) {
      setErreur("Le fichier justificatif est vide.");
      document.getElementById("comptoir-fichier")?.focus();
      setSucces(null);
      return;
    }

    setComptoirOccupe(true);
    setErreur(null);
    setSucces(null);
    try {
      const reponse = await fetchAvecReauthentification("/api/admin/agency/facturation/preuves/comptoir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          construireCorpsComptoir({
            facture: { id: facture.id, invoiceKind: facture.invoiceKind },
            reference: comptoirReference,
            montantCents,
            dataBase64,
            fileName: comptoirFichier.name,
          }),
        ),
      });
      // Échap ou voile fermé : aucun règlement n'a été enregistré.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "L’enregistrement au comptoir a échoué.");
        document.getElementById("comptoir-facture")?.focus();
        return;
      }
      setSucces(`Règlement au comptoir enregistré pour la facture ${facture.number}.`);
      setComptoirFactureId("");
      setComptoirMontant("");
      setComptoirReference("");
      setComptoirFichier(null);
      setReload((v) => v + 1);
    } catch {
      setErreur("Connexion impossible. Le règlement au comptoir n’a pas été enregistré.");
      document.getElementById("comptoir-facture")?.focus();
    } finally {
      setComptoirOccupe(false);
    }
  }

  const montantComptoirCents = montantSaisiCents(comptoirMontant);
  const referenceComptoirInvalide = comptoirReference.trim().length < 3 || comptoirReference.trim().length > 120;

  // Compteur « En attente » seulement sur son onglet, et seulement sur un
  // nombre sur : total serveur s'il arrive, sinon la liste quand elle est
  // complete (moins de 50, le plafond serveur). A 50 sans total, la longueur
  // affichee dirait « 50 » pour un inconnu.
  const compteurEnAttente =
    statut === "en_attente" && !chargement
      ? (totalPreuves ?? (preuves.length < 50 ? preuves.filter((p) => p.status === "en_attente").length : null))
      : null;
  const titreComptoirLectureSeule = peutGerer
    ? undefined
    : "Lecture seule : l’enregistrement au comptoir exige le droit de facturation.";

  return (
    <PanneauConsole
      titre="Preuves de paiement"
      description="Reçus déposés par les clients pour leurs factures d’abonnement et leurs factures de prestation agence (Wave, Orange Money, virements…), et règlements reçus au comptoir. Vérifiez contre votre relevé, puis validez ou rejetez."
    >
      <div className={styles.actionsHaut}>
        {(["en_attente", "validees", "rejetees"] as const).map((valeur) => (
          <button
            key={valeur}
            className={valeur === statut ? styles.ongletActif : styles.onglet}
            aria-pressed={valeur === statut}
            onClick={() => setStatut(valeur)}
            type="button"
          >
            {valeur === "en_attente" ? "En attente" : valeur === "validees" ? "Validées" : "Rejetées"}
            {valeur === "en_attente" && compteurEnAttente ? ` (${compteurEnAttente})` : ""}
          </button>
        ))}
        {preuves.length > 0 && (
          <Bouton
            variante="secondary"
            type="button"
            onClick={() => {
              exporterListeCsv(
                "preuves-paiement",
                ["ID", "Espace", "Facture", "Montant déclaré", "Référence", "Source", "Statut", "Date"],
                preuves.map((preuve) => [
                  preuve.id.slice(0, 8),
                  preuve.tenant_name,
                  `${preuve.invoice_number} (${preuve.invoice_kind === "agency_invoices" ? "Facture de prestation" : "Facture d’abonnement"})`,
                  preuve.amount_declared,
                  preuve.transaction_ref,
                  preuve.source === "site" ? "Envoyée par le site" : "Reçue en personne",
                  LIBELLES_STATUT_PREUVE[preuve.status] ?? "Statut à vérifier",
                  dateFr(preuve.created_at),
                ]),
              );
            }}
          >
            Exporter CSV
          </Bouton>
        )}
      </div>

      {!chargement && preuves.length > 0 ? (
        <p className="muted" role="status">
          {totalPreuves !== null
            ? `${preuves.length} affichée${preuves.length > 1 ? "s" : ""} sur ${totalPreuves.toLocaleString("fr-FR")}`
            : preuves.length >= 50
              ? "50 premières affichées"
              : `${preuves.length} affichée${preuves.length > 1 ? "s" : ""}`}
        </p>
      ) : null}

      {erreur ? <p className="notice error" role="alert" id="comptoir-erreur">{erreur}</p> : null}
      {succes ? <p className="notice success" role="status">{succes}</p> : null}


      {chargement ? <Squelette lignes={4} colonnes={5} /> : null}

      {!chargement && preuves.length === 0 ? (
        <EtatVide
          titre={statut === "en_attente" ? "Aucune preuve en attente." : "Vide."}
          description={statut === "en_attente"
            ? "Les clients déposent leurs reçus depuis leur espace, pour une facture d’abonnement comme pour une facture de prestation agence ; vous pouvez aussi enregistrer un règlement reçu en personne dans le formulaire comptoir de ce panneau. Les preuves en attente apparaissent ici."
            : "Aucune preuve dans cette catégorie."}
        />
      ) : null}

      {!chargement && preuves.length > 0 ? (
        <div className={styles.liste}>
          {preuves.map((p) => {
            const lienFichier = `/api/admin/agency/facturation/preuves/${p.id}`;
            const ext = p.mime_type === "application/pdf" ? "PDF" : "image";
            const confiance = p.amount_invoice !== null && p.amount_declared === p.amount_invoice;
            return (
              <div key={p.id} className={styles.ligne}>
                <div className={styles.colPrincipale}>
                  <strong>{p.invoice_number}</strong>
                  <span className="muted">
                    {p.tenant_name} · {p.source === "site" ? "déposée par le client" : "reçue en agence"}
                    {p.invoice_kind === "agency_invoices" ? " · Facture de prestation" : null}
                    {p.invoice_kind === "billing_invoices" ? " · Facture d’abonnement" : null}
                  </span>
                  <span className={styles.fichierInfo}>
                    Fichier : {p.file_name ?? "sans nom"} · {ext} · {(p.file_bytes / 1024).toFixed(0)} Ko
                  </span>
                </div>
                <div className={styles.colMontant}>
                  <strong>{euro(p.amount_declared)}</strong>
                  {p.amount_invoice !== null && (
                    <span className={confiance ? styles.ok : styles.ko}>
                      {confiance ? "montant concordant" : `sur la facture ${euro(p.amount_invoice)}`}
                    </span>
                  )}
                </div>
                <div className={styles.colMeta}>
                  <code className={styles.reference}>{p.transaction_ref}</code>
                  <span className="muted">{dateFr(p.created_at)}</span>
                  {p.rejection_reason ? <span className="muted">Motif du rejet : {p.rejection_reason}</span> : null}
                </div>
                <div className={styles.colActions}>
                  <a className={styles.lienVoir} href={lienFichier} target="_blank" rel="noreferrer noopener">Voir le fichier</a>
                  {peutGerer && statut === "en_attente" ? (
                    <>
                      <Bouton
                        variante="primary"
                        type="button"
                        disabled={occupeId === p.id}
                        onClick={() => setPreuveAValider(p)}
                      >
                        {occupeId === p.id ? "…" : "Valider"}
                      </Bouton>
                      <Bouton
                        variante="secondary"
                        type="button"
                        disabled={occupeId === p.id}
                        onClick={() => void rejeter(p)}
                      >
                        Rejeter
                      </Bouton>
                      <input
                        className={styles.champRejet}
                        type="text"
                        placeholder="Motif du rejet (obligatoire)"
                        value={motif[p.id] ?? ""}
                        onChange={(e) => setMotif((m) => ({ ...m, [p.id]: e.target.value }))}
                        aria-label="Motif du rejet"
                      />
                    </>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/*
        Comptoir : un reglement recu en personne s'enregistre avec la facture
        cible parmi les impayees trouvees par la recherche du comptoir, ou
        celles de la page affichee sans recherche, le montant de la facture
        pre-rempli (le serveur refuse tout montant different) et le fichier
        justificatif lu en base64, comme le contrat comptoir l'attend. Sans
        le droit de facturation, le formulaire reste visible mais inactif,
        avec sa raison.
      */}
      <form className={styles.comptoir} noValidate onSubmit={(evenement) => void enregistrerComptoir(evenement)}>
        <h3>Enregistrer un règlement au comptoir (factures d’abonnement)</h3>
        <p className="muted">Les factures de prestation se règlent depuis leur devis.</p>
        {!peutGerer ? <p className="muted">{titreComptoirLectureSeule}</p> : null}
        <div className={styles.comptoirGrille}>
          <div className={styles.champComptoir}>
            <ChampRecherche
              valeur={rechercheComptoir}
              onChange={setRechercheComptoir}
              libelle="Rechercher une facture impayée pour le comptoir"
              placeholder="Rechercher par numéro ou espace…"
              onClear={effacerRechercheComptoir}
            />
            <small className="muted" role="status">
              {rechercheComptoirEnAttente
                ? "Recherche des factures impayées…"
                : panneRechercheComptoir ?? (filtreIgnoreComptoir
                    ? "La recherche serveur n’est pas appliquée : les factures de la page affichée sont proposées."
                    : rechercheNormaliseeComptoir
                      ? resultatsComptoir.length > 0
                        ? totalComptoir !== null && totalComptoir > resultatsComptoir.length && resultatsComptoir.length >= 50
                          ? `50 premières sur ${totalComptoir.toLocaleString("fr-FR")} pour cette recherche`
                          : `${resultatsComptoir.length} facture${resultatsComptoir.length > 1 ? "s" : ""} impayée${resultatsComptoir.length > 1 ? "s" : ""} trouvée${resultatsComptoir.length > 1 ? "s" : ""} pour cette recherche`
                        : ""
                      : "Cherchez par numéro ou par espace.")}
            </small>
            {panneRechercheComptoir ? (
              <Bouton variante="text" type="button" disabled={rechercheComptoirEnAttente} onClick={() => setTentativeComptoir((valeur) => valeur + 1)}>
                Réessayer
              </Bouton>
            ) : null}
            {rechercheComptoirVide ? (
              <>
                <small className="muted" role="status">
                  Aucune facture impayée pour cette recherche. Vérifiez le numéro ou le nom de l’espace, ou effacez la recherche.
                </small>
                <Bouton variante="text" type="button" onClick={effacerRechercheComptoir}>
                  Effacer la recherche
                </Bouton>
              </>
            ) : null}
          </div>
          <div className={styles.champComptoir}>
            <label htmlFor="comptoir-facture">Facture à payer</label>
            <select
              id="comptoir-facture"
              required
              aria-invalid={erreur !== null && !comptoirFactureId}
              aria-describedby={erreur !== null && !comptoirFactureId ? "comptoir-erreur" : undefined}
              disabled={!peutGerer || comptoirOccupe || facturesComptoir.length === 0}
              value={comptoirFactureId}
              onChange={(evenement) => {
                const facture = facturesComptoir.find((f) => f.id === evenement.target.value) ?? null;
                setComptoirFactureId(evenement.target.value);
                setComptoirMontant(facture ? String(facture.amount_cents / 100) : "");
              }}
            >
              <option value="">{facturesComptoir.length === 0 ? "Aucune facture impayée à proposer" : "Choisir une facture impayée…"}</option>
              {facturesComptoir.map((facture) => (
                <option key={facture.id} value={facture.id}>
                  {facture.number} — {euro(facture.amount_cents, facture.currency)}
                  {facture.tenant?.name ? ` · ${facture.tenant.name}` : ""} (
                  {facture.invoiceKind === "agency_invoices" ? "Facture de prestation" : "Facture d’abonnement"})
                </option>
              ))}
            </select>
          </div>
          <div className={styles.champComptoir}>
            <label htmlFor="comptoir-montant">Montant reçu</label>
            <input
              id="comptoir-montant"
              type="number"
              required
              min={0}
              step={1}
              inputMode="numeric"
              aria-invalid={erreur !== null && montantComptoirCents === null}
              aria-describedby={erreur !== null && montantComptoirCents === null ? "comptoir-erreur" : undefined}
              disabled={!peutGerer || comptoirOccupe}
              value={comptoirMontant}
              onChange={(evenement) => setComptoirMontant(evenement.target.value)}
            />
          </div>
          <div className={styles.champComptoir}>
            <label htmlFor="comptoir-reference">Référence du reçu</label>
            <input
              id="comptoir-reference"
              type="text"
              required
              minLength={3}
              maxLength={120}
              aria-invalid={erreur !== null && referenceComptoirInvalide}
              aria-describedby={erreur !== null && referenceComptoirInvalide ? "comptoir-erreur" : undefined}
              disabled={!peutGerer || comptoirOccupe}
              value={comptoirReference}
              onChange={(evenement) => setComptoirReference(evenement.target.value)}
            />
          </div>
          <div className={styles.champComptoir}>
            <label htmlFor="comptoir-fichier">Fichier justificatif (JPEG, PNG ou PDF, 5 Mo maximum)</label>
            <input
              id="comptoir-fichier"
              type="file" lang="fr"
              aria-invalid={erreur !== null && !comptoirFichier}
              aria-describedby={erreur !== null && !comptoirFichier ? "comptoir-erreur" : undefined}
              accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
              disabled={!peutGerer || comptoirOccupe}
              onChange={(evenement) => {
                const fichier = evenement.target.files?.[0] ?? null;
                if (fichier && fichier.size > TAILLE_FICHIER_MAX_OCTETS) {
                  setComptoirFichier(null);
                  setErreur("Le fichier justificatif dépasse 5 Mo.");
                  document.getElementById("comptoir-fichier")?.focus();
                  evenement.target.value = "";
                  return;
                }
                setComptoirFichier(fichier);
              }}
            />
            {comptoirFichier ? (
              <small className="muted">
                {comptoirFichier.name} · {(comptoirFichier.size / 1024).toFixed(0)} Ko
              </small>
            ) : null}
          </div>
        </div>
        <p className="muted">
          Le sélecteur propose les factures impayées du panneau « Factures d’abonnement impayées » de cet
          onglet, page affichée, sans recherche ; avec une recherche, il ne propose que les factures impayées trouvées pour ce numéro ou cet espace.
          Le montant doit égaler celui de la facture : le serveur refuse tout autre montant.
        </p>
        <Bouton type="submit" disabled={!peutGerer || comptoirOccupe} title={titreComptoirLectureSeule}>
          {comptoirOccupe ? "Enregistrement…" : "Enregistrer le règlement"}
        </Bouton>
      </form>

      {preuveAValider ? (
        <Confirmation
          ouvert
          titre={`Valider la preuve de ${preuveAValider.invoice_number} ?`}
          description={`La facture sera marquée payée pour ${euro(preuveAValider.amount_declared)}. Vérifiez le montant déclaré contre votre relevé avant de confirmer.`}
          libelleConfirmer="Valider la preuve"
          enCours={occupeId === preuveAValider.id}
          onConfirmer={() => {
            const preuve = preuveAValider;
            setPreuveAValider(null);
            void valider(preuve);
          }}
          onAnnuler={() => setPreuveAValider(null)}
        />
      ) : null}
    </PanneauConsole>
  );
}
