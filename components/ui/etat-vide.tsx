import type { ReactElement, ReactNode } from "react";

/**
 * Etat vide.
 *
 * La console a six manieres de dire « rien a afficher », dont trois qui mentent :
 * un tiret, un panneau vide, une ligne fantome dans un tableau. Ici l'absence
 * est nommee — un titre dit ce qui manque — parce que c'est la seule information
 * reelle dont dispose l'administrateur a cet instant.
 *
 * `children` accueille l'action qui resout l'absence (creer, reinitialiser le
 * filtre) : l'etat vide sans issue oblige a l'administrateur de retourner dans
 * un onglet precedent, et une liste sans resultat se lit comme une panne.
 */
export function EtatVide({
  titre,
  description,
  children,
}: {
  titre: string;
  description?: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="ui-vide">
      <p className="ui-vide-titre">{titre}</p>
      {description ? <p className="muted ui-vide-description">{description}</p> : null}
      {children ? <div className="ui-vide-action">{children}</div> : null}
    </div>
  );
}