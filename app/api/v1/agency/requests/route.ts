import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Liste et creation des demandes du site, tenues par `mgs-vps`. */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/agency/requests");
}

export async function POST(request: Request) {
  return proxySite(request, "/api/v1/agency/requests");
}
