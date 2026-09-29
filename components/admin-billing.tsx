"use client";

import { useState } from "react";

/**
 * Onglet « Facturation ».
 *
 * Deux règlesTENUES dans tout ce fichier :
 *  - aucun montant n'est calculé par le navigateur, il vient de l'API ;
 *  - aucune ecriture directe : tout passe par onAction, cote serveur.
 *
 * Les operations sensibles (resilier, encaisser) demandent confirmation, car
 * elles ne se rattrapent pas d'un clic.
 */

export type PlanFacturation = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  billing_interval: "month" | "year";
  features: string[];
  trial_days: number;
  is_active: boolean;
  sort_order: number;
};

type Abonnement = {
  id: string;
  tenant_id: string;
  status: string;
  provider: string;
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  plan: { code: string; name: string; price_cents: number; currency: string; billing_interval: string } | null;
  tenant: { slug: string; name: string } | null;
};

type Facture = {
  id: string;
  tenant_id: string;
  number: string;
  status: string;
  amount_cents: number;
  currency: string;
  issued_at: string;
  due_at: string | null;
  tenant: { slug: string; name: string } | null;
};

export type Facturation = {
  disponible: boolean;
  situation: { configure: boolean; prestataire: string; message: string } | null;
  reglage: { require_active_subscription: boolean; default_currency: string } | null;
  plans: PlanFacturation[];
  abonnements: Abonnement[];
  factures_impayees: Facture[];
  revenu_mensuel_cents: number;
  total_impaye_cents: number;
};

type Espace = { id: string; name: string };

const LIBELLES: Record<string, string> = {
  trialing: "Essai",
  active: "Actif",
  past_due: "Impayé",
  canceled: "Résilié",
  unpaid: "Non réglé",
  incomplete: "Incomplet",
  draft: "Brouillon",
  open: "Ouverte",
  paid: "Payée",
  void: "Annulée",
  uncollectible: "Irrécouvrable",
};

export function montant(cents: number, devise = "XOF") {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: devise,
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

function date(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value));
}

function aujourdhui() {
  return new Date().toISOString().slice(0, 10);
}

function dansUnMois() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
}

export function AdminBillingPanel({
  billing,
  espaces,
  busy,
  onAction,
}: {
  billing: Facturation;
  espaces: Espace[];
  busy: boolean;
  onAction: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const [espaceId, setEspaceId] = useState("");
  const [planId, setPlanId] = useState("");
  const [grace, setGrace] = useState("0");
  const [debut, setDebut] = useState(aujourdhui());
  const [fin, setFin] = useState(dansUnMois());

  if (!billing.disponible) {
    return (
      <article className="panel">
        <h2>Facturation</h2>
        <p className="notice warning">
          Les tables de facturation ne sont pas lisibles. La migration{" "}
          <code>202609290010_billing.sql</code> doit être appliquée sur la base.
        </p>
      </article>
    );
  }

  const devise = billing.reglage?.default_currency ?? "XOF";
  const offres = billing.plans.filter((p) => p.is_active);
  const nomDe = (id: string) => espaces.find((e) => e.id === id)?.name ?? "Espace";

  return (
    <section className="stack">
      <div className="metrics">
        <article className="metric">
          <p>Revenu mensuel</p>
          <strong>{montant(billing.revenu_mensuel_cents, devise)}</strong>
          <span className="muted">abonnements actifs uniquement</span>
        </article>
        <article className="metric">
          <p>Impayé</p>
          <strong>{montant(billing.total_impaye_cents, devise)}</strong>
          <span className="muted">{billing.factures_impayees.length} facture(s)</span>
        </article>
        <article className="metric">
          <p>Espaces abonnés</p>
          <strong>
            {
              billing.abonnements.filter((a) => a.status === "active" || a.status === "trialing")
                .length
            }
            <span className="muted"> / {espaces.length}</span>
          </strong>
          <span className="muted">abonnements enregistrés</span>
        </article>
      </div>

      <article className="panel">
        <h2>Encaissement</h2>
        <p className="muted">{billing.situation?.message}</p>
        {billing.situation && !billing.situation.configure && (
          <p className="notice">
            Aucun prestataire de paiement n’est branché. Les factures sont
            enregistrées puis réglées à la main. Rien n’est simulé : tant qu’un
            prestataire n’est pas configuré, le système ne dira jamais qu’un
            paiement a abouti.
          </p>
        )}
      </article>

      <article className="panel">
        <h2>Coupure d’accès</h2>
        <p className="muted">
          Tant que ce réglage est désactivé, un espace reste accessible même sans
          abonnement. Activez-le quand vous acceptez qu’un espace non réglé
          perde l’accès à ses données.
        </p>
        <label className="switch">
          <input
            type="checkbox"
            checked={billing.reglage?.require_active_subscription ?? false}
            disabled={busy}
            onChange={(event) =>
              void onAction({
                kind: "billing_settings",
                require_active_subscription: event.target.checked,
              })
            }
          />
          Bloquer l’accès des espaces sans abonnement actif
        </label>
      </article>

      <article className="panel">
        <h2>Abonnements</h2>
        {billing.abonnements.length === 0 ? (
          <p className="muted">Aucun espace n’est encore abonné.</p>
        ) : (
          <ul className="record-list">
            {billing.abonnements.map((a) => (
              <li key={a.id} className="record">
                <div>
                  <strong>{a.tenant?.name ?? nomDe(a.tenant_id)}</strong>
                  <div className="muted">
                    {a.plan ? `${a.plan.name} — ${montant(a.plan.price_cents, a.plan.currency)} / ${a.plan.billing_interval === "year" ? "an" : "mois"}` : "Aucune offre"}{" "}
                    · jusqu’au {date(a.current_period_end)}
                    {a.cancel_at_period_end ? " · résiliation programmée" : ""}
                  </div>
                </div>
                <div className="actions">
                  <span
                    className={
                      a.status === "active"
                        ? "badge good"
                        : a.status === "canceled"
                          ? "muted-badge"
                          : "badge"
                    }
                  >
                    {LIBELLES[a.status] ?? a.status}
                  </span>
                  {a.status !== "active" && a.status !== "trialing" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void onAction({
                          kind: "billing_subscription",
                          id: a.id,
                          status: "active",
                          current_period_end: null,
                        })
                      }
                    >
                      Réactiver
                    </button>
                  )}
                  {a.status !== "canceled" && (
                    <button
                      className="text-button danger"
                      disabled={busy}
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Résilier l’abonnement de ${a.tenant?.name ?? nomDe(a.tenant_id)} ?`,
                          )
                        )
                          return;
                        void onAction({
                          kind: "billing_subscription",
                          id: a.id,
                          status: "canceled",
                          current_period_end: null,
                        });
                      }}
                    >
                      Résilier
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </article>

      <article className="panel">
        <h2>Souscrire un espace</h2>
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const ok = await onAction({
              kind: "billing_subscription",
              tenant_id: espaceId,
              plan_id: planId,
              grace_days: Number(grace) || 0,
              status: "active",
            });
            if (ok) {
              setEspaceId("");
              setPlanId("");
              setGrace("0");
            }
          }}
        >
          <label htmlFor="billing-espace">Espace</label>
          <select
            id="billing-espace"
            required
            value={espaceId}
            onChange={(e) => setEspaceId(e.target.value)}
          >
            <option value="">—</option>
            {espaces.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>

          <label htmlFor="billing-plan">Offre</label>
          <select id="billing-plan" required value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">—</option>
            {offres.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {montant(p.price_cents, p.currency)}
              </option>
            ))}
          </select>

          <label htmlFor="billing-grace">Période de grâce (jours)</label>
          <input
            id="billing-grace"
            type="number"
            min={0}
            max={90}
            value={grace}
            onChange={(e) => setGrace(e.target.value)}
          />
          <p className="muted">
            La grâce prolonge l’accès après échéance, au lieu de le couper
            brutalement.
          </p>
          <button disabled={busy} type="submit">Créer l’abonnement</button>
        </form>
      </article>

      <article className="panel">
        <h2>Émettre une facture</h2>
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            await onAction({
              kind: "billing_invoice",
              tenant_id: espaceId,
              plan_id: planId,
              period_start: debut,
              period_end: fin,
              due_days: 15,
            });
          }}
        >
          <label htmlFor="invoice-espace">Espace</label>
          <select
            id="invoice-espace"
            required
            value={espaceId}
            onChange={(e) => setEspaceId(e.target.value)}
          >
            <option value="">—</option>
            {espaces.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>

          <label htmlFor="invoice-plan">Offre facturée</label>
          <select id="invoice-plan" required value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">—</option>
            {offres.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {montant(p.price_cents, p.currency)}
              </option>
            ))}
          </select>

          <label htmlFor="invoice-debut">Début de période</label>
          <input
            id="invoice-debut"
            type="date"
            required
            value={debut}
            onChange={(e) => setDebut(e.target.value)}
          />
          <label htmlFor="invoice-fin">Fin de période</label>
          <input id="invoice-fin" type="date" required value={fin} onChange={(e) => setFin(e.target.value)} />

          <button disabled={busy} type="submit">Émettre la facture</button>
        </form>
      </article>

      <article className="panel">
        <h2>Offres</h2>
        <p className="muted">
          Montants de départ, à valider. Modifier un prix n’affecte pas les
          factures déjà émises : le prix est recopié sur la facture à l’émission.
        </p>
        <ul className="record-list">
          {billing.plans.map((p) => (
            <li key={p.id} className="record">
              <div>
                <strong>{p.name}</strong>
                <div className="muted">
                  {montant(p.price_cents, p.currency)} / {p.billing_interval === "year" ? "an" : "mois"} ·{" "}
                  {p.trial_days > 0 ? `essai ${p.trial_days} j` : "sans essai"} ·{" "}
                  {p.features.length} avantage(s)
                </div>
              </div>
              {!p.is_active && <span className="muted-badge">Inactive</span>}
            </li>
          ))}
        </ul>
      </article>

      <article className="panel">
        <h2>Factures impayées</h2>
        {billing.factures_impayees.length === 0 ? (
          <p className="muted">Aucune facture en attente.</p>
        ) : (
          <ul className="record-list">
            {billing.factures_impayees.map((f) => (
              <li key={f.id} className="record">
                <div>
                  <strong>{f.number}</strong>
                  <div className="muted">
                    {f.tenant?.name ?? nomDe(f.tenant_id)} · émise le {date(f.issued_at)} ·
                    échéance {date(f.due_at)}
                  </div>
                </div>
                <div className="actions">
                  <span className="badge">{LIBELLES[f.status] ?? f.status}</span>
                  <strong>{montant(f.amount_cents, f.currency)}</strong>
                  <button
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm(`Marquer la facture ${f.number} comme payée ?`))
                        return;
                      await onAction({
                        kind: "billing_invoice",
                        id: f.id,
                        status: "paid",
                        paid_at: new Date().toISOString(),
                      });
                    }}
                  >
                    Marquer payée
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
}
