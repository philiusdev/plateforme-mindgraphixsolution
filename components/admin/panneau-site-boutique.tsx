"use client";

import { useCallback, useEffect, useState } from "react";

import { Badge, EtatVide, Squelette } from "@/components/ui";
import { urlHttpExterne } from "@/lib/http-url";

import { displayDate, nombre } from "./affichage";
import type { DemandeConfirmation } from "./etats";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import styles from "./panneau-site-boutique.module.css";

/**
 * Operations de boutique depuis la fiche d'un site (royal-shop, faso-mode).
 *
 * Lecture : l'instantane Royal Shop (`boutique/snapshot`) ou, pour
 * FasoMode, ses deux listes (`boutique/produits`, `boutique/commandes`).
 * Ecritures : produits/stock, statut de commande et revue de preuve,
 * toujours confirmes puis gardes par le code personnel cote console —
 * les gardes tenant et TOTP restent celles de `mgs-vps` sur chaque route.
 *
 * Bornes lues sur les routes reelles, jamais devinees : motif de refus
 * Royal Shop de 5 a 500 caracteres ; transitions FasoMode limitees a
 * celles de son application (`processing` vers `delivered`/`in_transit`,
 * `in_transit` vers `delivered`, `delivered` en retrait vers `received`) ;
 * commande Royal Shop terminee (`annulee`/`livree`) sans changement de
 * statut possible. Les champs sans route d'ecriture (reference, images)
 * sont affiches en lecture seule.
 */

type ProduitRoyal = {
  id: string;
  reference: string;
  nom: string;
  description: string | null;
  prix: number;
  statut: "brouillon" | "actif" | "inactif";
  categorieId: string | null;
  categorie: string | null;
  imageCle: string | null;
  images: string[];
  taille: string | null;
  etat: string | null;
  stock: number;
  creeLe: string;
};
type PreuveRoyal = {
  id: string;
  screenshot_url: string | null;
  payment_method: string | null;
  status: "en_attente" | "approuvee" | "refusee";
  rejection_reason: string | null;
};
type CommandeRoyal = {
  id: string;
  reference: string;
  status: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  delivery_type: string | null;
  contact_phone: string | null;
  created_at: string;
  customer: { email: string; phone_number: string | null } | null;
  city: { name: string } | null;
  neighborhood: { name: string } | null;
  items: { product_name: string; quantity: number; unit_price: number }[];
  payment_proofs: PreuveRoyal[];
};
type SnapshotRoyal = {
  orders: CommandeRoyal[];
  products: ProduitRoyal[];
  categories: { id: string; name: string; slug: string }[];
};

type ProduitFaso = {
  id: string;
  type: string;
  title: string;
  description: string;
  price: number;
  images: string[];
  category: string;
  specs: Record<string, unknown>;
  stockQty: number;
  soldCount: number;
  costPrice: number | null;
  stockTrackingEnabled: boolean;
  stockMinAlert: number;
  isActive: boolean;
  isFeatured: boolean;
  isNewArrival: boolean;
  wholesaleTiers: unknown;
  collectionIds: unknown;
  createdAt: string;
  updatedAt: string;
};
type ArticleCommandeFaso = {
  product: { id: string } & Record<string, unknown>;
  quantity: number;
  variant?: { id: string } | null;
  negotiatedUnitPrice?: number | null;
  rfqId?: string | null;
};
type CommandeFaso = {
  id: string;
  userPhone: string;
  customerName?: string | null;
  items: ArticleCommandeFaso[];
  subtotal: number;
  deliveryFee: number;
  promoDiscount?: number | null;
  total: number;
  delivery: Record<string, unknown>;
  paymentMethod: string;
  createdAt: string;
  paymentDeadlineAt?: string | null;
  paymentReference?: string | null;
  stockReservationId?: string | null;
  paymentProofUrl?: string | null;
  paymentProofThumbnailUrl?: string | null;
  paymentProofAffichableNavigateur?: boolean;
  paymentProofStoragePath?: string | null;
  paymentProofReviews?: { status: string; note?: string; admin?: string; at: string }[];
  paymentProofStatus: string;
  status: string;
  updatedAt: string;
  packageDetails?: Record<string, unknown> | null;
  tracking?: Record<string, unknown> | null;
  cancelReason?: string | null;
};

type EditionProduit = {
  titre: string;
  prix: number;
  statut: string;
  stock: number;
  description: string;
  categorieId: string;
  taille: string;
  etat: string;
  actif: boolean;
};

const LIBELLES_STATUT_COMMANDE_ROYAL: Record<string, string> = {
  brouillon: "Brouillon",
  en_attente: "En attente",
  confirmee: "Confirmée",
  en_preparation: "En préparation",
  expediee: "Expédiée",
  livree: "Livrée",
  annulee: "Annulée",
};
const STATUTS_COMMANDE_ROYAL = Object.keys(LIBELLES_STATUT_COMMANDE_ROYAL);
const LIBELLES_STATUT_COMMANDE_FASO: Record<string, string> = {
  awaiting_payment: "En attente de paiement",
  payment_review: "Preuve en vérification",
  pending: "En attente",
  confirmed: "Confirmée",
  processing: "En préparation",
  ready_for_pickup: "Prête au retrait",
  in_transit: "En transit",
  delivered: "Livrée",
  received: "Reçue",
  cancelled: "Annulée",
};
/** Miroir de `getAllowedNextStatuses` de l'application FasoMode. */
const DELAI_PAIEMENT_FASO_MS = 30 * 60 * 1000;

/** Montant entier en francs CFA : pas de centime, comme `achats.montant`. */
function formaterMontantBoutique(valeur: number): string {
  if (!Number.isFinite(valeur)) return "—";
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF" }).format(valeur);
  } catch {
    return `${valeur.toLocaleString("fr-FR")} XOF`;
  }
}

function transitionsFasoAutorisees(commande: CommandeFaso): string[] {
  const livraison = commande.delivery?.shipping as { method?: unknown } | undefined;
  const retrait = livraison?.method === "PICKUP";
  if (commande.status === "processing") return retrait ? ["delivered"] : ["in_transit"];
  if (commande.status === "in_transit") return ["delivered"];
  if (commande.status === "delivered") return retrait ? ["received"] : [];
  return [];
}

/** Corps complet relu par `PUT /v1/me/faso/orders/:id` (meme forme que l'application). */
function corpsCommandeFaso(
  commande: CommandeFaso,
  patch: {
    status?: string;
    paymentProofStatus?: string;
    paymentProofReviews?: CommandeFaso["paymentProofReviews"];
    paymentDeadlineAt?: string;
  },
): Record<string, unknown> {
  return {
    userPhone: commande.userPhone,
    customerName: commande.customerName ?? null,
    items: commande.items.map((item) => ({
      productId: item.product.id,
      variantId: item.variant?.id ?? null,
      productSnapshot: item.product,
      quantity: item.quantity,
      negotiatedUnitPrice: item.negotiatedUnitPrice ?? null,
      rfqId: item.rfqId ?? null,
    })),
    subtotal: commande.subtotal,
    deliveryFee: commande.deliveryFee,
    promoDiscount: commande.promoDiscount ?? null,
    total: commande.total,
    delivery: commande.delivery,
    paymentMethod: commande.paymentMethod,
    createdAt: commande.createdAt,
    paymentDeadlineAt: patch.paymentDeadlineAt ?? commande.paymentDeadlineAt ?? null,
    paymentReference: commande.paymentReference ?? null,
    stockReservationId: commande.stockReservationId ?? null,
    paymentProofStatus: patch.paymentProofStatus ?? commande.paymentProofStatus,
    paymentProofUrl: commande.paymentProofUrl ?? null,
    paymentProofStoragePath: commande.paymentProofStoragePath ?? null,
    paymentProofReviews: patch.paymentProofReviews ?? commande.paymentProofReviews ?? [],
    status: patch.status ?? commande.status,
    updatedAt: commande.updatedAt,
    packageDetails: commande.packageDetails ?? null,
    tracking: commande.tracking ?? null,
    cancelReason: commande.cancelReason ?? null,
  };
}

async function lireErreur(reponse: Response, defaut: string): Promise<string> {
  const corps = (await reponse.json().catch(() => null)) as { error?: unknown } | null;
  const erreur = corps?.error;
  if (typeof erreur === "string" && erreur.trim()) return erreur;
  if (erreur && typeof erreur === "object") {
    const message = (erreur as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return defaut;
}

export function PanneauSiteBoutique({
  siteId,
  slug,
  peutGerer,
  confirmer,
}: {
  siteId: string;
  slug: string;
  peutGerer: boolean;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const boutique = slug === "royal-shop" ? "royal" : slug === "faso-mode" ? "faso" : null;
  const [onglet, setOnglet] = useState<"produits" | "commandes" | "preuves">("produits");
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [actionEnCours, setActionEnCours] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<SnapshotRoyal | null>(null);
  const [produitsFaso, setProduitsFaso] = useState<ProduitFaso[]>([]);
  const [commandesFaso, setCommandesFaso] = useState<CommandeFaso[]>([]);
  const [editions, setEditions] = useState<Record<string, EditionProduit>>({});
  const [statutsChoisis, setStatutsChoisis] = useState<Record<string, string>>({});
  const [motifs, setMotifs] = useState<Record<string, string>>({});
  const [miniaturesEnErreur, setMiniaturesEnErreur] = useState<Record<string, boolean>>({});

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      const base = `/api/admin/sites/${encodeURIComponent(siteId)}/boutique`;
      if (boutique === "royal") {
        const reponse = await fetch(`${base}/snapshot?slug=royal-shop`, { credentials: "same-origin", cache: "no-store" });
        const corps = (await reponse.json().catch(() => null)) as SnapshotRoyal | { error?: unknown } | null;
        if (!reponse.ok || !corps || !("products" in corps) || !Array.isArray(corps.products)) {
          throw new Error(
            corps && "error" in corps && typeof corps.error === "string"
              ? corps.error
              : "La boutique est indisponible.",
          );
        }
        setSnapshot(corps);
        setEditions((courantes) => {
          const suivantes: Record<string, EditionProduit> = { ...courantes };
          for (const produit of corps.products) {
            suivantes[produit.id] ??= {
              titre: produit.nom,
              prix: produit.prix,
              statut: produit.statut,
              stock: produit.stock,
              description: produit.description ?? "",
              categorieId: produit.categorieId ?? "",
              taille: produit.taille ?? "",
              etat: produit.etat ?? "",
              actif: produit.statut === "actif",
            };
          }
          return suivantes;
        });
      } else if (boutique === "faso") {
        const [reponseProduits, reponseCommandes] = await Promise.all([
          fetch(`${base}/produits?slug=faso-mode`, { credentials: "same-origin", cache: "no-store" }),
          fetch(`${base}/commandes?slug=faso-mode`, { credentials: "same-origin", cache: "no-store" }),
        ]);
        const corpsProduits = (await reponseProduits.json().catch(() => null)) as { products?: ProduitFaso[]; error?: unknown } | null;
        const corpsCommandes = (await reponseCommandes.json().catch(() => null)) as { orders?: CommandeFaso[]; error?: unknown } | null;
        if (!reponseProduits.ok || !Array.isArray(corpsProduits?.products)) {
          throw new Error(
            typeof corpsProduits?.error === "string" ? corpsProduits.error : "Les produits FasoMode sont indisponibles.",
          );
        }
        if (!reponseCommandes.ok || !Array.isArray(corpsCommandes?.orders)) {
          throw new Error(
            typeof corpsCommandes?.error === "string" ? corpsCommandes.error : "Les commandes FasoMode sont indisponibles.",
          );
        }
        setProduitsFaso(corpsProduits.products);
        setCommandesFaso(corpsCommandes.orders);
        setMiniaturesEnErreur({});
        setEditions((courantes) => {
          const suivantes: Record<string, EditionProduit> = { ...courantes };
          for (const produit of corpsProduits.products ?? []) {
            suivantes[produit.id] ??= {
              titre: produit.title,
              prix: produit.price,
              statut: "",
              stock: produit.stockQty,
              description: produit.description ?? "",
              categorieId: "",
              taille: "",
              etat: "",
              actif: produit.isActive,
            };
          }
          return suivantes;
        });
      }
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La boutique est indisponible.");
    } finally {
      setChargement(false);
    }
  }, [boutique, siteId]);

  useEffect(() => {
    if (!boutique) return;
    const initialisation = window.setTimeout(() => {
      void charger();
    }, 0);
    return () => window.clearTimeout(initialisation);
  }, [boutique, charger]);

  /** Ecriture protegee par le code personnel ; le rechargement suit le succes. */
  async function executer(
    cle: string,
    appel: () => Promise<Response>,
    defaut: string,
    messageSucces: string,
  ): Promise<boolean> {
    setActionEnCours(cle);
    setErreur(null);
    setSucces(null);
    try {
      const reponse = await appel();
      // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
      if (estAnnulationStepUp(reponse)) return false;
      if (!reponse.ok) throw new Error(await lireErreur(reponse, defaut));
      setSucces(messageSucces);
      await charger();
      return true;
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : defaut);
      return false;
    } finally {
      setActionEnCours(null);
    }
  }

  function confirmerEcriture(args: {
    titre: string;
    description: string;
    libelleConfirmer: string;
    cle: string;
    appel: () => Promise<Response>;
    defaut: string;
    succes: string;
  }) {
    confirmer({
      titre: args.titre,
      description: args.description,
      libelleConfirmer: args.libelleConfirmer,
      action: async () => {
        await executer(args.cle, args.appel, args.defaut, args.succes);
      },
    });
  }

  if (!boutique) {
    return (
      <p className="notice warning" role="status">
        Boutique non reconnue pour cet espace ({slug || "slug inconnu"}) : aucune opération de boutique n’est
        disponible depuis la fiche. Seuls royal-shop et faso-mode sont reliés.
      </p>
    );
  }

  const produitsRoyal = snapshot?.products ?? [];
  const commandesRoyal = snapshot?.orders ?? [];
  const preuvesRoyal = commandesRoyal.flatMap((commande) =>
    commande.payment_proofs.map((preuve) => ({ preuve, commande })),
  );
  const preuvesFaso = commandesFaso.filter((commande) => commande.paymentProofStatus === "submitted");

  function majEdition(id: string, patch: Partial<EditionProduit>) {
    setEditions((courantes) => ({
      ...courantes,
      [id]: { ...courantes[id], ...patch } as EditionProduit,
    }));
  }

  function sauverProduitRoyal(produit: ProduitRoyal) {
    const edition = editions[produit.id];
    if (!edition) return;
    confirmerEcriture({
      titre: `Enregistrer « ${edition.titre || produit.nom} » ?`,
      description:
        "Les champs modifiés (nom, prix, statut, stock, description, catégorie, taille, état) seront enregistrés sur la boutique. La référence et les images restent inchangées.",
      libelleConfirmer: "Enregistrer le produit",
      cle: `produit-${produit.id}`,
      defaut: "Le produit n’a pas pu être enregistré.",
      succes: `Produit « ${produit.nom} » enregistré.`,
      appel: () =>
        fetchAvecReauthentification(
          `/api/admin/sites/${encodeURIComponent(siteId)}/boutique/produits/${encodeURIComponent(produit.id)}?slug=royal-shop`,
          {
            method: "PUT",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              nom: edition.titre.trim(),
              prix: Math.trunc(edition.prix),
              statut: edition.statut,
              stock: Math.max(0, Math.trunc(edition.stock)),
              description: edition.description.trim() ? edition.description : null,
              categorieId: edition.categorieId || null,
              taille: edition.taille.trim() ? edition.taille : null,
              etat: edition.etat || null,
            }),
          },
        ),
    });
  }

  function sauverProduitFaso(produit: ProduitFaso) {
    const edition = editions[produit.id];
    if (!edition) return;
    const corps = {
      type: produit.type,
      title: edition.titre.trim(),
      description: edition.description,
      price: Math.trunc(edition.prix),
      images: produit.images,
      category: produit.category,
      specs: produit.specs,
      stockQty: Math.max(0, Math.trunc(edition.stock)),
      costPrice: produit.costPrice,
      stockTrackingEnabled: produit.stockTrackingEnabled,
      stockMinAlert: produit.stockMinAlert,
      isActive: edition.actif,
      isFeatured: produit.isFeatured,
      isNewArrival: produit.isNewArrival,
      wholesaleTiers: produit.wholesaleTiers ?? null,
      collectionIds: produit.collectionIds ?? null,
    };
    confirmerEcriture({
      titre: `Enregistrer « ${edition.titre || produit.title} » ?`,
      description:
        "Titre, prix, stock, description et activation seront enregistrés. Tous les autres champs de la fiche produit sont renvoyés tels que lus, sans modification.",
      libelleConfirmer: "Enregistrer le produit",
      cle: `produit-${produit.id}`,
      defaut: "Le produit n’a pas pu être enregistré.",
      succes: `Produit « ${produit.title} » enregistré.`,
      appel: () =>
        fetchAvecReauthentification(
          `/api/admin/sites/${encodeURIComponent(siteId)}/boutique/produits/${encodeURIComponent(produit.id)}?slug=faso-mode`,
          {
            method: "PUT",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(corps),
          },
        ),
    });
  }

  function changerStatutRoyal(commande: CommandeRoyal) {
    const statut = statutsChoisis[commande.id] ?? "";
    if (!statut || statut === commande.status) return;
    confirmerEcriture({
      titre: `Commande ${commande.reference} : passer à « ${LIBELLES_STATUT_COMMANDE_ROYAL[statut] ?? statut} » ?`,
      description:
        "Le statut sera enregistré sur la boutique. L’annulation libère le stock réservé, la livraison le consomme ; une commande terminée ne peut plus changer de statut.",
      libelleConfirmer: "Changer le statut",
      cle: `commande-${commande.id}`,
      defaut: "Le statut de la commande n’a pas pu être changé.",
      succes: `Commande ${commande.reference} : nouveau statut « ${LIBELLES_STATUT_COMMANDE_ROYAL[statut] ?? statut} ».`,
      appel: () =>
        fetchAvecReauthentification(
          `/api/admin/sites/${encodeURIComponent(siteId)}/boutique/commandes/${encodeURIComponent(commande.id)}?slug=royal-shop`,
          {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ statut }),
          },
        ),
    });
  }

  function changerStatutFaso(commande: CommandeFaso) {
    const statut = statutsChoisis[commande.id] ?? "";
    if (!statut || statut === commande.status) return;
    confirmerEcriture({
      titre: `Commande ${commande.id} : passer à « ${LIBELLES_STATUT_COMMANDE_FASO[statut] ?? statut} » ?`,
      description:
        "La commande est renvoyée complète avec ce seul changement de statut ; les montants sont revérifiés au catalogue par le service.",
      libelleConfirmer: "Changer le statut",
      cle: `commande-${commande.id}`,
      defaut: "Le statut de la commande n’a pas pu être changé.",
      succes: `Commande ${commande.id} : nouveau statut « ${LIBELLES_STATUT_COMMANDE_FASO[statut] ?? statut} ».`,
      appel: () =>
        fetchAvecReauthentification(
          `/api/admin/sites/${encodeURIComponent(siteId)}/boutique/commandes/${encodeURIComponent(commande.id)}?slug=faso-mode`,
          {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(corpsCommandeFaso(commande, { status: statut })),
          },
        ),
    });
  }

  function revoirPreuveRoyal(preuve: PreuveRoyal, commande: CommandeRoyal, approuvee: boolean) {
    const motif = (motifs[preuve.id] ?? "").trim();
    if (!approuvee && (motif.length < 5 || motif.length > 500)) {
      setErreur("Un motif de refus de 5 à 500 caractères est requis.");
      return;
    }
    confirmerEcriture({
      titre: approuvee
        ? `Valider la preuve de ${commande.reference} ?`
        : `Refuser la preuve de ${commande.reference} ?`,
      description: approuvee
        ? "La preuve sera validée et la commande confirmée si elle était en attente. Le stock réservé reste engagé."
        : `Motif transmis à la boutique : « ${motif} ». La preuve sera refusée et le stock réservé libéré.`,
      libelleConfirmer: approuvee ? "Valider la preuve" : "Refuser la preuve",
      cle: `preuve-${preuve.id}`,
      defaut: "La preuve n’a pas pu être traitée.",
      succes: approuvee
        ? `Preuve de ${commande.reference} validée.`
        : `Preuve de ${commande.reference} refusée.`,
      appel: () =>
        fetchAvecReauthentification(
          `/api/admin/sites/${encodeURIComponent(siteId)}/boutique/preuves/${encodeURIComponent(preuve.id)}`,
          {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(approuvee ? { statut: "approuvee" } : { statut: "refusee", motifRefus: motif }),
          },
        ),
    });
  }

  function revoirPreuveFaso(commande: CommandeFaso, approuvee: boolean) {
    const motif = (motifs[commande.id] ?? "").trim();
    if (motif.length > 2000) {
      setErreur("La note ne peut pas dépasser 2 000 caractères.");
      return;
    }
    // Construit dans l'appel (moment de l'action), pas au rendu.
    const construirePatch = () => {
      const examen = {
        status: approuvee ? ("approved" as const) : ("rejected" as const),
        ...(motif ? { note: motif } : {}),
        at: new Date().toISOString(),
      };
      return approuvee
        ? {
            paymentProofStatus: "approved",
            status:
              commande.status === "awaiting_payment" || commande.status === "payment_review"
                ? "confirmed"
                : commande.status,
            paymentProofReviews: [...(commande.paymentProofReviews ?? []), examen],
          }
        : {
            paymentProofStatus: "rejected",
            status: "awaiting_payment",
            paymentDeadlineAt: new Date(Date.now() + DELAI_PAIEMENT_FASO_MS).toISOString(),
            paymentProofReviews: [...(commande.paymentProofReviews ?? []), examen],
          };
    };
    confirmerEcriture({
      titre: approuvee ? `Valider la preuve de ${commande.id} ?` : `Refuser la preuve de ${commande.id} ?`,
      description: approuvee
        ? "La preuve sera validée et la commande confirmée si elle attendait le paiement."
        : "La preuve sera refusée, la commande repassera en attente de paiement avec un nouveau délai de 30 minutes.",
      libelleConfirmer: approuvee ? "Valider la preuve" : "Refuser la preuve",
      cle: `preuve-${commande.id}`,
      defaut: "La preuve n’a pas pu être traitée.",
      succes: approuvee ? `Preuve de ${commande.id} validée.` : `Preuve de ${commande.id} refusée.`,
      appel: () =>
        fetchAvecReauthentification(
          `/api/admin/sites/${encodeURIComponent(siteId)}/boutique/commandes/${encodeURIComponent(commande.id)}?slug=faso-mode`,
          {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(corpsCommandeFaso(commande, construirePatch())),
          },
        ),
    });
  }

  return (
    <div className={styles.panneau}>
      <div className={styles.entete}>
        <div>
          <h3 id="fiche-boutique">Boutique</h3>
          <p className="muted">
            {boutique === "royal" ? "Royal Shop" : "FasoMode"} — produits, commandes et preuves, sans quitter
            cette fiche. Les écritures demandent votre code personnel.
          </p>
        </div>
        <button type="button" className={styles.action} disabled={chargement} onClick={() => void charger()}>
          {chargement ? "Lecture…" : "Actualiser"}
        </button>
      </div>

      {erreur ? (
        <p className="notice error" role="alert">
          {erreur}
        </p>
      ) : null}
      {succes ? (
        <p className="notice success" role="status">
          {succes}
        </p>
      ) : null}
      {!peutGerer ? (
        <p className="muted">Lecture seule : les opérations de boutique exigent le droit de gestion des sites.</p>
      ) : null}

      <div className={styles.onglets} role="tablist" aria-label="Sections de la boutique">
        {(["produits", "commandes", "preuves"] as const).map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={onglet === item}
            data-actif={onglet === item ? "true" : undefined}
            onClick={() => setOnglet(item)}>
            {item === "produits" ? "Produits" : item === "commandes" ? "Commandes" : "Preuves"}
          </button>
        ))}
      </div>

      {chargement && !snapshot && boutique === "royal" ? <Squelette lignes={3} /> : null}
      {chargement && boutique === "faso" && produitsFaso.length === 0 ? <Squelette lignes={3} /> : null}

      {onglet === "produits" && boutique === "royal" && !chargement ? (
        produitsRoyal.length === 0 ? (
          <EtatVide titre="Aucun produit dans cette boutique." />
        ) : (
          <ul className={styles.liste}>
            {produitsRoyal.map((produit) => {
              const edition = editions[produit.id];
              if (!edition) return null;
              return (
                <li key={produit.id} className={styles.carte}>
                  <div className={styles.carteEntete}>
                    <strong>{produit.nom}</strong>
                    <Badge ton={produit.statut === "actif" ? "vert" : "neutre"}>{produit.statut}</Badge>
                  </div>
                  <p className="muted">
                    Référence <code>{produit.reference}</code> (lecture seule) · {formaterMontantBoutique(produit.prix)} ·{" "}
                    {nombre(produit.images.length)} image(s) (lecture seule)
                    {produit.categorie ? ` · ${produit.categorie}` : ""}
                  </p>
                  <fieldset disabled={!peutGerer} className={styles.champs}>
                    <label>
                      <span>Nom</span>
                      <input value={edition.titre} onChange={(e) => majEdition(produit.id, { titre: e.target.value })} />
                    </label>
                    <label>
                      <span>Prix (FCFA)</span>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={edition.prix}
                        onChange={(e) => majEdition(produit.id, { prix: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      <span>Statut</span>
                      <select value={edition.statut} onChange={(e) => majEdition(produit.id, { statut: e.target.value })}>
                        <option value="brouillon">Brouillon</option>
                        <option value="actif">Actif</option>
                        <option value="inactif">Inactif</option>
                      </select>
                    </label>
                    <label>
                      <span>Catégorie</span>
                      <select
                        value={edition.categorieId}
                        onChange={(e) => majEdition(produit.id, { categorieId: e.target.value })}>
                        <option value="">Aucune</option>
                        {(snapshot?.categories ?? []).map((categorie) => (
                          <option key={categorie.id} value={categorie.id}>
                            {categorie.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Taille</span>
                      <input value={edition.taille} onChange={(e) => majEdition(produit.id, { taille: e.target.value })} />
                    </label>
                    <label>
                      <span>État</span>
                      <select value={edition.etat} onChange={(e) => majEdition(produit.id, { etat: e.target.value })}>
                        <option value="">Non précisé</option>
                        <option value="neuf">Neuf</option>
                        <option value="excellent">Excellent</option>
                        <option value="tres_bon">Très bon</option>
                        <option value="bon">Bon</option>
                        <option value="occasion">Occasion</option>
                      </select>
                    </label>
                    <label>
                      <span>Description</span>
                      <input
                        value={edition.description}
                        onChange={(e) => majEdition(produit.id, { description: e.target.value })}
                      />
                    </label>
                  </fieldset>
                  <div className={styles.stock}>
                    <span>Stock disponible : <strong>{nombre(edition.stock)}</strong></span>
                    <button
                      type="button"
                      className={styles.actionSecondaire}
                      disabled={!peutGerer || edition.stock <= 0}
                      onClick={() => majEdition(produit.id, { stock: Math.max(0, edition.stock - 1) })}>
                      − 1
                    </button>
                    <button
                      type="button"
                      className={styles.actionSecondaire}
                      disabled={!peutGerer}
                      onClick={() => majEdition(produit.id, { stock: edition.stock + 1 })}>
                      + 1
                    </button>
                    <span className="muted">L’ajustement part avec l’enregistrement (stock absolu).</span>
                  </div>
                  {peutGerer ? (
                    <button
                      type="button"
                      className={styles.action}
                      disabled={actionEnCours === `produit-${produit.id}` || !edition.titre.trim()}
                      onClick={() => sauverProduitRoyal(produit)}>
                      {actionEnCours === `produit-${produit.id}` ? "Enregistrement…" : "Enregistrer le produit"}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {onglet === "produits" && boutique === "faso" && !chargement ? (
        produitsFaso.length === 0 ? (
          <EtatVide titre="Aucun produit FasoMode." />
        ) : (
          <ul className={styles.liste}>
            {produitsFaso.map((produit) => {
              const edition = editions[produit.id];
              if (!edition) return null;
              return (
                <li key={produit.id} className={styles.carte}>
                  <div className={styles.carteEntete}>
                    <strong>{produit.title}</strong>
                    <Badge ton={produit.isActive ? "vert" : "neutre"}>{produit.isActive ? "Actif" : "Inactif"}</Badge>
                  </div>
                  <p className="muted">
                    {produit.type} · {produit.category} · vendus : {nombre(produit.soldCount)} ·{" "}
                    {nombre(produit.images.length)} image(s) (lecture seule)
                  </p>
                  <fieldset disabled={!peutGerer} className={styles.champs}>
                    <label>
                      <span>Titre</span>
                      <input value={edition.titre} onChange={(e) => majEdition(produit.id, { titre: e.target.value })} />
                    </label>
                    <label>
                      <span>Prix (FCFA)</span>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={edition.prix}
                        onChange={(e) => majEdition(produit.id, { prix: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      <span>Description</span>
                      <input
                        value={edition.description}
                        onChange={(e) => majEdition(produit.id, { description: e.target.value })}
                      />
                    </label>
                    <label className={styles.coche}>
                      <input
                        type="checkbox"
                        checked={edition.actif}
                        onChange={(e) => majEdition(produit.id, { actif: e.target.checked })}
                      />
                      <span>Produit actif</span>
                    </label>
                  </fieldset>
                  <div className={styles.stock}>
                    <span>Stock : <strong>{nombre(edition.stock)}</strong></span>
                    <button
                      type="button"
                      className={styles.actionSecondaire}
                      disabled={!peutGerer || edition.stock <= 0}
                      onClick={() => majEdition(produit.id, { stock: Math.max(0, edition.stock - 1) })}>
                      − 1
                    </button>
                    <button
                      type="button"
                      className={styles.actionSecondaire}
                      disabled={!peutGerer}
                      onClick={() => majEdition(produit.id, { stock: edition.stock + 1 })}>
                      + 1
                    </button>
                    <span className="muted">L’ajustement part avec l’enregistrement (quantité absolue).</span>
                  </div>
                  {peutGerer ? (
                    <button
                      type="button"
                      className={styles.action}
                      disabled={actionEnCours === `produit-${produit.id}` || !edition.titre.trim()}
                      onClick={() => sauverProduitFaso(produit)}>
                      {actionEnCours === `produit-${produit.id}` ? "Enregistrement…" : "Enregistrer le produit"}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {onglet === "commandes" && boutique === "royal" && !chargement ? (
        commandesRoyal.length === 0 ? (
          <EtatVide titre="Aucune commande pour le moment." />
        ) : (
          <ul className={styles.liste}>
            {commandesRoyal.map((commande) => {
              const terminee = commande.status === "annulee" || commande.status === "livree";
              const choix = statutsChoisis[commande.id] ?? "";
              return (
                <li key={commande.id} className={styles.carte}>
                  <div className={styles.carteEntete}>
                    <strong>{commande.reference}</strong>
                    <Badge ton={terminee ? "neutre" : "orange"}>
                      {LIBELLES_STATUT_COMMANDE_ROYAL[commande.status] ?? commande.status}
                    </Badge>
                  </div>
                  <p className="muted">
                    {formaterMontantBoutique(commande.total)} dont {formaterMontantBoutique(commande.delivery_fee)} de
                    livraison · {displayDate(commande.created_at)}
                    {commande.customer?.email ? ` · ${commande.customer.email}` : ""}
                    {commande.city?.name ? ` · ${commande.city.name}` : ""}
                  </p>
                  <ul className={styles.lignes}>
                    {commande.items.map((item, index) => (
                      <li key={`${item.product_name}-${index}`}>
                        {item.product_name} × {nombre(item.quantity)} — {formaterMontantBoutique(item.unit_price)}
                      </li>
                    ))}
                  </ul>
                  {peutGerer && !terminee ? (
                    <div className={styles.ligneAction}>
                      <label>
                        <span>Nouveau statut</span>
                        <select
                          value={choix}
                          onChange={(e) => setStatutsChoisis((c) => ({ ...c, [commande.id]: e.target.value }))}
                          aria-label={`Nouveau statut de ${commande.reference}`}>
                          <option value="">Choisir…</option>
                          {STATUTS_COMMANDE_ROYAL.filter((s) => s !== commande.status && s !== "brouillon").map((s) => (
                            <option key={s} value={s}>
                              {LIBELLES_STATUT_COMMANDE_ROYAL[s]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className={styles.action}
                        disabled={!choix || actionEnCours === `commande-${commande.id}`}
                        onClick={() => changerStatutRoyal(commande)}>
                        Changer le statut
                      </button>
                    </div>
                  ) : terminee ? (
                    <p className="muted">Commande terminée : le statut ne peut plus changer.</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {onglet === "commandes" && boutique === "faso" && !chargement ? (
        commandesFaso.length === 0 ? (
          <EtatVide titre="Aucune commande FasoMode." />
        ) : (
          <ul className={styles.liste}>
            {commandesFaso.map((commande) => {
              const transitions = transitionsFasoAutorisees(commande);
              const choix = statutsChoisis[commande.id] ?? "";
              return (
                <li key={commande.id} className={styles.carte}>
                  <div className={styles.carteEntete}>
                    <strong>{commande.id}</strong>
                    <Badge ton="neutre">{LIBELLES_STATUT_COMMANDE_FASO[commande.status] ?? commande.status}</Badge>
                  </div>
                  <p className="muted">
                    {formaterMontantBoutique(commande.total)} · {commande.paymentMethod} · {displayDate(commande.createdAt)}
                    {commande.userPhone ? ` · ${commande.userPhone}` : ""}
                  </p>
                  {peutGerer && transitions.length > 0 ? (
                    <div className={styles.ligneAction}>
                      <label>
                        <span>Nouveau statut</span>
                        <select
                          value={choix}
                          onChange={(e) => setStatutsChoisis((c) => ({ ...c, [commande.id]: e.target.value }))}
                          aria-label={`Nouveau statut de ${commande.id}`}>
                          <option value="">Choisir…</option>
                          {transitions.map((s) => (
                            <option key={s} value={s}>
                              {LIBELLES_STATUT_COMMANDE_FASO[s] ?? s}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className={styles.action}
                        disabled={!choix || actionEnCours === `commande-${commande.id}`}
                        onClick={() => changerStatutFaso(commande)}>
                        Changer le statut
                      </button>
                    </div>
                  ) : (
                    <p className="muted">
                      {peutGerer
                        ? "Aucune transition suivante n’est autorisée depuis ce statut dans l’administration FasoMode."
                        : "Lecture seule : le changement de statut exige le droit de gestion des sites."}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {onglet === "preuves" && boutique === "royal" && !chargement ? (
        preuvesRoyal.length === 0 ? (
          <EtatVide titre="Aucune preuve de paiement reçue." />
        ) : (
          <ul className={styles.liste}>
            {preuvesRoyal.map(({ preuve, commande }) => {
              const lien = urlHttpExterne(preuve.screenshot_url);
              const motif = motifs[preuve.id] ?? "";
              return (
                <li key={preuve.id} className={styles.carte}>
                  <div className={styles.carteEntete}>
                    <strong>Commande {commande.reference}</strong>
                    <Badge ton={preuve.status === "approuvee" ? "vert" : preuve.status === "refusee" ? "rouge" : "orange"}>
                      {preuve.status === "en_attente" ? "En attente" : preuve.status === "approuvee" ? "Validée" : "Refusée"}
                    </Badge>
                  </div>
                  <p className="muted">
                    {preuve.payment_method ?? "Moyen non précisé"} · {formaterMontantBoutique(commande.total)}
                    {preuve.rejection_reason ? ` · motif du refus : ${preuve.rejection_reason}` : ""}
                  </p>
                  {lien ? (
                    <p>
                      <a href={lien} target="_blank" rel="noreferrer noopener">
                        Voir la capture de paiement
                      </a>
                    </p>
                  ) : (
                    <p className="muted">Capture non accessible (lien signé absent ou expiré).</p>
                  )}
                  {peutGerer && preuve.status === "en_attente" ? (
                    <>
                      <label className={styles.motif}>
                        <span>Motif de refus (5 à 500 caractères)</span>
                        <input
                          value={motif}
                          maxLength={500}
                          onChange={(e) => setMotifs((c) => ({ ...c, [preuve.id]: e.target.value }))}
                          placeholder="Ex. : montant illisible sur la capture"
                        />
                      </label>
                      <div className={styles.ligneAction}>
                        <button
                          type="button"
                          className={styles.action}
                          disabled={actionEnCours === `preuve-${preuve.id}`}
                          onClick={() => revoirPreuveRoyal(preuve, commande, true)}>
                          Valider la preuve
                        </button>
                        <button
                          type="button"
                          className={styles.actionSecondaire}
                          disabled={actionEnCours === `preuve-${preuve.id}` || motif.trim().length < 5}
                          onClick={() => revoirPreuveRoyal(preuve, commande, false)}>
                          Refuser la preuve
                        </button>
                      </div>
                    </>
                  ) : preuve.status !== "en_attente" ? (
                    <p className="muted">Preuve déjà traitée : la revue ne peut pas être rejouée.</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {onglet === "preuves" && boutique === "faso" && !chargement ? (
        preuvesFaso.length === 0 ? (
          <EtatVide titre="Aucune preuve FasoMode en attente de vérification." />
        ) : (
          <ul className={styles.liste}>
            {preuvesFaso.map((commande) => {
              const lien = urlHttpExterne(commande.paymentProofUrl);
              const miniature = urlHttpExterne(commande.paymentProofThumbnailUrl);
              const miniatureEnErreur = miniaturesEnErreur[commande.id] === true;
              const motif = motifs[commande.id] ?? "";
              return (
                <li key={commande.id} className={styles.carte}>
                  <div className={styles.carteEntete}>
                    <strong>Commande {commande.id}</strong>
                    <Badge ton="orange">Preuve soumise</Badge>
                  </div>
                  <p className="muted">
                    {commande.paymentMethod} · {formaterMontantBoutique(commande.total)} · {displayDate(commande.createdAt)}
                  </p>
                  {miniature && !miniatureEnErreur ? (
                    <p>
                      <a href={lien ?? miniature} target="_blank" rel="noreferrer noopener">
                        {/* eslint-disable-next-line @next/next/no-img-element -- miniature JPEG distante signee, domaine configure a l'execution */}
                        <img
                          className={styles.miniaturePreuve}
                          src={miniature}
                          alt="Miniature de la capture de paiement"
                          loading="lazy"
                          onError={() => setMiniaturesEnErreur((courantes) => ({ ...courantes, [commande.id]: true }))}
                        />
                      </a>
                    </p>
                  ) : lien && (commande.paymentProofAffichableNavigateur === false || miniatureEnErreur) ? (
                    <p className="muted">
                      Format non affichable ici —{" "}
                      <a href={lien} target="_blank" rel="noreferrer noopener">
                        télécharger pour voir
                      </a>
                    </p>
                  ) : lien ? (
                    <p>
                      <a href={lien} target="_blank" rel="noreferrer noopener">
                        Voir la capture de paiement
                      </a>
                    </p>
                  ) : (
                    <p className="muted">Capture non accessible (lien signé absent).</p>
                  )}
                  {peutGerer ? (
                    <>
                      <label className={styles.motif}>
                        <span>Note ou motif (optionnel)</span>
                        <input
                          value={motif}
                          maxLength={2000}
                          onChange={(e) => setMotifs((c) => ({ ...c, [commande.id]: e.target.value }))}
                          placeholder="Note jointe à l’examen de la preuve"
                        />
                      </label>
                      <div className={styles.ligneAction}>
                        <button
                          type="button"
                          className={styles.action}
                          disabled={actionEnCours === `preuve-${commande.id}`}
                          onClick={() => revoirPreuveFaso(commande, true)}>
                          Valider la preuve
                        </button>
                        <button
                          type="button"
                          className={styles.actionSecondaire}
                          disabled={actionEnCours === `preuve-${commande.id}`}
                          onClick={() => revoirPreuveFaso(commande, false)}>
                          Refuser la preuve
                        </button>
                      </div>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}
    </div>
  );
}
