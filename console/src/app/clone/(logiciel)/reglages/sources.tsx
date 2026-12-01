"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type Ingestion, PERIODES, type Source } from "@/lib/clone-accueil";
import { Glisse } from "@/components/clone/glisse";
import { LienReglages } from "@/components/clone/reglages";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, CONTOUR, lireJson, OCCUPE, PLEIN, poster } from "../gestes";

// Mes sources (lot C3.4, docs/clone-agent/03, « L'ingestion de l'historique »), sur la page de leur application dans les
// Réglages (Q12 de l'audit : Gmail, ses mails reçus et envoyés ; l'Agenda Google, son agenda) : chaque source, sa période, où
// en est sa lecture ; la lire, l'arrêter, ou l'arrêter et tout effacer. Lire et arrêter s'appliquent au clic (règle de
// Julien du 26.11.2026, comme la toile) ; tout effacer se confirme. Ce que la lecture a appris se dit une fois, sur la page
// de Gmail.

type Geste = { source: Source; geste: "lire" | "arreter" | "effacer"; mois: number };

export function EcranSources({ initial, service }: { initial: Ingestion; service: string }) {
  const [etat, setEtat] = useState<Ingestion>(initial);
  // L'effacement à confirmer ; le geste en route (les boutons attendent la porte).
  const [geste, setGeste] = useState<Geste | null>(null);
  const [occupe, setOccupe] = useState(false);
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
  const faire = async (g: Geste) => {
    if (occupe) return;
    setSouci(null);
    setOccupe(true);
    try {
      epoque.current++;
      const r = await poster("/api/clone/sources", { geste: g.geste, genre: g.source.genre, ...(g.geste === "lire" ? { mois: g.mois } : {}) });
      // Une relecture partie pendant l'envoi ne recouvre pas la réponse, plus fraîche.
      epoque.current++;
      if (!r.ok) setSouci(TC.erreurGenerale);
      if (r.ok && Array.isArray(r.corps.sources)) setEtat(r.corps as unknown as Ingestion);
      else await relire();
    } finally {
      setOccupe(false);
    }
  };
  const appris = service === "gmail" ? TC.appris(etat.appris) : "";
  const sources = etat.sources.filter((s) => s.service === service);
  return (
    <>
      {appris && <p className="text-[14px] text-muted-ink" data-testid="appris">{appris}</p>}
      {sources.map((s, i) => (
        <CarteSource
          key={s.genre}
          source={s}
          // Un service pas connecté se dit une fois : le lien vers Applications sur la première de ses cartes seulement.
          lien={!s.branche && sources.findIndex((x) => !x.branche) === i}
          occupe={occupe}
          demander={(g, mois) => (g === "effacer" ? !occupe && setGeste({ source: s, geste: g, mois }) : void faire({ source: s, geste: g, mois }))}
        />
      ))}
      <p role="status" className={souci ? "text-[14px] text-muted-ink" : "sr-only"}>
        {souci}
      </p>
      <Confirmer
        question={geste ? TC.effacerSourceConfirmer(TC.sourceDans[geste.source.genre]) : ""}
        action={TC.effacerSource}
        ouvert={geste !== null}
        fermer={() => setGeste(null)}
        faire={async () => {
          if (geste) await faire(geste);
        }}
      />
    </>
  );
}

function CarteSource({ source: s, lien, occupe, demander }: { source: Source; lien: boolean; occupe: boolean; demander: (g: Geste["geste"], mois: number) => void }) {
  const nom = TC.genresSource[s.genre] ?? s.genre;
  const choisie = s.etat !== "non_choisie";
  const [mois, setMois] = useState<number>(s.mois ?? s.moisParDefaut);
  const lus = s.lus ?? 0;
  const sur = Math.max(lus, s.estimation ?? 0);
  const part = s.etat === "finie" ? 1 : sur ? lus / sur : 0;
  // Une source lue peut se relire sur une autre période ; seule une lecture en cours ne se relance pas.
  const lisible = s.etat !== "en_cours";
  return (
    <div className={cadre} data-testid={`source-${s.genre}`}>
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
        <Glisse libelle={TC.periode} valeurs={PERIODES} nom={TC.mois} valeur={PERIODES.find((p) => p === mois) ?? null} choisir={setMois} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* Un service pas connecté (jamais, déconnecté, ou à reconnecter) : le chemin vers Applications, où il se connecte avec
            sa confirmation. */}
        {lien && (
          <LienReglages href="/clone/reglages/applications" className={CONTOUR}>
            {(s.etat === "a_rebrancher" ? TC.rebrancher : TC.brancher)(TC.services[s.service] ?? s.service)}
          </LienReglages>
        )}
        {s.branche && lisible && (
          <button type="button" aria-disabled={occupe} className={`${PLEIN} ${OCCUPE}`} onClick={() => demander("lire", mois)}>
            {TC.lire}
          </button>
        )}
        {s.etat === "en_cours" && (
          <button type="button" aria-disabled={occupe} className={`${CONTOUR} ${OCCUPE}`} onClick={() => demander("arreter", mois)}>
            {TC.arreter}
          </button>
        )}
        {choisie && (
          <button type="button" aria-disabled={occupe} className={`${CONTOUR} ${OCCUPE}`} onClick={() => demander("effacer", mois)}>
            {TC.effacerSource}
          </button>
        )}
      </div>
    </div>
  );
}
