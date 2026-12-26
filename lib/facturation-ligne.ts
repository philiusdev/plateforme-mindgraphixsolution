/**
 * Lecture d'un resume de facturation renvoye par l'API sur une ligne de liste.
 *
 * Le resume est `null` quand l'appelant n'a pas `billing.view` ou que
 * l'ancien backend ne le fournit pas : on n'invente alors aucun statut.
 */

import { decrireStatutAbonnement, formaterMontant } from "./agency-shared-contract.ts";

export type ResumeFacturation = {
  subscription_status: string;
  plan_name: string | null;
  current_period_end: string | null;
  unpaid_invoices_count: number;
  unpaid_invoices_amount_cents: number;
};

export type TonFacturation = "vert" | "orange" | "rouge" | "neutre" | "bleu";

export type LigneFacturation = {
  libelle: string;
  ton: TonFacturation;
  plan: string | null;
  echeance: string | null;
  impayes: { nombre: number; montantCents: number; libelle: string } | null;
};

const TONS: Record<string, TonFacturation> = {
  active: "vert",
  trialing: "bleu",
  past_due: "orange",
  unpaid: "rouge",
  incomplete: "orange",
  canceled: "neutre",
};

function formaterEcheance(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function decrireFacturation(resume: ResumeFacturation | null | undefined): LigneFacturation | null {
  if (!resume || typeof resume !== "object") return null;
  const statut = typeof resume.subscription_status === "string" ? resume.subscription_status.trim().toLowerCase() : "";
  const sansAbonnement = statut === "" || statut === "none";
  const libelle = sansAbonnement ? "Aucun abonnement" : decrireStatutAbonnement(statut);
  const brut = sansAbonnement ? "neutre" : (TONS[statut] ?? "neutre");
  const plan = typeof resume.plan_name === "string" && resume.plan_name.trim() ? resume.plan_name.trim() : null;
  const echeance = formaterEcheance(typeof resume.current_period_end === "string" ? resume.current_period_end.trim() : null);
  const nombre = Number.isFinite(resume.unpaid_invoices_count)
    ? Math.max(0, Math.trunc(resume.unpaid_invoices_count))
    : 0;
  const montantCents = Number.isFinite(resume.unpaid_invoices_amount_cents)
    ? Math.max(0, Math.trunc(resume.unpaid_invoices_amount_cents))
    : 0;
  const impayes = nombre > 0
    ? {
        nombre,
        montantCents,
        libelle: `${nombre} facture${nombre > 1 ? "s" : ""} impayée${nombre > 1 ? "s" : ""} · ${formaterMontant(montantCents)}`,
      }
    : null;
  // Un abonnement actif qui porte des factures impayees reste un risque a voir.
  const ton: TonFacturation = impayes && (brut === "vert" || brut === "neutre") ? "orange" : brut;
  return { libelle, ton, plan, echeance, impayes };
}
