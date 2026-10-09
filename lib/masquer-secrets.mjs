export function masquerSecrets(source) {
  let masquages = 0;
  const remplacer = () => {
    masquages += 1;
    return "[SECRET MASQUÉ]";
  };
  let contenu = source.replace(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    remplacer,
  );
  contenu = contenu.replace(
    /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|sk_(?:live|test|proj)_[A-Za-z0-9_-]{16,})\b/g,
    remplacer,
  );
  contenu = contenu.replace(
    /^(\s*(?:export\s+)?["']?[\w.-]*(?:secret|token|password|passwd|credential|api[_-]?key|private[_-]?key|client[_-]?secret|database[_-]?url|connection[_-]?string)[\w.-]*["']?\s*[:=]\s*)(["']?)(.*?)(\2\s*(?:[,;]\s*)?(?:#.*)?\s*)$/gim,
    (match, prefix, quote, value, suffix) => {
      if (/^(?:process\.env(?:\.[A-Za-z_$][\w$]*|\[['"][^'"]+['"]\])?|import\.meta\.env(?:\.[A-Za-z_$][\w$]*)?|env\(\s*['"][^'"]+['"]\s*\))$/.test(value.trim())) {
        return match;
      }
      masquages += 1;
      return `${prefix}${quote}[SECRET MASQUÉ]${quote}${suffix}`;
    },
  );
  return { contenu, masquages };
}

export function masquerSortieRunner(source) {
  const resultat = masquerSecrets(source);
  const contenu = resultat.contenu.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, () => {
    resultat.masquages += 1;
    return "[SECRET MASQUÉ]";
  });
  return { contenu, masquages: resultat.masquages };
}
