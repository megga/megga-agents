"use client";

import { useState } from "react";
import type { Portrait } from "@/lib/clone-accueil";
import { PortraitVue, useRelecture } from "../gestes";

export function EcranPortrait({ initial }: { initial: Portrait }) {
  const [portrait, setPortrait] = useState<Portrait>(initial);
  const relire = useRelecture<Portrait>("/api/clone/portrait", setPortrait);
  return <PortraitVue portrait={portrait} relire={relire} />;
}
