// Le secret se cherche dans le texte nettoyé d'un champ, et ici dans son texte d'origine.

import { contientSecret } from "./secrets";
import { texteDOrigine } from "./texte-borne";

/** « est » et le mot qui finit la ligne : « le mot de passe est confidentiel ». */
const EST_EN_FIN_DE_LIGNE = /[ \t\n](?:c['’]?est|est|sera|is|ist|es)\s+["«'“]?[^ \t\n"»'”]+(?=\n)/gi;
/**
 * Le mot qui finit un élément de liste, après un autre mot : « - Réinitialise le mot de passe Gmail ». Sauf si l'élément suivant
 * n'est qu'une valeur à chiffres.
 */
const FIN_D_ELEMENT = /\p{L}[ \t][^ \t\n"»'”:=]+(?=\n(?:[-*•·–—]|\d{1,2}[.)]|[a-z]\))[ \t](?![^ \t\n\d]*\d[^ \t\n]*(?:\n|$)))/gu;
/** Un tiret ajouté après ces mots les fait lire comme sur une seule ligne, où la phrase continue. */
const phrasesContinuees = (t: string) => t.replace(EST_EN_FIN_DE_LIGNE, "$& -").replace(FIN_D_ELEMENT, "$& -");

/** Un secret dans le texte d'origine, relu aussi sans ses invisibles. */
export function secretDOrigine(t: string): boolean {
  const o = texteDOrigine(t);
  const secret = (x: string) => contientSecret(phrasesContinuees(x));
  return secret(o) || (o.includes("\ufeff") && secret(o.replaceAll("\ufeff", "")));
}
