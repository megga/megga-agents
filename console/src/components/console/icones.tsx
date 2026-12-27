// Les icônes de la maquette, reprises telles quelles (24 × 24, trait courant).
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "aria-hidden": true } as const;

export const Fleche = (p: P) => (
  <svg {...base} {...p}><path d="M12 19V5M6 11l6-6 6 6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const HautBas = (p: P) => (
  <svg {...base} {...p}><path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
