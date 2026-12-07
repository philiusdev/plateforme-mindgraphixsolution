import { proxySite } from "@/lib/mgs-api/site-proxy";

/** Reponse du client a un devis, tenue par `mgs-vps`. */
export async function POST(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const { id } = await contexte.params;
  return proxySite(request, `/api/v1/agency/requests/${encodeURIComponent(id)}/reponse`);
}
