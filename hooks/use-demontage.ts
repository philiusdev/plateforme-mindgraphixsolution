"use client";

import { useEffect, useRef } from "react";

export function useDemontage(callback: () => void) {
  const ref = useRef(callback);
  useEffect(() => {
    ref.current = callback;
  });
  useEffect(() => {
    return () => {
      ref.current();
    };
  }, []);
}