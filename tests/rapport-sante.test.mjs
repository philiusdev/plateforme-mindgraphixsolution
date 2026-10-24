import assert from "node:assert/strict";
import test from "node:test";

import { calculerScoreSante, construireRapportSante } from "../components/admin/rapport-sante.ts";

test("score de santé : 100% sur plateforme optimale sans ticket ni site injoignable", () => {
  const dashboard = {
    admin_email: "admin@mindgraphix.com",
    admin_role: "owner",
    metrics: {
      active_tenants: 5,
      total_sites: 5,
      live_sites: 5,
      unreachable_sites: 0,
      idle_sites: 0,
      open_leads: 0,
      open_tickets: 0,
    },
    tenants: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    sites: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    leads: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    tickets: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    announcements: [],
    offres: null,
    commerce: [],
    billing: null,
    billing_configured: true,
  };

  const { score, statut } = calculerScoreSante(dashboard);
  assert.equal(score, 100);
  assert.equal(statut, "optimal");

  const rapport = construireRapportSante(dashboard, true, 35);
  assert.equal(rapport.score_sante_pourcentage, 100);
  assert.equal(rapport.reseau.latence_ms, 35);
  assert.equal(rapport.reseau.en_ligne, true);
  assert.equal(rapport.admin.email, "admin@mindgraphix.com");
});

test("score de santé : dégradé en cas de sites injoignables et tickets", () => {
  const dashboard = {
    admin_email: "admin@mindgraphix.com",
    admin_role: "owner",
    metrics: {
      active_tenants: 4,
      total_sites: 4,
      live_sites: 2,
      unreachable_sites: 2,
      idle_sites: 0,
      open_leads: 1,
      open_tickets: 3,
    },
    tenants: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    sites: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    leads: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    tickets: { lignes: [], pagination: { page: 1, taille: 20, total: 0, pages: 1 } },
    announcements: [],
    offres: null,
    commerce: [],
    billing: null,
    billing_configured: false,
  };

  const { score, statut } = calculerScoreSante(dashboard);
  assert.ok(score < 90);
  assert.ok(statut === "degrade" || statut === "critique");
});
