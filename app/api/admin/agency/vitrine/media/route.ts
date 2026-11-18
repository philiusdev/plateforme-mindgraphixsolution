import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const LIMITE_FICHIER = 5 * 1024 * 1024;

const FORMATS = {
  "image/jpeg": { extension: "jpg", signature: (octets: Uint8Array) => octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff },
  "image/png": { extension: "png", signature: (octets: Uint8Array) => octets[0] === 0x89 && octets[1] === 0x50 && octets[2] === 0x4e && octets[3] === 0x47 },
  "image/webp": { extension: "webp", signature: (octets: Uint8Array) => String.fromCharCode(...octets.slice(0, 4)) === "RIFF" && String.fromCharCode(...octets.slice(8, 12)) === "WEBP" },
  "image/avif": { extension: "avif", signature: (octets: Uint8Array) => String.fromCharCode(...octets.slice(4, 12)).includes("ftypavif") },
} as const;

export async function POST(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;
  // Envoyer une image remplit le stockage sans publier quoi que ce soit :
  // geste courant, un clic. La publication (vitrine/route.ts POST) et la
  // restauration (vitrine/historique) sont les gestes qui engagent le public.

  let donnees: FormData;
  try {
    donnees = await request.formData();
  } catch {
    return NextResponse.json({ error: "Le fichier image n’a pas pu être lu." }, { status: 400 });
  }
  const fichier = donnees.get("fichier");
  if (!(fichier instanceof File)) {
    return NextResponse.json({ error: "Choisissez une image à envoyer." }, { status: 400 });
  }
  if (fichier.size === 0 || fichier.size > LIMITE_FICHIER) {
    return NextResponse.json({ error: "L’image doit peser entre 1 octet et 5 Mo." }, { status: 413 });
  }

  const format = FORMATS[fichier.type as keyof typeof FORMATS];
  if (!format) {
    return NextResponse.json({ error: "Format refusé. Utilisez JPEG, PNG, WebP ou AVIF." }, { status: 415 });
  }
  const octets = new Uint8Array(await fichier.arrayBuffer());
  if (!format.signature(octets)) {
    return NextResponse.json({ error: "Le contenu du fichier ne correspond pas à son format image déclaré." }, { status: 415 });
  }

  const chemin = `${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${format.extension}`;
  const supabase = getAdminClient();
  const { error } = await supabase.storage
    .from("agency-showcase")
    .upload(chemin, octets, { contentType: fichier.type, cacheControl: "31536000", upsert: false });
  if (error) {
    console.error("[mgs-vitrine-admin] Envoi d’image impossible.", error.message);
    return NextResponse.json(
      { error: "L’image n’a pas pu être enregistrée. Vérifiez que la migration 202610120003 est appliquée." },
      { status: 503 },
    );
  }

  const { data } = supabase.storage.from("agency-showcase").getPublicUrl(chemin);
  await journaliserAction(supabase, autorisation.email.trim(), {
    action: "media_vitrine_ajoute",
    cible: "storage.agency-showcase",
    cible_id: chemin,
    apres: { chemin, type: fichier.type, taille: fichier.size },
  });
  return NextResponse.json({ url: data.publicUrl }, { status: 201 });
}
