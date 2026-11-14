"use client";

import { useId, useRef, type ReactElement, type ReactNode } from "react";

type Onglet = {
  id: string;
  label: string;
  content: ReactNode;
  disabled?: boolean;
};

export function Tabs({
  items,
  selectedId,
  onChange,
  label,
  keepMounted = false,
}: {
  items: Onglet[];
  selectedId: string;
  onChange: (id: string) => void;
  label: string;
  keepMounted?: boolean;
}): ReactElement | null {
  const idBase = useId();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const actifs = items.filter((item) => !item.disabled);
  const selected = items.find((item) => item.id === selectedId && !item.disabled) ?? actifs[0];

  if (!selected) return null;

  function surTouche(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    const position = actifs.findIndex((item) => item.id === selected.id);
    if (position < 0) return;
    const suivante = event.key === "Home"
      ? 0
      : event.key === "End"
        ? actifs.length - 1
        : (position + (event.key === "ArrowRight" ? 1 : -1) + actifs.length) % actifs.length;
    const cible = actifs[suivante];
    event.preventDefault();
    onChange(cible.id);
    buttons.current.get(cible.id)?.focus();
  }

  const tabId = (id: string) => `${idBase}-tab-${encodeURIComponent(id)}`;
  const panelId = (id: string) => `${idBase}-panel-${encodeURIComponent(id)}`;

  return (
    <div className="ui-tabs">
      <div className="ui-tabs-list" role="tablist" aria-label={label} onKeyDown={surTouche}>
        {actifs.map((item) => (
          <button
            key={item.id}
            ref={(button) => {
              if (button) buttons.current.set(item.id, button);
              else buttons.current.delete(item.id);
            }}
            id={tabId(item.id)}
            type="button"
            role="tab"
            aria-selected={selected.id === item.id}
            aria-controls={panelId(item.id)}
            tabIndex={selected.id === item.id ? 0 : -1}
            onClick={() => onChange(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {keepMounted
        ? actifs.map((item) => {
            const actif = item.id === selected.id;
            return (
              <section
                key={item.id}
                id={panelId(item.id)}
                className="ui-tabs-panel"
                role="tabpanel"
                aria-labelledby={tabId(item.id)}
                tabIndex={actif ? 0 : -1}
                hidden={!actif}>
                {item.content}
              </section>
            );
          })
        : (
          <section
            id={panelId(selected.id)}
            className="ui-tabs-panel"
            role="tabpanel"
            aria-labelledby={tabId(selected.id)}
            tabIndex={0}>
            {selected.content}
          </section>
        )}
    </div>
  );
}
