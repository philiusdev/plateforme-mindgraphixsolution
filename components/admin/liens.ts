import type { Tab } from "./contrat";

/**
 * L'adresse partageable d'un onglet.
 *
 * Le fragment porte deja l'onglet dans la barre d'adresse ; ce module en fait
 * une valeur qu'on peut copier sans lire l'URL a la main. Il conserve le chemin
 * et la requete : une console servie sous un prefixe ou derriere un parametre
 * de deploiement partage la meme section, pas une adresse reconstruite a cote.
 *
 * Une adresse deja fragmentee est remplacee, jamais completee : deux fragments
 * dans une URL n'en designent qu'un, et le second serait perdu par le
 * navigateur au premier clic.
 */
export function lienOnglet(base: string, onglet: Tab): string {
  const url = new URL(base);
  url.hash = onglet;
  return url.toString();
}
