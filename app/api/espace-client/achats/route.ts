import { relayerEspaceClient } from "@/lib/mgs-api/espace-client";

/**
 * Historique des achats du compte connecte.
 *
 * La query est reconstruite depuis une liste blanche — les seuls filtres
 * que `GET /v1/me/achats` accepte (`recherche`, `boutique`, `statut`,
 * `depuis`, `jusqua` au format AAAA-MM-JJ, `page`) —
 * bornes avant relais. Aucun identifiant de compte ne transite : le
 * filtre d'identite est le premier de la requete mgs et vient de la
 * session relue par la garde.
 */
const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

function dateValide(valeur: string | null): string | null {
  if (!valeur || !DATE_ISO.test(valeur)) return null;
  const date = new Date(`${valeur}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== valeur) return null;
  return valeur;
}

function texteBorne(valeur: string | null, max: number): string | null {
  const texte = valeur?.trim() ?? "";
  return texte ? texte.slice(0, max) : null;
}

export async function GET(request: Request) {
  const source = new URL(request.url).searchParams;
  const params = new URLSearchParams();

  const recherche = texteBorne(source.get("recherche"), 120);
  if (recherche) params.set("recherche", recherche);
  const boutique = texteBorne(source.get("boutique"), 64);
  if (boutique) params.set("boutique", boutique);
  const statut = texteBorne(source.get("statut"), 64);
  if (statut) params.set("statut", statut);
  const depuis = dateValide(source.get("depuis"));
  if (depuis) params.set("depuis", depuis);
  const jusqua = dateValide(source.get("jusqua"));
  if (jusqua) params.set("jusqua", jusqua);

  const pageBrute = Number(source.get("page") ?? "1");
  const page =
    Number.isSafeInteger(pageBrute) && pageBrute >= 1 && pageBrute <= 100_000 ? pageBrute : 1;
  params.set("page", String(page));

  return relayerEspaceClient(request, {
    chemin: "/v1/me/achats",
    search: `?${params.toString()}`,
  });
}
