export function slugifierSite(value: string, maxLength = 80): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, maxLength)
    .replace(/-+$/g, "");
}

export function nomProjetSite(value: string): string {
  return slugifierSite(value, 50);
}
