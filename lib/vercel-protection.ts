import {
  lireProtectionVercel,
  protectionVercelIdentique,
  type ProtectionVercel,
} from "@/lib/site-public-access";

const VERCEL_API = "https://api.vercel.com";
const DELAI_VERCEL_MS = 8_000;

export type AccesVercel = { token: string; teamId: string | undefined };

type ProjetVercel = { id?: unknown; ssoProtection?: unknown; paused?: unknown };

function urlProjetVercel(projectId: string, teamId: string | undefined): URL {
  const url = new URL(`${VERCEL_API}/v9/projects/${encodeURIComponent(projectId)}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

function urlActionProjetVercel(
  projectId: string,
  action: "pause" | "unpause",
  teamId: string | undefined,
): URL {
  const url = new URL(`${VERCEL_API}/v1/projects/${encodeURIComponent(projectId)}/${action}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

export async function lireProtectionProjetVercel(
  projectId: string,
  acces: AccesVercel,
): Promise<ProtectionVercel | null> {
  const response = await fetch(urlProjetVercel(projectId, acces.teamId), {
    headers: { Authorization: `Bearer ${acces.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  const projet = await response.json().catch(() => null) as ProjetVercel | null;
  if (!response.ok || projet?.id !== projectId) {
    console.error("[mgs-vercel] Lecture du projet impossible.", response.status);
    throw new Error("Le projet Vercel n’a pas pu être vérifié.");
  }
  const protection = lireProtectionVercel(projet.ssoProtection);
  if (!protection.valide) {
    console.error("[mgs-vercel] Protection du projet illisible.", projectId);
    throw new Error("La configuration de protection Vercel n’a pas pu être sauvegardée.");
  }
  return protection.protection;
}

export async function reglerProtectionProjetVercel(
  projectId: string,
  acces: AccesVercel,
  protection: ProtectionVercel | null,
): Promise<void> {
  const response = await fetch(urlProjetVercel(projectId, acces.teamId), {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${acces.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ssoProtection: protection }),
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  await response.body?.cancel();
  if (!response.ok) {
    console.error("[mgs-vercel] Modification de la protection impossible.", response.status);
    throw new Error("Vercel n’a pas accepté le changement de protection.");
  }

  const verifiee = await lireProtectionProjetVercel(projectId, acces);
  if (!protectionVercelIdentique(verifiee, protection)) {
    console.error("[mgs-vercel] Protection non confirmée.", projectId);
    throw new Error("Vercel n’a pas confirmé le changement de protection.");
  }
}

export async function retablirProtectionProjetVercel(
  projectId: string,
  acces: AccesVercel,
  protection: ProtectionVercel | null,
): Promise<boolean> {
  try {
    await reglerProtectionProjetVercel(projectId, acces, protection);
    return true;
  } catch (error) {
    console.error("[mgs-vercel] Rétablissement de la protection impossible.", error);
    return false;
  }
}

export async function lireProjetVercelPause(
  projectId: string,
  acces: AccesVercel,
): Promise<boolean> {
  const response = await fetch(urlProjetVercel(projectId, acces.teamId), {
    headers: { Authorization: `Bearer ${acces.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  const projet = await response.json().catch(() => null) as ProjetVercel | null;
  if (!response.ok || projet?.id !== projectId) {
    console.error("[mgs-vercel] Lecture de l’état de pause impossible.", response.status);
    throw new Error("Le projet Vercel n’a pas pu être vérifié.");
  }
  return projet.paused === true;
}

export async function mettreProjetVercelEnPause(
  projectId: string,
  acces: AccesVercel,
): Promise<void> {
  const response = await fetch(urlActionProjetVercel(projectId, "pause", acces.teamId), {
    method: "POST",
    headers: { Authorization: `Bearer ${acces.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  await response.body?.cancel();
  if (!response.ok) {
    console.error("[mgs-vercel] Mise en pause impossible.", response.status);
    throw new Error(response.status === 404 ? "Le projet Vercel est introuvable." : "Vercel n’a pas accepté la mise en pause du projet.");
  }
  if (!(await lireProjetVercelPause(projectId, acces))) {
    throw new Error("Vercel n’a pas confirmé la mise en pause du projet.");
  }
}

export async function reactiverProjetVercel(
  projectId: string,
  acces: AccesVercel,
): Promise<void> {
  const response = await fetch(urlActionProjetVercel(projectId, "unpause", acces.teamId), {
    method: "POST",
    headers: { Authorization: `Bearer ${acces.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  await response.body?.cancel();
  if (!response.ok) {
    console.error("[mgs-vercel] Réactivation impossible.", response.status);
    throw new Error(response.status === 404 ? "Le projet Vercel est introuvable." : "Vercel n’a pas accepté la réactivation du projet.");
  }
  if (await lireProjetVercelPause(projectId, acces)) {
    throw new Error("Vercel n’a pas confirmé la réactivation du projet.");
  }
}
