// La ligne Voix de la fiche d'un agent (la toile « Logiciel du clone », Main : .f-voix) : le calcul de la jauge, et le choix
// montré avant que la porte réponde. Des fonctions pures, sans React ; la relecture des voix est dans clone-agents.ts.

import type { AgentVu, BornesVitesse, ChoixVoix, ListeVoix, VoixAgent } from "./clone-agents";
import { TC } from "./textes-clone";

/** Un cran de la jauge, au doigt comme au clavier. */
const CRAN = 0.05;
const borner = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** Au cran le plus proche : v × 20 est entier, v × 0,05 ne tomberait pas juste. */
const auCran = (v: number, { min, max }: BornesVitesse) => borner(Math.round(v * 20) / 20, min, max);

/** La place d'une vitesse sur la jauge, de 0 à 1. */
export const partDe = (v: number, { min, max }: BornesVitesse) => borner((v - min) / (max - min), 0, 1);

/** La vitesse sous le doigt, à cette place de la jauge ; à moins d'un cran de la normale, la normale (l'aimant). */
export function vitesseA(part: number, b: BornesVitesse): number {
  const v = borner(b.min + part * (b.max - b.min), b.min, b.max);
  return Math.abs(v - b.normale) < CRAN ? b.normale : auCran(v, b);
}

/** L'étirement de la jauge quand le doigt dépasse un bord : négatif à gauche, 7 % au plus. */
export const etirementA = (part: number) => borner((part - borner(part, 0, 1)) * 0.09, -0.07, 0.07);

/** La vitesse après une touche : une flèche avance d'un cran, Début et Fin vont aux bornes ; null pour une autre touche. */
export function vitesseAuClavier(touche: string, v: number, b: BornesVitesse): number | null {
  if (touche === "ArrowRight" || touche === "ArrowUp") return auCran(v + CRAN, b);
  if (touche === "ArrowLeft" || touche === "ArrowDown") return auCran(v - CRAN, b);
  if (touche === "Home") return b.min;
  return touche === "End" ? b.max : null;
}

/** « Normale », sinon « ×1,15 ». */
export const texteVitesse = (v: number, normale: number) => (Math.abs(v - normale) < 0.001 ? TC.agents.normale : `×${v.toFixed(2).replace(/0$/, "").replace(".", ",")}`);

/** Les agents tels que l'écran les montre : le choix que la porte n'a pas encore confirmé par-dessus la voix qu'elle a rendue. */
export function avecVoixVoulues(agents: AgentVu[] | null, voulues: Readonly<Record<number, ChoixVoix | null>>, liste: ListeVoix | null): AgentVu[] | null {
  if (!agents || !Object.values(voulues).some(Boolean)) return agents;
  return agents.map((a) => {
    const c = voulues[a.id];
    if (!c || !a.voix) return a;
    const nom = (c.cle && liste?.voix.find((v) => v.cle === c.cle)?.nom) || a.voix.nom;
    return { ...a, voix: { ...a.voix, ...c, nom } };
  });
}

/** Une voix après un réglage : de la rendue, les seuls champs envoyés, une clé avec son nom. Sans voix d'avant, la rendue. */
export function voixReglee(voix: VoixAgent | null, { cle, vitesse, langue }: ChoixVoix, rendue: VoixAgent | null): VoixAgent | null {
  if (!voix || !rendue) return rendue;
  return {
    ...(cle === undefined ? { cle: voix.cle, nom: voix.nom } : { cle: rendue.cle, nom: rendue.nom }),
    vitesse: (vitesse === undefined ? voix : rendue).vitesse,
    langue: (langue === undefined ? voix : rendue).langue,
  };
}

/** Tout ce que portait un choix est-il déjà remplacé par un plus récent ? Son refus ne se dit alors pas. */
export const remplace = (choix: ChoixVoix, suivant: ChoixVoix | null) => !!suivant && Object.keys(choix).every((k) => k in suivant);

/**
 * Où la fiche défile pour montrer un panneau qui s'ouvre : jusqu'à son bas, ou jusqu'au haut de sa ligne s'il est plus haut
 * que la vue. `haut` et `bas` sont comptés depuis le début du contenu.
 */
export function defilementVers({ ici, vue, haut, bas }: { ici: number; vue: number; haut: number; bas: number }): number {
  const cible = bas - ici > vue ? Math.min(haut, bas - vue) : ici;
  return Math.max(0, Math.min(cible, haut));
}
