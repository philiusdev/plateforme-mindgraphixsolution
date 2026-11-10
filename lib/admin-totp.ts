import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIXE_CLE = "mgs-admin-totp:v1:";

type SecretTOTPChiffre = {
  ciphertext: string;
  iv: string;
  tag: string;
};

function cleChiffrement(): Buffer | null {
  const cleService = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!cleService) return null;
  return createHash("sha256").update(PREFIXE_CLE).update(cleService).digest();
}

export function chiffrerSecretTOTP(secret: string): SecretTOTPChiffre | null {
  const cle = cleChiffrement();
  if (!cle) return null;
  const iv = randomBytes(12);
  const chiffrement = createCipheriv("aes-256-gcm", cle, iv);
  const ciphertext = Buffer.concat([
    chiffrement.update(secret, "utf8"),
    chiffrement.final(),
  ]);
  return {
    ciphertext: ciphertext.toString("hex"),
    iv: iv.toString("hex"),
    tag: chiffrement.getAuthTag().toString("hex"),
  };
}

export function dechiffrerSecretTOTP(
  secret: SecretTOTPChiffre,
): string | null {
  const cle = cleChiffrement();
  if (
    !cle
    || !/^[a-f0-9]+$/i.test(secret.ciphertext)
    || !/^[a-f0-9]{24}$/i.test(secret.iv)
    || !/^[a-f0-9]{32}$/i.test(secret.tag)
  ) return null;

  try {
    const dechiffrement = createDecipheriv(
      "aes-256-gcm",
      cle,
      Buffer.from(secret.iv, "hex"),
    );
    dechiffrement.setAuthTag(Buffer.from(secret.tag, "hex"));
    return Buffer.concat([
      dechiffrement.update(Buffer.from(secret.ciphertext, "hex")),
      dechiffrement.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
