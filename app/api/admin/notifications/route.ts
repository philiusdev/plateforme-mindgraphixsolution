import { NextResponse } from "next/server";
import { z } from "zod";

import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";
import { formaterMontant } from "@/lib/agency-shared-contract";
import { getAdminClient } from "@/lib/supabase-admin";
import { DUREE_VALIDITE_PROBE_MS } from "@/lib/site-availability";

type OngletNotification = "support" | "billing" | "sites" | "registre";
type CategorieNotification = "support" | "billing" | "development" | "security";

type Notification = {
  key: string;
  category: CategorieNotification;
  title: string;
  detail: string;
  occurred_at: string;
  tab: OngletNotification;
};

type Preferences = {
  support: boolean;
  billing: boolean;
  development: boolean;
};

const modificationSchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({
    preferences: z.object({
      support: z.boolean(),
      billing: z.boolean(),
      development: z.boolean(),
    }),
  }),
  z.object({
    keys: z.array(z.string().trim().min(1).max(300)).min(1).max(150),
  }),
]);

function migrationAbsente(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

async function lireAlertes(role: NiveauAdministration, email: string): Promise<Notification[] | null> {
  const admin = getAdminClient();
  const maintenant = new Date().toISOString();
  const requetes: Promise<void>[] = [];
  const alertes: Notification[] = [];
  let erreurSource: { source: string; code?: string } | null = null;

  if (roleAutorisePermission(role, "support.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("tickets")
        .select("id,subject,created_at,priority,site:sites(name)")
        .in("status", ["ouvert", "en_cours"])
        .in("priority", ["urgent", "high"])
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) {
        erreurSource = { source: "tickets", code: error.code };
        return;
      }
      for (const ticket of data ?? []) {
        const site = Array.isArray(ticket.site) ? ticket.site[0] : ticket.site;
        alertes.push({
          key: `ticket:${ticket.id}:${ticket.created_at}`,
          category: "support",
          title: ticket.priority === "urgent" ? "Ticket urgent" : "Ticket prioritaire",
          detail: `${ticket.subject} · ${site?.name ?? "Site client"}`,
          occurred_at: ticket.created_at,
          tab: "support",
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "billing.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("billing_invoices")
        .select("id,number,due_at,amount_cents,currency,tenant:tenants(name)")
        .in("status", ["open", "uncollectible"])
        .not("due_at", "is", null)
        .lt("due_at", maintenant)
        .order("due_at", { ascending: true })
        .limit(50);
      if (error) {
        erreurSource = { source: "factures", code: error.code };
        return;
      }
      for (const invoice of data ?? []) {
        if (!invoice.due_at) continue;
        const tenant = Array.isArray(invoice.tenant) ? invoice.tenant[0] : invoice.tenant;
        alertes.push({
          key: `invoice:${invoice.id}:${invoice.due_at}`,
          category: "billing",
          title: "Facture échue",
          detail: `${invoice.number} · ${tenant?.name ?? "Espace client"} · ${formaterMontant(invoice.amount_cents, invoice.currency)}`,
          occurred_at: invoice.due_at,
          tab: "billing",
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "vercel.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("sites")
        .select("id,name,deployment_id,deployment_updated_at")
        .eq("deployment_status", "error")
        .order("deployment_updated_at", { ascending: false, nullsFirst: false })
        .limit(50);
      if (error) {
        erreurSource = { source: "déploiements", code: error.code };
        return;
      }
      for (const site of data ?? []) {
        alertes.push({
          key: `deployment:${site.id}:${site.deployment_id ?? site.deployment_updated_at ?? "error"}`,
          category: "development",
          title: "Déploiement en échec",
          detail: site.name,
          occurred_at: site.deployment_updated_at ?? maintenant,
          tab: "sites",
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "sites.view")) {
    requetes.push((async () => {
      const aujourdHui = new Date().toISOString().slice(0, 10);
      const limiteProche = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const [expirees, prochaines, injoignables] = await Promise.all([
        admin
          .from("sites")
          .select("id,name,domain_expires_at")
          .lt("domain_expires_at", aujourdHui)
          .order("domain_expires_at", { ascending: false })
          .limit(25),
        admin
          .from("sites")
          .select("id,name,domain_expires_at")
          .gte("domain_expires_at", aujourdHui)
          .lte("domain_expires_at", limiteProche)
          .order("domain_expires_at", { ascending: true })
          .limit(25),
        admin
          .from("sites")
          .select("id,name,probed_at")
          .not("url", "is", null)
          .not("probed_at", "is", null)
          .eq("reachable", false)
          .is("archived_at", null)
          .order("probed_at", { ascending: false })
          .limit(50),
      ]);
      if (expirees.error || prochaines.error || injoignables.error) {
        const error = expirees.error ?? prochaines.error ?? injoignables.error;
        erreurSource = { source: "disponibilité et échéances des sites", code: error?.code };
        return;
      }
      const domaines = [...(expirees.data ?? []), ...(prochaines.data ?? [])];
      for (const site of domaines) {
        if (!site.domain_expires_at) continue;
        const dateLisible = new Intl.DateTimeFormat("fr-FR", {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(new Date(`${site.domain_expires_at}T00:00:00Z`));
        alertes.push({
          key: `domain:${site.id}:${site.domain_expires_at}`,
          category: "development",
          title: site.domain_expires_at < aujourdHui ? "Domaine expiré" : "Renouvellement du domaine à prévoir",
          detail: `${site.name} · échéance le ${dateLisible}`,
          occurred_at: `${site.domain_expires_at}T12:00:00.000Z`,
          tab: "sites",
        });
      }
      for (const site of injoignables.data ?? []) {
        if (!site.probed_at) continue;
        const ageSonde = Date.now() - Date.parse(site.probed_at);
        const sondePerimee = !Number.isFinite(ageSonde) || ageSonde > DUREE_VALIDITE_PROBE_MS;
        const testLisible = new Intl.DateTimeFormat("fr-FR", {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(site.probed_at));
        alertes.push({
          // Une cle stable evite de recreer une alerte non lue a chaque sonde
          // tant que le meme site reste injoignable.
          key: `site-unreachable:${site.id}`,
          category: "development",
          title: sondePerimee ? "Disponibilité à recontrôler" : "Site injoignable",
          detail: sondePerimee
            ? `${site.name} · dernière mesure le ${testLisible} (état ancien)`
            : `${site.name} · dernier test le ${testLisible}`,
          occurred_at: site.probed_at,
          tab: "sites",
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "platform_admins.manage")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("admin_security_events")
        .select("id,admin_email,event_type,occurred_at,ip_hash,user_agent")
        .eq("event_type", "account_locked")
        .order("occurred_at", { ascending: false })
        .limit(100);
      if (error) {
        erreurSource = { source: "sécurité des administrateurs", code: error.code };
        return;
      }
      for (const evenement of data ?? []) {
        if (evenement.admin_email === email) continue;
        const empreinteIp = typeof evenement.ip_hash === "string"
          ? ` · IP empreinte ${evenement.ip_hash.slice(0, 12)}`
          : "";
        const agent = typeof evenement.user_agent === "string"
          ? evenement.user_agent.replace(/\s+/g, " ").trim().slice(0, 100)
          : "";
        alertes.push({
          key: `security-lock:${evenement.id}`,
          category: "security",
          title: "Compte administrateur verrouillé",
          detail: `${evenement.admin_email} · 3 codes incorrects${empreinteIp}${agent ? ` · ${agent}` : ""}`,
          occurred_at: evenement.occurred_at,
          tab: "registre",
        });
      }
    })());
  }

  await Promise.all(requetes);
  if (erreurSource) {
    console.error("[mgs-notifications] Source d’alertes indisponible.", erreurSource);
    return null;
  }

  return alertes.sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
}

function erreurNonConfiguree() {
  return NextResponse.json(
    {
      code: "NOTIFICATIONS_NON_CONFIGUREES",
      error: "Le centre de notifications nécessite la migration 202610180007, qui n’a pas été appliquée.",
    },
    { status: 503 },
  );
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const alertes = await lireAlertes(authorization.role, authorization.email);
  if (!alertes) {
    return NextResponse.json({ error: "Les alertes ne peuvent pas être chargées." }, { status: 503 });
  }

  const admin = getAdminClient();
  const { data: preferencesLues, error: erreurPreferences } = await admin
    .from("admin_notification_preferences")
    .select("support_enabled,billing_enabled,development_enabled")
    .eq("admin_email", authorization.email)
    .maybeSingle();
  if (erreurPreferences) {
    if (migrationAbsente(erreurPreferences.code)) return erreurNonConfiguree();
    console.error("[mgs-notifications] Préférences illisibles.", { code: erreurPreferences.code });
    return NextResponse.json({ error: "Les préférences de notifications sont momentanément indisponibles." }, { status: 503 });
  }
  const preferences: Preferences = {
    support: preferencesLues?.support_enabled ?? true,
    billing: preferencesLues?.billing_enabled ?? true,
    development: preferencesLues?.development_enabled ?? true,
  };
  const alertesVisibles = alertes.filter((alerte) =>
    alerte.category === "security" || preferences[alerte.category]);
  const cles = alertesVisibles.map((alerte) => alerte.key);
  let lus: { notification_key: string; read_at: string }[] = [];
  if (cles.length) {
    const { data, error } = await admin
      .from("admin_notification_state")
      .select("notification_key,read_at")
      .eq("admin_email", authorization.email)
      .in("notification_key", cles);
    if (error) {
      if (migrationAbsente(error.code)) return erreurNonConfiguree();
      console.error("[mgs-notifications] Etat de lecture indisponible.", { code: error.code });
      return NextResponse.json({ error: "L’état des notifications est momentanément indisponible." }, { status: 503 });
    }
    lus = data ?? [];
  } else {
    const { error } = await admin
      .from("admin_notification_state")
      .select("notification_key")
      .eq("admin_email", authorization.email)
      .limit(1);
    if (error) {
      if (migrationAbsente(error.code)) return erreurNonConfiguree();
      console.error("[mgs-notifications] Etat de lecture indisponible.", { code: error.code });
      return NextResponse.json({ error: "L’état des notifications est momentanément indisponible." }, { status: 503 });
    }
  }

  const etatsLus = new Map(lus.map((ligne) => [ligne.notification_key, ligne.read_at]));
  const notifications = alertesVisibles.map((alerte) => ({
    ...alerte,
    read_at: etatsLus.get(alerte.key) ?? null,
  }));
  return NextResponse.json({
    notifications,
    unread_count: notifications.filter((notification) => !notification.read_at).length,
    preferences,
    generated_at: new Date().toISOString(),
  });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const confirmation = await exigerCodePersonnel(request, authorization.email);
  if (confirmation) return confirmation;

  const payload = modificationSchema.safeParse(await request.json().catch(() => null));
  if (!payload.success) {
    return NextResponse.json({ error: "La demande de lecture des notifications est invalide." }, { status: 400 });
  }
  if ("preferences" in payload.data) {
    const preferences = payload.data.preferences;
    const { error } = await getAdminClient()
      .from("admin_notification_preferences")
      .upsert({
        admin_email: authorization.email,
        support_enabled: preferences.support,
        billing_enabled: preferences.billing,
        development_enabled: preferences.development,
        updated_at: new Date().toISOString(),
      }, { onConflict: "admin_email" });
    if (error) {
      if (migrationAbsente(error.code)) return erreurNonConfiguree();
      console.error("[mgs-notifications] Préférences non enregistrées.", { code: error.code });
      return NextResponse.json({ error: "Les préférences n’ont pas pu être enregistrées." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, preferences });
  }

  const alertes = await lireAlertes(authorization.role, authorization.email);
  if (!alertes) {
    return NextResponse.json({ error: "Les alertes ne peuvent pas être chargées." }, { status: 503 });
  }
  const alertesParCle = new Map(alertes.map((alerte) => [alerte.key, alerte]));
  const cles = "all" in payload.data
    ? alertes.map((alerte) => alerte.key)
    : payload.data.keys;
  if (cles.some((cle) => !alertesParCle.has(cle))) {
    return NextResponse.json({ error: "Une ou plusieurs notifications ne sont plus disponibles." }, { status: 409 });
  }
  if (!cles.length) return NextResponse.json({ ok: true, read_at: null });

  const readAt = new Date().toISOString();
  const { error } = await getAdminClient()
    .from("admin_notification_state")
    .upsert(
      cles.map((notification_key) => ({
        admin_email: authorization.email,
        notification_key,
        read_at: readAt,
      })),
      { onConflict: "admin_email,notification_key" },
    );
  if (error) {
    if (migrationAbsente(error.code)) return erreurNonConfiguree();
    console.error("[mgs-notifications] Mise à jour de lecture impossible.", { code: error.code });
    return NextResponse.json({ error: "Les notifications n’ont pas pu être marquées comme lues." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, read_at: readAt });
}
