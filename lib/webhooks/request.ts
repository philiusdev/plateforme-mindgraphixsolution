import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";

export type AdresseWebhook = {
  address: string;
  family: 4 | 6;
};

export type ReponseWebhook = {
  status: number;
  ok: boolean;
  text: () => Promise<string>;
};

/**
 * Requête HTTP de bas niveau vers une adresse déjà validée.
 * Les redirections ne sont jamais suivies et la résolution DNS est épinglée.
 */
export async function requeteWebhookIpEpinglee(
  url: string,
  destination: AdresseWebhook,
  options: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
): Promise<ReponseWebhook> {
  const cible = new URL(url);
  if (cible.protocol !== "http:" && cible.protocol !== "https:") {
    throw new Error("Le webhook doit utiliser HTTP ou HTTPS.");
  }
  const request = cible.protocol === "https:" ? requestHttps : requestHttp;
  const signal = options.signal ?? AbortSignal.timeout(10_000);

  return new Promise<ReponseWebhook>((resolve, reject) => {
    let termine = false;
    let tailleCorps = 0;
    const morceaux: Buffer[] = [];

    const finaliser = (status: number) => {
      if (termine) return;
      termine = true;
      const corps = Buffer.concat(morceaux).toString("utf8");
      resolve({
        status,
        ok: status >= 200 && status < 300,
        text: async () => corps,
      });
    };

    const req = request(cible, {
      method: options.method,
      headers: options.headers,
      signal,
      agent: false,
      lookup: (_hostname, lookupOptions, callback) => {
        const resultat = { address: destination.address, family: destination.family };
        if (lookupOptions.all) callback(null, [resultat]);
        else callback(null, resultat.address, resultat.family);
      },
    }, (response) => {
      response.on("data", (morceau: Buffer | string) => {
        if (termine) return;
        const buffer = Buffer.isBuffer(morceau) ? morceau : Buffer.from(morceau);
        const restant = 16_384 - tailleCorps;
        if (restant > 0) {
          const conserve = buffer.subarray(0, restant);
          morceaux.push(conserve);
          tailleCorps += conserve.length;
        }
        if (buffer.length > restant) {
          finaliser(response.statusCode ?? 502);
          response.destroy();
        }
      });
      response.on("end", () => finaliser(response.statusCode ?? 502));
      response.on("error", (erreur) => {
        if (!termine) {
          termine = true;
          reject(erreur);
        }
      });
    });

    req.on("error", (erreur) => {
      if (!termine) {
        termine = true;
        reject(erreur);
      }
    });
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}
