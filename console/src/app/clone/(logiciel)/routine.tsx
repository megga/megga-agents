"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAgents, VisageAgent } from "@/components/clone/agents";
import { IconeClone } from "@/components/clone/icones";
import { useProfilClone, VisageClone } from "@/components/clone/mascotte";
import { BOUTON } from "@/components/clone/styles";
import { type AgentVu, PREMIER } from "@/lib/clone-agents";
import {
  avecHeure,
  avecJour,
  type CarteRoutine as Carte,
  carteRoutineDe,
  ETATS_ROUTINE,
  type Frequence,
  HEURES,
  heureDe,
  heureEnMots,
  illisible,
  instantEnMots,
  memeFrequence,
  prochainInstant,
  quandEnMots,
  zoneDeLaCarte,
} from "@/lib/clone-routines";
import { TC } from "@/lib/textes-clone";
import { OCCUPE, poster } from "./gestes";

// La routine proposée dans la conversation (la routine dite, 06.12.2026), comme la toile (Main : .ro-carte, roCarte) : la
// tuile du calendrier, le titre, l'état ; « Qui » (la tête et le nom de l'agent), « Quand » (la phrase de l'horaire) et
// « Prochaine ». En attente, Qui et Quand s'ouvrent : la liste des agents, les jours (seulement pour une fréquence par
// semaine, au moins un jour gardé) et les heures à la demi-heure, qui défilent dedans et s'ouvrent sur l'heure choisie. La
// forme de la fréquence ne change jamais. « Refuser » à gauche, « Accepter » à droite ; la carte relue par la porte remplace
// l'ancienne. Refusée, la carte pâlit (la toile, .ro-carte.refusee). Elle se pose dans la bulle de l'agent, sous son texte,
// et en prend toute la largeur (la toile : margin 8px -10px -4px). Son fond est la pastille de la toile, pleine : blanc en
// clair ; en Graphite, 9 % de blanc mêlés à la couleur de la bulle (--c-bulle, fil.tsx), au lieu d'un blanc transparent.

const rien = () => () => {};
const fuseauDuNavigateur = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/**
 * Maintenant, pour « Aujourd’hui », « Demain » et la prochaine fois : lu dans le navigateur seulement (le serveur ne lit pas
 * l'heure), relu à l'arrivée d'une carte puis chaque minute.
 */
let instant = 0;
const lireInstant = () => (instant ||= Date.now());
function suivreInstant(changer: () => void) {
  // Une conversation rouverte plus tard dans le même onglet ne garde pas l'heure de la veille.
  instant = Date.now();
  changer();
  const t = setInterval(() => {
    instant = Date.now();
    changer();
  }, 60_000);
  return () => clearInterval(t);
}

/** Le fond de la carte (la toile, --c-pastille, ici plein) : la tuile et les survols en partent. */
const FOND = "[--ro-fond:color-mix(in_srgb,var(--c-blanc)_var(--c-mix-pastille),var(--c-bulle))]";
/** Une ligne de la carte (la toile, .ro-l) : son nom à gauche, sa valeur ; un bouton quand elle s'ouvre. */
const LIGNE = "flex min-h-10 w-full items-center gap-3 rounded-[10px] border-0 bg-transparent py-0 pr-2 pl-0 text-left text-[14px] leading-5 font-normal text-c-texte";
const SURVOL = "cursor-pointer hover:bg-[color-mix(in_srgb,var(--c-texte)_6%,var(--ro-fond))] aria-expanded:bg-[color-mix(in_srgb,var(--c-texte)_6%,var(--ro-fond))]";
const NOM = "w-[92px] flex-none pl-1 text-c-texte-3 @max-[700px]:w-20";
const VALEUR = "flex min-w-0 flex-1 items-center gap-2";
/** La liste d'une ligne ouverte (la toile, .ro-menu) : sa hauteur, et elle défile dedans. */
const MENU = "max-h-[196px] overflow-y-auto rounded-2xl bg-c-champ-5 p-1.5 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin]";
const OPTION =
  "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-[10px] border-0 bg-transparent px-3 py-1.5 text-left text-[14px] leading-5 text-c-texte hover:bg-c-trait aria-selected:font-medium";
/** Une pastille de jour (la toile, .ro-puce) : 36 px, ronde ; choisie, le bleu de la toile. */
const PUCE = "inline-flex size-9 flex-none cursor-pointer items-center justify-center rounded-full border-0 p-0 text-[14px] font-medium transition-colors duration-200";
const REFUSER =
  "inline-flex h-9 flex-none cursor-pointer items-center rounded-full border-0 bg-transparent px-3 text-[14px] font-medium whitespace-nowrap text-c-texte-2 transition-colors duration-200 hover:text-c-texte @max-[700px]:pl-0";

function Valeur({ agent, nom }: { agent: AgentVu | "clone"; nom: string }) {
  return (
    <>
      {agent === "clone" ? <VisageClone className="size-6" /> : <VisageAgent agent={agent} className="size-6" />}
      <span className="min-w-0 truncate">{nom}</span>
    </>
  );
}

export function CarteRoutine({ carte, remplacer }: { carte: Carte; remplacer: (c: Carte) => void }) {
  const { agents } = useAgents();
  const profil = useProfilClone();
  const navigateur = useSyncExternalStore(rien, fuseauDuNavigateur, () => "UTC");
  const maintenant = useSyncExternalStore(suivreInstant, lireInstant, () => 0);
  const zone = zoneDeLaCarte(carte, navigateur);
  // Ce que le titulaire a changé sur la carte, la ligne ouverte, l'envoi en cours et son refus.
  const [agent, setAgent] = useState(carte.agent);
  const [f, setF] = useState<Frequence>(carte.frequence);
  const [ouvert, setOuvert] = useState<"" | "qui" | "quand">("");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const envoi = useRef(false);
  const heures = useRef<HTMLDivElement>(null);
  // La carte relue (après une décision, ou une relecture de la conversation qui la change) : ses valeurs, de nouveau.
  const [lue, setLue] = useState(carte);
  if (JSON.stringify(lue) !== JSON.stringify(carte)) {
    setLue(carte);
    setAgent(carte.agent);
    setF(carte.frequence);
    setOuvert("");
    setErreur(null);
  }

  // La liste des heures s'ouvre sur l'heure choisie, au milieu (la toile, centrerHeures).
  useLayoutEffect(() => {
    const m = heures.current;
    const b = m?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!m || !b || ouvert !== "quand") return;
    m.scrollTop += b.getBoundingClientRect().top - m.getBoundingClientRect().top - m.clientHeight / 2 + b.offsetHeight / 2;
  }, [ouvert]);

  const attente = carte.etat === "attente";
  const muette = illisible(carte);
  // Les agents vivants, le clone d'abord ; tant que la liste n'est pas lue, le clone seul.
  const vivants: (AgentVu | "clone")[] = agents?.length ? agents : ["clone"];
  const nomDe = (a: AgentVu | "clone") => (a === "clone" || a.premier ? profil.nom : a.prenom);
  const idDe = (a: AgentVu | "clone") => (a === "clone" ? PREMIER : a.id);
  // Un agent absent de la liste (pas encore lue, ou archivé depuis) : la ligne reste, au nom du clone (la toile, A.clone).
  const qui = vivants.find((a) => idDe(a) === agent) ?? "clone";
  const heure = heureDe(f, zone);
  const liste = [...new Set([...HEURES, heureDe(carte.frequence, zone), heure])].sort();
  // La prochaine fois : celle de la porte, ou recalculée dès que l'horaire change ; aucune pour une carte refusée.
  const changee = !memeFrequence(f, carte.frequence);
  const t = changee ? prochainInstant(f, zone, maintenant) : carte.prochaine ? Date.parse(carte.prochaine) : null;
  const sous = attente ? TC.routine.sous : carte.etat === "acceptee" ? TC.routine.acceptee : carte.etat === "refusee" ? TC.routine.refusee : TC.routine.fermee;

  const changer = (nf: Frequence) => {
    setF(nf);
    setErreur(null);
  };

  async function trancher(decision: "accepter" | "refuser") {
    if (envoi.current) return;
    envoi.current = true;
    setOccupe(true);
    setErreur(null);
    const corps = decision === "refuser" ? { decision } : { decision, ...(agent !== carte.agent ? { agent } : {}), ...(changee ? { frequence: f } : {}) };
    const r = await poster(`/api/clone/routines/proposees/${carte.id}`, corps);
    envoi.current = false;
    setOccupe(false);
    const relue = r.ok ? carteRoutineDe(r.corps.carte) : null;
    const etat = ETATS_ROUTINE.find((e) => e === r.corps.etat);
    if (relue) return remplacer(relue);
    if (r.ok && etat) return remplacer({ ...carte, agent, frequence: f, etat, prochaine: null });
    // Close ou introuvable à la porte : la carte se ferme ; sinon, le refus se lit sous le titre.
    if (r.corps.close === true) return remplacer({ ...carte, etat: "close", prochaine: null });
    setErreur(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
  }

  const ligne = (cle: "qui" | "quand", nom: string, valeur: React.ReactNode) => {
    const ouverte = ouvert === cle;
    return attente ? (
      <button
        type="button"
        className={`${LIGNE} ${SURVOL}`}
        aria-expanded={ouverte}
        onClick={() => setOuvert(ouverte ? "" : cle)}
      >
        <span className={NOM}>{nom}</span>
        <span className={VALEUR}>{valeur}</span>
        <IconeClone nom="chevronDroite" className="size-3.5 text-c-texte-3" />
      </button>
    ) : (
      <div className={LIGNE}>
        <span className={NOM}>{nom}</span>
        <span className={VALEUR}>{valeur}</span>
      </div>
    );
  };

  return (
    <div
      // La toile, `.ro-carte` : dans la bulle, sur la pastille (pleine, FOND), 8 px au-dessus, et pas de règle qui change cette marge après un texte.
      className={`${FOND} -mx-2.5 mt-2 -mb-1 box-border flex max-w-[calc(100%+20px)] min-w-[340px] flex-col @max-[700px]:w-[calc(100%+20px)] @max-[700px]:min-w-0 rounded-[16px] bg-(--ro-fond) py-2.5 pr-2.5 pl-3 text-c-texte transition-opacity duration-[250ms] ${carte.etat === "refusee" ? "opacity-50" : ""}`}
      data-testid={`routine-${carte.id}`}
    >
      <div className="flex items-center gap-3 pb-1.5">
        <span className="grid size-10 flex-none place-items-center rounded-[10px] bg-[color-mix(in_srgb,var(--c-texte)_7%,var(--ro-fond))] text-c-accent">
          <IconeClone nom="calendrier" className="size-[22px]" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          {carte.titre && <b className="text-[14.5px] leading-[21px] font-medium">{carte.titre}</b>}
          <span className="text-[13px] leading-[19px] text-c-texte-2" aria-live="polite">
            {erreur ? <span className="text-marque">{erreur}</span> : sous}
          </span>
        </span>
      </div>
      {!muette && ligne("qui", TC.routine.qui, <Valeur agent={qui} nom={nomDe(qui)} />)}
      {attente && ouvert === "qui" && (
        <div className="flex flex-col gap-2 pt-1.5 pb-2 pl-24 @max-[700px]:mr-[-4px] @max-[700px]:ml-[-6px] @max-[700px]:pl-0">
          <div className={MENU} role="listbox" aria-label={TC.routine.listeAgents}>
            {vivants.map((a) => {
              const on = idDe(a) === agent;
              return (
                <button
                  key={idDe(a)}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={OPTION}
                  onClick={() => {
                    setAgent(idDe(a));
                    setErreur(null);
                    setOuvert("");
                  }}
                >
                  <Valeur agent={a} nom={nomDe(a)} />
                  <span className="flex-1" />
                  <IconeClone nom="valide" className={`size-4 text-c-texte ${on ? "" : "invisible"}`} />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {!muette && ligne("quand", TC.quand, quandEnMots(f, zone, maintenant))}
      {attente && ouvert === "quand" && (
        <div className="flex flex-col gap-2 pt-1.5 pb-2 pl-24 @max-[700px]:mr-[-4px] @max-[700px]:ml-[-6px] @max-[700px]:pl-0">
          {"semaine" in f && (
            <div className="flex gap-1.5 @max-[700px]:justify-between @max-[700px]:gap-0" role="group" aria-label={TC.routine.joursGroupe}>
              {TC.routine.pastilles.map(([court, nom], i) => {
                const on = f.semaine.includes(i + 1);
                return (
                  <button
                    key={nom}
                    type="button"
                    aria-pressed={on}
                    aria-label={nom}
                    className={`${PUCE} ${on ? "bg-c-accent text-white" : "bg-c-champ-5 text-c-texte-2 hover:bg-c-trait hover:text-c-texte"}`}
                    onClick={() => changer(avecJour(f, i + 1))}
                  >
                    {court}
                  </button>
                );
              })}
            </div>
          )}
          <div ref={heures} className={MENU} role="listbox" aria-label={TC.routine.listeHeures}>
            {liste.map((x) => (
              <button key={x} type="button" role="option" aria-selected={x === heure} className={OPTION} onClick={() => changer(avecHeure(f, x, zone))}>
                <span className="flex-1">{heureEnMots(x)}</span>
                <IconeClone nom="valide" className={`size-4 text-c-texte ${x === heure ? "" : "invisible"}`} />
              </button>
            ))}
          </div>
        </div>
      )}
      {carte.etat !== "refusee" && t !== null && !Number.isNaN(t) && (
        <div className={LIGNE}>
          <span className={NOM}>{TC.routine.prochaine}</span>
          <span className={VALEUR}>{instantEnMots(t, zone, maintenant)}</span>
        </div>
      )}
      {attente && (
        <div className="mt-2 flex w-full items-center justify-between gap-0.5">
          <button type="button" className={`${REFUSER} ${OCCUPE}`} aria-disabled={occupe} onClick={() => void trancher("refuser")}>
            {TC.refuser}
          </button>
          <button type="button" className={`${BOUTON} ${OCCUPE}`} aria-disabled={occupe} onClick={() => void trancher("accepter")}>
            {TC.accepter}
          </button>
        </div>
      )}
    </div>
  );
}
