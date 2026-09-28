import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export async function requirePlatformAdmin(request: Request) {
  const email = process.env.MGS_ADMIN_EMAIL?.trim().toLowerCase();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!email || !url || !anonKey) {
    return {
      response: NextResponse.json({ error: "L’accès administrateur n’est pas configuré." }, { status: 503 }),
    } as const;
  }
  if (!token) {
    return {
      response: NextResponse.json({ error: "Connexion requise." }, { status: 401 }),
    } as const;
  }

  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return {
      response: NextResponse.json({ error: "Session invalide. Reconnectez-vous." }, { status: 401 }),
    } as const;
  }
  if (user.email?.trim().toLowerCase() !== email) {
    return {
      response: NextResponse.json({ error: "Accès réservé à l’administrateur principal." }, { status: 403 }),
    } as const;
  }

  return { email } as const;
}
