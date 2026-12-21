/**
 * La typographie française du pitch : espace fine insécable avant « % : ; ? ! »
 * et à l'intérieur des guillemets, comme dans le PDF. Le contenu (content/fr.ts)
 * est écrit avec des espaces ordinaires ; elles deviennent insécables ici, au
 * rendu, pour qu'un « 98 % » ne se coupe jamais en fin de ligne.
 */
const NNBSP = ' ';
const NBSP = ' ';

export function typo(text: string, lang: string): string {
  if (lang !== 'fr') return text.replace(/ (€|%)/g, `${NBSP}$1`);
  return text
    .replace(/ ([%:;?!»€])/g, `${NNBSP}$1`)
    .replace(/« /g, `«${NNBSP}`)
    .replace(/(\d) (\d{3})\b/g, `$1${NNBSP}$2`)
    .replace(/n° /g, `n°${NBSP}`)
    .replace(/§ /g, `§${NBSP}`)
    .replace(/(\d) (M€|Md€|s\b)/g, `$1${NBSP}$2`);
}
