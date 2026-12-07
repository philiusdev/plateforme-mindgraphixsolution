import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Souscription a un forfait, tenue par `mgs-vps`. */
export async function POST(request: Request) {
  return proxySite(request, "/api/v1/billing/abonnement");
}
