import {
  lireDiagnosticRoyalShop,
  verifierBoutonAgenceRoyalShop,
} from "./royal-shop-readiness.ts";

export type ControleSondeSite = {
  nom: string;
  ok: boolean | null;
  detail: string;
  type: "controle" | "information";
};

export type ResultatSondeSite = {
  controles: ControleSondeSite[];
  statut: "ok" | "degrade" | "inconnu";
};

const TYPES_SITE = new Set(["boutique", "vitrine", "application", "custom"]);

export function verifierBoutonAgencePourSite(
  siteType: string,
  siteName: string,
  siteUrl: string | null,
  page: { status: number; body: string } | null,
): ControleSondeSite | null {
  if (siteType !== "boutique") return null;

  let urlRoyalShop = false;
  if (siteUrl) {
    try {
      urlRoyalShop = new URL(siteUrl).hostname === "friperie-app.vercel.app";
    } catch {
      urlRoyalShop = false;
    }
  }
  if (!urlRoyalShop && siteName.trim().toLocaleLowerCase("fr-FR") !== "royal shop") {
    return null;
  }

  if (!page) {
    return {
      nom: "Bouton Mon agence",
      ok: false,
      detail: "Impossible de vérifier le bouton : la page d’accueil ne répond pas.",
      type: "controle",
    };
  }

  return {
    ...verifierBoutonAgenceRoyalShop(page.status, page.body),
    type: "controle",
  };
}

function controleInformation(detail: string): ControleSondeSite {
  return {
    nom: "Sonde applicative",
    ok: null,
    detail,
    type: "information",
  };
}

export function diagnostiquerSondeSite(
  siteType: string,
  reponse: { status: number; body: string } | null,
): ResultatSondeSite {
  if (!reponse) {
    return {
      controles: [{
        nom: "Sonde applicative",
        ok: false,
        detail: "La route /api/health ne répond pas.",
        type: "controle",
      }],
      statut: "degrade",
    };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(reponse.body);
  } catch {
    const corps = reponse.body.trimStart();
    if (
      reponse.status === 404 ||
      (reponse.status >= 200 && reponse.status < 300 && /^<!doctype html|^<html/i.test(corps))
    ) {
      return {
        controles: [
          controleInformation(
            "La page répond, mais /api/health ne fournit pas de sonde JSON. Le modèle de ce site ne publie pas encore le diagnostic applicatif MGS.",
          ),
        ],
        statut: "inconnu",
      };
    }
    return {
      controles: [{
        nom: "Sonde applicative",
        ok: false,
        detail: `La route /api/health renvoie une réponse illisible (HTTP ${reponse.status}).`,
        type: "controle",
      }],
      statut: "degrade",
    };
  }

  if (payload && typeof payload === "object" && "service" in payload && payload.service === "royal-shop") {
    const legacy = siteType === "boutique" ? lireDiagnosticRoyalShop(payload, 0) : null;
    if (legacy) {
      return {
        controles: [
          controleInformation(
            "Le diagnostic métier historique de Royal Shop est reconnu. Le contrat générique MGS sera disponible après mise à jour du modèle.",
          ),
          ...legacy.controles.map((controle) => ({
            ...controle,
            type: "controle" as const,
          })),
        ],
        statut: legacy.status === "ok" ? "ok" : "degrade",
      };
    }
  }

  if (payload && typeof payload === "object") {
    const sonde = payload as {
      service?: unknown;
      status?: unknown;
      site_type?: unknown;
      checks?: { configuration?: unknown; business?: unknown };
    };
    const contratValide = sonde.service === "mgs-client-site" &&
      TYPES_SITE.has(siteType) &&
      sonde.site_type === siteType &&
      (sonde.status === "ok" || sonde.status === "degraded") &&
      (sonde.checks?.configuration === "ok" || sonde.checks?.configuration === "incomplete") &&
      (sonde.checks?.business === "not_configured" || sonde.checks?.business === "ok");

    if (contratValide) {
      const sain =
        sonde.status === "ok" &&
        sonde.checks?.configuration === "ok" &&
        reponse.status >= 200 &&
        reponse.status < 300;
      const controles: ControleSondeSite[] = [{
        nom: "Sonde applicative",
        ok: sain,
        detail: sain
          ? "Le modèle et sa configuration répondent correctement."
          : `La configuration du modèle est incomplète (HTTP ${reponse.status}).`,
        type: "controle",
      }];
      if (sonde.checks?.business === "not_configured") {
        controles.push({
          nom: "Fonctionnalités métier",
          ok: null,
          detail: "Le modèle de départ ne configure pas encore les fonctions métier propres au client.",
          type: "information",
        });
      }
      return { controles, statut: sain ? "ok" : "degrade" };
    }
  }

  const statutReponse =
    payload && typeof payload === "object" && "status" in payload
      ? payload.status
      : null;
  const reponseSaine =
    reponse.status >= 200 &&
    reponse.status < 300 &&
    (statutReponse === null || statutReponse === "ok");
  if (reponseSaine) {
    return {
      controles: [
        controleInformation(
          "La route de santé répond, mais utilise un ancien format sans contrat applicatif MGS. Le site reste joignable; son état métier n’est pas vérifié.",
        ),
      ],
      statut: "inconnu",
    };
  }

  return {
    controles: [{
      nom: "Sonde applicative",
      ok: false,
      detail: `La sonde signale un état dégradé ou invalide (HTTP ${reponse.status}).`,
      type: "controle",
    }],
    statut: "degrade",
  };
}
