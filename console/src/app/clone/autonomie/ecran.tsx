"use client";

import { useCallback, useState } from "react";
import { DOMAINES, type EtatAccueil } from "@/lib/clone-accueil";
import { Jauge, lireJson } from "../gestes";

export function EcranAutonomie({ initial }: { initial: EtatAccueil }) {
  const [etat, setEtat] = useState<EtatAccueil>(initial);
  const relire = useCallback(async () => {
    const e = await lireJson<EtatAccueil>("/api/clone/accueil");
    if (e) setEtat(e);
  }, []);
  return (
    <>
      {DOMAINES.map((d) => {
        // La jauge part du réglage enregistré ; la clé la fait repartir de lui une fois enregistré.
        const enregistre = etat.autonomie[d] ?? null;
        return <Jauge key={`${d}-${enregistre}`} domaine={d} depart={enregistre} etat={etat} relire={relire} />;
      })}
    </>
  );
}
