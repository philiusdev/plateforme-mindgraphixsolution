import { open, mkdir, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";

const FORMAT_NONCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function enregistrerNonce(dossier, nonce) {
  if (typeof nonce !== "string" || !FORMAT_NONCE.test(nonce)) {
    throw new Error("Nonce invalide.");
  }

  await mkdir(dossier, { recursive: true, mode: 0o700 });
  const fichier = path.join(dossier, nonce);
  let handle;
  try {
    handle = await open(fichier, "wx", 0o600);
    await handle.sync();
    return true;
  } catch (cause) {
    if (cause?.code === "EEXIST") return false;
    throw cause;
  } finally {
    await handle?.close();
  }
}

export async function purgerNoncesExpires(dossier, avant) {
  let noms;
  try {
    noms = await readdir(dossier);
  } catch (cause) {
    if (cause?.code === "ENOENT") return;
    throw cause;
  }

  await Promise.all(noms.map(async (nom) => {
    if (!FORMAT_NONCE.test(nom)) return;
    const fichier = path.join(dossier, nom);
    try {
      const details = await stat(fichier);
      if (details.mtimeMs < avant) await unlink(fichier);
    } catch (cause) {
      if (cause?.code !== "ENOENT") throw cause;
    }
  }));
}
