"use client";

import { useCallback, useState } from "react";
import { DOMAINES, type EtatAccueil, type Niveau } from "@/lib/clone-accueil";
import { Jauge, lireJson } from "../gestes";

export function EcranAutonomie({ initial }: { initial: EtatAccueil }) {
  const [etat, setEtat] = useState<EtatAccueil>(initial);
  // Chaque jauge garde son domaine, et lui seul : deux jauges réglées en même temps ne s'écrasent jamais.
  const garder = useCallback((domaine: string, niveau: Niveau | null) => setEtat((e) => ({ ...e, autonomie: { ...e.autonomie, [domaine]: niveau } })), []);
  const lire = useCallback(async (domaine: string) => {
    const e = await lireJson<EtatAccueil>("/api/clone/accueil");
    return e ? (e.autonomie[domaine] ?? null) : undefined;
  }, []);
  return (
    <>
      {DOMAINES.map((d) => (
        // Une jauge par domaine, jamais remontée par un réglage : le focus et l'envoi en route restent à elle.
        <Jauge key={d} domaine={d} enregistre={etat.autonomie[d] ?? null} garder={garder} lire={lire} />
      ))}
    </>
  );
}
