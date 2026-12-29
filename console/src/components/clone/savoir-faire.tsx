"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { viser } from "@/lib/clone-cible";
import { demandeDe, ecranDemande, type SavoirFaire as Un, TSF } from "@/lib/clone-savoir-faire";
import { PREMIER } from "@/lib/clone-agents";
import { enteteCompte } from "./compte-onglet";

// « Ce qu'il sait faire », sur la fiche d'un agent (docs/clone-agent/30-workflows-a-l-ecran.md) : ce qu'il mène d'un bout à l'autre, avec
// son prix en crédits. Un clic ouvre sa conversation, le début de la demande dans la saisie : le titulaire la complète et
// l'envoie lui-même, rien ne part d'ici. Un agent qui n'en a aucun (une spécialité libre) n'a pas cette partie.

type Etat = "lit" | "souci" | readonly Un[];
/** Les lignes montrées avant « Tout voir ». */
const PREMIERS = 4;

const LIGNE = "flex w-full flex-col gap-0.5 rounded-[12px] border-0 bg-transparent px-3 py-2 text-left hover:bg-c-survol focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-c-accent";

export function SavoirFaire({ agent, toutVoir, partir }: { agent: number; /** Le mot « Tout voir ». */ toutVoir: string; /** La fiche se referme : la conversation vient. */ partir: () => void }) {
  const [etat, setEtat] = useState<Etat>("lit");
  const [entier, setEntier] = useState(false);
  const [essai, setEssai] = useState(0);
  const router = useRouter();
  const titre = useId();
  const partie = useRef<HTMLElement>(null);
  // Le bouton qui avait le focus disparaît (« Tout voir », « Réessayer ») : le focus va à ce qui l'a remplacé.
  const suivre = useRef<number | null>(null);
  useEffect(() => {
    if (suivre.current === null || etat === "lit") return;
    const l = partie.current?.querySelectorAll<HTMLElement>("li > button");
    (l?.[suivre.current] ?? partie.current)?.focus({ preventScroll: suivre.current === 0 });
    suivre.current = null;
  }, [etat, entier]);
  useEffect(() => {
    const arret = new AbortController();
    void (async () => {
      try {
        const r = await fetch(`/api/clone/agents/${agent}/savoir-faire`, { cache: "no-store", headers: enteteCompte(), signal: arret.signal });
        const l: unknown = r.ok ? await r.json() : null;
        setEtat(Array.isArray(l) ? (l as Un[]) : "souci");
      } catch {
        if (!arret.signal.aborted) setEtat("souci");
      }
    })();
    return () => arret.abort();
  }, [agent, essai]);
  const demander = useCallback(
    (x: Un) => {
      viser({ ecran: ecranDemande(agent), id: demandeDe(x.titre) });
      router.push(agent === PREMIER ? "/clone" : `/clone/agents/${agent}`);
      partir();
    },
    [agent, partir, router],
  );
  if (etat === "lit" || (Array.isArray(etat) && !etat.length)) return etat === "lit" ? <p role="status" className="sr-only">{TSF.chargement}</p> : null;
  const l = typeof etat === "string" ? [] : etat;
  const prets = l.filter((x) => !x.manque.length);
  const autres = l.filter((x) => x.manque.length);
  const montres = entier ? prets : prets.slice(0, PREMIERS);
  const ligne = (x: Un) => {
    const prix = TSF.credits(x.credits, x.variable);
    return (
      <li key={x.nom}>
        <button type="button" className={LIGNE} aria-label={TSF.demander(x.titre, prix)} aria-describedby={`${titre}-${x.nom}`} data-testid={`savoir-${x.nom}`} onClick={() => demander(x)}>
          <span className="flex w-full items-baseline justify-between gap-3">
            <b className="min-w-0 text-[14px] leading-5 font-medium text-c-texte">{x.titre}</b>
            <span className="flex-none text-[12.5px] leading-5 text-c-texte-2">{prix}</span>
          </span>
          <span id={`${titre}-${x.nom}`} className="text-[13px] leading-[18px] text-c-texte-2">{x.phrase}</span>
        </button>
      </li>
    );
  };
  return (
    <section ref={partie} tabIndex={-1} aria-labelledby={titre} className="mb-3 flex flex-none flex-col outline-none" data-testid="savoir-faire">
      <h2 id={titre} className="m-0 px-3 pb-1 text-[14px] leading-5 font-medium text-c-texte">
        {TSF.titre}
      </h2>
      {etat === "souci" ? (
        <p role="status" className="m-0 flex flex-wrap items-center gap-2 px-3 text-[13px] leading-5 text-c-texte-2">
          {TSF.souci}
          <button type="button" className="border-0 bg-transparent p-0 text-[13px] font-medium text-c-texte hover:underline" onClick={() => {
            suivre.current = 0;
            setEtat("lit");
            setEssai((n) => n + 1);
          }}>
            {TSF.reessayer}
          </button>
        </p>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col p-0">{montres.map(ligne)}</ul>
          {prets.length > montres.length && (
            <button type="button" className="self-start border-0 bg-transparent px-3 py-2 text-[13px] font-medium text-c-texte hover:underline" onClick={() => {
              suivre.current = PREMIERS;
              setEntier(true);
            }}>
              {toutVoir}
            </button>
          )}
          {autres.length > 0 && (
            <details className="px-3 py-1 text-[13px] leading-5 text-c-texte-2">
              <summary className="cursor-pointer font-medium text-c-texte">{TSF.aConnecter(autres.length)}</summary>
              <ul className="m-0 mt-1 flex list-none flex-col gap-2 p-0">
                {autres.map((x) => (
                  <li key={x.nom} className="flex flex-col">
                    <b className="font-medium text-c-texte">{x.titre}</b>
                    <span>{TSF.connecter(x.manque.join(", "))}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="m-0 px-3 pt-1 text-[12.5px] leading-[17px] text-c-texte-2">{TSF.prix}</p>
        </>
      )}
    </section>
  );
}
