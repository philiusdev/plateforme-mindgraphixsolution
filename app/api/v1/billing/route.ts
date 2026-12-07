import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Situation de facturation du tenant, tenue par `mgs-vps`. */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/billing");
}
