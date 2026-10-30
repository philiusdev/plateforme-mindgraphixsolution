import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { sitePossedeEspace, transitionArchiveSite } from "@/lib/site-archive-policy";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  site_id: z.string().uuid(),
  action: z.enum(["archiver", "restaurer"]),
});

/**
 * Desactive ou restaure un site sans supprimer son historique ni ses ressources.
 *
 * La console est la seule porte d'ecriture : chaque transition est controlee
 * cote plateforme, rattachee au tenant reel et journalisee. Les identifiants et
 * les ressources GitHub/Vercel restent intacts pour rendre la restauration
 * reversible.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Site ou action invalide." }, { status: 400 });

  const admin = getAdminClient();
  const { data: site, error: lectureErreur } = await admin
    .from("sites")
    .select("id,tenant_id,archived_at,tenant:tenants!inner(id)")
    .eq("id", parsed.data.site_id)
    .maybeSingle();

  if (lectureErreur) {
    console.error("[mgs-admin-sites] Lecture du rattachement du site impossible.", lectureErreur.message);
    return NextResponse.json({ error: "Le site ne peut pas être vérifié." }, { status: 503 });
  }

  const tenantJoint = Array.isArray(site?.tenant) ? site.tenant[0] : site?.tenant;
  const tenantId = typeof site?.tenant_id === "string" ? site.tenant_id : null;
  const tenantJointId = typeof tenantJoint?.id === "string" ? tenantJoint.id : null;
  if (!site || !sitePossedeEspace(tenantId, tenantJointId)) {
    return NextResponse.json({ error: "Site introuvable ou sans espace client valide." }, { status: 404 });
  }

  const transition = transitionArchiveSite(parsed.data.action, site.archived_at ?? null, new Date().toISOString());
  if (!transition.modifie) {
    return NextResponse.json({ ok: true, archived_at: transition.archivedAt }, { status: 200 });
  }

  let miseAJour = admin
    .from("sites")
    .update({ archived_at: transition.archivedAt })
    .eq("id", site.id)
    .eq("tenant_id", tenantId);
  miseAJour = site.archived_at
    ? miseAJour.not("archived_at", "is", null)
    : miseAJour.is("archived_at", null);

  const { data: modifie, error: miseAJourErreur } = await miseAJour
    .select("id,archived_at")
    .maybeSingle();
  if (miseAJourErreur) {
    console.error("[mgs-admin-sites] Transition d'archivage impossible.", miseAJourErreur.message);
    return NextResponse.json({ error: "L’état du site n’a pas pu être modifié." }, { status: 503 });
  }
  if (!modifie) {
    return NextResponse.json({ error: "L’état du site a changé. Actualisez la liste puis réessayez." }, { status: 409 });
  }

  const action = parsed.data.action === "archiver" ? "site_archive" : "site_restaure";
  await journaliserAction(admin, authorization.email, {
    action,
    cible: "sites",
    cible_id: site.id,
    avant: { archived_at: site.archived_at ?? null },
    apres: { archived_at: modifie.archived_at ?? null },
    detail: { tenant_id: tenantId, ressources_externes_supprimees: false },
  });

  return NextResponse.json({ ok: true, archived_at: modifie.archived_at ?? null });
}
