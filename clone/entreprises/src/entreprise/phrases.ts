// Les phrases d'un texte, pour ce que le contrôle lit phrase par phrase (controle.ts, controle-regles.ts, nombres-regles.ts). Pur.

import { normaliser } from "../../../commun/autonomie";
import { motCourant, TITRES } from "./langues";

/** Un blanc dans une ligne : les modèles y mettent des insécables, que le texte brut garde. */
export const BLANC = String.raw`[^\S\n]`;

/** Un bout de texte : un prix, une référence ou une phrase. */
export interface Place {
  ou: number;
  fin: number;
}

const FIN_DE_PHRASE = new RegExp(String.raw`[\n\r\v\f\u0085\u2028\u2029]|[.!?][)\]"'’”»*_]{0,3}${BLANC}`, "gu");
const ABREGE = new RegExp(String.raw`(?:(?<!\p{L})(?:av|env|ch|bd|r[ée]f|n[o°]?|nr|st|ca|approx|${TITRES})|str)\.$`, "iu");
/** « am 5. März », « im 3. Stock » : un ordinal allemand, devant un mois ou un étage. */
const ORDINAL = /(?<![\p{L}\d.,'’])\d{1,2}\.$/u;
const APRES_ORDINAL = /^(?:januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember|stock|stockwerk|etage|geschoss|obergeschoss|untergeschoss|dachgeschoss|og|ug)(?= |$)/;
/** Le point de « av. de la Gare » ne finit rien ; celui de « env. Elle coûte » finit la phrase : un mot courant en ouvre une autre. */
const abrege = (avant: string, apres: string): boolean => (ORDINAL.test(avant) && APRES_ORDINAL.test(normaliser(apres))) || (ABREGE.test(avant) && !motCourant(/^\p{Lu}\p{Ll}*(?!\p{L})/u.exec(apres)?.[0] ?? ""));
/** Les phrases et les lignes d'un texte. */
export function phrases(t: string): Place[] {
  const fins = [...t.matchAll(FIN_DE_PHRASE)].filter((m) => !(m[0].length === 2 && m[0][0] === "." && abrege(t.slice(Math.max(0, m.index - 12), m.index + 1), t.slice(m.index + 2, m.index + 40)))).map((m) => m.index + m[0].length);
  return [...fins, t.length].map((fin, i) => ({ ou: fins[i - 1] ?? 0, fin }));
}

/** Les mêmes, coupées aussi aux points-virgules. */
export const morceauxPhrase = (t: string): Place[] =>
  phrases(t).flatMap(({ ou, fin }) => {
    const fins = [...t.slice(ou, fin).matchAll(/[;；]/g)].map((m) => ou + m.index + 1);
    return [...fins, fin].map((f, i) => ({ ou: fins[i - 1] ?? ou, fin: f }));
  });

/** Le point de « art. 2 », ou celui qui précède « (CO, art. 2.) », ne sépare rien : il s'efface, à longueur égale, avant de couper les phrases. */
export const sansAbreges = (t: string): string => t.replace(/\.(?= \((?:[^()\n]{0,80}[ ,;])?(?:art|§|[AF]\d)[^()\n]{0,120}\))/giu, " ").replace(/(?<!\p{L})(?:arts?|al|let|lett|abs|cpv|ziff|ch)\.(?= )/giu, (x) => `${x.slice(0, -1)} `);
