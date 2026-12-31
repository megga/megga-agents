"use client";

import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAgents, VisageAgent } from "@/components/clone/agents";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { IconeClone } from "@/components/clone/icones";
import { VisageClone, VisageMascotte } from "@/components/clone/mascotte";
import { type MenuLigne, type Ouverture, SANS_MENU_SYSTEME_TEL, useMenuContexte } from "@/components/clone/menu-contexte";
import { BOUTON2 } from "@/components/clone/styles";
import { PREMIER } from "@/lib/clone-agents";
import { eclater } from "@/lib/clone-cible";
import { dateDe, parJour } from "@/lib/clone-fil";
import {
  actionsDe,
  type AgentJournal,
  type ApplicationVue,
  apresRelecture,
  apresSuite,
  applicationVue,
  causeDeTache,
  confidentialiteEnMots,
  decisionEnMots,
  type DetailAction,
  detailsDe,
  etapeEnMots,
  etatEnMots,
  type Fil,
  filDe,
  type LigneTache,
  ligneDeLAction,
  ouvrirDeTache,
  type PageJournal,
  pageJournalDe,
  rattacher,
  titreEnMots,
} from "@/lib/clone-journal";
import { type LigneMenu, lignesDeFait, textesMenuJournal } from "@/lib/clone-menu";
import { heureLocaleEnMots, tacheDe } from "@/lib/clone-routines";
import { type TacheEnCours, tacheEnCoursDe } from "@/lib/clone-taches";
import type { LigneJournal } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";
import { ApercuFixe } from "../a-valider/ecran";
import { lireFuseau, rien } from "../argent-commun";
import { Confirmer, lireJson, poster } from "../gestes";
import { CIBLE_MS, JournalCible } from "./cible";

// Le Journal du clone, vue « Fait » (lot J3), selon les planches Journal de la toile : une ligne par tâche, rangée par
// journée. Fermée : le logo de son application (la tête de l'agent dans son coin quand ce n'est pas le clone ; sa tête seule
// sans application), son titre, un mot d'état quand ce n'est pas une réussite, son heure. Ouverte : ses étapes datées, la
// cause d'un « Échec » ou d'un « À vérifier » en dernière étape, la ligne de confidentialité, « Ouvrir » pour un « À
// vérifier » (le fil ou l'événement de l'action en cause, sinon l'accueil de son application). Un mail encore dans sa fenêtre
// s'annule depuis sa ligne. Les lignes viennent de GET /journal/taches (le contrat du lot J2), relues champ par champ
// (lib/clone-journal.ts) ; la page suivante se lit quand le bas de la liste arrive à l'écran.
//
// Sous chaque étape, ce que le Journal d'avant montrait de son action (décision de Julien du 31.12.2026) : qui l'a décidée
// (« Validé en lot », « Validé avec vos retouches »), ce qui l'a provoquée quand le titre de la ligne ne le dit pas, ce qui
// partait (à qui, l'objet, avant et après), le texte d'un mail vraiment parti, jamais celui d'un mail écarté ou annulé, et
// « Ouvrir » vers le fil ou l'événement. Ces actions viennent de GET /journal, lues avec la page et relues avec elle, d'un
// seul rendu : une ligne déjà affichée ne bouge pas.
//
// La tâche qui tourne chez le clone garde sa ligne, la première d'aujourd'hui : la tête de son agent, ce qu'elle fait, « En
// cours » avec ses ondes ; ouverte, ses étapes puis « Arrêter », sans confirmation (rien n'est supprimé ni payé). Arrêtée, elle dit
// « Arrêtée » jusqu'au prochain chargement. Elle est relue toutes les 15 s, chaque minute sans tâche, onglet visible ; finie,
// le Journal se relit pour montrer ce qu'elle a fait. Une tâche qui attend (une validation, une réponse, une connexion) est
// une ligne comme les autres, à son heure. « Voir » d'une routine (Prévu) ouvre la ligne de sa dernière tâche et referme les
// autres, l'amène au milieu de la vue et lui donne le focus ; une action choisie dans la recherche ouvre la ligne de sa
// tâche, qui ressort. Au clic droit, à l'appui long au téléphone, le menu de la ligne (décision de Julien du 13.12.2026,
// issue 457) : Arrêter la tâche qui tourne, Annuler un mail encore dans sa fenêtre.

/** La tâche en cours relue toutes les 15 s quand une ligne tourne, une fois sur quatre (chaque minute) sinon, onglet visible. */
const RELIRE_MS = 15_000;
const RELECTURE_SANS_TACHE = 4;

/** La tâche en cours relue : elle, null si rien ne tourne, undefined sur une panne (la ligne reste comme elle était). */
async function lireEnCours(): Promise<TacheEnCours | null | undefined> {
  const r = await fetch("/api/clone/taches", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  if (!r?.ok) return undefined;
  const v: unknown = await r.json().catch(() => undefined);
  return v === undefined ? undefined : tacheEnCoursDe(v);
}

/** Une page de « Fait » : la première, ou celle d'avant `avant` ; null sur une panne. */
async function lirePage(avant?: number): Promise<PageJournal | null> {
  const v = await lireJson<unknown>(`/api/clone/journal/taches${avant ? `?avant=${avant}` : ""}`);
  return v ? pageJournalDe(v) : null;
}

/** Les actions du Journal (GET /journal), pour le détail de chaque étape ; null sur une panne. */
async function lireActions(): Promise<LigneJournal[] | null> {
  return actionsDe(await lireJson<unknown>("/api/clone/journal"));
}

/** Ce que « Fait » range par journée : une ligne, ou la tâche en cours, datée de maintenant. */
type Element = { genre: "ligne"; l: LigneTache; le: string } | { genre: "cours"; le: string };

/** Le ton du mot d'état (la toile, .j-etat) : rouge, encre en 500, gris. */
const TONS = { rouge: "text-c-rouge", encre: "font-medium text-c-texte", gris: "text-c-texte-3" } as const;
/** La ligne (la toile, .fait-ligne) : 60 px au moins, 12 px autour, 14 px entre ses parties. */
const LIGNE =
  "flex min-h-[60px] min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-[14px] border-0 bg-transparent p-3 text-left text-[15px] leading-[22px] text-c-texte outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--c-accent)]";
/** Ce qui suit le titre (la toile, .j-fin) : le mot d'état puis l'heure ; au téléphone, le mot au-dessus de l'heure. */
const FIN = "flex flex-none items-center gap-3 text-[13px] leading-[18px] whitespace-nowrap @max-[700px]:flex-col @max-[700px]:items-end @max-[700px]:gap-0 @max-[700px]:text-right";
/** Le logo découpé dans son coin pour la tête de l'agent (la toile, .j-vis.coin .j-logo) : 2 px de fond autour de ses 20 px. */
const DECOUPE = "radial-gradient(circle at calc(100% - 5px) calc(100% - 5px), transparent 11.5px, black 12px)";
/** Les actions d'une ligne ouverte (la toile, .j-act) : à droite. */
const ACTIONS = "mt-2 flex flex-wrap-reverse justify-end gap-2";

/** L'heure d'une ligne ou d'une étape, dans le fuseau du titulaire. */
function heureDe(le: string, fuseau: string): string {
  const d = dateDe(le);
  return d ? heureLocaleEnMots(d.getTime(), fuseau) : "";
}

/** Une étape à l'écran : son heure, sa phrase, qui l'a décidée, et le détail de ses actions. */
type Pas = { cle: string; heure: string; t: string; decision?: string | null; details?: readonly DetailAction[] };

/** Les étapes d'une tâche qui ont une phrase, dans leur ordre ; `details` : le détail des actions de chaque étape. */
function pasDe(l: LigneTache, fuseau: string, noms: Readonly<Record<string, string>>, prenomDe: (agent: number) => string | null, details: readonly (readonly DetailAction[])[] = []): Pas[] {
  return l.etapes.flatMap((e, i) => {
    const t = etapeEnMots(e, { noms, prenom: prenomDe });
    return t ? [{ cle: String(i), heure: heureDe(e.le, fuseau), t, decision: decisionEnMots(e), details: details[i] }] : [];
  });
}

/**
 * Une action sous son étape, comme sa ligne du Journal d'avant : ce qui l'a provoquée, ce qui partait, le texte d'un mail
 * parti, le lien vers le fil ou l'événement. `nom` : ce que « Ouvrir » ouvre, pour un lecteur d'écran.
 */
function Action({ d, nom }: { d: DetailAction; nom: string }) {
  return (
    <div className="flex flex-col gap-1.5 text-c-texte empty:hidden [&+&]:mt-1.5" data-action={d.id}>
      {d.phrase && <span className="[overflow-wrap:anywhere]">{d.phrase}</span>}
      {d.cause && <span className="text-c-texte-2 [overflow-wrap:anywhere]">{d.cause}</span>}
      <ApercuFixe apercu={d.apercu} />
      {d.texte && (
        // Parti, le texte avec sa signature, tel qu'il est parti.
        <p className="m-0 text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="texte-parti">
          {d.texte}
        </p>
      )}
      {d.lien && (
        <a href={d.lien} target="_blank" rel="noopener noreferrer" aria-label={`${TC.ouvrir} : ${nom}`} className="self-start font-medium underline underline-offset-2">
          {TC.ouvrir}
        </a>
      )}
    </div>
  );
}

/**
 * Les étapes datées d'une tâche ouverte (la toile, .etapes) : six étapes et demie au plus, le reste défile dedans ; au
 * clavier, la liste qui défile prend le focus. `montree` : l'action que la recherche vise, amenée en haut de la liste.
 */
function Etapes({ pas, montree = null }: { pas: readonly Pas[]; montree?: number | null }) {
  const liste = useRef<HTMLUListElement>(null);
  const [defile, setDefile] = useState(false);
  // Mesurée quand les étapes changent : le détail d'une action peut dépasser la hauteur de la liste avec une seule étape.
  useLayoutEffect(() => {
    const el = liste.current;
    if (el) setDefile(el.scrollHeight > el.clientHeight + 1);
  }, [pas]);
  useEffect(() => {
    const el = liste.current;
    if (!el || montree === null) return;
    // Comparées une à une : le numéro n'entre jamais dans un sélecteur.
    const action = [...el.querySelectorAll<HTMLElement>("[data-action]")].find((x) => x.dataset.action === String(montree));
    if (!action) return;
    // La première action d'une étape vient avec la phrase de son étape.
    const vue = action.previousElementSibling?.hasAttribute("data-action") ? action : (action.closest("li") ?? action);
    el.scrollTop += vue.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, [montree]);
  if (!pas.length) return null;
  return (
    <ul
      ref={liste}
      tabIndex={defile || pas.length > 6 ? 0 : undefined}
      className="m-0 flex max-h-[178px] list-none flex-col gap-2 overflow-y-auto overscroll-contain p-0 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] focus-visible:rounded-[4px] focus-visible:outline-offset-4"
    >
      {pas.map((e) => (
        <li key={e.cle} className="flex gap-2.5" data-testid={e.cle === "cause" ? "cause-journal" : undefined}>
          <span className="min-w-14 flex-none whitespace-nowrap text-c-texte-3 tabular-nums" suppressHydrationWarning>
            {e.heure}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="flex flex-col">
              <span className="[overflow-wrap:anywhere]">{e.t}</span>
              {e.decision && <span className="text-[13px] leading-[18px] text-c-texte-3">{e.decision}</span>}
            </span>
            {e.details?.map((d) => (
              <Action key={d.id} d={d} nom={d.phrase ?? e.t} />
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function EcranJournal({
  page,
  actions: initiales = null,
  noms = {},
  enCours = null,
}: {
  page: PageJournal;
  /** Les actions de GET /journal, lues avec la page ; null sur une panne : les étapes restent sans détail jusqu'à la relecture. */
  actions?: readonly LigneJournal[] | null;
  /** Le nom de chaque serveur d'outils, par son identifiant. */
  noms?: Readonly<Record<string, string>>;
  enCours?: TacheEnCours | null;
}) {
  const [fil, setFil] = useState<Fil>(() => filDe(page));
  const [actions, setActions] = useState<readonly LigneJournal[]>(initiales ?? []);
  // L'action que la recherche vise : sa ligne s'ouvre, et la liste de ses étapes l'amène à la vue.
  const [montree, setMontree] = useState<number | null>(null);
  const [cours, setCours] = useState<TacheEnCours | null>(enCours);
  // La tâche que le titulaire vient d'arrêter : sa ligne dit « Arrêtée », sans bouton.
  const [arretee, setArretee] = useState<string | null>(null);
  const [arret, setArret] = useState(false);
  const [ouvertes, setOuvertes] = useState<ReadonlySet<string>>(() => new Set());
  const { agents } = useAgents();
  const [annuler, setAnnuler] = useState<number | null>(null);
  const { ouvrir, appui, menu } = useMenuContexte();
  const [note, setNote] = useState<string | null>(null);
  // Le fuseau du titulaire, celui que son navigateur annonce : les journées et les heures sont les siennes. `lireFuseau`
  // rend « fuseau|année » : seule la première moitié est un fuseau (comme la conversation).
  const [fuseau = "UTC"] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  const { cible, publier } = useContext(JournalCible);
  const racine = useRef<HTMLDivElement>(null);
  // Les lignes à l'écran, de la plus récente à la plus ancienne : celles des pages lues, les tâches qui attendent, et celles
  // qui tournent sans être la tâche que le clone mène (une reprise qui attend son tour : un mail validé à l'instant). La tâche
  // qu'il mène a déjà sa ligne « En cours ». Quand il mène une tâche fille, sa racine est l'une des lignes qui tournent, sans
  // qu'on sache laquelle : aucune n'est montrée, pour ne pas la dire deux fois.
  const menee = cours?.tache;
  const lignes = useMemo(() => {
    const vues = new Set<string>();
    const racineConnue = !menee || fil.enCours.some((l) => l.cours === "marche" && l.id === menee);
    return [...fil.enCours.filter((l) => l.cours === "attend" || (racineConnue && l.id !== menee)), ...fil.tete, ...fil.fond]
      .filter((l) => !vues.has(l.id) && !!vues.add(l.id))
      .sort((a, b) => Date.parse(b.le) - Date.parse(a.le));
  }, [fil, menee]);
  // Tant qu'une tâche tourne, le Journal se relit avec elle : finie, sa ligne rejoint sa journée sans attendre un rechargement.
  const tourne = useRef(false);
  useEffect(() => {
    tourne.current = fil.enCours.some((l) => l.cours === "marche");
  }, [fil]);
  // Les tâches de ces lignes, pour « Prévu » : « Voir » n'y paraît que si la ligne de la tâche est ici.
  useEffect(() => publier(new Set(lignes.flatMap((l) => tacheDe(l.id) ?? []))), [lignes, publier]);
  // La page et ses actions se relisent ensemble et se posent d'un seul rendu : le détail d'une étape ne vient pas après elle.
  const relire = useCallback(async () => {
    const [p, a] = await Promise.all([lirePage(), lireActions()]);
    if (a) setActions(a);
    if (p) setFil((f) => apresRelecture(f, p));
  }, []);
  // La page suivante, quand le bas de la liste arrive à l'écran : ses lignes s'ajoutent sous celles qu'on lit, rien ne bouge
  // au-dessus. Une panne laisse la liste comme elle est ; la lecture reprend au prochain passage du bas de la liste.
  const bas = useRef<HTMLDivElement>(null);
  const suite = fil.suite;
  useEffect(() => {
    const el = bas.current;
    if (!el || suite === null) return;
    let fini = false;
    let enVol = false;
    const o = new IntersectionObserver((vus) => {
      if (enVol || !vus.some((x) => x.isIntersecting)) return;
      enVol = true;
      void lirePage(suite).then((p) => {
        enVol = false;
        if (p && !fini) setFil((f) => (f.suite === suite ? apresSuite(f, p) : f));
      });
    });
    o.observe(el);
    return () => {
      fini = true;
      o.disconnect();
    };
  }, [suite]);
  // Une demande (« Voir » d'une routine, ou une action choisie dans la recherche) est servie une fois. Une action de la
  // recherche absente (arrivée depuis le chargement) fait relire le Journal une fois ; si sa tâche est plus bas que les pages
  // lues, trois pages de plus au plus sont lues ; puis la demande est servie ou oubliée.
  const servie = useRef(0);
  const relue = useRef(0);
  const descente = useRef({ n: 0, pages: 0 });
  useEffect(() => {
    if (!cible || servie.current === cible.n) return;
    if ("ligne" in cible && Date.now() - cible.t >= CIBLE_MS) {
      servie.current = cible.n;
      return;
    }
    const visee = "tache" in cible ? (lignes.find((l) => l.id === cible.tache)?.id ?? null) : ligneDeLAction(lignes, cible.ligne, actions);
    if (!visee) {
      if ("ligne" in cible && relue.current !== cible.n) {
        relue.current = cible.n;
        void relire();
        return;
      }
      // L'action est connue, sa ligne plus ancienne que la dernière lue : la page suivante.
      const le = "ligne" in cible ? actions.find((a) => a.id === cible.ligne)?.le : undefined;
      const plancher = lignes.length ? Date.parse(lignes[lignes.length - 1].le) : 0;
      if (descente.current.n !== cible.n) descente.current = { n: cible.n, pages: 0 };
      if (le && suite !== null && Date.parse(le) < plancher && descente.current.pages < 3) {
        descente.current.pages += 1;
        void lirePage(suite).then((p) => {
          if (p) setFil((f) => (f.suite === suite ? apresSuite(f, p) : f));
        });
        return;
      }
      servie.current = cible.n;
      return;
    }
    servie.current = cible.n;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- une demande venue d'un autre écran, servie une fois la liste lue
    setOuvertes(new Set([visee]));
    setMontree("ligne" in cible ? cible.ligne : null);
    // Comparées une à une : l'identifiant n'entre jamais dans un sélecteur.
    const li = [...(racine.current?.querySelectorAll<HTMLElement>("li[data-ligne]") ?? [])].find((x) => x.dataset.ligne === visee);
    const premier = li?.querySelector<HTMLElement>("button[aria-expanded]");
    if (!premier) return;
    premier.focus({ preventScroll: true });
    // Une action choisie dans la recherche ressort (sa ligne seule, comme la planche) ; celle d'une routine (« Voir ») vient seulement au milieu.
    if ("ligne" in cible) {
      eclater(() => premier, 160);
      return;
    }
    premier.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [cible, lignes, actions, suite, relire]);
  // La tâche qui tourne, telle que la page du Journal la donne, quand c'est bien elle : ses étapes déjà faites, et son mail
  // encore dans sa fenêtre (validé, il fait reprendre la tâche : sa ligne tourne pendant que le mail attend).
  const vivante = cours ? fil.enCours.find((l) => l.cours === "marche" && l.id === cours.tache) : undefined;
  // Un mail dans sa fenêtre : le Journal se relit quand il part, pour dire ce qu'il est devenu.
  const prochain = Math.min(...[...lignes, ...(vivante ? [vivante] : [])].flatMap((l) => l.envois.map((x) => Date.parse(x.part))));
  useEffect(() => {
    if (!Number.isFinite(prochain)) return;
    const t = setTimeout(() => void relire(), Math.max(0, prochain - Date.now()) + 3000);
    return () => clearTimeout(t);
  }, [prochain, relire]);
  // La tâche en cours relue, onglet visible, toutes les 15 s quand une ligne tourne, toutes les minutes sinon, et au retour sur
  // l'onglet : une tâche lancée après le chargement (une routine à son heure, « Lancer maintenant », un autre onglet) paraît,
  // une autre prend la place de la précédente, une tâche finie part (arrêtée par le titulaire, sa ligne reste « Arrêtée ») et
  // le Journal se relit pour montrer ce qu'elle a fait. `vue` : la dernière tâche que le clone a dite, pour ne réagir qu'à un
  // changement ; `ligneVue` : la ligne montrée, écrite aussi par l'arrêt au moment même.
  const vue = useRef<string | null>(enCours?.tache ?? null);
  const ligneVue = useRef({ cours, arretee });
  useEffect(() => {
    ligneVue.current = { cours, arretee };
  }, [cours, arretee]);
  useEffect(() => {
    let fini = false;
    let enVol = false;
    let tours = 0;
    const verifier = async () => {
      if (enVol || document.visibilityState !== "visible") return;
      enVol = true;
      const v = await lireEnCours();
      enVol = false;
      if (fini || v === undefined || (v?.tache ?? null) === vue.current) return;
      const avant = vue.current;
      vue.current = v?.tache ?? null;
      const { cours: c, arretee: a } = ligneVue.current;
      if (v) setCours(v);
      else if (c && c.tache !== a) setCours(null);
      if (avant) void relire();
    };
    const t = setInterval(() => {
      tours += 1;
      const { cours: c, arretee: a } = ligneVue.current;
      // Une ligne « Arrêtée » ne tourne plus : relue au rythme d'une page sans tâche.
      if ((c && c.tache !== a) || tourne.current || tours % RELECTURE_SANS_TACHE === 0) void verifier();
      if (tourne.current) void relire();
    }, RELIRE_MS);
    const auRetour = () => void verifier();
    document.addEventListener("visibilitychange", auRetour);
    return () => {
      fini = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", auRetour);
    };
  }, [relire]);
  // Un seul arrêt à la fois, même sur deux clics du même rendu.
  const arretEnVol = useRef(false);
  const arreter = async (t: TacheEnCours) => {
    if (arretEnVol.current) return;
    arretEnVol.current = true;
    setArret(true);
    setNote(null);
    const r = await poster("/api/clone/taches", { tache: t.tache });
    arretEnVol.current = false;
    setArret(false);
    if (!r.ok) return setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
    if (r.corps.etat === "arretee") {
      ligneVue.current = { ...ligneVue.current, arretee: t.tache };
      return setArretee(t.tache);
    }
    // Rien à arrêter : elle venait de finir. Sa ligne part (si c'est encore elle), le Journal montre ce qu'elle a fait ; la
    // relecture suivante ne relit pas le Journal une seconde fois pour elle.
    if (vue.current === t.tache) vue.current = null;
    setCours((c) => (c?.tache === t.tache ? null : c));
    await relire();
  };
  /** Le menu d'une ligne qui offre un geste ; les lignes ne se calculent qu'à l'ouverture. */
  const menuDe = (titre: string, lignes: () => LigneMenu[]): MenuLigne => {
    const ouvrirIci = (e: Ouverture | React.MouseEvent) => ouvrir(e, titre, lignes());
    return { onContextMenu: ouvrirIci, onPointerDown: (e) => appui(e, ouvrirIci) };
  };
  const demanderAnnulation = (action: number) => {
    setNote(null);
    setAnnuler(action);
  };
  const basculer = (id: string) => {
    // Une ligne ouverte ou fermée à la main : la recherche n'y ramène plus son action.
    setMontree(null);
    setOuvertes((o) => {
      const n = new Set(o);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  };
  /** Le prénom d'un agent : celui de la liste des agents, sinon celui que la page du Journal donne ; null pour un agent supprimé. */
  const prenomDe = (id: number): string | null => agents?.find((a) => a.id === id)?.prenom ?? fil.agents[id]?.prenom ?? null;
  const zoneNote = note && (
    <p role="status" className="m-0 text-[14px] text-c-texte-2">
      {note}
    </p>
  );
  // Le Journal du premier jour (la toile, .vide-j) : la tête du clone et « Rien pour l'instant », au milieu de ce qui reste
  // de la colonne.
  if (!lignes.length && !cours && suite === null)
    return (
      <>
        {zoneNote}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16">
          <VisageClone place="milieu" className="size-24" />
          <p className="m-0 text-[24px] leading-[30px] font-medium text-c-texte">{TC.journalVide}</p>
        </div>
      </>
    );
  return (
    <div ref={racine} className="contents">
      {zoneNote}
      {parJour<Element>([...(cours ? [{ genre: "cours" as const, le: new Date().toISOString() }] : []), ...lignes.map((l) => ({ genre: "ligne" as const, l, le: l.le }))], fuseau).map((g) => (
        <section key={g.jour ?? ""}>
          {g.jour && (
            <h2 className="m-0 mb-1.5 ml-3 text-[13px] leading-[18px] font-medium text-c-texte-3" suppressHydrationWarning>
              {g.jour}
            </h2>
          )}
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {g.lignes.map((x) =>
              x.genre === "cours" ? (
                cours && (
                  <li key={`cours-${cours.tache}`}>
                    <LigneEnCours
                      tache={cours}
                      vu={fil.agents[cours.agent]}
                      pas={vivante ? pasDe(vivante, fuseau, noms, prenomDe, detailsDe(vivante, rattacher(vivante, actions))) : []}
                      envois={vivante?.envois}
                      annuler={demanderAnnulation}
                      arretee={arretee === cours.tache}
                      occupe={arret}
                      arreter={() => void arreter(cours)}
                      ouvrir={() => void relire()}
                      menuDe={menuDe}
                    />
                  </li>
                )
              ) : (
                <LigneFaite
                  key={x.l.id}
                  l={x.l}
                  ouverte={ouvertes.has(x.l.id)}
                  basculer={() => basculer(x.l.id)}
                  fuseau={fuseau}
                  noms={noms}
                  actions={actions}
                  montree={montree}
                  vu={fil.agents[x.l.agent]}
                  prenomDe={prenomDe}
                  menuDe={menuDe}
                  annuler={demanderAnnulation}
                />
              ),
            )}
          </ul>
        </section>
      ))}
      {suite !== null && <div ref={bas} aria-hidden="true" className="-mt-7 h-px" />}
      <Confirmer
        question={TC.annulerEnvoiConfirmer}
        action={TC.annulerEnvoi}
        renoncer={TC.laisserPartir}
        ouvert={annuler !== null}
        fermer={() => setAnnuler(null)}
        faire={async () => {
          const r = await poster("/api/clone/journal", { geste: "annuler", id: annuler });
          setNote(r.ok ? TC.envoiAnnule : typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          await relire();
        }}
      />
      {menu}
    </div>
  );
}

/**
 * La tête d'un agent (la toile, .j-tete-ag et .j-coin) : le clone, un agent de la liste, sinon la mascotte que la page du
 * Journal donne ; un rond neutre (.j-neutre) pour un agent supprimé, ou tant que sa tête n'est pas connue : une autre tête
 * serait fausse.
 */
function Tete({ id, vu, className }: { id: number; vu: AgentJournal | undefined; className: string }) {
  const { agents } = useAgents();
  if (id === PREMIER) return <VisageClone className={className} />;
  const a = agents?.find((x) => x.id === id);
  if (a) return <VisageAgent agent={a} className={className} />;
  if (vu?.mascotte) return <VisageMascotte nom={vu.mascotte} className={className} />;
  return <span className={`block rounded-full bg-c-eleve ${className}`} />;
}

/**
 * Ce qui ouvre une ligne (la toile, .j-vis) : dans 36 px, le logo de l'application en 30 px, découpé dans son coin pour la
 * tête de l'agent en 20 px quand ce n'est pas le clone ; sans application, la tête de l'agent seule. Un logo qui manque
 * laisse l'initiale de l'application.
 */
function Vignette({ application, agent, vu }: { application: ApplicationVue | null; agent: number; vu: AgentJournal | undefined }) {
  const [casse, setCasse] = useState(false);
  if (!application)
    return (
      <span aria-hidden="true" className="grid size-9 flex-none place-items-center">
        <Tete id={agent} vu={vu} className="size-[30px]" />
      </span>
    );
  const coin = agent !== PREMIER;
  const decoupe = coin ? { maskImage: DECOUPE, WebkitMaskImage: DECOUPE } : undefined;
  return (
    <span aria-hidden="true" className="relative grid size-9 flex-none place-items-center">
      {application.logo && !casse ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo copié sur notre domaine (public/logos/), petit, sans optimisation à faire
        <img src={application.logo} alt="" width={30} height={30} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-[30px] object-contain" style={decoupe} onError={() => setCasse(true)} />
      ) : (
        <span className="grid size-[30px] place-items-center rounded-[8px] bg-c-champ text-[15px] font-medium text-c-texte" style={decoupe}>{application.nom.slice(0, 1).toUpperCase()}</span>
      )}
      {coin && (
        <span className="absolute -right-0.5 -bottom-0.5 size-5">
          <Tete id={agent} vu={vu} className="size-5" />
        </span>
      )}
    </span>
  );
}

/** Une ligne de « Fait » : une tâche finie, ou qui attend. */
function LigneFaite({
  l,
  ouverte,
  basculer,
  fuseau,
  noms,
  actions,
  montree,
  vu,
  prenomDe,
  menuDe,
  annuler,
}: {
  l: LigneTache;
  ouverte: boolean;
  basculer: () => void;
  fuseau: string;
  noms: Readonly<Record<string, string>>;
  /** Les actions du Journal (GET /journal) : le détail de chaque étape. */
  actions: readonly LigneJournal[];
  /** L'action que la recherche vise, si elle est dans cette ligne. */
  montree: number | null;
  vu: AgentJournal | undefined;
  prenomDe: (agent: number) => string | null;
  /** Le menu du clic droit et de l'appui long : Annuler un mail encore dans sa fenêtre, comme son bouton. */
  menuDe: (titre: string, lignes: () => LigneMenu[]) => MenuLigne;
  annuler: (action: number) => void;
}) {
  const detail = useId();
  const titre = titreEnMots(l.titre);
  const application = l.applications.map((s) => applicationVue(s, noms)).find((a) => a !== null) ?? null;
  // Une tâche qui attend une validation le dit par le mot d'À valider ; les autres attentes n'ont pas encore leur mot.
  const etat = l.cours === "marche" ? { mot: TC.prevu.enCours, ton: "gris" as const } : l.cours ? (l.attend === "validation" ? { mot: TC.aValider, ton: "encre" as const } : null) : etatEnMots(l.etat);
  // Un mail encore dans sa fenêtre : Annuler ; les autres lignes gardent le menu du système.
  const lm = l.envois.length ? menuDe(titre, () => lignesDeFait({ annuler: () => annuler(l.envois[0].episode) }, textesMenuJournal(TC))) : undefined;
  // Lus par un lecteur d'écran après le titre, l'état et l'heure : l'application, puis l'agent quand son visage seul le dit
  // (rien pour un agent supprimé, qui n'a plus de prénom).
  const agent = !application || l.agent !== PREMIER ? prenomDe(l.agent) : null;
  const dits = [application?.nom, agent].filter(Boolean);
  // Les actions de chaque étape, et la cause d'un « Échec » ou d'un « À vérifier » : la dernière étape, à l'heure de la ligne.
  const rattachees = ouverte ? rattacher(l, actions) : [];
  const cause = ouverte ? causeDeTache(l, noms) : null;
  const pas = ouverte ? [...pasDe(l, fuseau, noms, prenomDe, detailsDe(l, rattachees)), ...(cause ? [{ cle: "cause", heure: heureDe(l.le, fuseau), t: cause }] : [])] : [];
  const confidentialite = ouverte ? confidentialiteEnMots(l) : null;
  const lien = ouverte ? ouvrirDeTache(l, rattachees) : null;
  return (
    <li className={`rounded-[14px] text-c-texte ${ouverte ? "bg-c-carte" : ""}`} data-testid={`journal-${l.id}`} data-ligne={l.id} data-tache={tacheDe(l.id) ?? undefined}>
      <div className="flex items-center rounded-[14px] transition-[background-color] duration-150 hover:bg-c-carte @max-[700px]:flex-wrap">
        <button
          type="button"
          aria-expanded={ouverte}
          aria-controls={ouverte && (pas.length > 0 || confidentialite || lien) ? detail : undefined}
          onClick={basculer}
          onContextMenu={lm?.onContextMenu}
          onPointerDown={lm?.onPointerDown}
          className={`${LIGNE} ${l.envois.length ? "@max-[700px]:basis-full" : ""} ${lm ? SANS_MENU_SYSTEME_TEL : ""}`}
        >
          <Vignette application={application} agent={l.agent} vu={vu} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{titre}</span>
          <span className="sr-only">, </span>
          <span className={FIN}>
            {etat && (
              <>
                <span className={TONS[etat.ton]}>{etat.mot}</span>
                <span className="sr-only">, </span>
              </>
            )}
            <span className="text-c-texte-3 tabular-nums" suppressHydrationWarning>
              {heureDe(l.le, fuseau)}
            </span>
          </span>
          {dits.length > 0 && <span className="sr-only">, {dits.join(", ")}</span>}
        </button>
        {l.envois.map((x) => (
          // La toile, .j-envoi : sur la ligne, fermée ou ouverte (la fenêtre d'un envoi ne dure que quelques secondes) ; au
          // téléphone, sous le titre.
          <button
            key={x.episode}
            type="button"
            aria-label={`${TC.annulerEnvoi} : ${titre}`}
            className={`${BOUTON2} mr-3 @max-[700px]:-mt-1.5 @max-[700px]:mr-0 @max-[700px]:mb-3 @max-[700px]:ml-[62px]`}
            onClick={() => annuler(x.episode)}
          >
            {TC.annulerEnvoi}
          </button>
        ))}
      </div>
      {ouverte && (pas.length > 0 || confidentialite || lien) && (
        <div id={detail} className="flex flex-col gap-2 pr-4 pb-4 pl-[62px] text-[14px] leading-5 text-c-texte-2">
          <Etapes pas={pas} montree={montree} />
          {confidentialite && (
            <p className="m-0 flex gap-2.5 text-c-texte-3" data-testid="confidentialite-journal">
              <span className="flex h-5 min-w-14 flex-none items-center">
                <IconeClone nom="compte" className="size-4" />
              </span>
              <span className="min-w-0">{confidentialite}</span>
            </p>
          )}
          {lien && (
            <div className={ACTIONS}>
              <a href={lien} target="_blank" rel="noopener noreferrer" aria-label={`${TC.ouvrir} : ${titre}`} className={BOUTON2}>
                {TC.ouvrir}
              </a>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * La tâche en cours (la toile, Journal : `.j-fin .ondes`, `.j-act`) : la tête de son agent, ce qu'elle fait, « En cours » et
 * ses ondes ; ouverte, ses étapes déjà faites puis « Arrêter », à droite. Arrêtée, « Arrêtée ». Un mail encore dans sa fenêtre
 * s'annule depuis la ligne, comme sur une ligne finie. `vu` : l'agent tel que la page du Journal le donne, pour sa tête tant
 * que la liste des agents n'est pas arrivée.
 */
function LigneEnCours({
  tache,
  vu,
  pas,
  envois = [],
  annuler,
  arretee,
  occupe,
  arreter,
  ouvrir,
  menuDe,
}: {
  tache: TacheEnCours;
  vu: AgentJournal | undefined;
  /** Ses étapes déjà faites ; aucune tant que la page du Journal ne les donne pas. */
  pas: readonly Pas[];
  /** Ses mails encore dans leur fenêtre d'annulation. */
  envois?: LigneTache["envois"];
  annuler: (action: number) => void;
  arretee: boolean;
  occupe: boolean;
  arreter: () => void;
  /** La ligne s'ouvre : le Journal se relit, pour ses étapes du moment. */
  ouvrir: () => void;
  /** Le menu du clic droit et de l'appui long : Arrêter, comme son bouton. */
  menuDe: (titre: string, lignes: () => LigneMenu[]) => MenuLigne;
}) {
  // Pendant que l'arrêt est en route, le menu n'offre rien (le bouton est éteint) : celui du système reste.
  const menu = menuDe(tache.quoi, () => (occupe ? [] : lignesDeFait({ arreter, ...(envois.length ? { annuler: () => annuler(envois[0].episode) } : {}) }, textesMenuJournal(TC))));
  const boutonsEnvois = envois.map((x) => (
    <button key={x.episode} type="button" aria-label={`${TC.annulerEnvoi} : ${tache.quoi}`} className={`${BOUTON2} mt-3 mr-3 flex-none @max-[700px]:-mt-1.5 @max-[700px]:mr-0 @max-[700px]:mb-3 @max-[700px]:ml-[62px]`} onClick={() => annuler(x.episode)}>
      {TC.annulerEnvoi}
    </button>
  ));
  const vignette = <Vignette application={null} agent={tache.agent} vu={vu} />;
  // Arrêtée, il n'y a rien à déplier (ni étapes ni bouton) : la ligne seule, comme une ligne fermée.
  if (arretee)
    return (
      <div className="flex items-start rounded-[14px] text-c-texte @max-[700px]:flex-wrap" data-testid="journal-en-cours">
        <div className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3.5 p-3 text-[15px] leading-[22px] @max-[700px]:basis-full">
          {vignette}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{tache.quoi}</span>
          <span className="flex-none text-[13px] leading-[18px] text-c-texte-3">{TC.journalArretee}</span>
        </div>
        {boutonsEnvois}
      </div>
    );
  return (
    <div className="flex items-start rounded-[14px] text-c-texte has-[details[open]]:bg-c-carte has-[details[open]]:[--jr-sous:var(--c-carte)] @max-[700px]:flex-wrap" data-testid="journal-en-cours">
      <details
        className="min-w-0 flex-1 @max-[700px]:basis-full"
        onToggle={(e) => {
          if (e.currentTarget.open) ouvrir();
        }}
      >
        <summary
          onContextMenu={menu.onContextMenu}
          onPointerDown={menu.onPointerDown}
          className={`flex min-h-[60px] cursor-pointer list-none items-center gap-3.5 rounded-[14px] p-3 text-[15px] leading-[22px] outline-none transition-[background-color] duration-150 hover:bg-c-carte hover:[--jr-sous:var(--c-carte)] focus-visible:shadow-[inset_0_0_0_1px_var(--c-accent)] [&::-webkit-details-marker]:hidden ${SANS_MENU_SYSTEME_TEL}`}
        >
          {vignette}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{tache.quoi}</span>
          <span className="inline-flex flex-none items-center gap-2 text-[13px] leading-[18px] text-c-texte-2">
            <span className="jr-ondes" aria-hidden="true">
              <i style={{ height: 6 }} />
              <i style={{ height: 12 }} />
              <i style={{ height: 8 }} />
            </span>
            {TC.prevu.enCours}
          </span>
        </summary>
        <div className="flex flex-col gap-2 pr-4 pb-4 pl-[62px] text-[14px] leading-5 text-c-texte-2">
          <Etapes pas={pas} />
          <div className={ACTIONS}>
            <button
              type="button"
              aria-label={`${TC.arreter} : ${tache.quoi}`}
              aria-disabled={occupe}
              className={`${BOUTON2} aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte`}
              onClick={arreter}
            >
              {TC.arreter}
            </button>
          </div>
        </div>
      </details>
      {boutonsEnvois}
    </div>
  );
}
