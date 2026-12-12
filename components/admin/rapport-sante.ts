/**
 * Generation et export du rapport d'etat de sante de la plateforme.
 *
 * Permet a l'exploitant de telecharger un instantane de la sante de la
 * plateforme, de ses metriques et de ses services. Le score n'est calcule
 * que lorsque les metriques necessaires sont presentes : une metrique
 * absente donne un score `null` et un statut « inconnu », jamais un 100
 * par defaut. La liste des sites du rapport ne contient que la page
 * courante des sites affiches a l'ecran, et le rapport le dit.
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
  score_sante_pourcentage: number | null;
  statut_global: "optimal" | "degrade" | "critique" | "inconnu";
  metriques: Dashboard["metrics"];
  facturation_status: {
    configuree: boolean;
    factures_impayees: number | null;
  };
  synthese_sites: {
    /** Perimetre de `liste` : seule la page courante des sites affiches y figure. */
    perimetre: "page courante des sites affichés";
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
  score: number | null;
  statut: "optimal" | "degrade" | "critique" | "inconnu";
} {
  const metriques = dashboard?.metrics;
  const estUnNombre = (valeur: unknown): valeur is number =>
    typeof valeur === "number" && Number.isFinite(valeur);
  // Une metrique necessaire absente rend le score inconnu : jamais 100 par
  // defaut, et aucune deduction forfaitaire sur un compteur non lu.
  if (
    !metriques
    || !estUnNombre(metriques.live_sites)
    || !estUnNombre(metriques.unreachable_sites)
    || !estUnNombre(metriques.open_tickets)
  ) {
    return { score: null, statut: "inconnu" };
  }

  const { live_sites, unreachable_sites, open_tickets } = metriques;
  let points = 100;

  // Deduction si des sites ne repondent pas
  if (unreachable_sites > 0) {
    const total = live_sites + unreachable_sites;
    if (total > 0) {
      const perte = Math.round((unreachable_sites / total) * 50);
      points -= perte;
    } else {
      points -= 30;
    }
  }

  // Deduction si tickets ouverts en nombre
  if (open_tickets > 0) {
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
      : "Non calculable";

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
      perimetre: "page courante des sites affichés",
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
