"use client";

import { useId, useState } from "react";
import { VisageAgent } from "@/components/clone/agents";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { flechesRadio } from "@/components/clone/glisse";
import { VisageClone } from "@/components/clone/mascotte";
import { type AgentVu, PREMIER } from "@/lib/clone-agents";
import {
  CONSIGNE_MAX,
  type EcritureRoutine,
  type Frequence,
  HEURES,
  heureDe,
  heureEnMots,
  instantLocal,
  jourCivilEn,
  jourEnMots,
  memeFrequence,
  type Routine,
} from "@/lib/clone-routines";
import { TC } from "@/lib/textes-clone";
import { Inter } from "../reglages/general";

// La fenêtre d'une routine, selon la planche (Journal : .rt-fen) : créer ou modifier. Qui (les agents, la tête et le nom),
// la consigne, Quand (une fois, chaque jour, chaque semaine, chaque mois), les jours pour une routine par semaine (au moins
// un), le jour (les quatorze prochains) pour une fois, le jour du mois (1er au 28) pour chaque mois, puis l'heure, à la
// demi-heure. L'heure est celle du fuseau du navigateur : la console ne connaît pas celui du clone (la planche nomme la ville du
// titulaire après le mot). Une modification n'envoie que ce que le titulaire a touché et changé : une autre consigne ou un
// autre agent effacent la dernière réponse dans le clone, une autre consigne ferme ce que la routine laissait à valider et
// retire son titre.

type Type = "une" | "jour" | "semaine" | "mois";
const TYPES: readonly Type[] = ["une", "jour", "semaine", "mois"];
const JOUR_MS = 86_400_000;
const DATES = 14;

/** Une puce (la toile, .rt-puce) : 36 px ; avec la tête de l'agent, 6 px à gauche ; choisie, le fond d'un choix. */
export const PUCE =
  "inline-flex h-9 flex-none cursor-pointer items-center gap-2 rounded-[10px] border-0 px-3.5 text-[14px] font-medium whitespace-nowrap transition-colors duration-200";
/** Le libellé d'un champ (la toile, .rt-champ > .lib). */
const LIB = "text-[13px] leading-[18px] font-medium text-c-texte-2";
/** Une puce dans la fenêtre (la toile, .fr-puce) : creuse. */
const puce = (on: boolean) => `${PUCE} ${on ? "bg-c-choisi text-c-texte" : "bg-c-creux text-c-texte-2 hover:bg-c-survol hover:text-c-texte"}`;

export type Brouillon = { agent: number; consigne: string; type: Type; jours: number[]; jourMois: number; dans: number; heure: string; relais: boolean };

/** Le jour local (a, mo, j) à `dans` jours d'aujourd'hui, dans le fuseau. */
function jourLocal(maintenant: number, dans: number, fuseau: string) {
  const d = new Date((jourCivilEn(maintenant, fuseau) + dans) * JOUR_MS);
  return { a: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, j: d.getUTCDate() };
}

export function depart(r: Routine | null, agentDepart: number | null, agents: readonly AgentVu[], fuseau: string, maintenant: number): Brouillon {
  const connu = (id: number) => id === PREMIER || agents.some((a) => a.id === id);
  if (!r) return { agent: agentDepart !== null && connu(agentDepart) ? agentDepart : PREMIER, consigne: "", type: "semaine", jours: [1], jourMois: 1, dans: 1, heure: "09:00", relais: false };
  const f = r.frequence;
  const type: Type = "une_fois" in f ? "une" : "jour" in f ? "jour" : "semaine" in f ? "semaine" : "mois";
  // Une fois passée, même plus tôt aujourd'hui : demain, à la même heure (la date montrée, qui partira avec la reprise).
  const dans = "une_fois" in f && f.une_fois > maintenant ? Math.round(jourCivilEn(f.une_fois, fuseau) - jourCivilEn(maintenant, fuseau)) : 1;
  return {
    // L'agent de la routine, tel quel, même si la liste des agents n'est pas encore lue : jamais remplacé sans un choix.
    agent: r.agent,
    consigne: r.consigne,
    type,
    jours: "semaine" in f ? f.semaine : [1],
    jourMois: "mois" in f ? f.mois : 1,
    dans: dans >= 0 ? dans : 1,
    heure: heureDe(f, fuseau),
    relais: r.relais,
  };
}

export function frequenceDu(b: Brouillon, fuseau: string, maintenant: number): Frequence {
  if (b.type === "une") {
    const j = jourLocal(maintenant, b.dans, fuseau);
    return { une_fois: instantLocal(j.a, j.mo, j.j, b.heure, fuseau) };
  }
  if (b.type === "jour") return { jour: b.heure };
  if (b.type === "semaine") return { semaine: [...b.jours].sort((x, y) => x - y), heure: b.heure };
  return { mois: b.jourMois, heure: b.heure };
}

/**
 * Ce que la fenêtre envoie. Une création : l'agent, la consigne, la fréquence. Une modification : ce que le titulaire a touché
 * et changé (une autre consigne retire aussi le titre d'avant, souvent écrit par le modèle : la ligne et À valider disent alors
 * la consigne) ; et, comme la planche, une routine arrêtée (en pause, terminée, son agent parti) repart à l'enregistrement. null :
 * rien à envoyer.
 */
export function ecritureDeLaFenetre(routine: Routine | null, b: Brouillon, touche: { agent: boolean; quand: boolean }, fuseau: string, maintenant: number): EcritureRoutine | null {
  const f = frequenceDu(b, fuseau, maintenant);
  const consigne = b.consigne.trim();
  // Le clone ne se passe pas le relais à lui-même.
  const relais = b.relais && b.agent !== PREMIER;
  if (!routine) return { agent: b.agent, consigne, frequence: f, ...(relais ? { relais } : {}) };
  const corps: EcritureRoutine = {};
  if (touche.agent && b.agent !== routine.agent) corps.agent = b.agent;
  if (consigne !== routine.consigne) Object.assign(corps, { consigne, titre: null });
  // Une fois dont la date est passée : la date montrée (demain) est celle qui part, sans quoi la routine ne repartirait pas.
  const passee = "une_fois" in routine.frequence && routine.frequence.une_fois <= maintenant;
  if ((touche.quand || passee) && !memeFrequence(f, routine.frequence)) corps.frequence = f;
  if (relais !== routine.relais) corps.relais = relais;
  if (!routine.active) corps.active = true;
  return Object.keys(corps).length ? corps : null;
}

export function FenetreRoutine({
  routine,
  agentDepart,
  agents,
  nomClone,
  fuseau,
  maintenant,
  fermer,
  envoyer,
}: {
  routine: Routine | null;
  agentDepart: number | null;
  agents: readonly AgentVu[];
  nomClone: string;
  fuseau: string;
  maintenant: number;
  fermer: () => void;
  /** L'écriture vers la porte : null si elle a réussi (la fenêtre est alors fermée par l'écran), sinon le texte du refus. */
  envoyer: (corps: EcritureRoutine) => Promise<string | null>;
}) {
  const [b, setB] = useState<Brouillon>(() => depart(routine, agentDepart, agents, fuseau, maintenant));
  const [liste, setListe] = useState<"" | "date" | "jourm" | "heure">("");
  const idFen = useId();
  // Le jour d'une fois lointaine reste dans la liste, même après un autre choix.
  const [dansDOrigine] = useState(b.dans);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Ce que le titulaire a touché : une modification n'envoie que cela (une routine lointaine ne revient pas à demain, un
  // agent que l'écran n'a pas encore lu ne devient pas le clone).
  const [touche, setTouche] = useState({ agent: false, quand: false });
  const maj = (o: Partial<Brouillon>) => {
    setB((x) => ({ ...x, ...o }));
    if ("agent" in o) setTouche((t) => ({ ...t, agent: true }));
    if (["type", "jours", "jourMois", "dans", "heure"].some((k) => k in o)) setTouche((t) => ({ ...t, quand: true }));
    setErreur(null);
  };
  /** Le nom du jour à `o` jours d'aujourd'hui : « Aujourd’hui », « Demain », « Samedi 19 déc. ». */
  const nomDuJour = (o: number) => {
    const j = jourLocal(maintenant, o, fuseau);
    return jourEnMots(instantLocal(j.a, j.mo, j.j, "12:00", fuseau), fuseau, maintenant);
  };
  const ok = !!b.consigne.trim() && (b.type !== "semaine" || b.jours.length > 0);

  // Le clone d'abord, puis les autres agents, dans l'ordre de la liste.
  const qui: { id: number; nom: string; agent: AgentVu | null }[] = [
    { id: PREMIER, nom: nomClone, agent: null },
    ...agents.filter((a) => !a.premier && a.id !== PREMIER).map((a) => ({ id: a.id, nom: a.prenom, agent: a })),
  ];
  const idsQui = qui.map((q) => q.id);
  const preparateur = b.agent === PREMIER ? null : (qui.find((q) => q.id === b.agent)?.nom ?? null);

  const valider = async () => {
    if (!ok || occupe) return;
    const corps = ecritureDeLaFenetre(routine, b, touche, fuseau, maintenant);
    if (!corps) return fermer();
    setOccupe(true);
    const refus = await envoyer(corps);
    setOccupe(false);
    if (refus) setErreur(refus);
  };

  const options: { cle: "date" | "jourm" | "heure"; lib: string; valeur: string; choix: { k: number | string; nom: string }[]; actuel: number | string; choisir: (k: number | string) => void }[] = [
    ...(b.type === "une"
      ? [
          {
            cle: "date" as const,
            lib: TC.prevu.jour,
            valeur: nomDuJour(b.dans),
            // Les quatorze prochains jours, et celui de la routine s'il est plus loin.
            choix: [...Array.from({ length: DATES }, (_, o) => o), ...[b.dans, dansDOrigine].filter((d, i, l) => d >= DATES && l.indexOf(d) === i)].map((o) => ({ k: o, nom: nomDuJour(o) })),
            actuel: b.dans,
            choisir: (k: number | string) => maj({ dans: k as number }),
          },
        ]
      : []),
    ...(b.type === "mois"
      ? [
          {
            cle: "jourm" as const,
            lib: TC.prevu.jourDuMois,
            valeur: TC.prevu.leJour(b.jourMois),
            choix: Array.from({ length: 28 }, (_, i) => ({ k: i + 1, nom: TC.prevu.leJour(i + 1) })),
            actuel: b.jourMois,
            choisir: (k: number | string) => maj({ jourMois: k as number }),
          },
        ]
      : []),
    {
      cle: "heure" as const,
      lib: TC.routine.listeHeures,
      valeur: heureEnMots(b.heure),
      choix: HEURES.map((h) => ({ k: h, nom: heureEnMots(h) })),
      actuel: b.heure,
      choisir: (k: number | string) => maj({ heure: k as string }),
    },
  ];

  return (
    <Fenetre
      ouvert
      large
      fermer={() => !occupe && fermer()}
      titre={routine ? TC.prevu.modifierTitre : TC.prevu.nouvelle}
      classe="max-h-[calc(100dvh-64px)] gap-5 overflow-y-auto [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] max-[700px]:p-[22px]"
    >
      <div role="radiogroup" aria-label={TC.prevu.qui} className="flex flex-col gap-2" onKeyDown={(e) => flechesRadio(e, idsQui, idsQui.indexOf(b.agent), (v) => maj({ agent: v }))}>
        <span className={LIB} aria-hidden>
          {TC.prevu.qui}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {qui.map((q) => (
            <button key={q.id} type="button" role="radio" aria-checked={b.agent === q.id} tabIndex={b.agent === q.id || (!idsQui.includes(b.agent) && q.id === PREMIER) ? 0 : -1} onClick={() => maj({ agent: q.id })} className={`${puce(b.agent === q.id)} pl-1.5`}>
              {q.agent ? <VisageAgent agent={q.agent} className="size-6" /> : <VisageClone className="size-6" />}
              {q.nom}
            </button>
          ))}
        </div>
      </div>

      <label className="flex flex-col gap-2">
        <span className={LIB}>{TC.prevu.consigne}</span>
        <textarea
          value={b.consigne}
          maxLength={CONSIGNE_MAX}
          onChange={(e) => maj({ consigne: e.target.value.slice(0, CONSIGNE_MAX) })}
          className="box-border max-h-[180px] min-h-[88px] w-full resize-none rounded-[14px] border-0 bg-c-creux px-3.5 py-2.5 text-[15px] leading-[22px] text-c-texte transition-shadow duration-200 ease-[ease] outline-none focus:bg-c-carte focus:shadow-[inset_0_0_0_1px_var(--c-accent)]"
        />
      </label>

      {preparateur && (
        <div className="flex items-center justify-between gap-4">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] leading-[22px] font-medium text-c-texte">{TC.prevu.passerLeRelais(nomClone)}</span>
            <span id="relais-sous" className="text-[13px] leading-[18px] text-c-texte-2">{TC.prevu.relaisSous(preparateur, nomClone)}</span>
          </span>
          <Inter libelle={TC.prevu.passerLeRelais(nomClone)} coche={b.relais} decritPar="relais-sous" basculer={() => maj({ relais: !b.relais })} />
        </div>
      )}

      <div role="radiogroup" aria-label={TC.prevu.quand} className="flex flex-col gap-2" onKeyDown={(e) => flechesRadio(e, TYPES, TYPES.indexOf(b.type), (v) => maj({ type: v }))}>
        <span className={LIB} aria-hidden>
          {TC.prevu.quand}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={b.type === t} tabIndex={b.type === t ? 0 : -1} onClick={() => maj({ type: t, jours: b.jours.length ? b.jours : [1] })} className={puce(b.type === t)}>
              {TC.prevu.types[t]}
            </button>
          ))}
        </div>
      </div>

      {b.type === "semaine" && (
        <div role="group" aria-label={TC.routine.joursGroupe} className="flex flex-col gap-2">
          <span className={LIB} aria-hidden>
            {TC.routine.joursGroupe}
          </span>
          <div className="flex gap-1.5">
            {TC.routine.pastilles.map(([court, nom], i) => {
              const jour = i + 1;
              const on = b.jours.includes(jour);
              return (
                <button
                  key={nom}
                  type="button"
                  aria-pressed={on}
                  aria-label={nom}
                  onClick={() => maj({ jours: on ? b.jours.filter((x) => x !== jour) : [...b.jours, jour] })}
                  className={`${puce(on)} w-9 justify-center px-0`}
                >
                  {court}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {options.map((o) => {
        const ouverte = liste === o.cle;
        return (
          <div key={o.cle} className="flex flex-col gap-2">
            <span className={LIB}>{o.lib}</span>
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={ouverte}
              id={`${idFen}-${o.cle}`}
              aria-label={`${o.lib} : ${o.valeur}`}
              onClick={() => setListe(ouverte ? "" : o.cle)}
              className="inline-flex h-9 cursor-pointer items-center justify-between gap-2 self-start rounded-[10px] border-0 bg-c-creux pr-2.5 pl-3.5 text-[14px] font-medium whitespace-nowrap text-c-texte hover:bg-c-survol aria-expanded:bg-c-survol"
            >
              {o.valeur}
              <svg width="14" height="14" viewBox="-160 -64 640 640" aria-hidden="true" className="text-c-texte-3">
                <path
                  fill="currentColor"
                  d="M310.6 233.4c12.5 12.5 12.5 32.8 0 45.3l-192 192c-12.5 12.5-32.8 12.5-45.3 0s-12.5-32.8 0-45.3L242.7 256L73.4 86.6c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l192 192z"
                />
              </svg>
            </button>
            {ouverte && (
              <div
                role="listbox"
                aria-label={o.lib}
                ref={(m) => {
                  // La liste s'ouvre sur le choix en cours, au milieu (la toile, componentDidUpdate).
                  const c = m?.querySelector<HTMLElement>('[aria-selected="true"]');
                  if (m && c) m.scrollTop += c.getBoundingClientRect().top - m.getBoundingClientRect().top - m.clientHeight / 2 + c.offsetHeight / 2;
                }}
                className="max-h-[196px] overflow-y-auto rounded-[16px] bg-c-creux p-1.5 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin]"
              >
                {o.choix.map((c) => {
                  const on = c.k === o.actuel;
                  return (
                    <button
                      key={String(c.k)}
                      type="button"
                      role="option"
                      aria-selected={on}
                      onClick={() => {
                        o.choisir(c.k);
                        setListe("");
                        // Le focus revient au choix, que la liste fermée emporterait sinon.
                        requestAnimationFrame(() => document.getElementById(`${idFen}-${o.cle}`)?.focus());
                      }}
                      className={`flex min-h-10 w-full cursor-pointer items-center justify-between gap-2.5 rounded-[10px] border-0 bg-transparent px-3 py-1.5 text-left text-[14px] leading-5 text-c-texte hover:bg-c-survol ${on ? "font-medium" : "font-normal"}`}
                    >
                      {c.nom}
                      <svg width="16" height="16" viewBox="-96 -64 640 640" aria-hidden="true" className={`flex-none ${on ? "visible" : "invisible"}`}>
                        <path
                          fill="currentColor"
                          d="M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7l233.4-233.3c12.5-12.5 32.8-12.5 45.3 0z"
                        />
                      </svg>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {erreur && (
        <p role="alert" className="m-0 text-[14px] leading-5 text-c-rouge">
          {erreur}
        </p>
      )}
      <ActionsFenetre>
        <button type="button" className={`${BOUTON2_FEN} max-[700px]:flex-1`} disabled={occupe} onClick={fermer}>
          {TC.annuler}
        </button>
        <button type="button" aria-disabled={!ok || occupe} onClick={() => void valider()} className={`${BOUTON} aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte max-[700px]:flex-1`}>
          {routine ? TC.enregistrer : TC.prevu.creer}
        </button>
      </ActionsFenetre>
    </Fenetre>
  );
}
