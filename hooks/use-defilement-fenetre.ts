"use client";

import { useEffect, useState } from "react";

export function useDefilementFenetre() {
  const [position, setPosition] = useState({ x: 0, y: 0 });
  useEffect(() => {
    function maj() {
      setPosition({ x: window.scrollX, y: window.scrollY });
    }
    window.addEventListener("scroll", maj, { passive: true });
    maj();
    return () => window.removeEventListener("scroll", maj);
  }, []);
  return position;
}