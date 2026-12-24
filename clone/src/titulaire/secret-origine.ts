// Le secret se cherche dans le texte nettoyé d'un champ, et ici dans son texte d'origine.

import { contientSecret } from "./secrets";
import { texteDOrigine } from "./texte-borne";

/** Un secret dans le texte d'origine, relu aussi sans ses invisibles. */
export function secretDOrigine(t: string): boolean {
  const o = texteDOrigine(t);
  return contientSecret(o) || (o.includes("\ufeff") && contientSecret(o.replaceAll("\ufeff", "")));
}
