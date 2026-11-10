"use client";

export function FilAriane({ elements }: { elements: { libelle: string; href?: string }[] }) {
  return (
    <nav className="ui-breadcrumb" aria-label="Fil d'Ariane">
      <ol>
        {elements.map((e, i) => (
          <li key={i}>
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            {e.href ? <a href={e.href}>{e.libelle}</a> : <span aria-current="page">{e.libelle}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}