// Endpoint WebSocket de la plateforme.
// Permet aux sites clients de se connecter en temps reel pour recevoir
// des evenements push sans polling.

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/ws
 * 
 * Cet endpoint sert d'information pour les clients WebSocket.
 * La connexion WebSocket reelle est gerée par WebSocketManager attaché au serveur HTTP.
 */
export async function GET() {
  return NextResponse.json(
    {
      endpoint: "/api/v1/ws",
      description: "Point d'acces WebSocket pour les evenements temps reel",
      protocol: "websocket",
    },
    { status: 200 }
  );
}
