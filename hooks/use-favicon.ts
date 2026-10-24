"use client";

import { useEffect } from "react";

export function useFavicon(url: string) {
  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    const precedent = link.href;
    link.href = url;
    return () => {
      link!.href = precedent;
    };
  }, [url]);
}