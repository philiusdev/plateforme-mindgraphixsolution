import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Annonces visibles par le site, tenues par `mgs-vps`. */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/announcements");
}
