import { NextResponse } from "next/server";
import { z } from "zod";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { appelMgs, entetesRelayes, recopierCookies } from "@/lib/mgs-api/server";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { ROLES_REGISTRE_DISPONIBLES } from "@/lib/roles-administration";

/**
 * Registre des administrateurs de la plateforme.
 *
 * Le registre, ses invariants (dernier proprietaire, compte fondateur,
 * anciennete, auto-modification) et la journalisation vivent dans `mgs-vps`.
 * La console garde son contrat d'ecran : elle traduit la liste par identifiant
 * de compte en liste par adresse et resout l'adresse avant un retrait ou un
 * changement de role, car l'API identifie un compte par son `userId`.
 *
 * Accorder un acces reste un geste sensible : le code personnel est exige
 * avant le relais, comme sur l'ancienne route Supabase.
 */

const HEADERS_PRIVES = { "cache-control": "no-store, private" };

const schemaAjout = z.object({
  email: z.string({ error: "Adresse invalide." }).trim().toLowerCase().email({ error: "Adresse e-mail invalide." }).max(254, "Adresse e-mail trop longue."),
  role: z.enum(ROLES_REGISTRE_DISPONIBLES, { error: "Rôle inconnu ou non disponible." }),
});

const schemaRetrait = z.object({
  email: z.string({ error: "Adresse invalide." }).trim().toLowerCase().email({ error: "Adresse e-mail invalide." }).max(254, "Adresse e-mail trop longue."),
});

const schemaRole = schemaRetrait.extend({
  role: z.enum(ROLES_REGISTRE_DISPONIBLES, { error: "Rôle inconnu ou non disponible." }),
});

type LigneMgs = {
  userId: string;
  email: string;
  role: string;
  creeLe: string;
  twoFactorEnabled: boolean;
  verrouilleLe: string | null;
  verrouilleJusqua: string | null;
  tentativesEchouees: number;
};

async function messageErreur(resultat: Response): Promise<string> {
  const corps = await resultat.json().catch(() => null);
  if (corps && typeof corps === "object" && "error" in corps) {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
    if (erreur && typeof erreur === "object") {
      const message = (erreur as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return "Le registre des administrateurs est momentanément indisponible.";
}

function reponseJson(corps: unknown, statut: number, source: Response): NextResponse {
  const entetes = new Headers(HEADERS_PRIVES);
  recopierCookies(source.headers, entetes);
  return NextResponse.json(corps, { status: statut, headers: entetes });
}

async function appelRegistre(
  request: Request,
  chemin: string,
  init: { method?: string; body?: string } = {},
): Promise<Response> {
  const entetes = entetesRelayes(request.headers);
  if (init.body === undefined) entetes.delete("content-type");
  else entetes.set("content-type", "application/json");
  return appelMgs(chemin, {
    method: init.method ?? request.method,
    headers: entetes,
    body: init.body,
  });
}

async function lireLignes(request: Request): Promise<LigneMgs[] | Response> {
  let resultat: Response;
  try {
    resultat = await appelRegistre(request, "/v1/admin/platform-admins");
  } catch {
    return NextResponse.json(
      { error: "Le registre des administrateurs est momentanément indisponible." },
      { status: 503, headers: HEADERS_PRIVES },
    );
  }
  if (!resultat.ok) {
    return reponseJson({ error: await messageErreur(resultat) }, resultat.status, resultat);
  }
  const lignes = await resultat.json().catch(() => null);
  if (!Array.isArray(lignes)) {
    return NextResponse.json(
      { error: "Le registre des administrateurs a renvoyé une réponse illisible." },
      { status: 503, headers: HEADERS_PRIVES },
    );
  }
  return lignes as LigneMgs[];
}

function presenter(ligne: LigneMgs) {
  return {
    email: ligne.email,
    role: ligne.role,
    created_at: ligne.creeLe,
    locked_at: ligne.verrouilleLe,
    locked_until: ligne.verrouilleJusqua,
    failed_attempts: ligne.tentativesEchouees,
    two_factor_enabled: ligne.twoFactorEnabled,
  };
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const lignes = await lireLignes(request);
  if (lignes instanceof Response) return lignes;

  const administrateurs = lignes
    .map(presenter)
    .sort((a, b) => a.email.localeCompare(b.email));
  const moi = authorization.email.trim().toLowerCase();

  return NextResponse.json(
    {
      administrateurs,
      roles: ROLES_REGISTRE_DISPONIBLES,
      proprietaires: administrateurs.filter((administrateur) => administrateur.role === "owner").length,
      moiInscritLe:
        administrateurs.find((administrateur) => administrateur.email.toLowerCase() === moi)?.created_at ?? null,
      moi: authorization.email,
    },
    { headers: HEADERS_PRIVES },
  );
}

export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaAjout.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Inscription invalide." },
      { status: 400, headers: HEADERS_PRIVES },
    );
  }

  let resultat: Response;
  try {
    resultat = await appelRegistre(request, "/v1/admin/platform-admins", {
      method: "POST",
      body: JSON.stringify(parsed.data),
    });
  } catch {
    return NextResponse.json(
      { error: "Le registre des administrateurs est momentanément indisponible." },
      { status: 503, headers: HEADERS_PRIVES },
    );
  }
  if (!resultat.ok) {
    return reponseJson({ error: await messageErreur(resultat) }, resultat.status, resultat);
  }

  const corps = await resultat.json().catch(() => null);
  return reponseJson(
    {
      ...(corps && typeof corps === "object" ? corps : {}),
      administrateur: { email: parsed.data.email, role: parsed.data.role },
      compte_auth_pret: true,
    },
    201,
    resultat,
  );
}

export async function DELETE(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaRetrait.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Retrait invalide." },
      { status: 400, headers: HEADERS_PRIVES },
    );
  }

  const lignes = await lireLignes(request);
  if (lignes instanceof Response) return lignes;
  const cible = lignes.find((ligne) => ligne.email.toLowerCase() === parsed.data.email);
  if (!cible) {
    return NextResponse.json(
      { error: "Cette adresse n’est pas au registre." },
      { status: 404, headers: HEADERS_PRIVES },
    );
  }

  let resultat: Response;
  try {
    resultat = await appelRegistre(
      request,
      `/v1/admin/platform-admins/${encodeURIComponent(cible.userId)}`,
      { method: "DELETE" },
    );
  } catch {
    return NextResponse.json(
      { error: "Le registre des administrateurs est momentanément indisponible." },
      { status: 503, headers: HEADERS_PRIVES },
    );
  }
  if (!resultat.ok) {
    return reponseJson({ error: await messageErreur(resultat) }, resultat.status, resultat);
  }

  return reponseJson({ ok: true, retire: parsed.data.email }, 200, resultat);
}

export async function PATCH(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaRole.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Modification de rôle invalide." },
      { status: 400, headers: HEADERS_PRIVES },
    );
  }

  const lignes = await lireLignes(request);
  if (lignes instanceof Response) return lignes;
  const cible = lignes.find((ligne) => ligne.email.toLowerCase() === parsed.data.email);
  if (!cible) {
    return NextResponse.json(
      { error: "Cette adresse n’est pas au registre." },
      { status: 404, headers: HEADERS_PRIVES },
    );
  }

  let resultat: Response;
  try {
    resultat = await appelRegistre(
      request,
      `/v1/admin/platform-admins/${encodeURIComponent(cible.userId)}`,
      { method: "PATCH", body: JSON.stringify({ role: parsed.data.role }) },
    );
  } catch {
    return NextResponse.json(
      { error: "Le registre des administrateurs est momentanément indisponible." },
      { status: 503, headers: HEADERS_PRIVES },
    );
  }
  if (!resultat.ok) {
    return reponseJson({ error: await messageErreur(resultat) }, resultat.status, resultat);
  }

  return reponseJson(
    { ok: true, administrateur: { email: parsed.data.email, role: parsed.data.role } },
    200,
    resultat,
  );
}
