"use client";

import { useCallback, useEffect, useState } from "react";
import { type Ingestion, PERIODES, type Source } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, CONTOUR, lireJson, PLEIN, poster } from "../gestes";

// Mes sources (lot C3.4, docs/clone-agent/03, « L'ingestion de l'historique ») : chaque source, sa période, où en est sa
// lecture ; la lire, l'arrêter, ou l'arrêter et tout effacer. Chaque geste passe par une confirmation.

type Geste = { source: Source; geste: "lire" | "arreter" | "effacer"; mois: number };

export function EcranSources({ initial }: { initial: Ingestion }) {
  const [etat, setEtat] = useState<Ingestion>(initial);
  const [geste, setGeste] = useState<Geste | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  const relire = useCallback(async () => {
    const e = await lireJson<Ingestion>("/api/clone/sources");
    if (e) setEtat(e);
  }, []);
  // Tant qu'une lecture avance, l'écran se relit.
  const enCours = etat.sources.some((s) => s.etat === "en_cours");
  useEffect(() => {
    if (!enCours) return;
    const t = setInterval(() => void relire(), 4000);
    return () => clearInterval(t);
  }, [enCours, relire]);
  const appris = TC.appris(etat.appris);
  return (
    <>
      {appris && <p className="text-[14px] text-muted-ink" data-testid="appris">{appris}</p>}
      {etat.sources.map((s) => (
        <CarteSource key={s.genre} source={s} demander={(g, mois) => setGeste({ source: s, geste: g, mois })} />
      ))}
      {souci && <p role="status" className="text-[14px] text-muted-ink">{souci}</p>}
      <Confirmer
        question={
          !geste
            ? ""
            : geste.geste === "lire"
              ? TC.lireConfirmer(TC.genresSource[geste.source.genre], geste.mois)
              : geste.geste === "arreter"
                ? TC.arreterConfirmer(TC.genresSource[geste.source.genre])
                : TC.effacerSourceConfirmer(TC.genresSource[geste.source.genre])
        }
        action={!geste ? "" : geste.geste === "lire" ? TC.lire : geste.geste === "arreter" ? TC.arreter : TC.effacerSource}
        ouvert={geste !== null}
        fermer={() => setGeste(null)}
        faire={async () => {
          setSouci(null);
          if (!geste) return;
          const r = await poster("/api/clone/sources", { geste: geste.geste, genre: geste.source.genre, ...(geste.geste === "lire" ? { mois: geste.mois } : {}) });
          if (r.ok && Array.isArray(r.corps.sources)) setEtat(r.corps as unknown as Ingestion);
          else {
            setSouci(TC.erreurGenerale);
            await relire();
          }
        }}
      />
    </>
  );
}

function CarteSource({ source: s, demander }: { source: Source; demander: (g: Geste["geste"], mois: number) => void }) {
  const nom = TC.genresSource[s.genre] ?? s.genre;
  const choisie = s.etat !== "non_choisie";
  const [mois, setMois] = useState<number>(s.mois ?? s.moisParDefaut);
  const lus = s.lus ?? 0;
  const sur = Math.max(lus, s.estimation ?? 0);
  const part = s.etat === "finie" ? 1 : sur ? lus / sur : 0;
  const lisible = s.etat !== "en_cours" && s.etat !== "finie";
  return (
    <div className={cadre(false)} data-testid={`source-${s.genre}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <b className="min-w-0 flex-1">{nom}</b>
        <span className="text-[14px] text-muted-ink">{s.branche || choisie ? TC.etatsSource[s.etat] ?? s.etat : TC.brancherDabord(TC.services[s.service] ?? s.service)}</span>
      </div>
      {choisie && (
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-side" role="progressbar" aria-label={nom} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
            <div className="h-full rounded-full bg-marque transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]" style={{ width: `${Math.round(part * 100)}%` }} />
          </div>
          <span className="flex-none text-[13px] tabular-nums text-muted-ink">{TC.lus(lus, sur)}</span>
        </div>
      )}
      {s.branche && lisible && (
        <div role="radiogroup" aria-label={TC.periode} className="relative grid grid-cols-5 rounded-full bg-side p-1">
          <span
            aria-hidden
            className="absolute top-1 bottom-1 left-1 rounded-full bg-marque transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: "calc((100% - 0.5rem) / 5)", transform: `translateX(${Math.max(0, PERIODES.indexOf(mois as (typeof PERIODES)[number])) * 100}%)` }}
          />
          {PERIODES.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={mois === p}
              className={"relative z-10 h-9 rounded-full px-1 text-[13px] font-semibold transition-colors duration-300 " + (mois === p ? "text-on-marque" : "text-ink")}
              onClick={() => setMois(p)}
            >
              {TC.mois(p)}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {s.branche && lisible && <button type="button" className={PLEIN} onClick={() => demander("lire", mois)}>{TC.lire}</button>}
        {s.etat === "en_cours" && <button type="button" className={CONTOUR} onClick={() => demander("arreter", mois)}>{TC.arreter}</button>}
        {choisie && <button type="button" className={CONTOUR} onClick={() => demander("effacer", mois)}>{TC.effacerSource}</button>}
      </div>
    </div>
  );
}
