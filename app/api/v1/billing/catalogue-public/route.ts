import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Catalogue public des formules, tenu par `mgs-vps`. */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/billing/catalogue-public");
}
