/**
 * URL externe autorisee dans un lien de navigation.
 *
 * Les valeurs provenant de la base ne sont pas necessairement des URL web :
 * limiter le protocole evite notamment qu'une valeur `javascript:` devienne
 * executable lorsqu'elle est rendue comme `href`.
 */
export function urlHttpExterne(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}
