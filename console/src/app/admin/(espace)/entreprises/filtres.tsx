"use client";

import { useEffect, useId, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { BOUTON, BOUTON2 } from "@/components/admin/pieces";
import type { EtatCarte } from "@/lib/admin/entreprises-liste";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { ListePays, type PaysVu } from "./choix-pays";

// Les Filtres de la liste des entreprises (toile, .kf-pan) : l'État en pilules, puis le Pays, à chercher dans sa liste avec
// les drapeaux. Comme les Filtres partagés (pieces.tsx), qui n'ont que des pilules : le choix ne vaut qu'à Appliquer, Effacer
// à gauche, Appliquer à droite ; le nombre de filtres actifs se lit sur le bouton.

export type ChoixEntreprises = { etats: EtatCarte[]; pays: string[] };

const ETATS: { cle: EtatCarte; nom: string }[] = [
  { cle: "forme", nom: TE.enForme },
  { cle: "panne", nom: TE.enPanne },
  { cle: "souci", nom: TE.souci },
  { cle: "silence", nom: TE.silencieuse },
  { cle: "ecart", nom: TE.versionPrete },
];

const basculer = <T,>(l: readonly T[], x: T) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]);

export function FiltresEntreprises({ pays, choisis, onAppliquer }: { pays: readonly PaysVu[]; choisis: ChoixEntreprises; onAppliquer: (c: ChoixEntreprises) => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [brouillon, setBrouillon] = useState<ChoixEntreprises>(choisis);
  const titrePays = useId();
  const n = choisis.etats.length + choisis.pays.length;
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setOuvert(false);
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [ouvert]);
  return (
    <div className="ko-plus">
      <button
        type="button"
        className={BOUTON2}
        aria-expanded={ouvert}
        onClick={() => {
          setBrouillon(choisis);
          setOuvert((o) => !o);
        }}
      >
        <Icone nom="filtre" className="size-[15px]" />
        {TA.filtres}
        {n > 0 && <span className="kf-n">{n}</span>}
      </button>
      {ouvert && (
        <>
          <button type="button" className="ko-fond" aria-label={TA.fermerFiltres} tabIndex={-1} onClick={() => setOuvert(false)} />
          <div className="kf-pan" role="dialog" aria-label={TA.filtres}>
            <div className="kf-grp" role="group" aria-label={TE.etat}>
              <span className="ko-et">{TE.etat}</span>
              <div className="ko-pils">
                {ETATS.map((e) => (
                  <button key={e.cle} type="button" className="ko-pil" aria-pressed={brouillon.etats.includes(e.cle)} onClick={() => setBrouillon((b) => ({ ...b, etats: basculer(b.etats, e.cle) }))}>
                    {e.nom}
                  </button>
                ))}
              </div>
            </div>
            <div className="kf-grp">
              <span className="ko-et" id={titrePays}>{TA.pays}</span>
              <div className="ken-pays-boite">
                <ListePays pays={pays} choisis={brouillon.pays} multiple etiquette={{ id: titrePays }} onChoix={(c) => setBrouillon((b) => ({ ...b, pays: basculer(b.pays, c) }))} />
              </div>
            </div>
            <div className="ko-fin">
              <button type="button" className="ko-lien ko-gauche" onClick={() => setBrouillon({ etats: [], pays: [] })}>
                {TA.effacer}
              </button>
              <button
                type="button"
                className={BOUTON}
                onClick={() => {
                  onAppliquer(brouillon);
                  setOuvert(false);
                }}
              >
                {TA.appliquer}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
