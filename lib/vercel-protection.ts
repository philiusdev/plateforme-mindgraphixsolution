import {
  lireProtectionVercel,
  protectionVercelIdentique,
  type ProtectionVercel,
} from "@/lib/site-public-access";

const VERCEL_API = "https://api.vercel.com";
const DELAI_VERCEL_MS = 8_000;

export type AccesVercel = { token: string; teamId: string | undefined };

type EtatProjetVercel = { id?: unknown; paused?: unknown; ssoProtection?: unknown };

function urlProjetVercel(projectId: string, teamId: string | undefined): URL {
  const url = new URL(`${VERCEL_API}/v9/projects/${encodeURIComponent(projectId)}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

function urlActionPauseVercel(projectId: string, teamId: string | undefined, action: "pause" | "unpause"): URL {
  const url = new URL(`${VERCEL_API}/v1/projects/${encodeURIComponent(projectId)}/${action}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

export async function lireEtatProjetVercel(
  projectId: string,
  acces: AccesVercel,
): Promise<{ paused: boolean; protection: ProtectionVercel | null }> {
  const response = await fetch(urlProjetVercel(projectId, acces.teamId), {
    headers: { Authorization: `Bearer ${acces.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  const projet = await response.json().catch(() => null) as EtatProjetVercel | null;
  if (!response.ok || projet?.id !== projectId || typeof projet.paused !== "boolean") {
    console.error("[mgs-vercel] État du projet impossible à vérifier.", response.status);
    throw new Error("L’état du projet Vercel n’a pas pu être vérifié.");
  }
  const protection = lireProtectionVercel(projet.ssoProtection);
  if (!protection.valide) {
    console.error("[mgs-vercel] Protection du projet illisible.", projectId);
    throw new Error("La configuration de protection Vercel n’a pas pu être sauvegardée.");
  }
  return { paused: projet.paused, protection: protection.protection };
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
  const projet = await response.json().catch(() => null) as { id?: unknown; ssoProtection?: unknown } | null;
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

export async function reglerPauseProjetVercel(
  projectId: string,
  acces: AccesVercel,
  pause: boolean,
): Promise<void> {
  const etatAvant = await lireEtatProjetVercel(projectId, acces);
  if (etatAvant.paused === pause) return;

  const action = pause ? "pause" : "unpause";
  const response = await fetch(urlActionPauseVercel(projectId, acces.teamId, action), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${acces.token}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  await response.body?.cancel();
  if (!response.ok) {
    console.error("[mgs-vercel] Pause du projet refusée.", { action, status: response.status });
    throw new Error(`Vercel a refusé la ${pause ? "mise en pause" : "réactivation"} du projet (HTTP ${response.status}).`);
  }

  const etatConfirme = await lireEtatProjetVercel(projectId, acces);
  if (etatConfirme.paused !== pause) {
    console.error("[mgs-vercel] État de pause non confirmé.", { projectId, pause });
    throw new Error("Vercel n’a pas confirmé le changement d’état du projet.");
  }
}
