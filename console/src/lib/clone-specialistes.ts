// Le catalogue des spécialistes, en français (toile « Logiciel du clone », Nouveau : la spécialité d'un nouvel agent) : les
// 283 de la porte (clone/commun/specialistes.json), mêmes identifiants, avec le nom, la phrase, la catégorie et l'icône de la
// toile. La recherche est celle de la toile : chaque mot tapé doit ouvrir un mot du nom, de la phrase ou de la catégorie,
// sans accents ni majuscules ; six suggestions au plus, les noms qui commencent par le premier mot d'abord.

import table from "./clone-specialistes.json";

export type Specialiste = { id: string; nom: string; phrase: string; categorie: string; icone: string };
export type Categorie = { nom: string; couleur: string };

export const SPECIALISTES: readonly Specialiste[] = table.specialistes;
export const CATEGORIES: Readonly<Record<string, Categorie>> = table.categories;

const PAR_ID = new Map(SPECIALISTES.map((s) => [s.id, s]));
export const specialiste = (id: string): Specialiste | undefined => PAR_ID.get(id);
/** Le nom français d'un spécialiste du catalogue. */
export const nomSpecialiste = (id: string): string | undefined => PAR_ID.get(id)?.nom;
/** La couleur de sa catégorie (la pastille, --d de la toile). */
export const couleurCategorie = (s: Specialiste) => CATEGORIES[s.categorie]?.couleur ?? "#7A4FD6";

/** Les suggestions quand rien n'est tapé (la toile). */
const DEFAUT = ["Comptable", "Juriste", "Agent immobilier", "Traducteur", "Coach personnel", "Fiscaliste"];

/** Un texte à plat : minuscules, sans accents, l'apostrophe droite. */
export function plat(x: string): string {
  let o = "";
  for (const ch of x) {
    const c = ch === "’" || ch === "‘" ? "'" : ch;
    const d = c.normalize("NFD").replace(/[̀-ͯ]/g, "");
    o += (d || c).toLowerCase()[0] ?? c;
  }
  return o;
}

/** Le mot m ouvre-t-il un mot de t ? */
function debutMot(t: string, m: string): boolean {
  let i = t.indexOf(m);
  while (i >= 0) {
    if (i === 0 || !/[a-z0-9]/.test(t[i - 1])) return true;
    i = t.indexOf(m, i + 1);
  }
  return false;
}

const PLATS = SPECIALISTES.map((s) => {
  const nom = plat(s.nom);
  return { nom, tout: `${nom} ${plat(s.phrase)} ${plat(CATEGORIES[s.categorie]?.nom ?? "")}` };
});

/** Les spécialistes proposés pour ce qui est tapé : six au plus. */
export function chercherSpecialistes(q: string): Specialiste[] {
  const mots = plat(q.trim()).split(/[\s,;:.!?«»"()/]+/).filter(Boolean);
  if (!mots.length) return DEFAUT.map((n) => SPECIALISTES.find((s) => s.nom === n)).filter((s): s is Specialiste => !!s);
  return SPECIALISTES.flatMap((s, i) => {
    const p = PLATS[i];
    if (!mots.every((m) => debutMot(p.tout, m))) return [];
    return [{ s, i, note: p.nom.startsWith(mots[0]) ? 3 : mots.every((m) => debutMot(p.nom, m)) ? 2 : 0 }];
  })
    .sort((a, b) => b.note - a.note || a.i - b.i)
    .slice(0, 6)
    .map((x) => x.s);
}

/** Le spécialiste dont le nom est exactement ce qui est tapé (sans accents ni majuscules), s'il en est un. */
export const specialisteExact = (q: string): Specialiste | undefined => {
  const t = plat(q.trim());
  return t ? SPECIALISTES.find((s) => plat(s.nom) === t) : undefined;
};

/** Les lignes de la liste : les spécialistes trouvés, puis les mots tapés (« Autre ») s'ils ne sont pas déjà un nom proposé. */
export type LigneSpecialite = { libre: false; specialiste: Specialiste } | { libre: true; texte: string };
export function lignesSpecialite(q: string): LigneSpecialite[] {
  const t = q.trim();
  const trouves = chercherSpecialistes(t);
  const exact = trouves.some((s) => plat(s.nom) === plat(t));
  return [...trouves.map((s) => ({ libre: false as const, specialiste: s })), ...(t && !exact ? [{ libre: true as const, texte: t }] : [])];
}
