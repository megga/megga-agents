"use client";

import { useEffect, useRef, useState } from "react";

/** Le score affiché compte jusqu'à sa valeur, comme un ressort qui se pose (0,95 s) ; depuis : la valeur d'où il part. */
export function useCompte(cible: number, depuis?: number): number {
  const [v, setV] = useState(depuis ?? cible);
  const prec = useRef(depuis ?? cible);
  useEffect(() => {
    const de = prec.current;
    prec.current = cible;
    const calme = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (calme || Math.abs(cible - de) < 0.05) {
      setV(cible);
      return;
    }
    let raf = 0;
    let t0 = 0;
    const pas = (t: number) => {
      if (!t0) t0 = t;
      const k = Math.min(1, (t - t0) / 950);
      setV(de + (cible - de) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(pas);
    };
    raf = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(raf);
  }, [cible]);
  return v;
}
