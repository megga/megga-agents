"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { AgentVu } from "@/lib/clone-agents";
import { agentConfie, type CarteConfiee, type Confiee, etatEnMots, ouvrable } from "@/lib/clone-confiee";
import { TC } from "@/lib/textes-clone";
import { useAgents, VisageAgent } from "./agents";
import { IconeClone } from "./icones";
import { useProfilClone, VisageClone } from "./mascotte";

// Une tâche confiée à un agent, dans le fil, au milieu (la toile, .liaison, .cf-l et .li-fil ; maquette validée le
// 24.12.2026) : une ligne pendant qu'il travaille, avec ses ondes et « Arrêter » ; ensuite la même, au passé, avant la bulle du
// clone. Un clic l'ouvre s'il y a de quoi lire : ce que le clone a demandé, ce que l'agent a répondu. Rien ne s'annonce d'ici : la
// conversation le dit une fois, dans sa zone d'annonce.

const RANGEE = "flex w-full max-w-[560px] flex-col items-center gap-2 self-center";
const LIGNE = "inline-flex min-h-11 max-w-full items-center gap-2 rounded-[22px] border-0 py-1 pl-2 text-left text-[13px] leading-[18px] text-c-texte-2";
const PHRASE = "min-w-0 text-balance [overflow-wrap:anywhere]";

/** Le clone et son agent, côte à côte. */
function Visages({ agent }: { agent: AgentVu }) {
  const { versions } = useAgents();
  return (
    <span className="flex flex-none">
      <VisageClone className="size-[26px]" />
      <VisageAgent agent={agent} className="-ml-2 size-[26px]" version={versions[agent.id]} />
    </span>
  );
}

/** L'agent travaille. `rendreFocus` : la ligne s'en va avec le focus du clavier sur « Arrêter ». */
export function ConfieeEnCours({ confiee, agent, occupe, arreter, rendreFocus }: { confiee: Confiee; agent: AgentVu; occupe: boolean; arreter: () => void; rendreFocus: () => void }) {
  const { nom } = useProfilClone();
  const bouton = useRef<HTMLButtonElement>(null);
  const rendre = useRef(rendreFocus);
  useLayoutEffect(() => {
    rendre.current = rendreFocus;
  });
  useLayoutEffect(() => {
    const b = bouton.current;
    return () => {
      if (b?.matches(":focus-visible")) rendre.current();
    };
  }, []);
  return (
    <div className={RANGEE} data-testid="confiee-en-cours">
      <div className={`${LIGNE} bg-c-carte pr-1`}>
        <Visages agent={agent} />
        <span className={PHRASE}>{TC.confiee.enCours(nom, agent.prenom, confiee.objet)}</span>
        <span className="jr-ondes confiee" aria-hidden="true">
          <i style={{ height: 6 }} />
          <i style={{ height: 12 }} />
          <i style={{ height: 8 }} />
        </span>
        {/* 36 px à l'œil, 44 px sous le doigt (after). */}
        <button
          ref={bouton}
          type="button"
          aria-label={TC.arreter}
          aria-disabled={occupe}
          onClick={() => !occupe && arreter()}
          className="relative grid size-9 flex-none place-items-center rounded-full border-0 bg-c-champ text-c-texte transition-[background-color,scale] duration-150 ease-out after:absolute after:-inset-1 hover:bg-c-champ-survol active:scale-[0.97] aria-disabled:scale-100 aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte motion-reduce:transition-none"
        >
          <IconeClone nom="arreter" className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Un texte brut sous le prénom de qui l'a écrit. */
function Dit({ qui, texte }: { qui: string; texte: string }) {
  if (!texte) return null;
  return (
    <p className="m-0 text-pretty whitespace-pre-wrap [overflow-wrap:anywhere]">
      <b className="mr-0.5 font-[600] text-c-texte-2">{qui}</b> {texte}
    </p>
  );
}

/** La tâche confiée, une fois rendue. Un agent absent de la liste chargée : rien. `basculee` : ouverte ou refermée, sa hauteur change. */
export function LigneConfiee({ carte, basculee, ouverteAuDepart = false }: { carte: CarteConfiee; basculee?: () => void; ouverteAuDepart?: boolean }) {
  const { nom } = useProfilClone();
  const { agents } = useAgents();
  const [ouverte, setOuverte] = useState(ouverteAuDepart);
  const id = useId();
  const agent = agentConfie(carte, agents);
  if (!agent) return null;
  const etat = etatEnMots(carte.etat);
  const contenu = (
    <>
      <Visages agent={agent} />
      <span className={PHRASE}>{TC.confiee.faite(nom, agent.prenom, carte.objet)}</span>
      {etat && <span className="flex-none font-medium text-c-texte">{etat}</span>}
    </>
  );
  if (!ouvrable(carte))
    return (
      <div className={RANGEE} data-testid="confiee">
        <div className={`${LIGNE} bg-c-carte pr-3.5`}>{contenu}</div>
      </div>
    );
  return (
    <div className={RANGEE} data-testid="confiee">
      <button
        type="button"
        aria-expanded={ouverte}
        aria-controls={ouverte ? id : undefined}
        onClick={() => {
          setOuverte((o) => !o);
          basculee?.();
        }}
        className={`${LIGNE} pr-3.5 transition-colors duration-150 hover:bg-c-eleve hover:text-c-texte motion-reduce:transition-none ${ouverte ? "bg-c-eleve" : "bg-c-carte"}`}
      >
        {contenu}
        <IconeClone nom="chevronDroite" className={`size-3.5 transition-transform duration-200 ease-out motion-reduce:transition-none ${ouverte ? "rotate-90" : ""}`} />
      </button>
      {ouverte && (
        <div id={id} className="flex flex-col gap-2.5 self-stretch rounded-[14px] bg-c-carte px-3.5 py-3 text-[13.5px] leading-5 text-c-texte">
          <Dit qui={nom} texte={carte.demande} />
          <Dit qui={agent.prenom} texte={carte.reponse} />
        </div>
      )}
    </div>
  );
}
