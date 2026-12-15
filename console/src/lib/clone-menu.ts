import type { NomIconeClone } from "@/components/clone/icones";

// Le menu du clic droit du logiciel (la toile, Main : ouvrirMenu, placerMenu, menuMsg), ce qui s'en calcule sans écran : ses
// lignes, où le poser, et celles du menu d'un message. Le composant est dans components/clone/menu-contexte.tsx.

/** Une ligne du menu, ou un trait. Les traits en tête, en fin ou en double ne se montrent pas (la toile). */
export type LigneMenu = { sep: true } | { lib: string; ico?: NomIconeClone; rouge?: boolean; faire: () => void };

/** Les traits en tête, en fin ou en double retirés (la toile, ouvrirMenu). */
export function sansTraitsVides(l: readonly LigneMenu[]): LigneMenu[] {
  const r: LigneMenu[] = [];
  for (const x of l) if (!("sep" in x) || (r.length && !("sep" in r[r.length - 1]))) r.push(x);
  while (r.length && "sep" in r[r.length - 1]) r.pop();
  return r;
}

/**
 * Où poser le menu (la toile, placerMenu) : au point (x, y), retourné vers la gauche s'il déborde à droite, vers le haut s'il
 * déborde en bas, puis gardé à 8 px des bords de l'écran (`ecran` : ses bords, dans le repère du menu). `origine` dit d'où il
 * grandit.
 */
export function placer(x: number, y: number, l: number, h: number, ecran: { gauche: number; haut: number; droite: number; bas: number }): { left: number; top: number; origine: string } {
  const x0 = ecran.gauche + 8;
  const y0 = ecran.haut + 8;
  const x1 = ecran.droite - 8;
  const y1 = ecran.bas - 8;
  let left = x;
  let top = y;
  let ox = "left";
  let oy = "top";
  if (left + l > x1) {
    left = x - l;
    ox = "right";
  }
  if (top + h > y1) {
    top = y - h;
    oy = "bottom";
  }
  left = Math.max(x0, Math.min(left, x1 - l));
  top = Math.max(y0, Math.min(top, y1 - h));
  return { left: Math.round(left), top: Math.round(top), origine: `${ox} ${oy}` };
}

/**
 * Les lignes du menu d'un message, dans l'ordre de la toile (Main : menuMsg) : Copier (la sélection faite dans la bulle s'il y
 * en a une, sinon tout le texte), Télécharger (une pièce que le clone garde). Les autres lignes de la toile attendent ce qui
 * les fait marcher : Lire à voix haute (la voix de chaque agent, choisie dans sa fiche), Transmettre (un message passé d'un
 * agent à l'autre), Retenir et Oublier (un fait ajouté au Portrait depuis un message).
 */
export function lignesDuMessage(
  m: { texte: string; selection?: string; document?: { id: number; nom: string } },
  faire: { copier: (texte: string) => void; telecharger: (document: { id: number; nom: string }) => void },
  textes: { copier: string; telecharger: string },
): LigneMenu[] {
  const l: LigneMenu[] = [];
  const texte = m.selection?.trim() || m.texte.trim();
  if (texte) l.push({ lib: textes.copier, ico: "copierMessage", faire: () => faire.copier(texte) });
  const d = m.document;
  if (d) l.push({ lib: textes.telecharger, ico: "telecharger", faire: () => faire.telecharger(d) });
  return l;
}

/**
 * Les lignes du menu d'un agent dans la barre (la toile, Rail : menuDe), dans son ordre : Ouvrir la fiche, un trait, puis
 * Renommer, que le clone n'a pas (son prénom est celui du profil). Les autres lignes de la toile attendent ce qui les fait
 * marcher : Appeler (l'appel vocal), Groupe et Épingler (les dossiers et les épinglés de la barre), Mettre en pause (un agent
 * arrêté sans être supprimé), Montrer au support (une conversation ouverte à MEGGA pour 24 heures), Archiver.
 */
export function lignesDuRail(
  agent: { clone: boolean },
  faire: { fiche: () => void; renommer: () => void },
  textes: { ouvrirFiche: string; renommer: string },
): LigneMenu[] {
  const l: LigneMenu[] = [{ lib: textes.ouvrirFiche, ico: "fiche", faire: faire.fiche }, { sep: true }];
  if (!agent.clone) l.push({ lib: textes.renommer, ico: "crayon", faire: faire.renommer });
  return sansTraitsVides(l);
}
