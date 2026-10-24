"use client";

import { useEffect, useState } from "react";

interface InfoReseau {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

export function useInfoReseau(): InfoReseau {
  const [info, setInfo] = useState<InfoReseau>({});
  useEffect(() => {
    const nav = navigator as Navigator & { connection?: InfoReseau & EventTarget };
    const c = nav.connection;
    if (!c) return;
    const maj = () => setInfo({ effectiveType: c.effectiveType, downlink: c.downlink, rtt: c.rtt, saveData: c.saveData });
    maj();
    c.addEventListener("change", maj);
    return () => c.removeEventListener("change", maj);
  }, []);
  return info;
}