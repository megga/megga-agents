"use client";
// La bascule Clair / Graphite de la page : le composant .ds-bascule, qui pose data-ds sur .ds et remplace l'adresse
// (?mode=graphite) sans ajouter d'entrée à l'historique.
import { useState } from "react";
import { DS } from "./textes-page";

export function BasculeMode({ graphite }: { graphite: boolean }) {
  const [g, setG] = useState(graphite);
  const choisir = (v: boolean) => {
    setG(v);
    const ds = document.querySelector<HTMLElement>(".ds");
    ds?.setAttribute("data-ds", v ? "graphite" : "clair");
    const u = new URL(location.href);
    if (v) u.searchParams.set("mode", "graphite");
    else u.searchParams.delete("mode");
    // null, et non history.state : Next suit alors le changement d'adresse.
    history.replaceState(null, "", u);
    document.dispatchEvent(new Event("ds:rendu"));
  };
  return (
    <div className="ds-bascule ds-mode" role="group" aria-label={DS.theme} data-bascule-mode="">
      <span className="ds-bascule-pastille" />
      <button type="button" aria-pressed={!g} data-t={DS.clair} onClick={() => choisir(false)}><span>{DS.clair}</span></button>
      <button type="button" aria-pressed={g} data-t={DS.graphite} onClick={() => choisir(true)}><span>{DS.graphite}</span></button>
    </div>
  );
}
