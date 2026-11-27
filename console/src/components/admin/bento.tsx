import { TA } from "@/lib/admin/textes";
import type { Point } from "@/lib/admin/vue";

// Les pièces du bento de la Vue d'ensemble (toile Console MEGGA, C-Vue) : une carte en aplat, sans liseré ; des barres qui
// poussent, à l'encre du bleu du logiciel, le dernier jour plein ; une courbe ; des jauges sans poignée. Les couleurs viennent
// des jetons (.dossiers dans globals.css).

/** Une carte du bento : son étiquette, à droite une précision, puis son contenu. */
export function CarteBento({ etiquette, precision, className = "", children }: {
  etiquette: string;
  precision?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={etiquette} className={"relative flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden rounded-[22px] bg-carte px-5 py-[18px] text-ink @max-[700px]:px-[18px] @max-[700px]:py-4 " + className}>
      <div className="flex flex-none items-center justify-between gap-3">
        <span className="text-[13px] leading-[18px] font-[500] text-muted-ink">{etiquette}</span>
        {precision && <span className="text-[13px] text-faint">{precision}</span>}
      </div>
      {children}
    </section>
  );
}

/** Le grand chiffre d'une carte, avec son unité s'il en a une. */
export function Chiffre({ valeur, unite, grand = false }: { valeur: string; unite?: string; grand?: boolean }) {
  return (
    <span className={"font-[500] whitespace-nowrap text-ink tabular-nums " + (grand ? "text-[38px] leading-[44px] tracking-[-1.3px] @max-[700px]:text-[34px] @max-[700px]:leading-[40px]" : "text-[32px] leading-[38px] tracking-[-1px]")}>
      {valeur}
      {unite && <span className="ml-[5px] text-[15px] tracking-normal text-muted-ink">{unite}</span>}
    </span>
  );
}

/** Une ligne plus petite sous le chiffre. */
export function Sous({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={"text-[13px] leading-[18px] text-muted-ink " + className}>{children}</span>;
}

/**
 * Les barres d'une série, un jour chacune ; le dernier jour en plein. Pour les lecteurs d'écran, la série se lit en liste
 * (le jour, la valeur) ; format : la valeur d'un jour, en texte.
 */
export function BarresJours({ serie, format, nom }: { serie: Point[]; format: (n: number) => string; nom: string }) {
  const plus = Math.max(0, ...serie.map((p) => p.valeur));
  const max = plus > 0 ? plus : 1;
  return (
    <ul aria-label={nom} className="m-0 mt-1 flex min-h-[72px] flex-1 list-none items-end gap-1 p-0 @max-[700px]:h-[88px] @max-[700px]:flex-none">
      {serie.map((p, i) => (
        <li
          key={p.jour}
          title={TA.jourBarre(TA.jour(p.jour), format(p.valeur))}
          style={{ height: `${Math.max(3, Math.round((p.valeur / max) * 100))}%` }}
          className={"kd-pousse min-h-[3px] flex-1 rounded-t-[4px] rounded-b-[2px] " + (p.valeur === 0 ? "bg-champ" : i === serie.length - 1 ? "bg-bleu" : "bg-bleu/40")}
        >
          <span className="sr-only">{TA.jourBarre(TA.jour(p.jour), format(p.valeur))}</span>
        </li>
      ))}
    </ul>
  );
}

/** La courbe d'une série, sous le chiffre, jusqu'aux bords de la carte ; décorative (la valeur est dite par le chiffre). */
export function Courbe({ serie }: { serie: Point[] }) {
  if (serie.length < 2) return null;
  const v = serie.map((p) => p.valeur);
  const min = Math.min(...v), max = Math.max(...v), k = v.length - 1;
  // Une série sans variation passe au milieu de la carte, pas collée à son bord.
  const y = (x: number) => (max === min ? 19 : 31 - ((x - min) / (max - min)) * 24);
  const trait = v.map((x, i) => `${i ? "L" : "M"}${((i / k) * 100).toFixed(1)},${y(x).toFixed(1)}`).join(" ");
  return (
    <div aria-hidden className="-mx-5 -mb-[18px] mt-0.5 min-h-[64px] flex-1 @max-[700px]:-mx-[18px] @max-[700px]:-mb-4 @max-[700px]:h-[72px] @max-[700px]:flex-none">
      <svg viewBox="0 0 100 34" preserveAspectRatio="none" className="block size-full overflow-visible">
        <path d={`${trait} L100,34 L0,34 Z`} className="fill-bleu/10" />
        <path d={trait} vectorEffect="non-scaling-stroke" className="fill-none stroke-bleu [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2]" />
      </svg>
    </div>
  );
}

/** Une ligne à jauge : le nom, la jauge (part du plus grand), le nombre ; sous le nom, une précision s'il y en a une. */
export function LigneJauge({ nom, valeur, max, precision }: { nom: string; valeur: number; max: number; precision?: React.ReactNode }) {
  return (
    <div className="grid min-h-6 grid-cols-[96px_minmax(0,1fr)_64px] items-center gap-3 text-[13.5px] @max-[700px]:grid-cols-[88px_minmax(0,1fr)_56px]">
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-ink" title={nom}>{nom}</span>
        {precision}
      </span>
      <span className="relative h-[7px] overflow-hidden rounded-full bg-jauge-fond">
        <i className="absolute inset-y-0 left-0 rounded-full bg-bleu" style={{ width: `${max > 0 ? Math.round((valeur / max) * 100) : 0}%` }} />
      </span>
      <span className="text-right text-muted-ink tabular-nums">{TA.nombre(valeur)}</span>
    </div>
  );
}
