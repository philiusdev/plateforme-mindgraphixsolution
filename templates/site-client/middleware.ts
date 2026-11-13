import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Middleware de suspension (méthode de secours) pour les sites clients MGS.
 *
 * À copier dans le modèle des sites clients (template-boutique-mgs / modèles Next.js).
 *
 * Comportement :
 * - si `SITE_SUSPENDED=true`, toute requête publique reçoit une page 503 propre
 *   sans exposer le contenu du site ;
 * - à retirer/désactiver lors de la réactivation (ou remettre SITE_SUSPENDED à false)
 *   puis redéployer.
 */
export function middleware(request: NextRequest) {
  if (process.env.SITE_SUSPENDED !== "true") {
    return NextResponse.next();
  }

  const entreprise = process.env.NEXT_PUBLIC_COMPANY_NAME?.trim() || "notre équipe";

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>Site temporairement suspendu</title>
  <style>
    :root { color-scheme: light; }
    body { margin:0; min-height:100vh; display:grid; place-items:center; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background:#f6f7f9; color:#111827; }
    main { max-width:560px; margin:24px; padding:32px; background:#fff; border:1px solid #e5e7eb; border-radius:16px; box-shadow:0 8px 24px rgba(17,24,39,.06); }
    h1 { margin:0 0 12px; font-size:1.5rem; line-height:1.2; }
    p { margin:0; line-height:1.6; color:#374151; }
  </style>
</head>
<body>
  <main role="status" aria-live="polite">
    <h1>Site temporairement suspendu</h1>
    <p>Ce site est temporairement suspendu. Veuillez contacter ${entreprise}.</p>
  </main>
</body>
</html>`;

  return new NextResponse(html, {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store, no-cache, must-revalidate",
      "retry-after": "3600",
    },
  });
}

export const config = {
  matcher: ["/:path*"],
};
