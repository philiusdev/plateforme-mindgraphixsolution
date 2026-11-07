/**
 * Génération et export du rapport d'état de santé de la plateforme.
 *
 * Permet à l'exploitant de télécharger un instantané complet de la santé
 * de la plateforme, de ses métriques et de ses services.
 */

import type { Dashboard, Site } from "./contrat";

export type RapportSantePlateforme = {
  version: "1.0";
  date_iso: string;
  admin: {
    email: string;
    role: string;
  };
  reseau: {
    en_ligne: boolean;
    latence_ms: number | null;
  };
  score_sante_pourcentage: number;
  statut_global: "optimal" | "degrade" | "critique";
  metriques: Dashboard["metrics"];
  facturation_status: {
    configuree: boolean;
    factures_impayees: number | null;
  };
  synthese_sites: {
    total: number;
    joignables: number;
    injoignables: number;
    taux_disponibilite: string;
    liste: {
      id: string;
      nom: string;
      url: string | null;
      type: string;
      joignable: string;
      dernier_appel: string | null;
    }[];
  };
  tickets: {
    ouverts: number | null;
    recents: {
      id: string;
      sujet: string;
      priorite: string;
      statut: string;
      date: string;
    }[];
  };
};

export function calculerScoreSante(dashboard: Dashboard | null): {
  score: number;
  statut: "optimal" | "degrade" | "critique";
} {
  if (!dashboard || !dashboard.metrics) {
    return { score: 100, statut: "optimal" };
  }

  const { live_sites, unreachable_sites, open_tickets } = dashboard.metrics;
  let points = 100;

  // Déduction si des sites ne répondent pas
  if (typeof unreachable_sites === "number" && unreachable_sites > 0) {
    const total = (live_sites ?? 0) + unreachable_sites;
    if (total > 0) {
      const perte = Math.round((unreachable_sites / total) * 50);
      points -= perte;
    } else {
      points -= 30;
    }
  }

  // Déduction si tickets ouverts en nombre
  if (typeof open_tickets === "number" && open_tickets > 0) {
    points -= Math.min(25, open_tickets * 5);
  }

  const scoreFinal = Math.max(0, Math.min(100, points));

  let statut: "optimal" | "degrade" | "critique" = "optimal";
  if (scoreFinal < 60) {
    statut = "critique";
  } else if (scoreFinal < 90) {
    statut = "degrade";
  }

  return { score: scoreFinal, statut };
}

export function construireRapportSante(
  dashboard: Dashboard,
  enLigne: boolean,
  latenceMs: number | null = null,
): RapportSantePlateforme {
  const { score, statut } = calculerScoreSante(dashboard);
  const sitesLignes: Site[] = dashboard.sites?.lignes ?? [];
  const sitesJoignables = sitesLignes.filter((site) => site.joignable === "joignable").length;
  const sitesInjoignables = sitesLignes.filter((site) => site.joignable === "injoignable").length;

  const totalSites = dashboard.metrics?.total_sites ?? sitesLignes.length;
  const tauxDispo =
    totalSites > 0
      ? `${Math.round(((dashboard.metrics?.live_sites ?? sitesJoignables) / totalSites) * 100)}%`
      : "100%";

  return {
    version: "1.0",
    date_iso: new Date().toISOString(),
    admin: {
      email: dashboard.admin_email,
      role: dashboard.admin_role,
    },
    reseau: {
      en_ligne: enLigne,
      latence_ms: latenceMs,
    },
    score_sante_pourcentage: score,
    statut_global: statut,
    metriques: dashboard.metrics,
    facturation_status: {
      configuree: dashboard.billing_configured,
      factures_impayees: dashboard.billing?.factures_impayees_pagination?.total ?? null,
    },
    synthese_sites: {
      total: totalSites,
      joignables: dashboard.metrics?.live_sites ?? sitesJoignables,
      injoignables: dashboard.metrics?.unreachable_sites ?? sitesInjoignables,
      taux_disponibilite: tauxDispo,
      liste: sitesLignes.map((site) => ({
        id: site.id,
        nom: site.name,
        url: site.url,
        type: site.site_type,
        joignable: site.joignable,
        dernier_appel: site.last_seen_at,
      })),
    },
    tickets: {
      ouverts: dashboard.metrics?.open_tickets ?? null,
      recents: (dashboard.tickets?.lignes ?? []).slice(0, 10).map((t) => ({
        id: t.id,
        sujet: t.subject,
        priorite: t.priority,
        statut: t.status,
        date: t.created_at,
      })),
    },
  };
}

export function telechargerRapportSante(rapport: RapportSantePlateforme): void {
  if (typeof window === "undefined") return;
  const contenu = JSON.stringify(rapport, null, 2);
  const blob = new Blob([contenu], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const a = document.createElement("a");
  a.href = url;
  a.download = `rapport-sante-mgs-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
