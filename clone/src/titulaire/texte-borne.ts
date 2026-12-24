// Un texte reçu est borné avant le nettoyage : sa forme composée (NFC) n'est prise que s'il peut encore tenir dans sa borne.

/**
 * Trop long pour tenir en `max` signes une fois composé ? Une lettre composée s'écrit en quatre points de code au plus, de deux
 * unités chacun : au-delà de quatre fois `max`, le texte composé dépasse `max`.
 */
export function tropLongAComposer(t: string, max: number): boolean {
  return t.length > 8 * max || [...t].length > 4 * max;
}

/** Un texte sur une ligne, ses blancs et ses invisibles resserrés : le même résultat avant ou après sa forme composée. */
export const uneLigne = (t: string) => t.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();

/**
 * Le texte d'origine, où un secret se cherche aussi (secret-origine.ts) : ses lignes et ses tabulations gardées, jamais plus
 * long que sur une ligne (uneLigne). Des invisibles y deviennent un seul U+FEFF.
 */
export const texteDOrigine = (t: string) =>
  t
    .replace(/\r\n?|[\p{Zl}\p{Zp}]/gu, "\n")
    .replace(/(?![\t\n])[\p{Cc}\p{Cf}]/gu, "\ufeff")
    .replace(/\s+/g, (b) => (b.includes("\n") ? "\n" : b.includes("\t") ? "\t" : /[^\ufeff]/.test(b) ? " " : "\ufeff"))
    .trim();
