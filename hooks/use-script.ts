"use client";

import { useEffect, useState } from "react";

export function useScript(src: string): "loading" | "ready" | "error" {
  const [statut, setStatut] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = src;
      script.async = true;
      document.body.appendChild(script);
    }
    const onReady = () => setStatut("ready");
    const onError = () => setStatut("error");
    script.addEventListener("load", onReady);
    script.addEventListener("error", onError);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (script.dataset.loaded === "true") setStatut("ready");
    return () => {
      script?.removeEventListener("load", onReady);
      script?.removeEventListener("error", onError);
    };
  }, [src]);
  return statut;
}