"use client";

import type { ReactElement, ReactNode } from "react";

import type { Ton } from "./tableau";

const FORMAT_DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

export type EntreeTimeline = {
  id: string;
  titre: string;
  date: string;
  description?: ReactNode;
  ton?: Ton;
};

export function Timeline({
  items,
  label,
}: {
  items: EntreeTimeline[];
  label: string;
}): ReactElement {
  return (
    <ol className="ui-timeline" aria-label={label}>
      {items.map((item) => (
        <li className="ui-timeline-item" data-ton={item.ton ?? "neutre"} key={item.id}>
          <span className="ui-timeline-marker" aria-hidden="true" />
          <div className="ui-timeline-content">
            <strong>{item.titre}</strong>
            <time dateTime={item.date}>
              {Number.isNaN(new Date(item.date).getTime()) ? item.date : FORMAT_DATE.format(new Date(item.date))}
            </time>
            {item.description ? <div>{item.description}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
