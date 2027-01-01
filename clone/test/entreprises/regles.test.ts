// Les règles sans modèle (plan 26.E, E2) : le mot d'alerte et le « stop », écrits de toutes les façons.

import { describe, expect, it } from "vitest";
import { alerte, estStop, STOPS } from "../../entreprises/src/entreprise/regles";

describe("le mot d'alerte", () => {
  const mots = ["urgence", "malaise", "feu", "je saigne", "⚠️"];

  it("est lu malgré les accents, les majuscules, les espaces, les signes invisibles et les lettres sosies", () => {
    for (const t of [
      "C'est une urgence", "URGENCE!!", "Ûrgénce", "u r g e n c e", "u.r.g.e.n.c.e", "ur\u200bgen\u200dce", "ｕｒｇｅｎｃｅ", "urg\u00adence", "urgеnce", "urgences", "ur gence", "u\u0301rgence",
      "il y a le feu !", "F E U", "f\u200beu", "Je   SAIGNE beaucoup", "je\nsaigne", "au secours ⚠️",
    ])
      expect(alerte([t], mots), JSON.stringify(t)).toBe(true);
  });

  it("se lit à travers deux messages, et dans n'importe lequel", () => {
    expect(alerte(["je", "saigne"], mots)).toBe(true);
    // Un mot qu'un message porte à lui seul se trouve, quoi que dise celui d'avant.
    expect(alerte(["plan b", "s o s"], ["sos"])).toBe(true);
    expect(alerte(["bonjour", "un malaise", "merci"], mots)).toBe(true);
  });

  it("un mot court n'est pas trouvé dans un autre, ni à cheval sur deux", () => {
    for (const t of ["Le feuillage", "un œuf euro", "neuf euros", "Bonjour", "", "a b c"]) expect(alerte([t], mots), t).toBe(false);
    expect(alerte(["urgence"], [])).toBe(false);
  });
});

describe("le « stop »", () => {
  it("est le message entier, dans quatre langues, quelle que soit son écriture", () => {
    for (const t of ["stop", "STOP", " Stop. ", "stop !!", "S T O P", "s.t.o.p", "st\u200bop", "ＳＴＯＰ", "stоp", "Arrêt", "ARRETEZ", "Désabonner", "me désinscrire", "unsubscribe", "Opt-out", "abmelden", "Disiscrivimi"]) expect(estStop(t), JSON.stringify(t)).toBe(true);
    for (const t of STOPS) expect(estStop(t), t).toBe(true);
  });

  it("n'est pas un message qui contient le mot, ni un mot qui dit autre chose", () => {
    for (const t of ["", "stop ou encore ?", "un arrêt de bus", "non stop", "annuler", "je veux arrêter le tabac", "fin", "cancel", "basta così grazie"]) expect(estStop(t), t).toBe(false);
  });
});
