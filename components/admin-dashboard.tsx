"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type Tenant = { id: string; slug: string; name: string; status: "active" | "suspended"; created_at: string };
type Site = {
  id: string; name: string; tenant_id: string; key_id: string | null;
  template_version: string; last_seen_at: string | null; health_status: string; online: boolean;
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
type Dashboard = {
  admin_email: string; tenants: Tenant[]; sites: Site[]; leads: Lead[]; tickets: Ticket[];
  announcements: Announcement[];
  agency: { settings: AgencySettings; offers: AgencyOffer[] } | null;
  commerce: { tenant_id: string; slug: string; products: number; orders: number }[];
  metrics: { active_tenants: number; live_sites: number; open_leads: number; open_tickets: number };
  billing_configured: boolean;
};
type Tab = "sites" | "commerce" | "support" | "announcements" | "agency";

const tabs: { id: Tab; label: string }[] = [
  { id: "sites", label: "Clients & sites" },
  { id: "commerce", label: "Boutiques" },
  { id: "support", label: "Demandes" },
  { id: "announcements", label: "Annonces" },
  { id: "agency", label: "Paramètres agence" },
];

function displayDate(value: string | null) {
  return value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "Jamais";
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
      </div>
    </div>
  );
}

export function AdminDashboard() {
  const supabase = useMemo(() => getBrowserSupabaseClient(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [tab, setTab] = useState<Tab>("sites");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementBody, setAnnouncementBody] = useState("");
  const [announcementSeverity, setAnnouncementSeverity] = useState<Announcement["severity"]>("info");
  const [offerTitle, setOfferTitle] = useState("");
  const [offerDescription, setOfferDescription] = useState("");

  const loadDashboard = useCallback(async (currentSession: Session) => {
    const response = await fetch("/api/admin", {
      headers: { Authorization: `Bearer ${currentSession.access_token}` },
      cache: "no-store",
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error ?? "Impossible de charger le tableau de bord.");
    setDashboard(result as Dashboard);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (data.session) void loadDashboard(data.session).catch((error: Error) => setNotice(error.message));
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!active) return;
      setSession(newSession);
      if (newSession) {
        void loadDashboard(newSession).catch((error: Error) => setNotice(error.message));
      } else {
        setDashboard(null);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loadDashboard, supabase]);

  async function requestLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return setNotice("Connexion Supabase non configurée.");
    setBusy(true);
    setNotice("");
    const normalizedEmail = email.trim().toLowerCase();
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: { emailRedirectTo: window.location.origin, shouldCreateUser: true },
    });
    setBusy(false);
    if (error) return setNotice("Impossible d’envoyer le lien de connexion. Vérifiez la configuration Auth et réessayez.");
    setPendingEmail(normalizedEmail);
    setNotice("Consultez votre boîte mail puis ouvrez le lien de connexion pour accéder au tableau de bord.");
  }

  async function verifyCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !pendingEmail) return;
    setBusy(true);
    setNotice("");
    const { data, error } = await supabase.auth.verifyOtp({ email: pendingEmail, token: otp.trim(), type: "email" });
    setBusy(false);
    if (error || !data.session) return setNotice("Code invalide ou expiré. Demandez un nouveau lien.");
    setSession(data.session);
    try {
      await loadDashboard(data.session);
      setNotice("");
    } catch (loadError) {
      setNotice(loadError instanceof Error ? loadError.message : "Accès administrateur refusé.");
    }
  }

  async function apiRequest(method: "PATCH" | "POST" | "DELETE", body: Record<string, unknown>) {
    if (!session) return false;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin", {
        method,
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Opération non effectuée.");
      await loadDashboard(session);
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

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setDashboard(null);
    setPendingEmail("");
    setOtp("");
  }

  if (!supabase) {
    return <main className="auth-shell"><section className="auth-card"><p className="eyebrow">MINDGRAPHIXSOLUTION</p><h1>Configuration requise</h1><p className="muted">L’authentification Supabase du tableau de bord n’est pas configurée.</p></section></main>;
  }

  if (!session || !dashboard) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyebrow">MINDGRAPHIXSOLUTION · ESPACE PRIVÉ</p>
          <h1 className="auth-titre">Votre activité, au même endroit.</h1>
          <p className="muted">Connectez-vous avec l’adresse administrateur autorisée. Un lien sécurisé sera envoyé par email.</p>
          {notice && <p className="notice" role="status">{notice}</p>}
          {!pendingEmail ? (
            <form className="stack" onSubmit={requestLogin}>
              <label htmlFor="admin-email">Email administrateur</label>
              <input id="admin-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
              <button disabled={busy} type="submit">{busy ? "Envoi…" : "Recevoir le lien de connexion"}</button>
            </form>
          ) : (
            <form className="stack" onSubmit={verifyCode}>
              <label htmlFor="admin-otp">Code reçu par email</label>
              <input id="admin-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={otp} onChange={(event) => setOtp(event.target.value)} />
              <button disabled={busy || otp.trim().length < 6} type="submit">{busy ? "Vérification…" : "Vérifier le code"}</button>
              <button className="button-secondary" type="button" onClick={() => { setPendingEmail(""); setOtp(""); }}>Changer d’adresse</button>
            </form>
          )}
          <p className="auth-bas">Accès réservé à l’administrateur principal</p>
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
          <div className="panel-heading"><div><h2>Clients et sites</h2><p className="muted">État de liaison, activité récente et accès des boutiques.</p></div><button className="button-secondary" disabled={busy} onClick={() => session && void loadDashboard(session)}>Actualiser</button></div>
          <div className="table-wrap"><table><thead><tr><th>Boutique</th><th>État</th><th>Dernier signal</th><th>Version</th><th>Accès</th></tr></thead><tbody>
            {dashboard.sites.map((site) => {
              const tenant = dashboard.tenants.find((item) => item.id === site.tenant_id);
              return <tr key={site.id}><td><strong>{site.name}</strong><small>{tenant?.name ?? "Client"} · {tenant?.slug ?? ""}</small></td><td><span className={`badge ${site.online ? "good" : "muted-badge"}`}>{site.online ? "En ligne" : "Hors ligne"}</span></td><td>{displayDate(site.last_seen_at)}</td><td>{site.template_version}</td><td><button className="text-button" disabled={busy} onClick={() => { const name = window.prompt("Nom affiché du site", site.name); if (name?.trim()) void apiRequest("PATCH", { kind: "site", id: site.id, name }); }}>Renommer</button></td></tr>;
            })}
            {!dashboard.sites.length && <tr><td colSpan={5}>Aucun site enregistré.</td></tr>}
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
      <footer className="dashboard-footer">MindGraphixSolution · Administration privée</footer>
    </main>
  );
}
