"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { IconeClone } from "@/components/clone/icones";
import { BOUTON, BOUTON2, CHAMP } from "@/components/clone/entree-styles";
import { chercher, type Corvee, FAMILLES, LIMITES, milliers, pourVous } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Boutons, Carte } from "./cadre";
import planche0 from "./outils/planche-0.webp";
import planche1 from "./outils/planche-1.webp";
import type { Scene } from "./scenes";

// 4. Vos outils (toile O4-Outils et T4-Outils) : tout le catalogue des intégrations (liste publique de Composio, sans le nom
// de nos partenaires), avec leurs logos officiels en deux planches ; une recherche, des familles, et « Pour vous » tiré des
// corvées de la question 3. Toute intégration se choisit : les outils choisis se connectent ensuite, dans la conversation
// (validé par Julien, toile v270), et ceux que le clone ne sait pas encore connecter mesurent la demande (Q10). Le catalogue
// ne se charge qu'à cet écran, une fois par page.

const P = TC.premiersPas;

/** Une intégration du catalogue : son nom, son identifiant, et la place de son logo (planche p, case k de 30 par rang). */
export type Integration = { n: string; s: string; p?: number; k?: number };
/** Le nombre d'intégrations du catalogue (l'essai le vérifie) : le champ le dit dès l'arrivée, sans attendre le chargement. */
export const NOMBRE_INTEGRATIONS = 1772;
const PLANCHES = [planche0.src, planche1.src];
type Famille = keyof typeof FAMILLES | "pourVous" | "toutes";
const ORDRE: Famille[] = ["pourVous", "messages", "agenda", "fichiers", "ventes", "compta", "reseaux", "organisation", "toutes"];

/** Le catalogue, chargé une fois pour toute la page ; un échec se réessaie au geste suivant. */
let catalogue: Integration[] | null = null;
let chargement: Promise<Integration[]> | null = null;
export function chargerCatalogue(): Promise<Integration[]> {
  if (catalogue) return Promise.resolve(catalogue);
  chargement ??= import("./outils/catalogue.json").then(
    (m) => (catalogue = m.default as Integration[]),
    (e: unknown) => {
      chargement = null;
      throw e;
    },
  );
  return chargement;
}

export function Outils({ scene, choisis, basculer, corvees, retour, passer, continuer }: {
  scene?: Scene;
  choisis: string[];
  basculer: (s: string) => void;
  corvees: readonly Corvee[];
  retour: () => void;
  passer: () => void;
  continuer: () => void;
}) {
  const [tout, setTout] = useState<Integration[]>(catalogue ?? []);
  const [souci, setSouci] = useState(false);
  const [q, setQ] = useState("");
  const [famille, setFamille] = useState<Famille>("pourVous");
  const familles = useRef<HTMLDivElement>(null);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    let vivant = true;
    chargerCatalogue().then(
      (c) => vivant && (setTout(c), setSouci(false)),
      () => vivant && setSouci(true),
    );
    return () => {
      vivant = false;
    };
  }, [essai]);

  // Un geste stable pour les tuiles mémoïsées : cocher n'en redessine qu'une, même dans « Toutes ».
  const geste = useRef(basculer);
  useLayoutEffect(() => {
    geste.current = basculer;
  });
  const cocher = useCallback((s: string) => geste.current(s), []);

  const parId = useMemo(() => new Map(tout.map((e) => [e.s, e])), [tout]);
  const vus = q.trim()
    ? chercher(tout, q)
    : famille === "toutes"
      ? tout
      : (famille === "pourVous" ? pourVous(corvees) : FAMILLES[famille]).flatMap((s) => parId.get(s) ?? []);
  const plein = choisis.length >= LIMITES.outils;

  // Un groupe de boutons radio : les flèches passent d'une famille à l'autre ; Tab n'entre que sur la famille choisie.
  function clavier(e: React.KeyboardEvent) {
    // Alt, Ctrl ou Cmd avec une flèche : le retour du navigateur, pas une famille.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    const f = ORDRE[(ORDRE.indexOf(famille) + pas + ORDRE.length) % ORDRE.length];
    setFamille(f);
    setQ("");
    familles.current?.querySelector<HTMLButtonElement>(`[data-famille="${f}"]`)?.focus();
  }

  return (
    <Carte scene={scene} large retour={retour} titre={P.outilsTitre}>
      <div className="relative">
        <label htmlFor="premiers-pas-outil" className="sr-only">{P.chercherOutil}</label>
        <Icone nom="chercher" className="pointer-events-none absolute top-3 left-3.5 size-[22px] text-ink" />
        <input
          id="premiers-pas-outil"
          type="search"
          autoComplete="off"
          spellCheck={false}
          maxLength={60}
          placeholder={P.chercherParmi(milliers(NOMBRE_INTEGRATIONS))}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className={`${CHAMP} pl-11 [&::-webkit-search-cancel-button]:hidden`}
        />
      </div>
      <div
        ref={familles}
        role="radiogroup"
        aria-label={P.familles}
        onKeyDown={clavier}
        className="flex flex-wrap gap-1.5 max-[700px]:-mx-5 max-[700px]:flex-nowrap max-[700px]:overflow-x-auto max-[700px]:px-5 max-[700px]:[scrollbar-width:none]"
      >
        {ORDRE.map((f) => {
          const on = !q.trim() && famille === f;
          return (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={on}
              data-famille={f}
              tabIndex={famille === f ? 0 : -1}
              onClick={() => {
                setFamille(f);
                setQ("");
              }}
              className="h-[34px] flex-none rounded-full px-[13px] text-[14px] font-medium whitespace-nowrap text-muted-ink outline-none hover:bg-champ hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-checked:bg-champ aria-checked:font-[600] aria-checked:text-ink"
            >
              {P.famille[f]}
            </button>
          );
        })}
      </div>
      <div className="-mx-1.5 h-[196px] overflow-y-auto px-1.5 [scrollbar-color:#37393E_transparent] [scrollbar-width:thin] max-[700px]:h-[232px]">
        <div className="grid grid-cols-4 gap-2 max-[700px]:grid-cols-2">
          {vus.map((e) => (
            <Tuile key={e.s} e={e} on={choisis.includes(e.s)} eteinte={plein && !choisis.includes(e.s)} basculer={cocher} />
          ))}
        </div>
        <div role="status">
          {souci ? (
            <p className="m-0 flex flex-wrap items-center gap-3 px-1 py-3.5 text-[15px] text-muted-ink">
              {TC.souci}
              <button
                type="button"
                className={BOUTON2}
                onClick={() => {
                  setSouci(false);
                  setEssai((n) => n + 1);
                }}
              >
                {TC.reessayer}
              </button>
            </p>
          ) : (
            tout.length > 0 && vus.length === 0 && <p className="m-0 px-1 py-3.5 text-[15px] text-muted-ink">{P.aucuneIntegration}</p>
          )}
        </div>
      </div>
      <Boutons
        gauche={
          choisis.length > 0 && (
            <span className="text-[14px] text-muted-ink">
              <b className="font-medium text-ink">{choisis.length}</b> {P.choisis(choisis.length)}
            </span>
          )
        }
        avant={<button type="button" className={BOUTON2} onClick={passer}>{TC.passer}</button>}
      >
        <button type="button" className={BOUTON} onClick={continuer}>{TC.continuer}</button>
      </Boutons>
    </Carte>
  );
}

/** Une intégration à cocher ; mémoïsée : « Toutes » en montre plus de mille huit cents. */
const Tuile = memo(function Tuile({ e, on, eteinte, basculer }: { e: Integration; on: boolean; eteinte: boolean; basculer: (s: string) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => basculer(e.s)}
      disabled={eteinte}
      className="group flex h-[52px] min-w-0 items-center gap-2.5 rounded-[14px] bg-champ px-3 text-left text-[14px] text-ink outline-none [contain-intrinsic-size:auto_52px] [content-visibility:auto] hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-default disabled:opacity-50 disabled:hover:bg-champ aria-pressed:bg-line aria-pressed:font-[600] max-[700px]:h-12 max-[700px]:gap-2 max-[700px]:px-2.5 max-[700px]:text-[13px]"
    >
      <Logo e={e} />
      <span className="min-w-0 truncate">{e.n}</span>
      <IconeClone nom="coche" className="invisible ml-auto size-4 group-aria-pressed:visible" />
    </button>
  );
});

/** Le logo officiel d'une intégration, pris dans sa planche ; son initiale quand il n'en a pas. Décoratif : le nom est écrit. */
export function Logo({ e, taille = 28 }: { e: Integration; taille?: number }) {
  const k = taille / 28;
  return (
    <span className="grid size-[30px] flex-none place-items-center overflow-hidden rounded-lg bg-white" aria-hidden>
      {e.p === undefined || e.k === undefined ? (
        <b className="text-[13px] font-[600] text-[#141618]">{e.n.charAt(0).toUpperCase()}</b>
      ) : (
        <i
          className="block bg-no-repeat"
          style={{
            width: taille,
            height: taille,
            backgroundImage: `url(${PLANCHES[e.p]})`,
            backgroundSize: `${840 * k}px ${868 * k}px`,
            backgroundPosition: `-${(e.k % 30) * taille}px -${Math.floor(e.k / 30) * taille}px`,
          }}
        />
      )}
    </span>
  );
}
