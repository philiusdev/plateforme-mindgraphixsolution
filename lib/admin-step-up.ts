import { createHmac, timingSafeEqual } from "node:crypto";

const NOM_COOKIE = "mgs-admin-step-up";
const DUREE_VALIDITE_MS = 5 * 60 * 1000;

// Le message et le code du refus sont partages avec le navigateur, qui doit les
// reconnaitre pour ouvrir la demande de code. Ils vivent dans un module sans
// `node:crypto` : celui-ci ne peut pas entrer dans un bundle client.
export {
  CODE_REAUTHENTIFICATION_REQUISE,
  MESSAGE_REAUTHENTIFICATION_REQUISE,
} from "./admin-step-up-partage.ts";

function cleSignature(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
}

function signer(valeur: string, cle: string): string {
  return createHmac("sha256", cle).update(valeur).digest("hex");
}

export function valeurCookieReauthentification(email: string, maintenant = Date.now()): string | null {
  const cle = cleSignature();
  if (!cle) return null;

  const horodatage = String(maintenant);
  const charge = `${horodatage}.${email.trim().toLowerCase()}`;
  const emailEncode = Buffer.from(email.trim().toLowerCase()).toString("base64url");
  return `${horodatage}.${emailEncode}.${signer(charge, cle)}`;
}

export function reauthentificationRecente(
  request: Request,
  email: string,
  maintenant = Date.now(),
): boolean {
  const cle = cleSignature();
  if (!cle) return false;

  const cookies = request.headers.get("cookie")?.split(";") ?? [];
  const valeurCookie = cookies
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${NOM_COOKIE}=`))
    ?.slice(NOM_COOKIE.length + 1);
  if (!valeurCookie) return false;

  const [horodatageBrut, emailEncode, signature, ...reste] = valeurCookie.split(".");
  if (
    !horodatageBrut
    || !/^\d+$/.test(horodatageBrut)
    || !emailEncode
    || !/^[A-Za-z0-9_-]+$/.test(emailEncode)
    || !signature
    || !/^[a-f0-9]{64}$/i.test(signature)
    || reste.length
  ) return false;

  const horodatage = Number(horodatageBrut);
  if (!Number.isSafeInteger(horodatage) || maintenant < horodatage || maintenant - horodatage > DUREE_VALIDITE_MS) {
    return false;
  }

  let emailCookie: string;
  try {
    emailCookie = Buffer.from(emailEncode, "base64url").toString("utf8");
  } catch {
    return false;
  }
  const adresse = email.trim().toLowerCase();
  if (emailCookie !== adresse) return false;

  const attendu = Buffer.from(signer(`${horodatageBrut}.${adresse}`, cle), "hex");
  const fourni = Buffer.from(signature, "hex");
  return attendu.length === fourni.length && timingSafeEqual(attendu, fourni);
}

export function cookieReauthentificationNom(): string {
  return NOM_COOKIE;
}

export function cookieReauthentificationDureeSecondes(): number {
  return DUREE_VALIDITE_MS / 1000;
}
