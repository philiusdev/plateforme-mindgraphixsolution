import { request as requestHttp, Agent as AgentHttp } from "node:http";
import { request as requestHttps, Agent as AgentHttps } from "node:https";
import type { LookupFunction } from "node:net";

import { resoudreHotePublic, urlEstTestable } from "./public-network.ts";

export type ReponseSite = { status: number; body: string } | null;

export async function interrogerSite(
  baseUrl: string | null,
  chemin: "/" | "/api/health",
): Promise<ReponseSite> {
  if (!baseUrl || !urlEstTestable(baseUrl)) return null;

  const cible = new URL(chemin, baseUrl);
  const hote = cible.hostname.replace(/^\[|\]$/g, "");
  const controleur = new AbortController();
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  let agent: AgentHttp | AgentHttps | undefined;

  try {
    const sonde = async (): Promise<ReponseSite> => {
      const adresses = await resoudreHotePublic(hote);
      if (controleur.signal.aborted) return null;
      const lookupSecurise: LookupFunction = (_hostname, options, callback) => {
        if (options.all) callback(null, adresses);
        else callback(null, adresses[0].address, adresses[0].family);
      };
      const envoyer = cible.protocol === "https:" ? requestHttps : requestHttp;
      agent = cible.protocol === "https:"
        ? new AgentHttps({ keepAlive: false })
        : new AgentHttp({ keepAlive: false });

      return new Promise<ReponseSite>((resolve) => {
        let termine = false;
        const terminer = (resultat: ReponseSite) => {
          if (termine) return;
          termine = true;
          resolve(resultat);
        };

        const requete = envoyer(cible, {
          agent,
          lookup: lookupSecurise,
          signal: controleur.signal,
          headers: { "user-agent": "MGS-Console/1.0 (diagnostic de site)" },
        }, (reponse) => {
          const status = reponse.statusCode;
          if (status === undefined) {
            reponse.destroy();
            terminer(null);
            return;
          }

          const morceaux: Buffer[] = [];
          let taille = 0;
          reponse.on("data", (morceau: Buffer) => {
            if (taille >= 256_000) {
              reponse.destroy();
              return;
            }
            const restant = 256_000 - taille;
            const borne = morceau.subarray(0, restant);
            morceaux.push(borne);
            taille += borne.byteLength;
            if (borne.byteLength < morceau.byteLength) reponse.destroy();
          });
          reponse.on("end", () => terminer({ status, body: Buffer.concat(morceaux).toString("utf8") }));
          reponse.on("close", () => {
            if (!termine) terminer({ status, body: Buffer.concat(morceaux).toString("utf8") });
          });
          reponse.on("error", () => terminer(null));
        });
        requete.on("error", () => terminer(null));
        requete.end();
      });
    };

    return await Promise.race([
      sonde(),
      new Promise<ReponseSite>((resolve) => {
        minuteur = setTimeout(() => {
          controleur.abort();
          resolve(null);
        }, 3_000);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (minuteur) clearTimeout(minuteur);
    agent?.destroy();
  }
}
