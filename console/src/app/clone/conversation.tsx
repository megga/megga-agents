"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Fleche } from "@/components/console/icones";
import { Tete } from "@/components/console/tete";
import { TC } from "@/lib/textes-clone";

// La conversation avec son clone (lot C1.5b) : lue à la porte par /api/clone/conversation, chaque message remis par
// /api/clone/messages ; la réponse arrive d'un bloc, quand elle est prête (choix de Julien du 22.11.2026).

type Echange = { id: number | string; auteur: "titulaire" | "clone"; texte: string };

async function lire(avant?: number | string): Promise<Echange[] | null> {
  const r = await fetch(`/api/clone/conversation${avant ? `?avant=${avant}` : ""}`, { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  return ((await r.json()) as { echanges: Echange[] }).echanges;
}

export function Conversation() {
  const [echanges, setEchanges] = useState<Echange[]>([]);
  const [plusAnciens, setPlusAnciens] = useState(false);
  const [charge, setCharge] = useState(false);
  const [texte, setTexte] = useState("");
  const [attend, setAttend] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const fond = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLTextAreaElement>(null);
  const enHaut = useRef(false);

  useEffect(() => {
    void lire().then((l) => {
      if (l) {
        setEchanges(l);
        setPlusAnciens(l.length >= 50);
      } else setErreur(TC.erreurGenerale);
      setCharge(true);
    });
    if (window.matchMedia?.("(pointer: fine)").matches) zone.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (enHaut.current) {
      enHaut.current = false;
      return;
    }
    fond.current?.scrollIntoView({ block: "end" });
  }, [echanges.length, attend]);

  const remonter = useCallback(async () => {
    const premier = echanges[0];
    if (!premier) return;
    const l = await lire(premier.id);
    if (!l) return setErreur(TC.erreurGenerale);
    enHaut.current = true;
    setEchanges((e) => [...l, ...e]);
    setPlusAnciens(l.length >= 50);
  }, [echanges]);

  async function envoyer() {
    const t = texte.trim();
    if (!t || attend) return;
    setTexte("");
    if (zone.current) zone.current.style.height = "auto";
    setErreur(null);
    setEchanges((e) => [...e, { id: `local-${Date.now()}`, auteur: "titulaire", texte: t }]);
    setAttend(true);
    const r = await fetch("/api/clone/messages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texte: t }) }).catch(() => null);
    const corps = (await r?.json().catch(() => null)) as { reponse?: string; erreur?: string } | null;
    setAttend(false);
    if (!r?.ok || !corps?.reponse) return setErreur(corps?.erreur ?? TC.sansReponse);
    setEchanges((e) => [...e, { id: `local-${Date.now()}-r`, auteur: "clone", texte: corps.reponse! }]);
  }

  function taille(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-3 max-[760px]:px-3.5" aria-live="polite">
        <div className="mx-auto flex max-w-[760px] flex-col gap-[18px]">
          {plusAnciens && (
            <button type="button" onClick={() => void remonter()} className="self-center rounded-full px-3 py-1 text-[12.5px] font-semibold text-muted-ink hover:bg-hover">
              {TC.plusAnciens}
            </button>
          )}
          {charge && !echanges.length && <Tete couleur={0} yeux={0} className="flotte mx-auto mt-[12vh] w-[120px]" />}
          {echanges.map((m) =>
            m.auteur === "titulaire" ? (
              <div key={m.id} className="max-w-[75%] self-end rounded-[20px_20px_6px_20px] bg-hover px-4 py-2.5 whitespace-pre-wrap max-[760px]:max-w-[90%]">
                {m.texte}
              </div>
            ) : (
              <div key={m.id} className="flex items-start gap-3">
                <Tete couleur={0} yeux={0} className="w-11 flex-none pt-1" />
                <div className="min-w-0 flex-1 pt-2 whitespace-pre-wrap">{m.texte}</div>
              </div>
            ),
          )}
          {attend && (
            <div className="flex items-start gap-3">
              <Tete couleur={0} yeux={0} className="w-11 flex-none pt-1" />
              <div className="points pt-4"><i /><i /><i /></div>
            </div>
          )}
          {erreur && <p role="alert" className="m-0 text-center text-[13px] text-muted-ink">{erreur}</p>}
          <div ref={fond} />
        </div>
      </div>
      <div className="flex-none px-6 pt-2 pb-[max(18px,env(safe-area-inset-bottom))] max-[760px]:px-3">
        <form
          className="trait relative mx-auto flex max-w-[760px] items-end gap-1.5 rounded-[30px] bg-bg py-[7px] pr-[7px] pl-[18px] shadow-doux"
          onSubmit={(e) => {
            e.preventDefault();
            void envoyer();
          }}
        >
          <textarea
            ref={zone}
            rows={1}
            value={texte}
            maxLength={4000}
            placeholder={TC.ecrire}
            aria-label={TC.ecrire}
            className="min-h-0 flex-1 resize-none self-center border-0 bg-transparent px-0.5 py-2 text-[16px] text-ink outline-none placeholder:text-faint focus-visible:outline-none"
            onChange={(e) => {
              setTexte(e.target.value);
              taille(e.target);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void envoyer();
              }
            }}
          />
          <button
            type="submit"
            aria-label={TC.envoyer}
            title={TC.envoyer}
            disabled={!texte.trim() || attend}
            className="grid size-10 flex-none place-items-center rounded-full bg-marque text-on-marque transition-opacity disabled:opacity-40"
          >
            <Fleche className="size-[18px]" />
          </button>
        </form>
      </div>
    </>
  );
}
