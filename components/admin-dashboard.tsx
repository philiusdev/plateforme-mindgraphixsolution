"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminBillingPanel, type Facturation } from "./admin-billing";

type Tenant = { id: string; slug: string; name: string; status: "active" | "suspended"; created_at: string };
// `joignable` et `actif` viennent tous deux de l'API, qui execute le test. Le
// navigateur ne recalcule rien : une deuxieme regle ici finirait par diverger de
// celle du serveur, et c'est precisement ce qui faisait dire « hors ligne » a une
// boutique fonctionnelle.
type Site = {
  id: string; name: string; tenant_id: string; key_id: string | null;
  template_version: string; last_seen_at: string | null;
  // Deux mesures distinctes : `joignable` vient d'un test reel de l'adresse
  // publique, `actif` d'un appel recent a l'API. Les confondre faisait
  // announcee hors ligne des boutiques sans visite.
  url: string | null; probed_at: string | null;
  joignable: "joignable" | "injoignable" | "inconnu"; actif: boolean;
};
type Lead = { id: string; name: string; email: string; phone: string | null; message: string; status: string; created_at: string };
type Ticket = {
  id: string; site_id: string; site_name: string; requester_name: string;
  requester_email: string; category: string; subject: string; message: string; status: string; created_at: string;
};
type Announcement = {
  id: string; title: string; body: string; severity: "info" | "warning" | "critical";
  target_site_ids: string[] | null; starts_at: string; ends_at: string | null;
};
type AgencyOffer = {
  id: string; title: string; description: string; whatsapp_message: string;
  active: boolean; display_order: number;
};
type AgencySettings = { name: string; whatsapp: string | null; email: string | null; website: string | null };
type RosterEntry = {
  tenant_id: string; slug: string; tenant_name: string; tenant_status: string;
  user_id: string | null; email: string | null; role: string | null;
  confirmed: boolean | null; joined_at: string | null;
};
type Dashboard = {
  admin_email: string; tenants: Tenant[]; sites: Site[]; leads: Lead[]; tickets: Ticket[];
  announcements: Announcement[];
  agency: { settings: AgencySettings; offers: AgencyOffer[] } | null;
  commerce: { tenant_id: string; slug: string; products: number; orders: number }[];
  admins: RosterEntry[];
  billing: Facturation | null;
  metrics: { active_tenants: number; live_sites: number; open_leads: number; open_tickets: number };
  billing_configured: boolean;
};
type Tab = "sites" | "commerce" | "support" | "announcements" | "agency" | "admins" | "billing";

const tabs: { id: Tab; label: string }[] = [
  { id: "sites", label: "Clients & sites" },
  { id: "commerce", label: "Boutiques" },
  { id: "support", label: "Demandes" },
  { id: "announcements", label: "Annonces" },
  { id: "billing", label: "Facturation" },
  { id: "agency", label: "Paramètres agence" },
  { id: "admins", label: "Administrateurs" },
];

function displayDate(value: string | null) {
  return value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "Jamais";
}

/**
 * Etat d'une boutique, en trois mots et non deux.
 *
 * L'ancien badge disait « hors ligne » pour une boutique qui n'avait pas eu de
 * visite depuis deux heures alors que son site répondait parfaitement. C'est le
 * genre d'etat qui fait perdre confiance dans une console pour rien, et qui
 * finit par ne plus etre lu du tout.
 *
 *   Joignable  l'adresse repond, la boutique est en service.
 *   Sans visite  repond, mais personne ne s'y connecte depuis un moment.
 *   Injoignable  l'adresse ne repond plus. La, c'est une panne.
 *   Inconnu     aucune adresse enregistree : on ne peut pas conclure.
 */
function etatSiteBadge(site: Site) {
  if (site.joignable === "injoignable") return <span className="badge danger">Injoignable</span>;
  if (site.joignable === "inconnu") return <span className="badge muted-badge">Adresse inconnue</span>;
  if (!site.actif) return <span className="badge muted-badge">Sans visite</span>;
  return <span className="badge good">En service</span>;
}

/**
 * Le formulaire porte son propre état, initialisé une seule fois depuis les
 * réglages reçus. Il n'est monté que lorsque l'onglet est ouvert : revenir sur
 * l'onglet recharge donc les valeurs du serveur sans avoir à synchroniser
 * l'affichage via un effet React.
 */
function AgencySettingsCard({ settings, busy, onSave }: { settings: AgencySettings; busy: boolean; onSave: (values: Omit<AgencySettings, "name"> & { name: string }) => Promise<boolean> }) {
  const [name, setName] = useState(settings.name);
  const [whatsapp, setWhatsapp] = useState(settings.whatsapp ?? "");
  const [email, setEmail] = useState(settings.email ?? "");
  const [website, setWebsite] = useState(settings.website ?? "");

  return (
    <article className="panel">
      <h2>Vos coordonnées</h2>
      <p className="muted">Affichées dans l’onglet « Mon agence » de chaque boutique cliente. Un commerçant peut vous écrire en un clic.</p>
      <form className="stack" onSubmit={async (event) => { event.preventDefault(); await onSave({ name, whatsapp, email, website }); }}>
        <label htmlFor="agency-name">Nom de l’agence</label>
        <input id="agency-name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <label htmlFor="agency-whatsapp">WhatsApp (chiffres uniquement, indicatif pays inclus)</label>
        <input id="agency-whatsapp" inputMode="numeric" placeholder="22670123456" value={whatsapp} onChange={(event) => setWhatsapp(event.target.value)} />
        <label htmlFor="agency-email">Email</label>
        <input id="agency-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="agency-website">Site vitrine</label>
        <input id="agency-website" placeholder="https://…" value={website} onChange={(event) => setWebsite(event.target.value)} />
        <button disabled={busy} type="submit">Enregistrer les coordonnées</button>
      </form>
    </article>
  );
}

type AgencyOfferDraft = { title: string; description: string; whatsappMessage: string };

/**
 * Ligne d'offre éditable : les trois textes restent modifiables à tout moment,
 * sans quitter l'onglet. Le bouton « Enregistrer » n'est actif que si quelque
 * chose a réellement changé, pour éviter les écritures inutiles.
 */
function AgencyOfferEditor({
  offer,
  busy,
  isFirst,
  isLast,
  onSave,
  onToggle,
  onMove,
  onDelete,
}: {
  offer: AgencyOffer;
  busy: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSave: (id: string, values: AgencyOfferDraft) => Promise<boolean>;
  onToggle: (offer: AgencyOffer) => Promise<boolean>;
  onMove: (offer: AgencyOffer, offset: number) => Promise<boolean>;
  onDelete: (offer: AgencyOffer) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<AgencyOfferDraft>({
    title: offer.title,
    description: offer.description,
    whatsappMessage: offer.whatsapp_message,
  });
  const [open, setOpen] = useState(false);

  const title = draft.title.trim();
  const description = draft.description.trim();
  const changed = title !== offer.title || description !== offer.description || draft.whatsappMessage !== offer.whatsapp_message;
  const valid = title.length >= 3 && title.length <= 120 && description.length >= 3 && description.length <= 280 && draft.whatsappMessage.length <= 500;

  const update = (patch: Partial<AgencyOfferDraft>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <div className="record">
      <div className="record-title">
        <strong>{offer.title}</strong>
        <span className={`badge ${offer.active ? "good" : "muted-badge"}`}>{offer.active ? "Active" : "Masquée"}</span>
      </div>
      <p>{offer.description}</p>
      <small>Message WhatsApp : {offer.whatsapp_message || "généré automatiquement"}</small>
      {open ? (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!valid) return;
            if (await onSave(offer.id, draft)) setOpen(false);
          }}>
          <label htmlFor={`offer-title-${offer.id}`}>Titre</label>
          <input
            id={`offer-title-${offer.id}`}
            required
            minLength={3}
            maxLength={120}
            value={draft.title}
            onChange={(event) => update({ title: event.target.value })}
          />
          <label htmlFor={`offer-description-${offer.id}`}>Description affichée au commerçant</label>
          <textarea
            id={`offer-description-${offer.id}`}
            required
            minLength={3}
            maxLength={280}
            rows={3}
            value={draft.description}
            onChange={(event) => update({ description: event.target.value })}
          />
          <label htmlFor={`offer-message-${offer.id}`}>Message envoyé sur WhatsApp (laisser vide pour une phrase automatique)</label>
          <textarea
            id={`offer-message-${offer.id}`}
            maxLength={500}
            rows={2}
            value={draft.whatsappMessage}
            onChange={(event) => update({ whatsappMessage: event.target.value })}
          />
          {!valid ? <p className="notice warning">Titre : 3 à 120 caractères. Description : 3 à 280 caractères. Message : 500 caractères maximum.</p> : null}
          <div className="tenant-row">
            <button disabled={busy || !valid || !changed} type="submit">Enregistrer</button>
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft({ title: offer.title, description: offer.description, whatsappMessage: offer.whatsapp_message });
                setOpen(false);
              }}>
              Annuler
            </button>
          </div>
        </form>
      ) : null}
      <div className="actions">
        <button className="text-button" type="button" disabled={busy || isFirst} onClick={() => void onMove(offer, -1)}>↑ Monter</button>
        <button className="text-button" type="button" disabled={busy || isLast} onClick={() => void onMove(offer, 1)}>↓ Descendre</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => void onToggle(offer)}>{offer.active ? "Masquer" : "Afficher"}</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => setOpen((current) => !current)}>{open ? "Fermer" : "Modifier"}</button>
        <button
          className="text-button danger"
          type="button"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Supprimer l’offre « ${offer.title} » ?`)) void onDelete(offer);
          }}>
          Supprimer
        </button>
      </div>    </div>
  );
}

/**
 * Nomination des administrateurs, espace par espace.
 *
 * Deux Portee distinctes, et il ne faut pas les confondre :
 *
 *  - la nomination ci-dessous donne l'acces a UN espace. Elle n'ouvre rien
 *    dans les autres ;
 *  - l'administrateur MGS (vous) garde l'ac partout, par le registre de la
 *    plateforme, et ce registre n'est pas modifiable depuis cet onglet. En
 *    retirer quelqu'un d'ici ne vous retire donc rien.
 */
function AdminPanel({
  rows,
  adminEmail,
  busy,
  onNomme,
  onRetire,
}: {
  rows: RosterEntry[];
  adminEmail: string;
  busy: boolean;
  onNomme: (tenantId: string, email: string, role: "admin" | "customer") => Promise<boolean>;
  onRetire: (tenantId: string, userId: string) => Promise<boolean>;
}) {
  const [email, setEmail] = useState<Record<string, string>>({});
  const [role, setRole] = useState<Record<string, "admin" | "customer">>({});

  // Un espace sans aucun administrateur se signale de lui-meme : la ligne
  // existe, mais vide. Sans cela, un espace sans personne se ferait oublier.
  const espaces = Array.from(
    rows.reduce((acc, row) => acc.set(row.tenant_id, { id: row.tenant_id, slug: row.slug, nom: row.tenant_name, statut: row.tenant_status }), new Map<string, { id: string; slug: string; nom: string; statut: string }>()).values(),
  );

  return (
    <section className="support-grid">
      <article className="panel">
        <h2>Qui peut administrer</h2>
        <p className="muted">
          Vous ({adminEmail}) restez administrateur de tous les espaces, quoi que
          vous retiriez d’ici. Les personnes nommées ici n’accèdent qu’à l’espace
          indiqué.
        </p>
        <p className="notice">
          Nommer quelqu’un qui n’a pas encore de compte en crée un. La personne
          devra ouvrir un lien de connexion une première fois pour l’activer.
        </p>
      </article>

      {espaces.map((espace) => {
        const membres = rows.filter((row) => row.tenant_id === espace.id && row.user_id);
        const key = `${espace.id}|${espace.slug}`;
        return (
          <article className="panel" key={espace.id}>
            <h2>{espace.nom} <span className="badge muted-badge">{membres.length} membre(s)</span></h2>
            {espace.statut !== "active" && <p className="notice warning">Cet espace est suspendu.</p>}

            {membres.length ? (
              <div className="actions" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                {membres.map((membre) => (
                  <div key={membre.user_id!} className="actions" style={{ justifyContent: "space-between" }}>
                    <span>
                      {membre.email}
                      {" · "}
                      {membre.role === "admin" ? "administrateur" : "client"}
                      {membre.confirmed ? "" : " · compte non activé"}
                    </span>
                    <button
                      className="text-button danger"
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Retirer ${membre.email} de ${espace.nom} ?`)) {
                          void onRetire(espace.id, membre.user_id!);
                        }
                      }}>
                      Retirer
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">Personne pour l’instant. L’administrateur MGS reste seul à y accéder.</p>
            )}

            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                const adresse = (email[key] ?? "").trim();
                if (!adresse) return;
                void onNomme(espace.id, adresse, role[key] ?? "admin");
                setEmail((current) => ({ ...current, [key]: "" }));
              }}>
              <label htmlFor={`email-${key}`}>Nommer quelqu’un</label>
              <input
                id={`email-${key}`}
                type="email"
                required
                maxLength={254}
                placeholder="prenom.nom@exemple.com"
                value={email[key] ?? ""}
                onChange={(event) => setEmail((current) => ({ ...current, [key]: event.target.value }))}
              />
              <label htmlFor={`role-${key}`}>Droit</label>
              <select
                id={`role-${key}`}
                value={role[key] ?? "admin"}
                onChange={(event) => setRole((current) => ({ ...current, [key]: event.target.value as "admin" | "customer" }))}>
                <option value="admin">Administrateur de l’espace</option>
                <option value="customer">Client</option>
              </select>
              <button type="submit" disabled={busy}>Nommer</button>
            </form>
          </article>
        );
      })}
    </section>
  );
}

export function AdminDashboard() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [charge, setCharge] = useState(true);
  const [expiree, setExpiree] = useState(false);
  const [tab, setTab] = useState<Tab>("sites");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementBody, setAnnouncementBody] = useState("");
  const [announcementSeverity, setAnnouncementSeverity] = useState<Announcement["severity"]>("info");
  const [offerTitle, setOfferTitle] = useState("");
  const [offerDescription, setOfferDescription] = useState("");

  // La session vit dans un cookie `httpOnly` : le navigateur ne la lit pas et
  // n'a donc aucun jeton a envoyer. `/api/admin` lit le cookie et le navigateur
  // le joint automatiquement a la requete. C'est ce qui rend la session
  // insensible au vol par un script injecte dans la page.
  const loadDashboard = useCallback(async () => {
    const response = await fetch("/api/admin", { cache: "no-store" });
    const result = await response.json().catch(() => null);

    if (response.status === 401) {
      setExpiree(true);
      setDashboard(null);
      return;
    }
    if (!response.ok) throw new Error(result?.error ?? "Impossible de charger le tableau de bord.");
    setExpiree(false);
    setDashboard(result as Dashboard);
  }, []);

  useEffect(() => {
    let active = true;
    // L'appel est encapsule dans une fonction asynchrone : `setState` n'a lieu
    // qu'apres la reponse du reseau, jamais pendant le rendu de l'effet.
    const charger = async () => {
      try {
        await loadDashboard();
      } catch (error) {
        if (active) setNotice(error instanceof Error ? error.message : "Chargement impossible.");
      } finally {
        if (active) setCharge(false);
      }
    };
    void charger();
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  async function apiRequest(method: "PATCH" | "POST" | "DELETE", body: Record<string, unknown>) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 401) {
        setExpiree(true);
        throw new Error("Session expirée. Reconnectez-vous.");
      }
      if (!response.ok) throw new Error(result?.error ?? "Opération non effectuée.");
      await loadDashboard();
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Opération non effectuée.");
      return false;
    } finally {
      setBusy(false);
    }
  }


  async function createAnnouncement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dashboard) return;
    const created = await apiRequest("POST", {
      kind: "announcement",
      title: announcementTitle,
      body: announcementBody,
      severity: announcementSeverity,
      target_site_ids: null,
      ends_at: null,
    });
    if (created) {
      setAnnouncementTitle("");
      setAnnouncementBody("");
    }
  }

  async function createOffer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const created = await apiRequest("POST", {
      kind: "offer",
      title: offerTitle,
      description: offerDescription,
      whatsapp_message: `Bonjour MindGraphixSolution, je souhaite des informations sur « ${offerTitle.trim()} ».`,
    });
    if (created) {
      setOfferTitle("");
      setOfferDescription("");
    }
  }

  async function saveOffer(id: string, values: AgencyOfferDraft) {
    const saved = await apiRequest("PATCH", {
      kind: "offer",
      id,
      title: values.title.trim(),
      description: values.description.trim(),
      whatsapp_message: values.whatsappMessage.trim(),
    });
    if (saved) setNotice("Offre mise à jour. Elle s’affiche déjà dans l’onglet « Mon agence » des boutiques clientes.");
    return saved;
  }

  async function toggleOffer(offer: AgencyOffer) {
    return apiRequest("PATCH", { kind: "offer", id: offer.id, active: !offer.active });
  }

  async function deleteOffer(offer: AgencyOffer) {
    return apiRequest("DELETE", { kind: "offer", id: offer.id });
  }

  async function moveOffer(offer: AgencyOffer, offset: number) {
    const ordered = [...(dashboard?.agency?.offers ?? [])];
    const index = ordered.findIndex((item) => item.id === offer.id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= ordered.length) return false;
    const [moved] = ordered.splice(index, 1);
    ordered.splice(target, 0, moved);
    // Renuméroter toute la liste : un ordre partiel laisserait des doublons
    // d'affichage, car la requête lit les offres triées par display_order.
    let ok = true;
    for (const [position, item] of ordered.entries()) {
      if (item.display_order === position) continue;
      ok = (await apiRequest("PATCH", { kind: "offer", id: item.id, display_order: position })) && ok;
    }
    return ok;
  }

  async function nommerAdmin(tenantId: string, email: string, role: "admin" | "customer") {
    const reussi = await apiRequest("POST", { kind: "site_admin", tenant_id: tenantId, email, role });
    if (reussi) setNotice(`${email} a été nommé sur cet espace.`);
    return reussi;
  }

  async function retirerAdmin(tenantId: string, userId: string) {
    return apiRequest("DELETE", { kind: "site_admin", tenant_id: tenantId, user_id: userId });
  }

  // La session est un cookie `httpOnly` : seule la route serveur peut
  // l'effacer. `replace` et non `push` pour que le bouton « précédent » ne
  // ramene pas au tableau de bord sur une session morte.
  async function signOut() {
    setBusy(true);
    await fetch("/api/admin/deconnexion", { method: "POST" }).catch(() => null);
    window.location.replace("/connexion");
  }

  // La garde porte sur `dashboard` et non sur une combinaison : c'est ce qui
  // permet a TypeScript de savoir que les donnees existent plus bas, sans
  // Nullable sur chaque acces.
  if (!dashboard) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyebrow">MINDGRAPHIXSOLUTION · ESPACE PRIVÉ</p>
          <h1 className="auth-titre">Votre activité, au même endroit.</h1>
          <p className="muted" role="status">
            {expiree
              ? "Votre session a expiré. Demandez un nouveau lien pour reprendre là où vous en étiez."
              : charge
                ? "Chargement du tableau de bord…"
                : "Connexion requise."}
          </p>
          {notice && <p className="notice" role="alert">{notice}</p>}
          {(expiree || !charge) && (
            /* Le formulaire de connexion vit sur sa propre page : `/connexion`.
               Le dupliquer ici obligerait le composant a manipuler la session
               dans le navigateur, ce que le cookie `httpOnly` interdit. */
            <p className="stack">
              <a className="button-secondary" href="/connexion">Recevoir mon lien de connexion</a>
            </p>
          )}
          <p className="auth-bas">Accès réservé à l’administrateur</p>
        </section>
      </main>
    );
  }

  return (
    <main className="dashboard">
      <header className="topbar">
        <div className="topbar-titre">
          <span className="marque-pastille" aria-hidden="true">M</span>
          <div><p className="eyebrow">MINDGRAPHIXSOLUTION</p><h1>Centre de contrôle</h1></div>
        </div>
        <div className="account"><span>{dashboard.admin_email}</span><button className="button-secondary" onClick={signOut}>Déconnexion</button></div>
      </header>
      {notice && <p className="notice" role="status">{notice}</p>}
      <section className="metrics">
        <article className="metric"><span>Clients actifs</span><strong>{dashboard.metrics.active_tenants}</strong></article>
        <article className="metric"><span>Sites en ligne</span><strong>{dashboard.metrics.live_sites}/{dashboard.sites.length}</strong></article>
        <article className="metric"><span>Devis à traiter</span><strong>{dashboard.metrics.open_leads}</strong></article>
        <article className="metric"><span>Tickets ouverts</span><strong>{dashboard.metrics.open_tickets}</strong></article>
      </section>
      {!dashboard.billing_configured && <p className="notice warning">La facturation et les abonnements ne sont pas encore paramétrés dans la base.</p>}
      <nav className="tabs" aria-label="Sections du tableau de bord">
        {tabs.map((item) => <button key={item.id} className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </nav>

      {tab === "sites" && (
        <section className="panel">
          <div className="panel-heading"><div><h2>Clients et sites</h2><p className="muted">État de liaison, activité récente et accès des boutiques.</p></div><button className="button-secondary" disabled={busy} onClick={() => void loadDashboard()}>Actualiser</button></div>
          <div className="table-wrap"><table><thead><tr><th>Boutique</th><th>État</th><th>Adresse publique</th><th>Activité</th><th>Version</th><th>Accès</th></tr></thead><tbody>
            {dashboard.sites.map((site) => {
              const tenant = dashboard.tenants.find((item) => item.id === site.tenant_id);
              return <tr key={site.id}><td><strong>{site.name}</strong><small>{tenant?.name ?? "Client"} · {tenant?.slug ?? ""}</small></td><td>{etatSiteBadge(site)}</td><td>{site.url ? <a href={site.url} target="_blank" rel="noreferrer noopener">{site.url.replace(/^https?:\/\//, "")}</a> : <span className="muted">Adresse inconnue</span>}</td><td title={site.probed_at ? `Dernier test : ${displayDate(site.probed_at)}` : "Jamais testee"}>{site.actif ? "Actif" : "Sans visite"}<small>{displayDate(site.last_seen_at)}</small></td><td>{site.template_version}</td><td><button className="text-button" disabled={busy} onClick={() => { const name = window.prompt("Nom affiché du site", site.name); if (name?.trim()) void apiRequest("PATCH", { kind: "site", id: site.id, name }); }}>Renommer</button></td></tr>;
            })}
            {!dashboard.sites.length && <tr><td colSpan={6}>Aucun site enregistré.</td></tr>}
          </tbody></table></div>
          <div className="tenant-list"><h3>Accès aux clients</h3>{dashboard.tenants.map((tenant) => <div className="tenant-row" key={tenant.id}><span><strong>{tenant.name}</strong><small>{tenant.slug}</small></span><span className={`badge ${tenant.status === "active" ? "good" : "muted-badge"}`}>{tenant.status === "active" ? "Actif" : "Suspendu"}</span><button className="text-button" disabled={busy} onClick={() => void apiRequest("PATCH", { kind: "tenant", id: tenant.id, status: tenant.status === "active" ? "suspended" : "active" })}>{tenant.status === "active" ? "Suspendre" : "Réactiver"}</button></div>)}</div>
        </section>
      )}

      {tab === "commerce" && (
        <section className="panel">
          <div className="panel-heading"><div><h2>Activité des boutiques</h2><p className="muted">Vue consolidée des catalogues et commandes du backend partagé.</p></div></div>
          <div className="commerce-grid">{dashboard.commerce.map((shop) => <article className="commerce-card" key={shop.tenant_id}><p className="eyebrow">{shop.slug}</p><h3>{dashboard.tenants.find((tenant) => tenant.id === shop.tenant_id)?.name ?? shop.slug}</h3><div className="commerce-stats"><span><strong>{shop.products}</strong> produits</span><span><strong>{shop.orders}</strong> commandes</span></div><p className="muted">Pour modifier produits et commandes, utilisez l’administration de la boutique.</p></article>)}</div>
        </section>
      )}

      {tab === "support" && (
        <section className="support-grid">
          <article className="panel"><h2>Devis du site vitrine</h2>{dashboard.leads.map((lead) => <div className="record" key={lead.id}><div className="record-title"><strong>{lead.name}</strong><span className="badge">{lead.status}</span></div><a href={`mailto:${lead.email}`}>{lead.email}</a>{lead.phone && <a className="record-phone" href={`tel:${lead.phone.replace(/[ .-]/g, "")}`}>{lead.phone}</a>}<p>{lead.message}</p><small>{displayDate(lead.created_at)}</small><select value={lead.status} disabled={busy} aria-label={`Statut du devis de ${lead.name}`} onChange={(event) => void apiRequest("PATCH", { kind: "lead", id: lead.id, status: event.target.value })}><option value="nouveau">Nouveau</option><option value="contacte">Contacté</option><option value="termine">Terminé</option></select></div>)}{!dashboard.leads.length && <p className="muted">Aucune demande de devis.</p>}</article>
          <article className="panel"><h2>Tickets clients</h2>{dashboard.tickets.map((ticket) => <div className="record" key={ticket.id}><div className="record-title"><strong>{ticket.subject}</strong><span className="badge">{ticket.status}</span></div><p>{ticket.site_name} · {ticket.category}</p><a href={`mailto:${ticket.requester_email}`}>{ticket.requester_name}</a><p>{ticket.message}</p><small>{displayDate(ticket.created_at)}</small><select value={ticket.status} disabled={busy} aria-label={`Statut du ticket ${ticket.subject}`} onChange={(event) => void apiRequest("PATCH", { kind: "ticket", id: ticket.id, status: event.target.value })}><option value="ouvert">Ouvert</option><option value="en_cours">En cours</option><option value="resolu">Résolu</option></select></div>)}{!dashboard.tickets.length && <p className="muted">Aucun ticket client.</p>}</article>
        </section>
      )}

      {tab === "announcements" && (
        <section className="support-grid">
          <article className="panel"><h2>Publier une annonce</h2><p className="muted">L’annonce sera visible par les deux boutiques connectées.</p><form className="stack" onSubmit={createAnnouncement}><label htmlFor="announcement-title">Titre</label><input id="announcement-title" required minLength={3} maxLength={160} value={announcementTitle} onChange={(event) => setAnnouncementTitle(event.target.value)} /><label htmlFor="announcement-body">Message</label><textarea id="announcement-body" required minLength={3} maxLength={4000} rows={5} value={announcementBody} onChange={(event) => setAnnouncementBody(event.target.value)} /><label htmlFor="announcement-severity">Importance</label><select id="announcement-severity" value={announcementSeverity} onChange={(event) => setAnnouncementSeverity(event.target.value as Announcement["severity"])}><option value="info">Information</option><option value="warning">À surveiller</option><option value="critical">Urgent</option></select><button disabled={busy} type="submit">Publier aux boutiques</button></form></article>
          <article className="panel"><h2>Annonces publiées</h2>{dashboard.announcements.map((announcement) => <div className="record" key={announcement.id}><div className="record-title"><strong>{announcement.title}</strong><span className="badge">{announcement.severity}</span></div><p>{announcement.body}</p><small>{displayDate(announcement.starts_at)}{announcement.ends_at ? ` · Fin ${displayDate(announcement.ends_at)}` : ""}</small><button className="text-button danger" disabled={busy} onClick={() => { if (window.confirm(`Supprimer l’annonce « ${announcement.title} » ?`)) void apiRequest("DELETE", { kind: "announcement", id: announcement.id }); }}>Supprimer</button></div>)}{!dashboard.announcements.length && <p className="muted">Aucune annonce publiée.</p>}</article>
        </section>
      )}
      {tab === "admins" && (
        <AdminPanel
          rows={dashboard.admins ?? []}
          adminEmail={dashboard.admin_email}
          busy={busy}
          onNomme={nommerAdmin}
          onRetire={retirerAdmin}
        />
      )}

      {tab === "billing" && dashboard.billing && (
        <AdminBillingPanel
          billing={dashboard.billing}
          espaces={dashboard.tenants.map((t) => ({ id: t.id, name: t.name }))}
          busy={busy}
          onAction={(body) =>
            // Les kinds de creation n'ont pas d'identifiant ; les modifications
            // en ont un. C'est ce qui distingue POST de PATCH cote serveur.
            apiRequest(body.id ? "PATCH" : "POST", body)
          }
        />
      )}

      {tab === "agency" && (
        <section className="support-grid">
          {!dashboard.agency
            ? <article className="panel"><h2>Paramètres agence</h2><p className="notice warning">Le catalogue de l’agence n’est pas encore disponible. Appliquez la migration <code>agency_catalog</code> pour l’activer.</p></article>
            : <>
              <AgencySettingsCard key={JSON.stringify(dashboard.agency.settings)} settings={dashboard.agency.settings} busy={busy} onSave={async ({ name, whatsapp, email, website }) => { const saved = await apiRequest("PATCH", { kind: "agency", name, whatsapp: whatsapp || null, email: email || null, website: website || null }); if (saved) setNotice("Coordonnées enregistrées. Elles apparaissent dans l’onglet « Mon agence » des boutiques clientes."); return saved; }} />
              <article className="panel"><h2>Ajouter une offre</h2><p className="muted">Apparaît dans « Nos autres services » sur tous les sites clients. Écrivez simplement, comme au commerçant.</p><form className="stack" onSubmit={createOffer}><label htmlFor="offer-title">Titre de l’offre</label><input id="offer-title" required minLength={3} maxLength={120} placeholder="Formation à la gestion de votre site" value={offerTitle} onChange={(event) => setOfferTitle(event.target.value)} /><label htmlFor="offer-description">Description courte</label><textarea id="offer-description" required minLength={3} maxLength={280} rows={3} placeholder="Nous vous expliquons comment ajouter vos produits et vos commandes." value={offerDescription} onChange={(event) => setOfferDescription(event.target.value)} /><button disabled={busy} type="submit">Ajouter l’offre</button></form></article>
              <article className="panel">
                <h2>Offres publiées <span className="badge muted-badge">{dashboard.agency.offers.filter((offer) => offer.active).length} active(s)</span></h2>
                {dashboard.agency.offers.length ? dashboard.agency.offers.map((offer, index) => (
                  <AgencyOfferEditor
                    key={offer.id}
                    offer={offer}
                    busy={busy}
                    isFirst={index === 0}
                    isLast={index === dashboard.agency!.offers.length - 1}
                    onSave={saveOffer}
                    onToggle={toggleOffer}
                    onMove={moveOffer}
                    onDelete={deleteOffer}
                  />
                )) : <p className="muted">Aucune offre pour le moment. Ajoutez-en une pour qu’elle apparaisse sur les sites clients.</p>}
              </article>
            </>}
        </section>
      )}
      <footer className="dashboard-footer">Console d’administration MindGraphixSolution</footer>
    </main>
  );
}
