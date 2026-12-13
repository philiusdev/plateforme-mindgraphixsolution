import { appelMgs, entetesRelayes, recopierCookies } from "./server.ts";

/**
 * Relais d'une route d'administration vers `mgs-vps`.
 *
 * La console garde ses chemins `/api/admin/*` pour que le navigateur reste sur
 * son origine : cookies de premiere partie, pas de CORS, pas de jeton dans le
 * JavaScript. Cette brique ne fait que relayer la requete et traduire les
 * erreurs de l'API vers la forme attendue par les ecrans (`{ error: string }`).
 *
 * La garde d'authentification reste appelee par chaque route avant le relais :
 * elle verifie la session Better Auth, la marque TOTP, le role et l'inactivite.
 */

type OptionsProxy = {
  /** Chemin absolu sur `mgs-vps`, par exemple `/v1/admin/sites/readiness`. */
  chemin: string;
  /** Query string deja encodee, avec son `?` si elle existe. */
  search?: string;
  /** Force la methode ; par defaut celle de la requete entrante. */
  method?: string;
  /** Corps deja lu. Par defaut, le corps de la requete est lu en texte. */
  body?: string | null;
  /** Renvoie le corps brut (CSV, fichier) au lieu de tenter de le parser. */
  brut?: boolean;
  /** Relaie le corps octet par octet (televersement multipart). */
  binaire?: boolean;
};

const ENTETES_REPONSE_NON_RELAYABLES = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "set-cookie",
]);

function entetesReponse(source: Headers): Headers {
  const entetes = new Headers();
  source.forEach((valeur, cle) => {
    if (!ENTETES_REPONSE_NON_RELAYABLES.has(cle.toLowerCase())) {
      entetes.set(cle, valeur);
    }
  });
  recopierCookies(source, entetes);
  return entetes;
}

function messageErreur(corps: unknown): {
  message: string;
  code?: string;
  champ?: string;
  details?: unknown;
} {
  if (corps && typeof corps === "object") {
    // Les freres top-level (`code`/`message`/`details`/`champ`) doublent
    // l'enveloppe imbriquee ou la remplacent quand `error` est une chaine :
    // on les lit en repli, l'imbrique reste prioritaire quand il est present.
    const freres = corps as {
      error?: unknown;
      code?: unknown;
      message?: unknown;
      details?: unknown;
      champ?: unknown;
    };
    const erreur = freres.error;
    const objet =
      erreur && typeof erreur === "object"
        ? (erreur as { code?: unknown; message?: unknown; details?: unknown })
        : null;
    const message =
      typeof objet?.message === "string" && objet.message.trim()
        ? objet.message
        : typeof freres.message === "string" && freres.message.trim()
          ? freres.message
          : typeof erreur === "string" && erreur.trim()
            ? erreur
            : "Le service d’administration a refusé la demande.";
    const code =
      typeof objet?.code === "string"
        ? objet.code
        : typeof freres.code === "string"
          ? freres.code
          : undefined;
    // Les refus partiels (archivage, suspension) portent un detail
    // structure (operation, sites concernes) : il est conserve tel quel
    // pour l'ecran apres le message, jamais les secrets du corps brut.
    const detailsBruts = objet?.details !== undefined ? objet.details : freres.details;
    const details = detailsBruts !== undefined ? detailsBruts : undefined;
    // La console historique designe le champ fautif a la racine (`champ`).
    // L'API le range dans `error.details.champ` : on le remonte sans changer
    // le reste du contrat.
    const champDetail =
      detailsBruts && typeof detailsBruts === "object"
        ? (detailsBruts as { champ?: unknown }).champ
        : undefined;
    const champ =
      typeof champDetail === "string" && champDetail.trim()
        ? champDetail
        : typeof freres.champ === "string" && freres.champ.trim()
          ? freres.champ
          : undefined;
    return {
      message,
      ...(code ? { code } : {}),
      ...(champ ? { champ } : {}),
      ...(details !== undefined ? { details } : {}),
    };
  }
  return { message: "Le service d’administration a refusé la demande." };
}

export async function proxyAdmin(
  request: Request,
  options: OptionsProxy,
): Promise<Response> {
  const methode = (options.method ?? request.method).toUpperCase();
  const entetes = entetesRelayes(request.headers);

  let corps: BodyInit | null | undefined = options.body;
  if (options.binaire) {
    // `request.text()` corromprait un multipart : on garde les octets et le
    // `content-type` d'origine, y compris sa frontiere.
    corps = new Uint8Array(await request.arrayBuffer());
  } else if (corps === undefined && methode !== "GET" && methode !== "HEAD") {
    corps = await request.text();
  }
  if (!options.binaire && (corps === null || corps === undefined || corps === "")) {
    // Un content-type JSON sans corps ferait echouer le parseur Fastify.
    entetes.delete("content-type");
  }

  let resultat: Response;
  try {
    resultat = await appelMgs(`${options.chemin}${options.search ?? ""}`, {
      method: methode,
      headers: entetes,
      body: corps === null || corps === undefined || corps === "" ? undefined : corps,
    });
  } catch {
    return Response.json(
      { error: "Le service d’administration est temporairement indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }

  const entetesSortie = entetesReponse(resultat.headers);
  if (!entetesSortie.has("cache-control")) {
    entetesSortie.set("cache-control", "no-store, private");
  }

  if (resultat.status === 204 || resultat.status === 205) {
    return new Response(null, { status: resultat.status, headers: entetesSortie });
  }

  const type = resultat.headers.get("content-type") ?? "";
  if (options.brut || !type.toLowerCase().includes("application/json")) {
    return new Response(resultat.body, {
      status: resultat.status,
      headers: entetesSortie,
    });
  }

  const corpsReponse = await resultat.json().catch(() => null);
  if (!resultat.ok) {
    const erreur = messageErreur(corpsReponse);
    return Response.json(
      {
        error: erreur.message,
        ...(erreur.code ? { code: erreur.code } : {}),
        ...(erreur.champ ? { champ: erreur.champ } : {}),
        ...(erreur.details !== undefined ? { details: erreur.details } : {}),
      },
      { status: resultat.status, headers: entetesSortie },
    );
  }

  return Response.json(corpsReponse, {
    status: resultat.status,
    headers: entetesSortie,
  });
}
