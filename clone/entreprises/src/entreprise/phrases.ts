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
const ABREGE = new RegExp(String.raw`(?:(?<!\p{L})(?:avda|av|env|ch|bd|p[aá]g|n[uú]m|r[ée]f|n[o°]?|nr|st|ca|approx|aprox|${TITRES})|str)\.$`, "iu");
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

/** Devant un complément espagnol seulement : « confirmé » et « avisé » sont aussi français. */
const COMPLEMENT = String.raw`(?= (?:sus?|tus?|el|los|una|al|a (?:la|los|un|una|mi|su)|la (?:cita|visita|reserva|consulta|sesi[oó]n|solicitud|polic[ií]a|ambulancia)|para (?:el|la|mañana|manana|hoy|usted|ti))(?!\p{L}))`;
const PASSE = new RegExp(String.raw`(?<!\p{L})(?:(confirm|reserv|anul|cancel|agend|apunt|anot|cambi|program|reprogram|registr|borr|avis|pas|envi|inform|llam|contact|mand|retras|adelant)|(comuni|notifi|modifi)(?:qu|c)|(apla)[cz])[éó]${COMPLEMENT}`, "giu");
const PASSE_EN_I = new RegExp(String.raw`(?<!\p{L})(transmit|remit|mov)i?[íó]${COMPLEMENT}`, "giu");
/** « Se lo comunicaré », « se ha anulado » : ce « se » n'est pas le « si » de l'italien. */
const SE = /(?<!\p{L})se (?=(?:l[eoa]s? )?(?:ha|han|he|hemos) (?:\p{L}+ )?\p{L}+[ai]d[oa]s?(?!\p{L})|l[eoa]s? \p{L}+r(?:é|á|án|emos)(?!\p{L}))/giu;
/** Ce que l'espagnol ne dit que par un accent : « sí » (oui, pas « si »), et « reservé su visita », un fait, quand « reserve » est un conseil. */
export const enPasse = (t: string): string =>
  t
    .normalize("NFC")
    .replace(/(?<!\p{L})sí(?!\p{L})/giu, " ")
    .replace(SE, " ")
    .replace(/(?<!\p{L})se (confirma|anula|cancela|aplaza|reserva) (?=(?:su|tu) )/giu, "he $1do ")
    .replace(PASSE, (_, a?: string, b?: string, c?: string) => `he ${a ?? (b ? `${b}c` : `${c}z`)}ado`)
    .replace(PASSE_EN_I, "he $1ido");
