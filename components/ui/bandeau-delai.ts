import type { Ton } from "./tableau";

/**
 * Combien de temps un message reste avant de partir seul.
 *
 * Zero = le message attend une decision humaine et ne disparait pas seul.
 *
 * Ce calcul vit hors du composant JSX pour rester testable sans navigateur :
 * la duree est une regle, pas un effet de bord du rendu.
 */
const DUREE_AUTO_MS: Record<Ton, number> = {
  neutre: 4000,
  vert: 4000,
  bleu: 4000,
  orange: 6000,
  rouge: 0,
};

/**
 * Le delai d'un message qui part seul, allonge pour les textes longs.
 *
 * Quatre secondes suffisent a « Lien copié », pas a une phrase de deux lignes
 * qui explique un renvoi incomplet : au-dela de 60 caracteres, chaque
 * caractere ajoute le temps de le lire, jusqu'a 12 secondes.
 */
export function dureeAffichage(message: { ton: Ton; texte: string }): number {
  const base = DUREE_AUTO_MS[message.ton] ?? 0;
  if (base <= 0) return 0;
  return Math.min(12_000, base + Math.max(0, message.texte.length - 60) * 45);
}
