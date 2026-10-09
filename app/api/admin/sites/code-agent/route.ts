import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import {
  brancheDeveloppementValide,
  cheminSensible,
  cheminValide,
  masquerSecrets,
} from "@/lib/github-source-safety";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  configurationAgentCode,
  creerMessagesAgentCode,
  extrairePropositionCode,
} from "@/services/site-code-agent.mjs";

export const maxDuration = 60;

const TAILLE_CORPS_MAX = 48 * 1024;
const TAILLE_SOURCE_MAX = 24 * 1024;
const REQUETES_PAR_MINUTE = 5;
const fenetresRequetes = new Map<string, number[]>();

const schema = z.object({
  site_id: z.string().uuid(),
  branch: z.string().min(1).max(200),
  path: z.string().min(1).max(1_500),
  task: z.string().trim().min(3).max(2_000),
  content: z.string(),
  consent: z.literal(true),
}).strict();

async function lireCorpsLimite(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > TAILLE_CORPS_MAX) {
      await reader.cancel();
      return null;
    }
    morceaux.push(value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau))),
  );
}

function autoriserCadence(administrateur: string, siteId: string): boolean {
  const cle = `${administrateur}:${siteId}`;
  const maintenant = Date.now();
  const dates = (fenetresRequetes.get(cle) ?? []).filter((date) => maintenant - date < 60_000);
  if (dates.length >= REQUETES_PAR_MINUTE) {
    fenetresRequetes.set(cle, dates);
    return false;
  }
  dates.push(maintenant);
  fenetresRequetes.set(cle, dates);
  return true;
}

async function lireJSONFournisseur(response: Response): Promise<unknown> {
  const annonce = Number(response.headers.get("content-length"));
  const maximum = 256 * 1024;
  if (Number.isFinite(annonce) && annonce > maximum) {
    await response.body?.cancel();
    throw new Error("La reponse du fournisseur depasse la limite autorisee.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Le fournisseur IA a renvoye une reponse vide.");
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > maximum) {
      await reader.cancel();
      throw new Error("La reponse du fournisseur depasse la limite autorisee.");
    }
    morceaux.push(value);
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau))),
  )) as unknown;
}

function verifierDroits(role: "lecture" | "admin" | "superadmin") {
  return roleAutorisePermission(role, "development.edit") &&
    roleAutorisePermission(role, "github.manage");
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (!verifierDroits(authorization.role)) {
    return NextResponse.json({ error: "Accès à l’assistant de code refusé." }, { status: 403 });
  }
  const configuration = configurationAgentCode();
  return NextResponse.json({
    enabled: Boolean(configuration),
    provider: configuration?.fournisseur ?? null,
  }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (!verifierDroits(authorization.role)) {
    return NextResponse.json({ error: "Accès à l’assistant de code refusé." }, { status: 403 });
  }
  const configuration = configurationAgentCode();
  if (!configuration) {
    return NextResponse.json({
      error: "L’assistant IA est désactivé : aucun fournisseur n’est configuré côté serveur. Aucune donnée n’a été transmise.",
    }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  }

  let corps: string | null;
  try {
    corps = await lireCorpsLimite(request);
  } catch {
    return NextResponse.json({ error: "Le corps de la requête n’est pas un texte UTF-8 valide." }, { status: 400 });
  }
  if (corps === null) return NextResponse.json({ error: "La requête dépasse la taille autorisée." }, { status: 413 });

  let value: unknown;
  try {
    value = JSON.parse(corps);
  } catch {
    return NextResponse.json({ error: "Requête JSON invalide." }, { status: 400 });
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) return NextResponse.json({ error: "Demande ou fichier invalide." }, { status: 400 });
  const { site_id: siteId, branch, path, task, content } = parsed.data;

  if (!brancheDeveloppementValide(siteId, branch)) {
    return NextResponse.json({ error: "L’assistant est limité à la branche de développement de ce site." }, { status: 403 });
  }
  if (!cheminValide(path) || cheminSensible(path)) {
    return NextResponse.json({ error: "Ce chemin ne peut pas être transmis à l’assistant." }, { status: 403 });
  }
  if (
    Buffer.byteLength(content, "utf8") > TAILLE_SOURCE_MAX ||
    content.includes("\0") ||
    masquerSecrets(content).masquages > 0 ||
    masquerSecrets(task).masquages > 0
  ) {
    return NextResponse.json({
      error: "Le fichier ou la demande est trop volumineux, binaire ou ressemble à un secret; rien n’a été transmis.",
    }, { status: 422 });
  }
  if (!autoriserCadence(authorization.email, siteId)) {
    return NextResponse.json({ error: "Limite de demandes atteinte; réessayez dans une minute." }, { status: 429 });
  }

  const { data: site, error: siteError } = await getAdminClient()
    .from("sites")
    .select("id")
    .eq("id", siteId)
    .maybeSingle();
  if (siteError) {
    console.error("[mgs-code-agent] Lecture du site impossible.", siteError.message);
    return NextResponse.json({ error: "Le site est momentanément indisponible." }, { status: 503 });
  }
  if (!site) return NextResponse.json({ error: "Site introuvable." }, { status: 404 });

  try {
    await journaliserAction(getAdminClient(), authorization.email, {
      action: "code_source_transmis_fournisseur_ia",
      cible: "sites",
      cible_id: siteId,
      detail: {
        fournisseur: configuration.fournisseur,
        modele: configuration.modele,
        branche: branch,
        chemin: path,
        octets_source: Buffer.byteLength(content, "utf8"),
      },
    });
    const response = await fetch(configuration.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${configuration.cle}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: configuration.modele,
        messages: creerMessagesAgentCode({ path, task, content }),
        temperature: 0.2,
        max_tokens: 12_000,
        response_format: { type: "json_object" },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      console.error("[mgs-code-agent] Le fournisseur a refuse la proposition.", {
        provider: configuration.fournisseur,
        status: response.status,
      });
      return NextResponse.json({
        error: "Le fournisseur IA n’a pas pu produire de proposition. Vérifiez son modèle et son quota.",
      }, { status: 502 });
    }

    const proposal = extrairePropositionCode(await lireJSONFournisseur(response));
    if (!proposal) {
      return NextResponse.json({ error: "La réponse du fournisseur IA n’a pas le format de code attendu." }, { status: 502 });
    }
    if (masquerSecrets(`${proposal.summary}\n${proposal.content}`).masquages > 0) {
      return NextResponse.json({
        error: "La proposition ressemble à un secret et a été bloquée. Aucun changement n’a été appliqué.",
      }, { status: 422 });
    }

    return NextResponse.json({
      summary: proposal.summary,
      content: proposal.content,
      provider: configuration.fournisseur,
    }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (cause) {
    console.error("[mgs-code-agent] Échec de la demande au fournisseur IA.", cause);
    return NextResponse.json({
      error: "L’assistant IA est momentanément indisponible. Aucun changement n’a été appliqué.",
    }, { status: 503 });
  }
}
