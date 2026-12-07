"use client";

import { useId, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { pourChercher } from "@/lib/admin/entreprises-liste";
import { TE } from "@/lib/admin/textes-entreprises";

// Le choix d'un pays de l'écran Entreprises (toile, .kf-pays et .ko-pays-menu) : la recherche, puis la liste dessinée qui
// défile dans sa hauteur, chaque pays avec son drapeau rond et sa coche. Plusieurs à la fois dans les Filtres ; un seul dans
// l'en-tête du dossier. Jamais la liste déroulante du système.

/** Un pays tel que l'écran le montre : son code ISO, son nom en français, l'adresse de son drapeau rond. */
export type PaysVu = { code: string; nom: string; drap: string | null };

/** Le drapeau rond d'un pays, décoratif : le nom le dit à côté. */
export function Drapeau({ src }: { src: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- un SVG du build, 20 px, sans gain à passer par next/image
  return src ? <img className="ken-drap" src={src} alt="" /> : <span className="ken-drap" aria-hidden />;
}

export function ListePays({ pays, choisis, onChoix, multiple = false, etiquette, focus = false }: {
  pays: readonly PaysVu[];
  choisis: readonly string[];
  onChoix: (code: string) => void;
  multiple?: boolean;
  /** L'identifiant de ce qui nomme la liste (« Pays »), sinon son nom lu aux lecteurs d'écran. */
  etiquette: { id: string } | { nom: string };
  /** La recherche prend la main à l'ouverture (le menu de l'en-tête). */
  focus?: boolean;
}) {
  const [q, setQ] = useState("");
  const liste = useId();
  const t = pourChercher(q.trim());
  const vus = t ? pays.filter((p) => pourChercher(p.nom).includes(t) || p.code.toLowerCase() === t) : pays;
  const nommer = "id" in etiquette ? { "aria-labelledby": etiquette.id } : { "aria-label": etiquette.nom };
  return (
    <>
      <input
        className="ken-pays-cherche"
        type="text"
        aria-label={TE.rechercherPays}
        aria-controls={liste}
        placeholder={TE.rechercher}
        autoComplete="off"
        spellCheck={false}
        autoFocus={focus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div id={liste} className="ken-pays-options" role="listbox" aria-multiselectable={multiple || undefined} {...nommer}>
        {vus.map((p) => {
          const on = choisis.includes(p.code);
          return (
            <button key={p.code} type="button" role="option" aria-selected={on} onClick={() => onChoix(p.code)}>
              <Drapeau src={p.drap} />
              <span>{p.nom}</span>
              {on && <Icone nom="ok" className="ken-coche size-[14px]" />}
            </button>
          );
        })}
        {vus.length === 0 && <p className="ken-pays-vide">{TE.aucunPays}</p>}
      </div>
    </>
  );
}
