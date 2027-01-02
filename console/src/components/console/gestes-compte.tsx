"use client";

import { useId } from "react";
import { choisirTheme, type Theme, useTheme } from "@/app/admin/(espace)/reglages/theme";
import { useDemande } from "@/components/admin/demande";
import { T } from "@/lib/textes";
import { sortir } from "./sortir";

// Les deux gestes de Mon compte qui se font sur place : se déconnecter, confirmé, et le thème de la console.

export function SeDeconnecter() {
  const { demander, fenetre } = useDemande();
  return (
    <>
      <button type="button" aria-haspopup="dialog" className="esp-petit" onClick={() => demander(T.confirmerDeconnexion, T.seDeconnecter, () => void sortir())}>
        {T.seDeconnecter}
      </button>
      {fenetre}
    </>
  );
}

/** systeme : le mot du logiciel pour le thème de l'appareil, que cette page ne charge pas avec tous ses textes. */
export function ChoixTheme({ systeme }: { systeme: string }) {
  const id = useId();
  const theme = useTheme();
  const choix: [Theme, string][] = [["clair", T.themeClair], ["sombre", T.themeSombre], ["appareil", systeme]];
  return (
    <div className="esp-ligne esp-theme">
      <span id={id} className="esp-txt">{T.theme}</span>
      <div role="radiogroup" aria-labelledby={id} className="esp-bascule">
        {choix.map(([v, nom]) => (
          <label key={v}>
            <input type="radio" name={id} value={v} checked={theme === v} onChange={() => choisirTheme(v)} className="sr-only" />
            {nom}
          </label>
        ))}
      </div>
    </div>
  );
}
