import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Messages d'une demande, tenus par `mgs-vps`. */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const { id } = await contexte.params;
  return proxySite(request, `/api/v1/agency/requests/${encodeURIComponent(id)}/messages`);
}

export async function POST(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const { id } = await contexte.params;
  return proxySite(request, `/api/v1/agency/requests/${encodeURIComponent(id)}/messages`);
}
