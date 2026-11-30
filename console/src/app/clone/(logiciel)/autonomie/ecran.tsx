"use client";

import { useCallback, useState } from "react";
import { DOMAINES, type EtatAccueil } from "@/lib/clone-accueil";
import { Jauge, useRelecture } from "../gestes";

export function EcranAutonomie({ initial }: { initial: EtatAccueil }) {
  const [etat, setEtat] = useState<EtatAccueil>(initial);
  const relire = useRelecture<EtatAccueil>("/api/clone/accueil", setEtat);
  // Les curseurs renvoyés par la porte après un réglage : la jauge suit ce qu'elle garde, sans relecture.
  const garder = useCallback((autonomie: EtatAccueil["autonomie"]) => setEtat((e) => ({ ...e, autonomie: { ...e.autonomie, ...autonomie } })), []);
  return (
    <>
      {DOMAINES.map((d) => (
        // Une jauge par domaine, jamais remontée par un réglage : le focus et l'envoi en route restent à elle.
        <Jauge key={d} domaine={d} enregistre={etat.autonomie[d] ?? null} garder={garder} relire={relire} />
      ))}
    </>
  );
}
