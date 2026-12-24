// Le secret se cherche dans le texte nettoyé d'un champ, et ici dans son texte d'origine.

import { contientSecret } from "./secrets";
import { texteDOrigine } from "./texte-borne";

/**
 * « est » et le mot qui finit la ligne : « le mot de passe est confidentiel ». Un tiret ajouté après ce mot le fait lire comme
 * sur une seule ligne, où la phrase continue. « Mot de passe : tournesol » garde sa fin de ligne.
 */
const EST_EN_FIN_DE_LIGNE = /(\s(?:c['’]?est|est|sera|is|ist|es)\s+["«'“]?(?:[^\s"»'”]|\ufeff)+)\n/gi;

/** Un secret dans le texte d'origine, relu aussi sans ses invisibles. */
export function secretDOrigine(t: string): boolean {
  const o = texteDOrigine(t);
  const secret = (x: string) => contientSecret(x.replace(EST_EN_FIN_DE_LIGNE, "$1 -\n"));
  return secret(o) || (o.includes("\ufeff") && secret(o.replaceAll("\ufeff", "")));
}
