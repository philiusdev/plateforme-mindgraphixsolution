/**
 * Le titre de l'onglet du navigateur.
 *
 * Une console se garde ouverte dans un onglet parmi dix. Sans le nom de la
 * section et le nombre d'alertes, il faut revenir a la fenetre pour savoir si
 * elle merite un detour : le titre est la seule information visible quand on
 * travaille ailleurs.
 *
 * Le titre de base reprend exactement celui de `app/layout.tsx` : le composant
 * le restaure en se demonte, et la page de connexion ne doit pas heriter d'un
 * titre « Sites » laisse par la console.
 */
export const TITRE_CONSOLE = "Mind Graphix Solution · Centre de contrôle";

/**
 * « Sites · 2 notifications · Mind Graphix Solution · Centre de contrôle ».
 *
 * Un onglet sans nom et aucune alerte rendent le titre de base, pas une suite de
 * separateurs. Le nombre reste au singulier a un, et n'apparait pas a zero :
 * « 0 notification » est une information que l'icone dit deja par son absence.
 */
export function titreConsole(onglet: string | null, nonLues: number): string {
  const morceaux: string[] = [];
  const libelle = onglet?.trim();
  if (libelle) morceaux.push(libelle);
  if (Number.isFinite(nonLues) && nonLues > 0) {
    const compte = Math.floor(nonLues);
    morceaux.push(`${compte} notification${compte > 1 ? "s" : ""}`);
  }
  return morceaux.length ? `${morceaux.join(" · ")} · ${TITRE_CONSOLE}` : TITRE_CONSOLE;
}
