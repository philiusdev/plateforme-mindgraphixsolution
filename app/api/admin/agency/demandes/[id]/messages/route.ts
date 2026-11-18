import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { chargerDemandeAgent, exigerEspaceAdmin } from "@/lib/agency-requests";
import { journaliserAccesDonnees } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import type { PermissionAdministration } from "@/lib/permissions-administration";

const UUID = z.string().uuid("Identifiant de demande invalide.");
const schemaMessage = z.object({
  contenu: z.string().trim().min(1, "Le message ne peut pas être vide.").max(2000, "Le message est trop long."),
});

type Contexte = { params: Promise<{ id: string }> };
type LigneMessage = {
  id: string;
  auteur: "client" | "agent" | "system";
  contenu: string;
  lu: boolean;
  created_at: string;
};

async function contexteAuthentifie(
  request: NextRequest,
  contexte: Contexte,
  permission: PermissionAdministration,
) {
  const acces = await exigerEspaceAdmin(request, permission);
  if (acces.reponse) return { reponse: acces.reponse } as const;

  const { id } = await contexte.params;
  if (!UUID.safeParse(id).success) {
    return { reponse: NextResponse.json({ error: "Identifiant de demande invalide." }, { status: 400 }) } as const;
  }

  const demande = await chargerDemandeAgent(acces.agent, id);
  if (!demande.ok) {
    return { reponse: NextResponse.json({ error: demande.message }, { status: demande.statut }) } as const;
  }

  return {
    agent: acces.agent,
    id,
    demande: demande.demande,
  } as const;
}

export async function GET(request: NextRequest, contexte: Contexte) {
  const acces = await contexteAuthentifie(request, contexte, "agency.view");
  if ("reponse" in acces) return acces.reponse;

  // Lecture de donnees personnelles : la trace part avant la lecture, elle
  // ne porte ni contenu ni identite, seulement qui / quoi / quelle cible.
  await journaliserAccesDonnees(acces.agent.supabase, acces.agent.email, {
    categorie: "messages",
    cible: "agency_request_messages",
    cibleId: acces.id,
    perimetre: "detail",
  });

  const { data, error } = await acces.agent.supabase
    .from("agency_request_messages")
    .select("id,auteur,contenu,lu,created_at")
    .eq("request_id", acces.id)
    .eq("tenant_id", acces.demande.tenant_id)
    .eq("site_id", acces.demande.site_id)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[mgs-agence] Messages de la demande illisibles.", error.message);
    return NextResponse.json({ error: "Les messages sont momentanément indisponibles." }, { status: 503 });
  }

  const messages = (data ?? []) as LigneMessage[];
  const idsNonLus = messages.filter((message) => message.auteur === "client" && !message.lu).map((message) => message.id);
  const idsNonLusEnsemble = new Set(idsNonLus);
  if (idsNonLus.length > 0) {
    const { error: erreurLecture } = await acces.agent.supabase
      .from("agency_request_messages")
      .update({ lu: true })
      .in("id", idsNonLus)
      .eq("request_id", acces.id)
      .eq("tenant_id", acces.demande.tenant_id)
      .eq("site_id", acces.demande.site_id);
    if (erreurLecture) {
      console.error("[mgs-agence] Statut de lecture des messages non enregistré.", erreurLecture.message);
      return NextResponse.json({ error: "Les messages ont été lus, mais leur statut de lecture n’a pas pu être enregistré." }, { status: 503 });
    }
    for (const message of messages) {
      if (idsNonLusEnsemble.has(message.id)) message.lu = true;
    }
  }

  return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: NextRequest, contexte: Contexte) {
  const acces = await contexteAuthentifie(request, contexte, "agency.manage");
  if ("reponse" in acces) return acces.reponse;
  const reauthentification = await exigerCodePersonnel(request, acces.agent.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaMessage.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Message invalide." }, { status: 422 });
  }

  const { data, error } = await acces.agent.supabase.rpc("agency_request_message_send", {
    p_request_id: acces.id,
    p_tenant_id: acces.demande.tenant_id,
    p_site_id: acces.demande.site_id,
    p_auteur: "agent",
    p_contenu: parsed.data.contenu,
  });

  const message = Array.isArray(data) ? data[0] as LigneMessage | undefined : undefined;
  if (error || !message) {
    console.error("[mgs-agence] Envoi du message impossible.", error?.message);
    return NextResponse.json({ error: "Le message n’a pas pu être envoyé." }, { status: 503 });
  }

  return NextResponse.json(
    { message, suivi_indisponible: false },
    { status: 201, headers: { "Cache-Control": "no-store, private" } },
  );
}
