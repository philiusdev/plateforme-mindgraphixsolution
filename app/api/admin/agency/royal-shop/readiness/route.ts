import { NextResponse } from "next/server";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import {
  verifierBoutonAgenceRoyalShop,
  lireDiagnosticRoyalShop,
  verifierPageConnexionRoyalShop,
} from "@/lib/royal-shop-readiness";

const BASE_ROYAL_SHOP = "https://friperie-app.vercel.app";
const DELAI_SONDE_MS = 8_000;
const HEADERS_PRIVES = { "cache-control": "no-store, private" };

function reponseErreur(message: string, status = 502) {
  return NextResponse.json({ error: message }, { status, headers: HEADERS_PRIVES });
}

async function lireTexteBorne(response: Response, limite = 512_000): Promise<string> {
  if (!response.body) return "";
  const lecteur = response.body.getReader();
  const decodeur = new TextDecoder();
  let taille = 0;
  let texte = "";

  try {
    while (taille < limite) {
      const { done, value } = await lecteur.read();
      if (done) {
        texte += decodeur.decode();
        return texte;
      }
      const restant = limite - taille;
      const bloc = value.subarray(0, restant);
      taille += bloc.byteLength;
      texte += decodeur.decode(bloc, { stream: true });
      if (bloc.byteLength < value.byteLength) break;
    }
    return texte + decodeur.decode();
  } finally {
    await lecteur.cancel().catch(() => {});
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) {
    authorization.response.headers.set("cache-control", "no-store, private");
    return authorization.response;
  }

  const debut = Date.now();
  const [reponseSante, reponseConnexion, reponseAccueil] = await Promise.allSettled([
    fetch(`${BASE_ROYAL_SHOP}/api/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_SONDE_MS),
    }),
    fetch(`${BASE_ROYAL_SHOP}/connexion`, {
      cache: "no-store",
      headers: { Accept: "text/html" },
      redirect: "follow",
      signal: AbortSignal.timeout(DELAI_SONDE_MS),
    }),
    fetch(BASE_ROYAL_SHOP, {
      cache: "no-store",
      headers: { Accept: "text/html" },
      redirect: "manual",
      signal: AbortSignal.timeout(DELAI_SONDE_MS),
    }),
  ]);

  if (reponseSante.status === "rejected") {
    console.error("[mgs-admin] Sonde de disponibilité Royal Shop inaccessible.");
    return reponseErreur("La sonde de Royal Shop ne répond pas.");
  }

  let corpsSante: unknown;
  try {
    corpsSante = await reponseSante.value.json();
  } catch {
    return reponseErreur("La sonde de Royal Shop a renvoyé une réponse illisible.");
  }
  const diagnostic = lireDiagnosticRoyalShop(corpsSante, Date.now() - debut);
  if (!diagnostic) {
    console.error("[mgs-admin] Réponse de santé Royal Shop invalide.");
    return reponseErreur("La sonde de Royal Shop a renvoyé un diagnostic invalide.");
  }

  let controleConnexion;
  try {
    controleConnexion = reponseConnexion.status === "fulfilled"
      ? verifierPageConnexionRoyalShop(
          reponseConnexion.value.status,
          await lireTexteBorne(reponseConnexion.value),
        )
      : {
        nom: "Page de connexion",
        ok: false,
        detail: "Impossible de joindre la page de connexion de Royal Shop.",
      };
  } catch {
    controleConnexion = {
      nom: "Page de connexion",
      ok: false,
      detail: "Impossible de lire la réponse de la page de connexion.",
    };
  }
  if (!controleConnexion.ok) {
    console.error("[mgs-admin] La page de connexion Royal Shop est en erreur.");
  }

  let controleBouton;
  try {
    controleBouton = reponseAccueil.status === "fulfilled"
      ? verifierBoutonAgenceRoyalShop(
          reponseAccueil.value.status,
          await lireTexteBorne(reponseAccueil.value),
        )
      : {
        nom: "Bouton Mon agence",
        ok: false,
        detail: "Impossible de joindre la page d’accueil de Royal Shop.",
      };
  } catch {
    controleBouton = {
      nom: "Bouton Mon agence",
      ok: false,
      detail: "Impossible de lire la page d’accueil de Royal Shop.",
    };
  }
  if (!controleBouton.ok) {
    console.error("[mgs-admin] Le contrôle du bouton Mon agence a échoué.");
  }

  const controles = [...diagnostic.controles, controleConnexion, controleBouton];
  const problemes = controles.filter((controle) => !controle.ok);
  const status = diagnostic.status === "indisponible"
    ? "indisponible"
    : problemes.length
      ? "degrade"
      : "ok";
  const resume = problemes.length
    ? `Royal Shop dégradée : ${problemes.map((probleme) => probleme.detail).join(" ")}`
    : diagnostic.resume;

  return NextResponse.json(
    { ...diagnostic, status, resume, duree_ms: Date.now() - debut, controles },
    { headers: HEADERS_PRIVES },
  );
}
