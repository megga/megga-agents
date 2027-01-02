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
 * en a une, sinon tout le texte), Transmettre, Télécharger (une pièce que le clone garde). Transmettre n'est offert que là où
 * son geste est donné : sur la réponse d'un agent, pour la remettre au clone (docs/clones-et-agents.md, levier 2). Le texte
 * transmis est celui que Copier copierait ; il arrive dans la saisie du clone, où le titulaire le relit avant de l'envoyer,
 * jamais envoyé pour lui. Les autres lignes de la toile attendent ce qui les fait marcher : Lire à voix haute (la voix de
 * chaque agent, choisie dans sa fiche), Retenir et Oublier (un fait ajouté au Portrait depuis un message).
 */
export function lignesDuMessage(
  m: { texte: string; selection?: string; document?: { id: number; nom: string } },
  faire: { copier: (texte: string) => void; telecharger: (document: { id: number; nom: string }) => void; transmettre?: (texte: string) => void },
  textes: { copier: string; telecharger: string; transmettre?: string },
): LigneMenu[] {
  const l: LigneMenu[] = [];
  const texte = m.selection?.trim() || m.texte.trim();
  if (texte) l.push({ lib: textes.copier, ico: "copierMessage", faire: () => faire.copier(texte) });
  const transmettre = faire.transmettre;
  if (texte && transmettre && textes.transmettre) l.push({ lib: textes.transmettre, ico: "envoyer", faire: () => transmettre(texte) });
  const d = m.document;
  if (d) l.push({ lib: textes.telecharger, ico: "telecharger", faire: () => faire.telecharger(d) });
  return l;
}

/**
 * Un texte coupé à la borne de la saisie, comptée comme l'envoi la compte (la route, la porte et le `maxLength` du champ :
 * `length`, en unités UTF-16) et non en signes : un émoji pèse deux unités, et un texte compté en signes passerait la coupe
 * puis serait refusé à l'envoi. La coupe ne tombe jamais au milieu d'un caractère (une moitié d'émoji seule).
 */
export function borner(texte: string, max: number): string {
  if (texte.length <= max) return texte;
  const dernier = texte.charCodeAt(max - 1);
  return texte.slice(0, dernier >= 0xd800 && dernier <= 0xdbff ? max - 1 : max);
}

/**
 * Ce qui arrive dans la saisie du clone quand la réponse d'un agent lui est remise : `entete` (« Lea a répondu : »), puis le
 * texte, sans aucun signe qui ne se voit pas (contrôle, format, usage privé ; le saut de ligne et la tabulation restent) : la
 * personne relit tout ce qui partira. Coupé à `max`, la borne de la saisie (`borner`), avec des points de suspension : un
 * texte plus long ne pourrait ni se compléter ni partir.
 */
export function texteTransmis(entete: string, texte: string, max: number): string {
  const propre = texte.replace(/[^\P{C}\n\t]/gu, "").trim();
  const tout = `${entete}${propre}`;
  return tout.length <= max ? tout : `${borner(tout, max - 1)}…`;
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

/**
 * Les lignes du menu d'une ligne de « Fait » (la toile, Journal : menuFait), dans son ordre, chacune si son geste est donné :
 * Arrêter, pour la tâche qui tourne ; Annuler, en rouge, pour un mail encore dans sa fenêtre (après la même confirmation que
 * son bouton). Afficher ou Masquer les étapes attend les étapes elles-mêmes : la trace d'une tâche ne garde aucun texte, la
 * ligne ouverte n'en montre pas. Une ligne sans rien de tout cela n'a pas de menu : celui du système reste.
 */
export function lignesDeFait(faire: { arreter?: () => void; annuler?: () => void }, textes: { arreter: string; annuler: string }): LigneMenu[] {
  const l: LigneMenu[] = [];
  if (faire.arreter) l.push({ sep: true }, { lib: textes.arreter, ico: "pause", faire: faire.arreter });
  if (faire.annuler) l.push({ sep: true }, { lib: textes.annuler, ico: "refuser", rouge: true, faire: faire.annuler });
  return sansTraitsVides(l);
}

/**
 * Les lignes du menu d'une routine dans « Prévu » (la toile, Journal : menuRoutine), dans son ordre : Modifier ; Mettre en
 * pause ou Reprendre, sauf pour une routine dont l'agent est parti ou qui a fini (une fois, déjà faite) ; Lancer maintenant,
 * pour une routine qui tourne et pas encore lancée (son bouton dit alors « Lancée », éteint) ; un trait, puis Supprimer, en
 * rouge, après la même confirmation que son bouton.
 */
export function lignesDeRoutine(
  r: { active: boolean; parti: boolean; fini: boolean; lancee: boolean },
  faire: { modifier: () => void; pause: () => void; lancer: () => void; supprimer: () => void },
  textes: { modifier: string; mettreEnPause: string; reprendre: string; lancer: string; supprimer: string },
): LigneMenu[] {
  const l: LigneMenu[] = [{ lib: textes.modifier, ico: "crayon", faire: faire.modifier }];
  if (!r.parti && !r.fini) l.push(r.active ? { lib: textes.mettreEnPause, ico: "pause", faire: faire.pause } : { lib: textes.reprendre, ico: "reprendre", faire: faire.pause });
  if (!r.parti && r.active && !r.lancee) l.push({ lib: textes.lancer, ico: "reprendre", faire: faire.lancer });
  l.push({ sep: true }, { lib: textes.supprimer, ico: "supprimer", rouge: true, faire: faire.supprimer });
  return sansTraitsVides(l);
}

/** Les mots du menu d'une ligne du Journal : ceux de ses boutons, pour qu'ils ne divergent jamais. */
export const textesMenuJournal = (tc: { arreter: string; annuler: string; modifier: string; supprimer: string; prevu: { mettreEnPause: string; reprendre: string; lancer: string } }) => ({
  arreter: tc.arreter,
  annuler: tc.annuler,
  modifier: tc.modifier,
  supprimer: tc.supprimer,
  mettreEnPause: tc.prevu.mettreEnPause,
  reprendre: tc.prevu.reprendre,
  lancer: tc.prevu.lancer,
});

/**
 * Les lignes du menu d'une carte d'À valider (la toile, A-valider : menuCarte), dans son ordre et avec les mots de ses
 * boutons : le geste (la toile écrit « Valider » ; ici le verbe de son bouton, « Envoyer », « Inviter »...), avec le cadenas
 * au plancher ; Modifier, pour le texte d'un mail ; un trait, puis Écarter, en rouge (la toile écrit « Refuser »). Chacune aux
 * conditions de son bouton : rien pendant qu'un geste est en route sur la carte ou son lot (celui du système reste), ni en
 * édition (un texte corrigé ne part que relu, par son bouton). Le geste, en plus, seulement sur la carte dont le détail est à
 * l'écran à l'ouverture du menu (`montree` : ce qui part est ce qui se voit), ni quand le clone attend, ni pour un mail sans
 * texte. `arrete` : l'envoi de ses photos s'est arrêté, son geste est sur la carte ; il ne reste ici qu'à l'écarter.
 */
export function lignesDeCarte(
  c: { plancher: boolean; mail: boolean; montree: boolean; vide: boolean; edition: boolean },
  etat: { attend: boolean; eteinte: boolean; arrete?: boolean },
  faire: { valider: () => void; modifier: () => void; ecarter: () => void },
  textes: { geste: string; modifier: string; ecarter: string },
): LigneMenu[] {
  if (etat.attend || c.edition) return [];
  const l: LigneMenu[] = [];
  if (!etat.eteinte && !etat.arrete && c.montree && !c.vide) l.push({ lib: textes.geste, ico: c.plancher ? "confidentialite" : "aValider", faire: faire.valider });
  if (c.mail && !etat.arrete) l.push({ lib: textes.modifier, ico: "crayon", faire: faire.modifier });
  l.push({ sep: true }, { lib: textes.ecarter, ico: "refuser", rouge: true, faire: faire.ecarter });
  return sansTraitsVides(l);
}
