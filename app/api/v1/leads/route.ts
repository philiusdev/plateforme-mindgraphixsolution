import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminClient } from "@/lib/supabase-admin";

const telephone = z
  .string()
  .trim()
  .refine(
    (valeur) =>
      valeur === "" ||
      (/^\+?[\d .-]{6,24}$/.test(valeur) && valeur.replace(/\D/g, "").length >= 6),
    "Numéro de téléphone invalide : utilisez l’indicatif, par exemple +226 01 51 11 46.",
  );

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: telephone.optional(),
  message: z.string().trim().min(10).max(4000),
  website: z.string().max(200).optional(),
});

function getRequestIpHash(request: Request): string {
  const address = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-real-ip")
    ?? "unknown";
  return createHash("sha256").update(address.split(",")[0].trim()).digest("hex");
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Vérifiez les informations saisies." }, { status: 400 });
  }
  if (parsed.data.website) return NextResponse.json({ ok: true }, { status: 201 });

  try {
    const supabase = getAdminClient();
    const requestIpHash = getRequestIpHash(request);
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count, error: rateError } = await supabase
      .from("api_request_log")
      .select("id", { count: "exact", head: true })
      .eq("endpoint", "public-lead")
      .eq("request_ip_hash", requestIpHash)
      .gte("created_at", since);
    if (rateError) throw rateError;
    if ((count ?? 0) >= 5) {
      return NextResponse.json({ error: "Trop de demandes. Réessayez dans quelques minutes." }, { status: 429 });
    }

    const { data: requestLog, error: logError } = await supabase
      .from("api_request_log")
      .insert({ endpoint: "public-lead", status: 202, request_ip_hash: requestIpHash })
      .select("id")
      .single();
    if (logError) throw logError;

    const { error: leadError } = await supabase.from("leads").insert({
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
      message: parsed.data.message,
    });
    if (leadError) {
      const { error: logUpdateError } = await supabase
        .from("api_request_log")
        .update({ status: 503 })
        .eq("id", requestLog.id);
      if (logUpdateError) console.error("[public-lead] Impossible de journaliser l’échec.");
      throw leadError;
    }
    return NextResponse.json({ ok: true, message: "Votre demande a bien été reçue." }, { status: 201 });
  } catch (error) {
    console.error("[public-lead] Impossible d'enregistrer la demande.", error);
    return NextResponse.json({ error: "Demande non enregistrée. Écrivez-nous sur WhatsApp." }, { status: 503 });
  }
}
