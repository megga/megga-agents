"use client";

import { useEffect, useMemo, useState } from "react";
import { BOUTON, BOUTON2, CHAMP } from "@/components/clone/entree-styles";
import { type Corvee, FAMILLES, LIMITES, pourVous } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Boutons, Carte } from "./cadre";
import planche0 from "./outils/planche-0.webp";
import planche1 from "./outils/planche-1.webp";
import type { Scene } from "./scenes";

// 4. Vos outils (toile O4-Outils et T4-Outils) : tout le catalogue des intégrations (1 841, liste publique de Composio), avec
// leurs logos officiels en deux planches ; une recherche, des familles, et « Pour vous » tiré des corvées de la question 3.
// Toute intégration se choisit : les outils choisis se connectent ensuite, dans la conversation (validé par Julien, toile v270),
// et ceux que le clone ne sait pas encore connecter mesurent la demande (Q10). Le catalogue ne se charge qu'à cet écran.

const P = TC.premiersPas;

/** Une intégration du catalogue : son nom, son identifiant, et la place de son logo (planche p, case k de 30 par rang). */
type Integration = { n: string; s: string; p?: number; k: number };
const PLANCHES = [planche0.src, planche1.src];
type Famille = keyof typeof FAMILLES | "pourVous" | "toutes";
const ORDRE: Famille[] = ["pourVous", "messages", "agenda", "fichiers", "ventes", "compta", "reseaux", "organisation", "toutes"];

/** Sans accents ni majuscules : « agenda » trouve « Agenda », « reseau » trouve « Réseau ». */
const plat = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function Outils({ scene, choisis, basculer, corvees, retour, passer, continuer }: {
  scene?: Scene;
  choisis: string[];
  basculer: (s: string) => void;
  corvees: readonly Corvee[];
  retour: () => void;
  passer: () => void;
  continuer: () => void;
}) {
  const [tout, setTout] = useState<Integration[]>([]);
  const [q, setQ] = useState("");
  const [famille, setFamille] = useState<Famille>("pourVous");
  useEffect(() => {
    let vivant = true;
    void import("./outils/catalogue.json").then((m) => vivant && setTout(m.default as Integration[]));
    return () => {
      vivant = false;
    };
  }, []);

  const parId = useMemo(() => new Map(tout.map((e) => [e.s, e])), [tout]);
  const cherche = plat(q.trim());
  const vus = cherche
    ? tout.filter((e) => plat(e.n).includes(cherche) || e.s.includes(cherche.replace(/\s+/g, "_")))
    : famille === "toutes"
      ? tout
      : (famille === "pourVous" ? pourVous(corvees) : FAMILLES[famille]).flatMap((s) => parId.get(s) ?? []);
  const total = tout.length ? tout.length.toLocaleString("fr-CH").replace(/\s|’/g, " ") : "";

  return (
    <Carte scene={scene} large retour={retour} titre={P.outilsTitre}>
      <div className="relative">
        <label htmlFor="premiers-pas-outil" className="sr-only">{P.chercherOutil}</label>
        <svg viewBox="0 0 256 256" aria-hidden className="pointer-events-none absolute top-3.5 left-4 size-[18px] text-ink">
          <path fill="currentColor" d="M192 112a80 80 0 1 1-80-80a80 80 0 0 1 80 80" opacity=".2" />
          <path fill="currentColor" d="m229.66 218.34l-50.06-50.06a88.21 88.21 0 1 0-11.32 11.31l50.06 50.07a8 8 0 0 0 11.32-11.32M40 112a72 72 0 1 1 72 72a72.08 72.08 0 0 1-72-72" />
        </svg>
        <input
          id="premiers-pas-outil"
          type="search"
          autoComplete="off"
          spellCheck={false}
          maxLength={60}
          placeholder={total ? P.chercherParmi(total) : P.chercherOutil}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className={`${CHAMP} pl-11 [&::-webkit-search-cancel-button]:hidden`}
        />
      </div>
      <div
        role="radiogroup"
        aria-label={P.familles}
        className="flex flex-wrap gap-1.5 max-[700px]:-mx-5 max-[700px]:flex-nowrap max-[700px]:overflow-x-auto max-[700px]:px-5 max-[700px]:[scrollbar-width:none]"
      >
        {ORDRE.map((f) => {
          const on = !cherche && famille === f;
          return (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={on}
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
          {vus.map((e) => {
            const on = choisis.includes(e.s);
            return (
              <button
                key={e.s}
                type="button"
                aria-pressed={on}
                onClick={() => basculer(e.s)}
                disabled={!on && choisis.length >= LIMITES.outils}
                className="group flex h-[52px] min-w-0 items-center gap-2.5 rounded-[14px] bg-champ px-3 text-left text-[14px] text-ink outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-pressed:bg-line aria-pressed:font-[600] max-[700px]:h-12 max-[700px]:gap-2 max-[700px]:px-2.5 max-[700px]:text-[13px]"
              >
                <Logo e={e} />
                <span className="min-w-0 truncate">{e.n}</span>
                <svg viewBox="0 0 256 256" aria-hidden className="invisible ml-auto size-3.5 flex-none group-aria-pressed:visible">
                  <path fill="currentColor" d="m232.49 80.49l-128 128a12 12 0 0 1-17 0l-56-56a12 12 0 1 1 17-17L96 183L215.51 63.51a12 12 0 0 1 17 17Z" />
                </svg>
              </button>
            );
          })}
        </div>
        {tout.length > 0 && vus.length === 0 && <p className="m-0 px-1 py-3.5 text-[15px] text-muted-ink">{P.aucuneIntegration}</p>}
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

/** Le logo officiel d'une intégration, pris dans sa planche ; son initiale quand il n'en a pas. Décoratif : le nom est écrit. */
export function Logo({ e, taille = 28 }: { e: Integration; taille?: number }) {
  const k = taille / 28;
  return (
    <span className="grid size-[30px] flex-none place-items-center overflow-hidden rounded-lg bg-white" aria-hidden>
      {e.p === undefined ? (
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
