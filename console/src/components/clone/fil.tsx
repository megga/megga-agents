"use client";

import { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useRef } from "react";
import { TC } from "@/lib/textes-clone";
import { useOuvrirListe } from "./coquille";
import { departDePastille, useDirePastille } from "./pastille-conv";
import { useOrthographe } from "./preferences";
import { IconeClone } from "./icones";
import { BoutonJoindre } from "./pieces";
import type { Geste } from "@/lib/clone-transmis";
import { type AgentVu, couleurDe, PREMIER, specialiteDe } from "@/lib/clone-agents";
import { useAgents, useCouleurClone, VisageAgent } from "./agents";
import { useProfilClone, VisageClone } from "./mascotte";
import type { Vie } from "./visages/visage";

export { COLONNE, FIL } from "./styles";

/** Les signes d'un message, au plus : la borne de la saisie, et celle de la porte. */
export const MESSAGE_MAX = 4000;

// Les pièces du fil de la conversation, comme la toile (Main : .fil, .colonne, .msg-clone, .bulle, .msg-moi, .saisie) : les
// bulles du clone, un aplat de sa couleur sans liseré, avec son visage ; les vôtres, du gris des champs ; la barre de saisie
// sur la carte, le bouton d'envoi plein. Aucun liseré dans le fil (règle de Julien du 17.11.2026).


/**
 * Le menu d'une bulle (components/clone/menu-contexte.tsx) : le clic droit l'ouvre, l'appui long au téléphone aussi. L'appui
 * long n'ouvre plus la loupe ni le menu du système (`-webkit-touch-callout: none`, la toile), puisque celui-ci le remplace.
 */
export type MenuBulle = { onContextMenu: (e: React.MouseEvent<HTMLDivElement>) => void; onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void };

/**
 * Qui répond dans ce fil : null, le clone ; sinon l'agent dont c'est la conversation (docs/clones-et-agents.md, lot 2). Les
 * bulles y lisent leur visage et leur couleur, pour qu'un agent ne parle jamais sous le visage du clone.
 */
export const Interlocuteur = createContext<AgentVu | null>(null);

/**
 * Le clone, ou l'agent de la conversation, parle : son visage, puis sa bulle (ou ses cartes, en dessous). `visage` : il vit dans la
 * dernière bulle, il pense dans celle qui s'écrit ; ailleurs, l'image fixe, ou les yeux fermés quand il est en pause.
 */
export function MessageClone({ children, cartes, cible, menu, visage }: { children?: React.ReactNode; cartes?: React.ReactNode; cible?: string; menu?: MenuBulle; visage?: "vit" | "pense" }) {
  // La couleur du clone, choisie dans sa fiche (le bleu de la toile sinon) ; celle de l'agent dans sa conversation.
  const couleurClone = useCouleurClone();
  const agent = useContext(Interlocuteur);
  const { versions } = useAgents();
  const couleur = agent ? couleurDe(agent) : couleurClone;
  const vie: Vie = { place: "bulle", vit: !!visage, humeur: visage === "pense" ? "pense" : undefined };
  return (
    <div className="flex max-w-[88%] items-start gap-2.5 @max-[700px]:max-w-[94%]" style={{ "--b": couleur } as React.CSSProperties}>
      {agent ? <VisageAgent agent={agent} {...vie} className="mt-1.5 size-8" version={versions[agent.id]} /> : <VisageClone {...vie} className="mt-1.5 size-8" />}
      <div className="flex min-w-0 flex-col items-start gap-2 text-c-texte">
        {/*
          Les cartes vivent DANS la bulle, comme la toile (`.bulle` contient `.cx-carte` et `.ro-carte` ; décision de
          Julien du 13.12.2026, issue 457). Elles débordent du rembourrage de la bulle par leurs marges négatives, et
          c'est pour cela qu'elles s'y posent : leur pastille pleine se mêle à `--c-bulle`, la couleur pleine de la bulle.
          Une réponse faite d'une seule carte garde donc sa bulle.
        */}
        {(children || cartes) && (
          <div data-cible={cible} onContextMenu={menu?.onContextMenu} onPointerDown={menu?.onPointerDown} className={`bulle max-w-full rounded-[6px_20px_20px_20px] [--c-bulle:color-mix(in_srgb,var(--b)_var(--c-mix-bulle),var(--c-bulle-base))] bg-[var(--c-bulle)] px-4 py-2.5 text-c-texte ${menu ? "[-webkit-touch-callout:none]" : ""}`}>
            {children && <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</p>}
            {cartes}
          </div>
        )}
      </div>
    </div>
  );
}

/** Vous parlez : votre bulle, à droite ; ou une pièce jointe, dans sa propre bulle (la toile, .msg-moi .doc-msg). */
export function MessageMoi({ children, pieces, photos = false, suite = false, cible, menu }: { children: React.ReactNode; pieces?: React.ReactNode; /** Les photos d'une annonce : la bulle se serre sur elles. */ photos?: boolean; /** Le texte sous les photos du même envoi. */ suite?: boolean; cible?: string; menu?: MenuBulle }) {
  return (
    <div data-cible={cible} onContextMenu={menu?.onContextMenu} onPointerDown={menu?.onPointerDown} className={`msg-moi ${photos ? "de-photos " : ""}${suite ? "suite " : ""}max-w-[75%] self-end rounded-[20px_6px_20px_20px] bg-[var(--bulle-moi,var(--c-bulle-moi))] px-4 py-2.5 whitespace-pre-wrap text-c-texte @max-[700px]:max-w-[85%] ${pieces ? "" : "[overflow-wrap:anywhere]"} ${menu ? "[-webkit-touch-callout:none]" : ""}`}>
      {pieces ? (
        <>
          {children ? <p className="m-0 [overflow-wrap:anywhere]">{children}</p> : null}
          {pieces}
        </>
      ) : (
        children
      )}
    </div>
  );
}

/** Le clone écrit : ses trois points, dans sa bulle. */
export function CloneEcrit() {
  return (
    <MessageClone visage="pense">
      <span className="points flex h-6 items-center" aria-hidden>
        <i />
        <i />
        <i />
      </span>
    </MessageClone>
  );
}

/**
 * Y a-t-il quelque chose à envoyer (la toile, `aTexte`) : du texte qui n'est pas que des espaces, ou une pièce sans refus.
 * Seul ce cas montre le bouton d'envoi ; une pièce seule le montre aussi.
 */
export function aEnvoyerDe(texte: string, codes: readonly unknown[]): boolean {
  return !!texte.trim() || codes.some((c) => !c);
}

/** Les frappes qui écrivent à la place de la sélection (`inputType`). */
const REMPLACE = new Set(["insertText", "insertCompositionText", "insertFromPaste", "insertLineBreak"]);

/**
 * La barre de saisie : le champ sur la carte, et le bouton d'envoi plein (l'encre de la toile, .rond.plein). joindre : le
 * trombone à gauche (lot H) ; plateau : les pièces qui attendent, au-dessus du champ.
 *
 * Comme la toile (Main : `aTexte`, `sansTexte`), le bouton d'envoi ne vient qu'avec quelque chose à envoyer (aEnvoyer : du
 * texte, ou une pièce sans refus). Sans rien, la toile met à sa place « Dicter » et « Appeler » ; ni la dictée ni l'appel
 * n'ont de moteur dans la console, et ces deux boutons attendent le leur, comme « Générer » sur Nouvel agent. Le champ n'a
 * pas de texte d'attente : la toile ne lui donne que son étiquette, « Votre message », lue par les lecteurs d'écran.
 *
 * La toile écrit un champ d'une ligne ; la console garde la zone qui grandit avec le texte (Maj + Entrée passe à la ligne,
 * un texte collé garde ses lignes) : sur une ligne, les deux ont la même mesure (40 px, 15 px, au milieu de la barre).
 */
export const Saisie = forwardRef<
  HTMLTextAreaElement,
  {
    texte: string;
    ecrire: (t: string, geste?: Geste) => void;
    envoyer: () => void;
    aEnvoyer: boolean;
    peutEnvoyer: boolean;
    joindre?: (fichiers: File[]) => void;
    /** Au clic sur le trombone, avant le choix des fichiers. */
    avantJoindre?: () => void;
    plateau?: React.ReactNode;
  }
>(function Saisie({ texte, ecrire, envoyer, aEnvoyer, peutEnvoyer, joindre, avantJoindre, plateau }, zone) {
  const orthographe = useOrthographe();
  const champ = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(zone, () => champ.current as HTMLTextAreaElement, []);
  // Un texte tapé ou collé sur tout le champ sélectionné le remplace : la sélection ne se lit qu'avant la frappe. Une
  // correction du système ou un texte réécrit par lui (insertReplacementText) n'en est pas un.
  const remplace = useRef(false);
  useEffect(() => {
    const z = champ.current;
    if (!z) return;
    const avant = (ev: InputEvent) => {
      remplace.current = REMPLACE.has(ev.inputType) && !!z.value.trim() && z.selectionStart === 0 && z.selectionEnd === z.value.length;
    };
    z.addEventListener("beforeinput", avant);
    return () => z.removeEventListener("beforeinput", avant);
  }, []);
  return (
    <div className="flex-none px-6 pt-2 pb-6 @max-[700px]:px-3 @max-[700px]:pt-1 @max-[700px]:pb-3">
      {plateau}
      <form
        className="mx-auto flex min-h-14 max-w-[720px] items-end gap-1.5 rounded-[28px] bg-c-carte py-2 pr-2 pl-5"
        onSubmit={(ev) => {
          ev.preventDefault();
          envoyer();
        }}
      >
        {joindre && <BoutonJoindre choisir={joindre} avant={avantJoindre} />}
        <textarea
          ref={champ}
          rows={1}
          value={texte}
          maxLength={MESSAGE_MAX}
          aria-label={TC.ecrire}
          spellCheck={orthographe}
          className="min-h-10 flex-1 resize-none self-center border-0 bg-transparent px-0.5 py-2 text-[15px] leading-6 text-c-texte outline-none focus-visible:outline-none"
          onChange={(ev) => {
            const type = (ev.nativeEvent as InputEvent).inputType;
            ecrire(ev.target.value, type === "historyUndo" || type === "historyRedo" ? "annuler" : remplace.current ? "remplacer" : undefined);
            ev.target.style.height = "auto";
            ev.target.style.height = Math.min(ev.target.scrollHeight, 200) + "px";
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.shiftKey && !ev.nativeEvent.isComposing) {
              ev.preventDefault();
              envoyer();
            }
          }}
        />
        {aEnvoyer && (
          <button
            type="submit"
            aria-label={TC.envoyer}
            disabled={!peutEnvoyer}
            className="grid size-10 flex-none place-items-center rounded-full bg-c-texte text-c-fond transition-opacity disabled:bg-eteint-fond disabled:text-eteint-texte"
          >
            <IconeClone nom="envoyer" className="size-5" />
          </button>
        )}
      </form>
    </div>
  );
});

/**
 * Le haut de la conversation (la toile, .tete-conv) : le clone dans sa pastille, au milieu, sur l'axe de la saisie ; sur un
 * téléphone, le retour vers la liste à gauche.
 *
 * Le `gap-2` est le `gap:8px` de la toile. Il ne sépare rien aujourd'hui, ni là ni ici : les deux autres enfants sont
 * hors du flux (le retour vers la liste est en absolu, le titre est `sr-only`). Il est gardé pour le jour où un second
 * élément viendrait dans le flux, pas parce qu'il fait quelque chose.
 *
 * La toile pose `z-index:7; pointer-events:none` sur l'en-tête et `pointer-events:auto` sur ses enfants, pour que la
 * pastille flotte au-dessus de la fiche (z-index 6) dans la bande que celle-ci réserve en haut (`calc(--bh + 12px)`), et
 * que le reste de l'en-tête laisse passer les clics. Là, la fiche est toujours celle de la conversation, donc la règle est
 * sans condition. Ici elle peut être celle d'un agent ouverte depuis la barre, sans changer de conversation : la pastille
 * du clone se poserait alors sur le nom de l'agent. La règle ne vaut donc que quand la fiche est celle de la conversation,
 * le seul cas que la toile décrit ; dans l'autre, la fiche garde son propre nom en tête (`.ag-qui`) et couvre la pastille.
 */
export function EnTeteConversation() {
  // Tant que cet en-tête est là, la fiche du clone n'écrit pas son nom : c'est la pastille qui le porte.
  useDirePastille();
  const ouvrirListe = useOuvrirListe();
  const { nom } = useProfilClone();
  const { agents, fiche, ouvrirFiche, fermerFiche } = useAgents();
  const sienne = fiche?.id === PREMIER;
  return (
    <header
      className={`relative flex h-[72px] flex-none items-center justify-center gap-2 px-6 pt-3 @max-[700px]:h-16 @max-[700px]:px-14 @max-[700px]:pt-2 ${sienne ? "z-[7] pointer-events-none *:pointer-events-auto" : ""}`}
    >
      <button
        type="button"
        aria-label={TC.toutesConversations}
        onClick={ouvrirListe}
        className="absolute top-3 left-2 hidden size-10 place-items-center rounded-full text-c-texte-2 hover:bg-c-eleve hover:text-c-texte @max-[700px]:grid"
      >
        <IconeClone nom="chevronGauche" className="size-5" />
      </button>
      {/* Le titre de l'écran, lu par les lecteurs d'écran ; la pastille du clone, qui l'affiche, ouvre sa fiche (la toile, .qui-conv). */}
      <h1 className="sr-only">{nom}</h1>
      <button
        type="button"
        aria-expanded={agents ? fiche?.id === PREMIER : undefined}
        onClick={(e) => {
          if (fiche?.id === PREMIER) return fermerFiche(fiche.n);
          ouvrirFiche(PREMIER, departDePastille(e.currentTarget));
        }}
        data-pastille-clone=""
        className="flex h-12 max-w-full items-center gap-2.5 rounded-[28px] border-0 bg-c-carte pr-[18px] pl-1.5 text-left text-c-texte hover:bg-c-survol"
      >
        <VisageClone place="entete" className="size-9" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] leading-5 font-[600]">{nom}</span>
          <span className="block text-[12.5px] leading-4 text-c-texte-2">{TC.votreClone}</span>
        </span>
      </button>
    </header>
  );
}

/**
 * Le haut de la conversation d'un agent (docs/clones-et-agents.md, lot 2) : sa pastille, là où le clone a la sienne, avec son
 * métier sous son prénom. Elle ouvre sa fiche, qui garde son nom en tête et couvre la pastille (le cas que EnTeteConversation
 * décrit pour une fiche d'agent) : elle ne se signale donc pas comme la pastille du clone.
 */
export function EnTeteAgent({ agent }: { agent: AgentVu }) {
  const ouvrirListe = useOuvrirListe();
  const { fiche, ouvrirFiche, fermerFiche, versions } = useAgents();
  const ouverte = fiche?.id === agent.id;
  const metier = specialiteDe(agent);
  return (
    <header className="relative flex h-[72px] flex-none items-center justify-center gap-2 px-6 pt-3 @max-[700px]:h-16 @max-[700px]:px-14 @max-[700px]:pt-2">
      <button
        type="button"
        aria-label={TC.toutesConversations}
        onClick={ouvrirListe}
        className="absolute top-3 left-2 hidden size-10 place-items-center rounded-full text-c-texte-2 hover:bg-c-eleve hover:text-c-texte @max-[700px]:grid"
      >
        <IconeClone nom="chevronGauche" className="size-5" />
      </button>
      <h1 className="sr-only">{agent.prenom}</h1>
      <button
        type="button"
        aria-expanded={ouverte}
        onClick={(e) => {
          if (ouverte) return fermerFiche(fiche.n);
          ouvrirFiche(agent.id, departDePastille(e.currentTarget));
        }}
        data-pastille-agent=""
        className="flex h-12 max-w-full items-center gap-2.5 rounded-[28px] border-0 bg-c-carte pr-[18px] pl-1.5 text-left text-c-texte hover:bg-c-survol"
      >
        <VisageAgent agent={agent} place="entete" className="size-9" version={versions[agent.id]} />
        <span className="min-w-0">
          <span className="block truncate text-[15px] leading-5 font-[600]">{agent.prenom}</span>
          {metier && <span className="block truncate text-[12.5px] leading-4 text-c-texte-2">{metier}</span>}
        </span>
      </button>
    </header>
  );
}
