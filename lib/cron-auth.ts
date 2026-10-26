// Protection unique des routes appelees par un cron.
//
// La comparaison est en temps constant : une egalite de chaine se laisse
// deviner octet par octet. Un secret absent refuse tout le monde, il ne
// desactive pas la protection.

import { timingSafeEqual } from "node:crypto";

/** Verifie `Authorization: Bearer <CRON_SECRET>`. */
export function autoriserCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const fourni = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const attendu = Buffer.from(secret, "utf8");
  const recu = Buffer.from(fourni, "utf8");

  if (attendu.length !== recu.length) return false;
  return timingSafeEqual(attendu, recu);
}
