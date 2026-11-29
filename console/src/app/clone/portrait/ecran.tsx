"use client";

import { useCallback, useState } from "react";
import type { Portrait } from "@/lib/clone-accueil";
import { lireJson, PortraitVue } from "../gestes";

export function EcranPortrait({ initial }: { initial: Portrait }) {
  const [portrait, setPortrait] = useState<Portrait>(initial);
  const relire = useCallback(async () => {
    const p = await lireJson<Portrait>("/api/clone/portrait");
    if (p) setPortrait(p);
  }, []);
  return <PortraitVue portrait={portrait} relire={relire} surEcran />;
}
