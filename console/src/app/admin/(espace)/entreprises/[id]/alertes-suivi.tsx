"use client";

import { useEffect, useRef, useState } from "react";
import { Icone, IconeEntreprises } from "@/components/admin/icones";
import { RefusMeta } from "@/components/admin/refus-meta";
import type { LigneAlerte, Niveau } from "@/lib/admin/causes";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { Depliable } from "../depliable";

// Les alertes du Suivi (toile, Entreprises.dc.html, E-Cause et E-Plusieurs) : triées par gravité puis de la plus récente à la
// plus ancienne, chacune avec son badge (Alerte, Avertissement, Bon). Un envoi refusé par Meta s'ouvre sur sa cause, dans un
// panneau à côté (le code, ce qu'il veut dire, ce qu'on fait) ; un second clic le referme. Le badge de l'en-tête et de la
// carte mène ici avec ?alerte=haut : la plus grave s'ouvre d'elle-même.

export type LigneAlerteVue = LigneAlerte & { moment: string };

const BADGES: Record<Niveau, { etat: string; texte: string; icone: React.ReactNode }> = {
  alerte: { etat: "panne", texte: TA.etatsAlerte.alerte, icone: <Icone nom="cercleCroix" className="size-[13px]" /> },
  avert: { etat: "souci", texte: TA.etatsAlerte.avertissement, icone: <Icone nom="alerte" className="size-[13px]" /> },
  bon: { etat: "forme", texte: TA.etatsAlerte.ok, icone: <IconeEntreprises nom="cercleOk" className="size-[13px]" /> },
};

export function AlertesSuivi({ lignes, ouverteInit, titre }: { lignes: LigneAlerteVue[]; ouverteInit: string | null; titre: React.ReactNode }) {
  const [ouverte, setOuverte] = useState<string | null>(ouverteInit);
  const cause = useRef<HTMLElement>(null);
  const choisie = lignes.find((l) => l.cle === ouverte && l.cause) ?? null;
  useEffect(() => {
    if (choisie) cause.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [choisie]);
  return (
    <>
      <section className={"ken-panneau" + (choisie ? "" : " ken-large")}>
        {titre}
        {lignes.length ? (
          <Depliable classe="flex flex-col">
            {lignes.map((l) => {
              const b = BADGES[l.niveau];
              const on = l.cle === choisie?.cle;
              return (
                <div key={l.cle} className={"ken-l" + (l.cause ? " ken-ouv" : "")} data-sel={on ? "" : undefined}>
                  {l.cause && (
                    <button
                      type="button"
                      className="ken-ouvre"
                      aria-expanded={on}
                      aria-label={(on ? TA.fermerCauseDe : TA.voirCauseDe)(l.nom)}
                      onClick={() => setOuverte(on ? null : l.cle)}
                    />
                  )}
                  <span className="ken-l-ic" aria-hidden>
                    {l.cause ? <IconeEntreprises nom="lienCoupe" className="size-[18px]" /> : <Icone nom="alerte" className="size-[18px]" />}
                  </span>
                  <span className="ken-l-txt">
                    <b>{l.nom}</b>
                    {l.sous && <span>{l.sous}</span>}
                  </span>
                  <span className="ken-etat" data-etat={b.etat}>
                    {b.icone}
                    <span>{b.texte}</span>
                  </span>
                  <span className="ken-l-droite">{l.moment}</span>
                  {l.cause && <Icone nom="droite" className="ken-ouv-ch" />}
                </div>
              );
            })}
          </Depliable>
        ) : (
          <p className="ken-vide">{TE.aucuneAlerte}</p>
        )}
      </section>
      {choisie?.cause && (
        <section ref={cause} className="ken-panneau ken-cause-dos" role="region" aria-label={TA.cause}>
          <div className="ken-ph">
            <h3 className="ken-et">
              <IconeEntreprises nom="lienCoupe" className="size-[18px]" />
              {TA.cause}
            </h3>
            <button type="button" className="ko-rond ken-cause-x" aria-label={TA.fermerCause} onClick={() => setOuverte(null)}>
              <Icone nom="fermer" className="size-[16px]" />
            </button>
          </div>
          <RefusMeta cause={choisie.cause} />
        </section>
      )}
    </>
  );
}
