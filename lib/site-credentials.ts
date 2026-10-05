import { createHash, randomBytes } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Renouveler les identifiants techniques d'un site.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Deux routes avaient leur propre rotation : le renouvellement manuel depuis le
 * tableau de bord, et la reprise d'un deploiement interrompu. Chacune generait
 * sa cle, hachait son secret, appelait `rotater_identifiants_site` et
 * interpretait le resultat — deux fois le meme code, donc deux fois une chance
 * de diverger sur ce qui distingue « le site n'existe pas » d'une rotation
 * refusee par la base.
 *
 * La regle tient donc ici : une seule porte pour le renouvellement, deux
 * appelants. Elle ne journalise rien, parce que l'action journalisee n'est pas
 * la meme pour une rotation manuelle et pour une reprise de deploiement : c'est
 * a l'appelant de la nommer.
 *
 * Elle rend le secret EN CLAIR, une seule fois, et il n'est plus jamais
 * rattrapable : la base n'en garde que l'empreinte. C'est ce qui permet a une
 * reprise de deploying les variables du projet sans que le secret existe
 * ailleurs, et c'est aussi ce qui oblige l'appelant a les renvoyer a
 * l'administrateur.
 */

export type Rotation =
  | { ok: true; key: string; secret: string }
  | { ok: false; raison: "site_introuvable" | "rotation_refusee" };

type Client = SupabaseClient<any, any, any>;

/**
 * Une nouvelle paire cle/secret, l'ancienne revoquee.
 *
 * L'echec distingue le site absent d'une rotation refusee : le premier se dit
 * en 404, le second en 503, et les confondre ferait reessayer une operation qui
 * ne peut pas aboutir.
 */
export async function renouvelerIdentifiantsSite(supabase: Client, siteId: string): Promise<Rotation> {
  const key = `mgs_${randomBytes(18).toString("base64url")}`;
  const secret = randomBytes(32).toString("base64url");
  const secretHash = createHash("sha256").update(secret).digest("hex");

  const { data, error } = await supabase.rpc("rotater_identifiants_site", {
    p_site_id: siteId,
    p_key_id: key,
    p_secret_hash: secretHash,
  });
  if (error) {
    console.error("[mgs-site-credentials] Rotation impossible.", error.message);
    return { ok: false, raison: "rotation_refusee" };
  }

  const resultat = (Array.isArray(data) ? data[0] : data) as { resultat?: string } | null;
  if (resultat?.resultat === "site_introuvable") return { ok: false, raison: "site_introuvable" };
  if (resultat?.resultat !== "identifiants_renouveles") {
    console.error("[mgs-site-credentials] Resultat de rotation illisible.");
    return { ok: false, raison: "rotation_refusee" };
  }
  return { ok: true, key, secret };
}