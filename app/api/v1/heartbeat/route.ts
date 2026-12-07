import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Battement de coeur du site, tenu par `mgs-vps`. */
export async function POST(request: Request) {
  return proxySite(request, "/api/v1/heartbeat");
}
