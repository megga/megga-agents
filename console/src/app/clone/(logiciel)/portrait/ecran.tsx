"use client";

import { useState } from "react";
import type { Portrait } from "@/lib/clone-accueil";
import { PortraitVue, useRelecture } from "../gestes";
import { useGuetterRegles } from "../regles";

export function EcranPortrait({ initial }: { initial: Portrait }) {
  const [portrait, setPortrait] = useState<Portrait>(initial);
  const relire = useRelecture<Portrait>("/api/clone/portrait", setPortrait);
  useGuetterRegles(portrait, relire);
  return <PortraitVue portrait={portrait} relire={relire} />;
}
