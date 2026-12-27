// Le texte transmis d'un agent (docs/clones-et-agents.md, levier 2) : le contrat entre la console, la porte et l'instance.
//
// « Transmettre » pose la réponse d'un agent dans la saisie ; le titulaire ajoute ses mots et envoie. Le message reste un
// seul texte, gardé et montré en entier. La console déclare ce qu'elle y a posé : POST /messages et POST /agents/:id/messages
// reçoivent, en plus de « texte », le champ facultatif « transmis », la liste des textes posés par « Transmettre » dans ce
// message, tels que posés (l'en-tête compris). En JSON : { texte, transmis: ["…"] }. En formulaire (avec des pièces,
// commun/pieces.ts) : un champ « transmis », une fois au plus, qui porte la même liste en JSON.
//
// Un texte transmis est écrit par un modèle qui a pu lire des contenus écrits par d'autres (un mail piégé que l'agent
// résume) : il ne compte jamais comme les mots du titulaire. Les contrôles qui se fient à ce qu'il a écrit lui-même (un
// destinataire nommé, un lien donné, une donnée vers un outil tiers) ne lisent que le reste du message, et la tâche part
// comme après un contenu reçu, ainsi qu'avec une pièce jointe (src/titulaire/moteur.ts, Lu.aLuPieces). Sans le champ, ou
// avec une liste vide, rien ne change.
//
// Le champ vient du navigateur du titulaire, qui est la personne protégée : il n'ouvre aucun droit (le déclarer ne fait que
// retirer des mots à ceux qui comptent), et il est borné et validé à la porte comme « texte ».

/**
 * Les bornes du champ : le nombre de textes transmis d'un message, et la longueur de chacun (celle de « texte »). `json` : la
 * liste d'un formulaire, écrite en JSON (six signes par unité au plus, les guillemets et les virgules).
 */
export const BORNES_TRANSMIS = { nombre: 5, texte: 4000, json: 5 * (6 * 4000 + 3) + 2 } as const;

/** Les fins de ligne d'un formulaire (CRLF) et les blancs autour ne font pas manquer un texte. */
const net = (t: string) => t.replace(/\r\n?/g, "\n").trim();

/**
 * Le champ « transmis » tel que la porte le reçoit : absent, aucune liste ; sinon une liste d'au plus BORNES_TRANSMIS.nombre
 * textes, chacun une chaîne non vide d'au plus BORNES_TRANSMIS.texte caractères. Rendus rognés, sans doublon. Null : mal
 * formé ou hors bornes, la porte refuse le message (400, « transmis invalide »).
 */
export function lireTransmis(v: unknown): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > BORNES_TRANSMIS.nombre) return null;
  const l: string[] = [];
  for (const x of v) {
    if (typeof x !== "string" || x.length > BORNES_TRANSMIS.texte) return null;
    const t = x.trim();
    if (!t) return null;
    if (!l.includes(t)) l.push(t);
  }
  return l;
}

/**
 * Les mots du titulaire dans un message qui porte des textes transmis : le message sans eux. La règle est prudente : chaque
 * texte transmis doit s'y retrouver tel quel, et tout ce que l'un d'eux couvre est ôté, à chaque endroit où il paraît ; un
 * seul qui ne s'y retrouve plus (le titulaire l'a retouché, ou effacé) et rien du message ne compte comme ses mots (on ne
 * sait plus dire ce qui est de lui). Les mots de part et d'autre d'un texte ôté ne se recollent pas.
 */
export function motsDuTitulaire(texte: string, transmis: readonly string[]): string {
  const t = net(texte);
  const couvert = new Uint8Array(t.length);
  for (const brut of transmis) {
    const x = net(brut);
    let i = x ? t.indexOf(x) : -1;
    if (i < 0) return "";
    for (; i >= 0; i = t.indexOf(x, i + 1)) couvert.fill(1, i, i + x.length);
  }
  const mots: string[] = [];
  for (let i = 0; i < t.length; ) {
    let j = i;
    while (j < t.length && couvert[j] === couvert[i]) j++;
    if (!couvert[i] && t.slice(i, j).trim()) mots.push(t.slice(i, j).trim());
    i = j;
  }
  return mots.join("\n");
}
