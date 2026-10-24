import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Suivi en temps réel d'une demande via Server-Sent Events (SSE).
 *
 * Le site client se connecte à cette route pour recevoir les événements
 * d'une demande (changement de statut, nouveau message, devis, livraison)
 * sans avoir à poller l'API toutes les 60 secondes.
 *
 * Authentification : `authenticateSite` (clé + secret du site).
 *
 * Le flux SSE reste ouvert pendant 55 secondes. Le client doit se reconnecter
 * après cette durée pour maintenir le suivi.
 */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
  }

  const { supabase, tenantId, siteId } = auth;

  // Vérifier que la demande appartient bien à ce site et cet espace.
  const { data: demande, error: erreurDemande } = await supabase
    .from("agency_requests")
    .select("id")
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .eq("site_id", siteId)
    .maybeSingle();

  if (erreurDemande || !demande) {
    return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let envoyer = (donnees: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(donnees)}\n\n`));
      };

      // Envoyer un événement de connexion immédiate.
      envoyer({ type: "connecte", demandeId: id, timestamp: new Date().toISOString() });

      // Polling interne : vérifier les nouveaux événements toutes les 5 secondes.
      const intervalle = setInterval(async () => {
        try {
          const { data: evenements } = await supabase
            .from("agency_request_events")
            .select("id,type,auteur,contenu,created_at")
            .eq("request_id", id)
            .eq("tenant_id", tenantId)
            .eq("site_id", siteId)
            .order("created_at", { ascending: false })
            .limit(5);

          if (evenements && evenements.length > 0) {
            for (const evenement of evenements) {
              envoyer({
                type: "evenement",
                demandeId: id,
                evenement: {
                  id: evenement.id,
                  type: evenement.type,
                  auteur: evenement.auteur,
                  contenu: evenement.contenu,
                  created_at: evenement.created_at,
                },
              });
            }
          }
        } catch {
          // En cas d'erreur, on ferme silencieusement le flux.
        }
      }, 5000);

      // Fermer après 55 secondes.
      setTimeout(() => {
        clearInterval(intervalle);
        try { controller.close(); } catch {}
      }, 55000);

      request.signal.addEventListener("abort", () => {
        clearInterval(intervalle);
        try { controller.close(); } catch {}
      });
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}