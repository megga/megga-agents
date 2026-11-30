"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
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
  // Chaque geste change d'époque : une lecture partie avant lui ne réaffiche jamais l'état d'avant.
  const epoque = useRef(0);
  const relire = useCallback(async () => {
    const debut = epoque.current;
    const e = await lireJson<Ingestion>("/api/clone/sources");
    if (e && debut === epoque.current) setEtat(e);
    return !!e;
  }, []);
  // Tant qu'une lecture avance, l'écran se relit : une lecture à la fois, pas quand l'onglet est caché, de plus en plus
  // loin quand la porte ne répond pas (une minute au plus).
  const enCours = etat.sources.some((s) => s.etat === "en_cours");
  useEffect(() => {
    if (!enCours) return;
    let delai = 4000;
    let fini = false;
    let t: ReturnType<typeof setTimeout>;
    const suivant = () => {
      t = setTimeout(() => {
        void (async () => {
          if (fini) return;
          if (!document.hidden) delai = (await relire()) ? 4000 : Math.min(60_000, delai * 2);
          if (!fini) suivant();
        })();
      }, delai);
    };
    suivant();
    return () => {
      fini = true;
      clearTimeout(t);
    };
  }, [enCours, relire]);
  const appris = TC.appris(etat.appris);
  return (
    <>
      {appris && <p className="text-[14px] text-muted-ink" data-testid="appris">{appris}</p>}
      {etat.sources.map((s, i) => (
        <CarteSource
          key={s.genre}
          source={s}
          // Un service pas branché se dit une fois : le lien vers Mes comptes sur la première de ses cartes seulement.
          lien={!s.branche && etat.sources.findIndex((x) => !x.branche && x.service === s.service) === i}
          demander={(g, mois) => setGeste({ source: s, geste: g, mois })}
        />
      ))}
      {souci && <p role="status" className="text-[14px] text-muted-ink">{souci}</p>}
      <Confirmer
        question={
          !geste
            ? ""
            : geste.geste === "lire"
              ? TC.lireConfirmer(TC.sourceDans[geste.source.genre], geste.mois)
              : geste.geste === "arreter"
                ? TC.arreterConfirmer(TC.sourceDans[geste.source.genre])
                : TC.effacerSourceConfirmer(TC.sourceDans[geste.source.genre])
        }
        action={!geste ? "" : geste.geste === "lire" ? TC.lire : geste.geste === "arreter" ? TC.arreter : TC.effacerSource}
        ouvert={geste !== null}
        fermer={() => setGeste(null)}
        faire={async () => {
          setSouci(null);
          if (!geste) return;
          epoque.current++;
          const r = await poster("/api/clone/sources", { geste: geste.geste, genre: geste.source.genre, ...(geste.geste === "lire" ? { mois: geste.mois } : {}) });
          if (!r.ok) setSouci(TC.erreurGenerale);
          if (r.ok && Array.isArray(r.corps.sources)) setEtat(r.corps as unknown as Ingestion);
          else await relire();
        }}
      />
    </>
  );
}

function CarteSource({ source: s, lien, demander }: { source: Source; lien: boolean; demander: (g: Geste["geste"], mois: number) => void }) {
  const nom = TC.genresSource[s.genre] ?? s.genre;
  const choisie = s.etat !== "non_choisie";
  const [mois, setMois] = useState<number>(s.mois ?? s.moisParDefaut);
  const lus = s.lus ?? 0;
  const sur = Math.max(lus, s.estimation ?? 0);
  const part = s.etat === "finie" ? 1 : sur ? lus / sur : 0;
  // Une source lue peut se relire sur une autre période ; seule une lecture en cours ne se relance pas.
  const lisible = s.etat !== "en_cours";
  return (
    <div className={cadre(false)} data-testid={`source-${s.genre}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <b className="min-w-0 flex-1">{nom}</b>
        {(s.branche || choisie) && <span className="text-[14px] text-muted-ink">{TC.etatsSource[s.etat] ?? s.etat}</span>}
      </div>
      {choisie && (
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-c-jauge-fond" role="progressbar" aria-label={nom} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} aria-valuetext={TC.lus(lus, sur)}>
            <div className="h-full rounded-full bg-c-jauge transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]" style={{ width: `${Math.round(part * 100)}%` }} />
          </div>
          <span className="flex-none text-[13px] tabular-nums text-muted-ink">{TC.lus(lus, sur)}</span>
        </div>
      )}
      {s.branche && lisible && (
        <div role="radiogroup" aria-label={TC.periode} className="relative grid grid-cols-5 rounded-[80px] bg-c-fond p-1">
          <span
            aria-hidden
            className="absolute top-1 bottom-1 left-1 rounded-[50px] bg-c-accent transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none"
            style={{ width: "calc((100% - 0.5rem) / 5)", transform: `translateX(${Math.max(0, PERIODES.indexOf(mois as (typeof PERIODES)[number])) * 100}%)` }}
          />
          {PERIODES.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={mois === p}
              className={"relative z-10 h-9 rounded-[50px] px-1 text-[14px] font-medium transition-colors duration-300 " + (mois === p ? "text-white" : "text-c-texte-2 hover:text-c-texte")}
              onClick={() => setMois(p)}
            >
              {TC.mois(p)}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* Un service pas branché (jamais, débranché, ou à rebrancher) : le chemin vers Mes comptes, où il se branche avec sa
            confirmation. */}
        {lien && (
          <Link href="/clone/reglages/applications" className={CONTOUR + " inline-flex items-center"}>
            {(s.etat === "a_rebrancher" ? TC.rebrancher : TC.brancher)(TC.services[s.service] ?? s.service)}
          </Link>
        )}
        {s.branche && lisible && <button type="button" className={PLEIN} onClick={() => demander("lire", mois)}>{TC.lire}</button>}
        {s.etat === "en_cours" && <button type="button" className={CONTOUR} onClick={() => demander("arreter", mois)}>{TC.arreter}</button>}
        {choisie && <button type="button" className={CONTOUR} onClick={() => demander("effacer", mois)}>{TC.effacerSource}</button>}
      </div>
    </div>
  );
}
