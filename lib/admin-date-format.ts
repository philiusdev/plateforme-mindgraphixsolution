const FORMAT_DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const FORMAT_DATE_SEULE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" });

export function formaterDateAdmin(value: string | null, absente = "Jamais"): string {
  if (!value) return absente;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? FORMAT_DATE.format(date) : "Date indisponible";
}

export function formaterDateSeuleAdmin(value: string | null): string {
  if (!value) return "Non renseignée";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) ? FORMAT_DATE_SEULE.format(date) : "Date indisponible";
}
