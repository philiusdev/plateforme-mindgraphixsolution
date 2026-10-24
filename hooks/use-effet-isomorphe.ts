"use client";

import { useEffect, useLayoutEffect } from "react";

export const useEffectIsomorphe = typeof window !== "undefined" ? useLayoutEffect : useEffect;