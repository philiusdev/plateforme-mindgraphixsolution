const CLE_SENSIBLE =
  /(?:secret|token|password|passwd|credential|authorization|cookie|jwt|session[_-]?id|(?:api|access|auth|private|role|service[_-]?role|signing)[_-]?key|database[_-]?url|connection[_-]?string)/i;

const CLE_LIBELLE = /^(?:name|key|variable|env|environment_variable)$/i;

function libelleSensible(value: unknown): boolean {
  return typeof value === "string" && CLE_SENSIBLE.test(value);
}

/**
 * Retire les valeurs sensibles du détail d'audit avant de le renvoyer au client.
 * Traite aussi les tableaux de variables sous la forme { name, value }.
 */
export function masquerValeursAudit(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => masquerValeursAudit(item));
  }
  if (!value || typeof value !== "object") return value;

  const object = value as Record<string, unknown>;
  const labelSensitif = Object.entries(object).some(([key, item]) =>
    CLE_LIBELLE.test(key) && libelleSensible(item),
  );
  return Object.fromEntries(Object.entries(object).map(([key, item]) => {
    if (CLE_SENSIBLE.test(key) || (labelSensitif && key.toLowerCase() === "value")) {
      return [key, "[valeur masquée]"];
    }
    return [key, masquerValeursAudit(item)];
  }));
}
