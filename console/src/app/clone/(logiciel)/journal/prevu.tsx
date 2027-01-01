"use client";

import Link from "next/link";
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAgents, VisageAgent } from "@/components/clone/agents";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { flechesRadio } from "@/components/clone/glisse";
import { useProfilClone, VisageClone } from "@/components/clone/mascotte";
import { type MenuLigne, type Ouverture, SANS_MENU_SYSTEME_TEL, useMenuContexte } from "@/components/clone/menu-contexte";
import { BOUTON } from "@/components/clone/styles";
import { type AgentVu, PREMIER } from "@/lib/clone-agents";
import { eclater } from "@/lib/clone-cible";
import { type LigneMenu, lignesDeRoutine, textesMenuJournal } from "@/lib/clone-menu";
import { instantEnMots, quandEnMots, type Routine, ROUTINES_MAX, routinesVues, routineVue, versFait } from "@/lib/clone-routines";
import { TC } from "@/lib/textes-clone";
import { BTN, BTN2 } from "../a-valider/styles";
import { lireFuseau, rien } from "../argent-commun";
import { Confirmer, OCCUPE, OCCUPE_LIEN } from "../gestes";
import { CIBLE_MS, JournalCible } from "./cible";
import { FenetreRoutine, PUCE } from "./fenetre-routine";

// « Prévu », la seconde vue du Journal, selon la planche (toile « Logiciel du clone », Journal : .rt-haut, .rt-liste) : les
// routines du titulaire, filtrées par agent, chacune sur une ligne (la tête de son agent, son titre et son état, quand elle
// revient) ; ouverte, Qui, la consigne, la prochaine et la dernière fois, la dernière réponse, puis Supprimer (après une
// confirmation), Mettre en pause ou Reprendre (au clic), Modifier et « Lancer maintenant ». Le « + » ouvre la fenêtre d'une
// nouvelle routine ; il s'éteint à 20. « Lancer maintenant » demande au clone une occurrence de plus, tout de suite : tant que
// le clone la dit lancée (`lancee`), le bouton est « Lancée », éteint, la ligne dit « En cours » et la dernière fois
// « Maintenant » ; la liste est alors relue toutes les 15 secondes, dix minutes au plus. « Voir », à côté de la dernière fois, mène à À valider
// pour une routine qui y attend (la planche), sinon aux lignes de « Fait » de la dernière tâche quand il y en a (versFait).
// Les routines viennent de la porte (GET /routines), relues par la console ; les plus récentes en haut, comme une routine
// créée dans la planche. Au clic droit, à l'appui long au téléphone, le menu d'une routine (la toile, menuRoutine ; décision
// de Julien du 13.12.2026, issue 457) offre les mêmes gestes que ses boutons, aux mêmes conditions.

/** Maintenant, pour « Aujourd’hui », « Demain » et la prochaine fois : lu dans le navigateur seulement, relu chaque minute. */
let instant = 0;
const lireInstant = () => (instant ||= Date.now());
function suivreInstant(changer: () => void) {
  // Relu à chaque ouverture de la vue : un retour après des heures ne part pas d'une heure dépassée.
  instant = Date.now();
  const t = setInterval(() => {
    instant = Date.now();
    changer();
  }, 60_000);
  return () => clearInterval(t);
}

/** Une écriture vers une route des routines : son statut et son corps, jamais d'exception. */
async function envoyer(methode: "POST" | "PUT" | "DELETE", chemin: string, corps?: unknown): Promise<{ ok: boolean; corps: Record<string, unknown> }> {
  const r = await fetch(chemin, {
    method: methode,
    headers: { ...(corps === undefined ? {} : { "content-type": "application/json" }), ...enteteCompte() },
    ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
  }).catch(() => null);
  return { ok: !!r?.ok, corps: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}
const erreurDe = (c: Record<string, unknown>) => (typeof c.erreur === "string" ? c.erreur : TC.erreurGenerale);

const plusRecentes = (l: Routine[]) => [...l].sort((a, b) => b.id - a.id);

/** La liste relue toutes les 15 s tant qu'une routine lancée n'est pas notée par le clone, 40 fois au plus (dix minutes). */
const RELIRE_MS = 15_000;
const RELECTURES = 40;

type Etat = { genre: "chargement" } | { genre: "erreur" } | { genre: "pret"; routines: Routine[] };

export function EcranPrevu() {
  const { agents } = useAgents();
  const profil = useProfilClone();
  const [fuseau = "UTC"] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  const maintenant = useSyncExternalStore(suivreInstant, lireInstant, () => 0);
  const [etat, setEtat] = useState<Etat>({ genre: "chargement" });
  const [filtre, setFiltre] = useState<number | "tous">("tous");
  const [ouvert, setOuvert] = useState<number | null>(null);
  const [occupe, setOccupe] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [supprimer, setSupprimer] = useState<Routine | null>(null);
  const [fenetre, setFenetre] = useState<{ routine: Routine | null } | null>(null);
  const { voir, taches, routine } = useContext(JournalCible);
  const { ouvrir: ouvrirMenu, appui, menu } = useMenuContexte();
  /** Le menu d'une ligne : ses lignes, calculées par la ligne, sous son titre. */
  const menuDe = (titre: string, lignes: () => LigneMenu[]): MenuLigne => {
    const ouvrirIci = (e: Ouverture | React.MouseEvent<Element>) => ouvrirMenu(e, titre, lignes());
    return { onContextMenu: ouvrirIci, onPointerDown: (e) => appui(e, ouvrirIci) };
  };

  // silencieuse : une panne laisse la liste en place (une relecture après un geste refusé, la fenêtre encore ouverte).
  const lire = useCallback(async (silencieuse = false) => {
    const r = await fetch("/api/clone/routines", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
    const v = r?.ok ? await r.json().catch(() => null) : null;
    if (Array.isArray(v)) setEtat({ genre: "pret", routines: plusRecentes(routinesVues(v)) });
    else if (!silencieuse) setEtat({ genre: "erreur" });
  }, []);
  useEffect(() => {
    // La première lecture, à l'ouverture de la vue (une lecture du réseau : l'état suit sa réponse).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'état change à la réponse, pas pendant l'effet
    void lire();
  }, [lire]);

  const liste = etat.genre === "pret" ? etat.routines : [];
  // Les routines que le clone dit lancées : la liste est relue tant qu'il y en a une, le compteur repartant à chaque lancement.
  const lancees = liste
    .filter((r) => r.lancee || r.relaisEtat === "en_cours")
    .map((r) => r.id)
    .join(",");
  const [relance, setRelance] = useState(0);
  useEffect(() => {
    if (!lancees) return;
    let n = 0;
    const t = setInterval(() => {
      if (++n > RELECTURES) clearInterval(t);
      else void lire(true);
    }, RELIRE_MS);
    return () => clearInterval(t);
  }, [lancees, relance, lire]);
  const agentDe = (id: number): AgentVu | null => agents?.find((a) => a.id === id) ?? null;
  const nomDe = (id: number) => (id === PREMIER ? profil.nom : (agentDe(id)?.prenom ?? ""));
  // Une réponse arrivée après une suppression ne ramène pas la routine (nouvelle : seulement à la création).
  const remplacer = (r: Routine, nouvelle = false) =>
    setEtat((x) => (x.genre === "pret" && (nouvelle || x.routines.some((y) => y.id === r.id)) ? { genre: "pret", routines: plusRecentes([r, ...x.routines.filter((y) => y.id !== r.id)]) } : x));
  const retirer = (id: number) => setEtat((x) => (x.genre === "pret" ? { genre: "pret", routines: x.routines.filter((y) => y.id !== id) } : x));

  // Les filtres : « Tous », puis chaque agent qui a une routine, dans l'ordre de la liste. Un filtre dont l'agent n'a plus de
  // routine reste posé, et la liste dit « Aucune routine » (la toile, .rt-aucune).
  const auteurs = [...new Set(liste.map((r) => r.agent))];
  const choisi = filtre;
  const vues = liste.filter((r) => choisi === "tous" || r.agent === choisi);
  const plein = liste.length >= ROUTINES_MAX;
  // Une routine choisie dans la recherche (cible.ts) : une fois la liste lue, le filtre revient à « Tous », la routine
  // s'ouvre, le focus va sur sa ligne et elle ressort ; une seule fois par demande. Absente (créée depuis la lecture), la liste
  // est relue une fois. Une panne de la lecture, ou dix secondes passées, oublie la demande : elle ne s'ouvrira pas plus tard, sans qu'on l'ait demandée.
  const racine = useRef<HTMLDivElement>(null);
  const servie = useRef(0);
  const relue = useRef(0);
  const lu = etat.genre;
  const viseeLa = routine !== null && liste.some((r) => r.id === routine.routine);
  useEffect(() => {
    if (!routine || lu === "chargement" || servie.current === routine.n) return;
    if (lu === "erreur" || Date.now() - routine.t >= CIBLE_MS) {
      servie.current = routine.n;
      return;
    }
    if (!viseeLa) {
      if (relue.current !== routine.n) {
        relue.current = routine.n;
        void lire(true);
      } else servie.current = routine.n;
      return;
    }
    servie.current = routine.n;
    const id = routine.routine;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- une demande venue d'un autre écran, servie une fois la liste lue
    setFiltre("tous");
    setOuvert(id);
    const ligne = () => [...(racine.current?.querySelectorAll<HTMLElement>("[data-testid]") ?? [])].find((el) => el.dataset.testid === `routine-${id}`);
    // La ligne seule ressort, comme la planche (son bouton), pas le détail ouvert dessous.
    const bouton = () => ligne()?.querySelector<HTMLElement>("button[aria-expanded]");
    eclater(bouton, 160, (el) => el.focus({ preventScroll: true }));
  }, [routine, lu, viseeLa, lire]);
  const valeursFiltre: (number | "tous")[] = ["tous", ...auteurs];

  const basculerPause = async (r: Routine) => {
    if (occupe !== null) return;
    setOccupe(r.id);
    setNote(null);
    const x = await envoyer("PUT", `/api/clone/routines/${r.id}`, { active: !r.active });
    const lue = x.ok ? routineVue(x.corps) : null;
    if (lue) remplacer(lue);
    else {
      setNote(erreurDe(x.corps));
      await lire(true);
    }
    setOccupe(null);
  };

  const lancer = async (r: Routine) => {
    if (occupe !== null || r.lancee) return;
    setOccupe(r.id);
    setNote(null);
    const x = await envoyer("POST", `/api/clone/routines/${r.id}/lancer`);
    if (x.ok) {
      remplacer({ ...r, lancee: true });
      setRelance((n) => n + 1);
    } else {
      setNote(erreurDe(x.corps));
      await lire(true);
    }
    setOccupe(null);
  };

  // Toujours là, vide sans note : un lecteur d'écran annonce le texte qui y arrive.
  const zoneNote = (
    <p role="status" className="m-0 text-[14px] text-c-texte-2 empty:hidden">
      {note}
    </p>
  );

  if (etat.genre === "chargement")
    return (
      <div role="status" className="flex flex-col gap-2.5" aria-busy="true" aria-label={TC.chargement}>
        {[0, 1, 2, 3].map((k) => (
          <span key={k} className="block h-[60px] animate-[rt-sq_1.4s_ease-in-out_infinite] rounded-[14px] bg-c-eteint motion-reduce:animate-none" />
        ))}
      </div>
    );
  if (etat.genre === "erreur")
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 pb-16 text-center">
        <p className="m-0 text-[16px] leading-6 font-medium text-c-texte">{TC.prevu.erreur}</p>
        <button
          type="button"
          className={BOUTON}
          onClick={() => {
            setEtat({ genre: "chargement" });
            void lire();
          }}
        >
          {TC.reessayer}
        </button>
      </div>
    );

  return (
    <div ref={racine} className="contents">
      {zoneNote}
      {/* .rt-haut : les filtres, qui défilent de côté, puis le « + » ; 12 px de moins dessous (8 au téléphone). */}
      <div className="-mb-3 flex items-center gap-2 @max-[700px]:-mb-2">
        <div
          role="radiogroup"
          aria-label={TC.prevu.filtres}
          className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onKeyDown={(e) =>
            flechesRadio(e, valeursFiltre, valeursFiltre.indexOf(choisi), (v) => {
              setFiltre(v);
              setOuvert(null);
            })
          }
        >
          {liste.length > 0 &&
            valeursFiltre.map((v) => {
              const on = v === choisi;
              const a = v === "tous" ? null : agentDe(v);
              return (
                <button
                  key={String(v)}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on || (v === "tous" && !valeursFiltre.includes(choisi)) ? 0 : -1}
                  onClick={() => {
                    setFiltre(v);
                    setOuvert(null);
                  }}
                  className={`${PUCE} ${v === "tous" ? "" : "pl-1.5"} ${on ? "bg-c-choisi text-c-texte" : "bg-c-carte text-c-texte-2 hover:bg-c-survol hover:text-c-texte"}`}
                >
                  {v !== "tous" && (v === PREMIER ? <VisageClone className="size-6" /> : a ? <VisageAgent agent={a} className="size-6" /> : null)}
                  {v === "tous" ? TC.prevu.tous : nomDe(v) || TC.prevu.filtres}
                </button>
              );
            })}
        </div>
        <button
          type="button"
          aria-label={TC.prevu.nouvelle}
          title={plein ? TC.prevu.plein(ROUTINES_MAX) : TC.prevu.nouvelle}
          aria-disabled={plein}
          onClick={() => {
            if (plein) return;
            setNote(null);
            setFenetre({ routine: null });
          }}
          className="grid size-9 flex-none cursor-pointer place-items-center rounded-full border-0 bg-c-carte text-c-texte hover:bg-c-survol aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte aria-disabled:hover:bg-eteint-fond"
        >
          <svg width="20" height="20" viewBox="-96 -64 640 640" aria-hidden="true">
            <path
              fill="currentColor"
              d="M256 80c0-17.7-14.3-32-32-32s-32 14.3-32 32v144H48c-17.7 0-32 14.3-32 32s14.3 32 32 32h144v144c0 17.7 14.3 32 32 32s32-14.3 32-32V288h144c17.7 0 32-14.3 32-32s-14.3-32-32-32H256z"
            />
          </svg>
        </button>
      </div>

      {!liste.length ? (
        // .rt-vide : la tête du clone et « Aucune routine », au milieu de ce qui reste de la colonne.
        <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16">
          <VisageClone place="milieu" className="size-24" />
          <p className="m-0 text-[24px] leading-[30px] font-medium text-c-texte">{TC.prevu.aucune}</p>
        </div>
      ) : !vues.length ? (
        <p className="m-0 px-3 py-6 text-[14px] text-c-texte-3">{TC.prevu.aucune}</p>
      ) : (
        <section aria-label={TC.prevu.liste} className="flex flex-col gap-0.5">
          {vues.map((r) => (
            <LigneRoutine
              key={r.id}
              r={r}
              agent={r.agent === PREMIER ? "clone" : agentDe(r.agent)}
              nom={nomDe(r.agent)}
              nomClone={profil.nom}
              fuseau={fuseau}
              maintenant={maintenant}
              ouverte={ouvert === r.id}
              menuDe={menuDe}
              voirFait={versFait(r, taches) ? () => voir(r.tache!) : undefined}
              basculer={() => setOuvert(ouvert === r.id ? null : r.id)}
              occupee={occupe === r.id}
              lancee={r.lancee && r.active}
              pause={() => void basculerPause(r)}
              lancer={() => void lancer(r)}
              modifier={() => {
                setNote(null);
                setFenetre({ routine: r });
              }}
              supprimer={() => {
                setNote(null);
                setSupprimer(r);
              }}
            />
          ))}
        </section>
      )}

      <Confirmer
        question={supprimer ? TC.prevu.supprimerQuestion(supprimer.titre) : ""}
        action={TC.supprimer}
        ouvert={supprimer !== null}
        fermer={() => setSupprimer(null)}
        faire={async () => {
          if (!supprimer) return;
          const id = supprimer.id;
          const x = await envoyer("DELETE", `/api/clone/routines/${id}`);
          if (x.ok) {
            retirer(id);
            if (ouvert === id) setOuvert(null);
          } else {
            setNote(erreurDe(x.corps));
            await lire(true);
          }
        }}
      />
      {menu}
      {fenetre && (
        <FenetreRoutine
          routine={fenetre.routine}
          agentDepart={fenetre.routine ? null : choisi === "tous" ? PREMIER : choisi}
          agents={agents ?? []}
          nomClone={profil.nom}
          fuseau={fuseau}
          maintenant={maintenant}
          fermer={() => setFenetre(null)}
          envoyer={async (corps) => {
            const nouvelle = !fenetre.routine;
            const x = nouvelle ? await envoyer("POST", "/api/clone/routines", corps) : await envoyer("PUT", `/api/clone/routines/${fenetre.routine!.id}`, corps);
            const lue = x.ok ? routineVue(x.corps) : null;
            if (!lue) {
              // Une création peut avoir réussi sans se relire : la liste relue l'aurait montrée, avant un second essai.
              if (nouvelle) void lire(true);
              return erreurDe(x.corps);
            }
            remplacer(lue, nouvelle);
            if (nouvelle) {
              setFiltre("tous");
              setOuvert(lue.id);
            }
            setFenetre(null);
            return null;
          }}
        />
      )}
    </div>
  );
}

/** L'état d'une routine sur sa ligne (la toile : rien pour une routine faite). */
function etatDeLaLigne(r: Routine, nomClone: string): { texte: string; rouge: boolean } | null {
  if (r.etat === "indisponible") return r.active ? null : { texte: TC.prevu.etats.indisponible, rouge: false };
  if ("une_fois" in r.frequence && r.derniere !== null && !r.active) return { texte: TC.prevu.terminee, rouge: false };
  if (!r.active) return { texte: TC.prevu.enPause, rouge: false };
  if (r.etat && r.etat !== "faite") return { texte: texteEtat(r.etat, nomClone), rouge: r.etat === "panne" };
  // L'agent a fini : ce que le clone a fait de sa remise.
  if (r.relaisEtat === "en_cours") return { texte: TC.prevu.enCours, rouge: false };
  if (r.relaisEtat === "sans_remise") return { texte: TC.prevu.relaisIncomplet, rouge: false };
  if (r.relaisEtat && r.relaisEtat !== "faite") return { texte: texteEtat(r.relaisEtat, nomClone), rouge: r.relaisEtat === "panne" };
  return null;
}

function texteEtat(e: NonNullable<Routine["etat"]>, nomClone: string): string {
  const t = TC.prevu.etats[e];
  return typeof t === "function" ? t(nomClone) : t;
}

/** Le relais dans le détail : le clone seul tant qu'il n'a rien reçu, sinon ce qui lui est arrivé. */
function relaisEnMots(e: Routine["relaisEtat"], nomClone: string): string {
  if (!e) return nomClone;
  if (e === "sans_remise") return TC.prevu.relaisEtat(nomClone, TC.prevu.relaisSansRemise);
  const t = e === "en_cours" ? TC.prevu.enCours : e === "pause" ? TC.prevu.enPause : texteEtat(e, nomClone);
  return TC.prevu.relaisEtat(nomClone, t.charAt(0).toLowerCase() + t.slice(1));
}

function LigneRoutine({
  r,
  agent,
  nom,
  nomClone,
  fuseau,
  maintenant,
  ouverte,
  menuDe,
  voirFait,
  basculer,
  occupee,
  lancee,
  pause,
  lancer,
  modifier,
  supprimer,
}: {
  r: Routine;
  agent: AgentVu | "clone" | null;
  nom: string;
  nomClone: string;
  fuseau: string;
  maintenant: number;
  ouverte: boolean;
  /** Le menu du clic droit et de l'appui long, avec les lignes que la ligne calcule. */
  menuDe: (titre: string, lignes: () => LigneMenu[]) => MenuLigne;
  /** « Voir » vers les lignes de « Fait » de la dernière tâche (versFait) ; absent sinon. */
  voirFait?: () => void;
  basculer: () => void;
  occupee: boolean;
  /** Lancée maintenant (le clone le dit), l'occurrence pas encore notée. */
  lancee: boolean;
  pause: () => void;
  lancer: () => void;
  modifier: () => void;
  supprimer: () => void;
}) {
  // Son agent parti, la routine s'est arrêtée ; réattribuée et repartie, elle ne l'est plus.
  const parti = r.etat === "indisponible" && !r.active;
  const fini = "une_fois" in r.frequence && r.derniere !== null && !r.active;
  const eteinte = parti || !r.active;
  // Lancée : « En cours » sur la ligne, comme la toile ; la réponse d'avant n'est plus montrée.
  const etat = lancee && !parti ? { texte: TC.prevu.enCours, rouge: false } : etatDeLaLigne(r, nomClone);
  const pret = maintenant > 0;
  const quand = pret ? quandEnMots(r.frequence, fuseau, maintenant) : "";
  const prochaine = r.active && !parti && r.prochaine !== null && pret ? instantEnMots(r.prochaine, fuseau, maintenant) : "";
  const derniere = lancee ? TC.prevu.maintenant : r.derniere !== null && pret ? instantEnMots(r.derniere, fuseau, maintenant) : "";
  const id = `routine-${r.id}`;
  // Les gestes de ses boutons, aux mêmes conditions ; pendant qu'une demande sur elle est en route (ses boutons éteints), le
  // menu n'offre rien et celui du système reste.
  const menu = menuDe(r.titre, () => (occupee ? [] : lignesDeRoutine({ active: r.active, parti, fini, lancee }, { modifier, pause, lancer, supprimer }, textesMenuJournal(TC))));
  return (
    <div className={`rounded-[14px] text-c-texte ${ouverte ? "bg-c-carte" : ""}`} data-testid={id}>
      <button
        type="button"
        aria-expanded={ouverte}
        aria-controls={ouverte ? `${id}-detail` : undefined}
        onClick={basculer}
        onContextMenu={menu.onContextMenu}
        onPointerDown={menu.onPointerDown}
        className={`flex w-full cursor-pointer items-center gap-3.5 rounded-[14px] border-0 bg-transparent p-3 text-left text-[15px] leading-[22px] text-c-texte hover:bg-c-carte @max-[700px]:flex-wrap @max-[700px]:gap-y-0.5 ${SANS_MENU_SYSTEME_TEL}`}
      >
        <span className="grid size-9 flex-none place-items-center">
          {agent === "clone" ? (
            <VisageClone className={`size-[34px] ${parti ? "opacity-45 grayscale" : ""}`} />
          ) : agent ? (
            <VisageAgent agent={agent} className={`size-[34px] ${parti ? "opacity-45 grayscale" : ""}`} />
          ) : null}
          {nom && <span className="sr-only">{nom}</span>}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`[overflow-wrap:anywhere] ${eteinte ? "text-c-texte-3" : ""}`}>{r.titre}</span>
          {etat && !ouverte && <span className={`text-[13px] leading-[18px] ${etat.rouge ? "text-c-rouge" : "text-c-texte-3"}`}>{etat.texte}</span>}
        </span>
        <span
          className={`w-[190px] flex-none text-right text-[14px] ${eteinte ? "text-c-texte-3" : "text-c-texte-2"} @max-[700px]:order-2 @max-[700px]:w-full @max-[700px]:pl-[50px] @max-[700px]:text-left @max-[700px]:text-[13px]`}
          suppressHydrationWarning
        >
          {quand}
        </span>
      </button>
      {ouverte && (
        <div id={`${id}-detail`}>
          <dl className="m-0 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2 pr-4 pb-4 pl-[62px] text-[14px] leading-5 @max-[700px]:grid-cols-[84px_minmax(0,1fr)] @max-[700px]:pl-4">
            <dt className="text-c-texte-3">{TC.prevu.qui}</dt>
            <dd className="m-0 text-c-texte">{parti && nom ? TC.prevu.quiParti(nom) : nom}</dd>
            <dt className="text-c-texte-3">{TC.prevu.consigne}</dt>
            <dd className="m-0 whitespace-pre-line text-c-texte [overflow-wrap:anywhere]">{r.consigne}</dd>
            {prochaine && (
              <>
                <dt className="text-c-texte-3">{TC.prevu.prochaine}</dt>
                <dd className="m-0 text-c-texte" suppressHydrationWarning>
                  {prochaine}
                </dd>
              </>
            )}
            {derniere && (
              <>
                <dt className="text-c-texte-3">{TC.prevu.derniere}</dt>
                <dd className={`m-0 ${r.etat === "panne" && !lancee ? "text-c-rouge" : "text-c-texte"}`} suppressHydrationWarning>
                  {lancee
                    ? TC.prevu.derniereEtat(derniere, TC.prevu.enCours)
                    : r.etat && !(r.etat === "indisponible" && r.active)
                      ? TC.prevu.derniereEtat(derniere, texteEtat(r.etat, nomClone))
                      : derniere}
                  {lancee ? null : voirFait ? (
                    <button
                      type="button"
                      aria-label={`${TC.prevu.voir} : ${r.titre}`}
                      onClick={voirFait}
                      className="ml-2.5 cursor-pointer border-0 bg-transparent p-0 leading-normal font-medium text-c-texte-2 hover:text-c-texte hover:underline"
                    >
                      {TC.prevu.voir}
                    </button>
                  ) : r.etat === "a_valider" && (
                    <Link href="/clone/a-valider" aria-label={`${TC.prevu.voir} : ${r.titre}`} className="ml-2.5 leading-normal font-medium text-c-texte-2 no-underline hover:text-c-texte hover:underline">
                      {TC.prevu.voir}
                    </Link>
                  )}
                </dd>
              </>
            )}
            {r.reponse && !lancee && (
              <>
                <dt className="text-c-texte-3">{TC.prevu.reponse}</dt>
                <dd className="m-0 whitespace-pre-line text-c-texte [overflow-wrap:anywhere]">{r.reponse}</dd>
              </>
            )}
            {r.relais && (
              <>
                <dt className="text-c-texte-3">{TC.prevu.relais}</dt>
                <dd className="m-0 text-c-texte [overflow-wrap:anywhere]">
                  <span className={r.relaisEtat === "panne" && !lancee ? "text-c-rouge" : undefined}>
                    {lancee ? nomClone : relaisEnMots(r.relaisEtat, nomClone)}
                  </span>
                  {r.relaisEtat === "a_valider" && !lancee && (
                    <Link href="/clone/a-valider" aria-label={`${TC.prevu.voir} : ${r.titre}`} className="ml-2.5 leading-normal font-medium text-c-texte-2 no-underline hover:text-c-texte hover:underline">
                      {TC.prevu.voir}
                    </Link>
                  )}
                  {r.relaisReponse && !lancee && <p className="m-0 mt-1 whitespace-pre-line">{r.relaisReponse}</p>}
                </dd>
              </>
            )}
          </dl>
          {/* .rt-act : Supprimer à gauche, en rouge ; les gestes à droite, qui se partagent la largeur au téléphone. */}
          <div className="flex flex-wrap-reverse items-center justify-end gap-2 pr-4 pb-4 pl-[62px] @max-[700px]:pl-4">
            <button
              type="button"
              aria-label={`${TC.supprimer} : ${r.titre}`}
              aria-disabled={occupee}
              onClick={() => !occupee && supprimer()}
              className={`mr-auto h-9 cursor-pointer border-0 bg-transparent p-0 text-[14px] font-medium text-c-rouge hover:underline ${OCCUPE_LIEN}`}
            >
              {TC.supprimer}
            </button>
            {!parti && !fini && (
              <button type="button" aria-disabled={occupee} onClick={() => !occupee && pause()} className={`${BTN2} ${OCCUPE} @max-[700px]:flex-auto`}>
                {r.active ? TC.prevu.mettreEnPause : TC.prevu.reprendre}
              </button>
            )}
            <button type="button" aria-disabled={occupee} onClick={() => !occupee && modifier()} className={`${BTN2} ${OCCUPE} @max-[700px]:flex-auto`}>
              {TC.modifier}
            </button>
            {/* .rt-act .btn : seulement pour une routine qui tourne ; « Lancée », éteint à 0,5, une fois lancée. */}
            {!parti && r.active && (
              <button
                type="button"
                aria-disabled={occupee || lancee}
                onClick={() => !occupee && !lancee && lancer()}
                className={`${BTN} ${lancee ? "aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte" : OCCUPE} cursor-pointer @max-[700px]:flex-auto`}
              >
                {lancee ? TC.prevu.lancee : TC.prevu.lancer}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

