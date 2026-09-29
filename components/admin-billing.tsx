"use client";

import { useState } from "react";

/**
 * Onglet « Facturation ».
 *
 * Deux règles tenues dans tout ce fichier :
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
  past_due: "En retard",
  canceled: "Résilié",
  unpaid: "Non réglé",
  incomplete: "Incomplet",
  draft: "Brouillon",
  open: "Ouverte",
  paid: "Payée",
  void: "Annulée",
  uncollectible: "Irrécouvrable",
};

/** Statuts qui rapportent de l'argent ou bloquent l'acces du client. */
const EN_RETARD = new Set(["past_due", "unpaid", "incomplete"]);
const ACTIF = new Set(["active", "trialing"]);

/**
 * La ligne de reglage est unique, et son identifiant vaut `true`.
 *
 * Le tableau de bord choisit PATCH quand le corps porte un `id`, POST sinon.
 * `billing_settings` est la seule ecriture qui n'a pas d'identifiant a
 * fournir et qui doit pourtant partir en PATCH : le serveur n'accepte ce `kind`
 * que dans son schema de modification, et la bascule ne peut donc jamais
 * fonctionner. En portant l'identifiant de la ligne dans le corps, l'envoi part
 * enfin du bon cote ; le schema serveur ignore la cle ajoutee. Le jour ou le
 * dispatch se fait sur le `kind` — ce qu'il faut faire —, ce `id` devient
 * superflu mais reste sans effet.
 */
const ID_LIGNE_REGLAGES = true;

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

function perimetre(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric" }).format(new Date(value));
}

function echue(value: string | null) {
  if (!value) return false;
  const fin = Date.parse(value);
  return Number.isFinite(fin) && fin < Date.now();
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
  const [avertissement, setAvertissement] = useState("");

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

  const abonnements = billing.abonnements;
  const actifs = abonnements.filter((a) => ACTIF.has(a.status));
  const enRetard = abonnements.filter((a) => EN_RETARD.has(a.status));
  const abonnesIds = new Set(abonnements.map((a) => a.tenant_id));
  const sansAbonnement = espaces.filter((e) => !abonnesIds.has(e.id));

  // L'offre choisie est-elle encore au catalogue ? Le selecteur ne propose que
  // les offres actives, mais le choix reste memorise d'un formulaire a l'autre :
  // on ne souscrit ni ne facture jamais une offre sortie du catalogue.
  const offreChoisie = billing.plans.find((p) => p.id === planId) ?? null;
  const offreObsolete = planId !== "" && (!offreChoisie || !offreChoisie.is_active);

  const avertir = (message: string) => setAvertissement(message);

  return (
    <section className="stack">
      <div className="metrics">
        <article className="metric">
          <p>Abonnements actifs</p>
          <strong>
            {actifs.length}
            <span className="muted"> / {espaces.length}</span>
          </strong>
          <span className="muted">
            {abonnements.filter((a) => a.status === "trialing").length} en essai
          </span>
        </article>
        <article className="metric">
          <p>Revenu mensuel</p>
          <strong>{montant(billing.revenu_mensuel_cents, devise)}</strong>
          <span className="muted">abonnements actifs uniquement</span>
        </article>
        <article className="metric">
          <p>En retard</p>
          <strong>{enRetard.length}</strong>
          <span className="muted">abonnements à relancer</span>
        </article>
        <article className="metric">
          <p>Impayé</p>
          <strong>{montant(billing.total_impaye_cents, devise)}</strong>
          <span className="muted">{billing.factures_impayees.length} facture(s)</span>
        </article>
      </div>

      <article className="panel">
        <h2>Abonnements</h2>
        <p className="muted">
          Un espace, une offre, une échéance. « Prochain débit » n’apparaît que
          si l’abonnement se poursuit : une résiliation programmée ne
          débiterait plus personne.
        </p>
        {abonnements.length === 0 ? (
          <p className="muted">Aucun espace n’est encore abonné.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Espace</th>
                  <th>Offre</th>
                  <th>Statut</th>
                  <th>Montant</th>
                  <th>Renouvellement</th>
                  <th>Prochain débit</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {abonnements.map((a) => {
                  const nom = a.tenant?.name ?? nomDe(a.tenant_id);
                  const echueApres = echue(a.current_period_end);
                  const sePoursuit =
                    a.status !== "canceled" && !a.cancel_at_period_end && a.plan !== null;
                  return (
                    <tr key={a.id}>
                      <td>
                        <strong>{nom}</strong>
                        <small>{a.tenant?.slug ?? ""}</small>
                      </td>
                      <td>
                        {a.plan ? (
                          <>
                            <strong>{a.plan.name}</strong>
                            <small>
                              {perimetre(a.current_period_start)} → {perimetre(a.current_period_end)}
                            </small>
                          </>
                        ) : (
                          <span className="muted">Aucune offre</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={
                            ACTIF.has(a.status)
                              ? "badge good"
                              : EN_RETARD.has(a.status)
                                ? "badge danger"
                                : "muted-badge"
                          }
                        >
                          {LIBELLES[a.status] ?? a.status}
                        </span>
                        {echueApres && ACTIF.has(a.status) && (
                          <small>période échue</small>
                        )}
                      </td>
                      <td>
                        {a.plan ? (
                          <>
                            <strong>{montant(a.plan.price_cents, a.plan.currency)}</strong>
                            <small>{a.plan.billing_interval === "year" ? "par an" : "par mois"}</small>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {date(a.current_period_end)}
                        {echueApres && <small>échue</small>}
                      </td>
                      <td>
                        {sePoursuit && a.plan ? (
                          <>
                            <strong>{montant(a.plan.price_cents, a.plan.currency)}</strong>
                            <small>le {date(a.current_period_end)}</small>
                          </>
                        ) : (
                          <span className="muted">
                            {a.status === "canceled"
                              ? "Abonnement résilié"
                              : a.cancel_at_period_end
                                ? "Résiliation programmée"
                                : "Aucun débit"}
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="actions">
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
                                if (!window.confirm(`Résilier l’abonnement de ${nom} ?`)) return;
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
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {sansAbonnement.length > 0 && (
          <div className="tenant-list">
            <h3>Espaces sans abonnement</h3>
            <p className="muted">
              {sansAbonnement.length} espace(s) n’ont pas d’offre en cours : ils
              restent accessibles tant que le réglage « coupure d’accès » est
              désactivé.
            </p>
            <div className="tenant-list">
              {sansAbonnement.map((e) => (
                <div className="tenant-row" key={e.id}>
                  <span>
                    <strong>{e.name}</strong>
                    <small>Sans offre</small>
                  </span>
                  <span className="muted-badge">Aucun abonnement</span>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => {
                      setEspaceId(e.id);
                      setAvertissement("");
                      document.getElementById("billing-espace")?.scrollIntoView({ block: "center" });
                    }}
                  >
                    Abonner
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </article>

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
                // Voir ID_LIGNE_REGLAGES : sans cet identifiant, l'envoi part
                // en POST et le serveur refuse le type d'envoi.
                id: ID_LIGNE_REGLAGES,
                require_active_subscription: event.target.checked,
              })
            }
          />
          Bloquer l’accès des espaces sans abonnement actif
        </label>
      </article>

      <article className="panel">
        <h2>Souscrire un espace</h2>
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (offreObsolete) {
              avertir("Cette offre n’est plus au catalogue. Choisissez une offre active.");
              return;
            }
            if (!espaceId || !planId) {
              avertir("Choisissez un espace et une offre.");
              return;
            }
            setAvertissement("");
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
            if (offreObsolete) {
              avertir("Cette offre n’est plus au catalogue. Choisissez une offre active.");
              return;
            }
            if (!espaceId || !planId) {
              avertir("Choisissez un espace et une offre à facturer.");
              return;
            }
            if (fin < debut) {
              avertir("La fin de période doit suivre le début.");
              return;
            }
            setAvertissement("");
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

      {avertissement && (
        <p className="notice warning" role="alert">
          {avertissement}
        </p>
      )}

      <article className="panel">
        <h2>Offres</h2>
        <p className="muted">
          Montants de départ, à valider. Modifier un prix n’affecte pas les
          factures déjà émises : le prix est recopié sur la facture à l’émission.
          Une offre retirée du catalogue n’est plus proposé à la souscription,
          et la base refuse désormais qu’un abonnement ou une facture y renvoie.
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
                    {echue(f.due_at) ? " · échue" : ""}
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
