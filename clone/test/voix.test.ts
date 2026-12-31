// Les voix des agents (commun/voix.ts) : la liste, vérifiée par ses propriétés, jamais recopiée ici, et la règle qui choisit
// la voix, la langue et la vitesse. Une voix retirée ou sans telle langue s'essaie sur une liste modifiée pour l'essai.

import { describe, expect, it } from "vitest";
import { LANGUES_VOIX, VITESSE, vitesseDe, VOIX, VOIX_DE_DEPART, VOIX_MONTREES, voixDe, voixPour, type ReglageVoix } from "../commun/voix";
import { MASCOTTES } from "../src/titulaire/onboarding";

const AUTO: ReglageVoix = { cle: null, vitesse: null, langue: null };
const cles = VOIX.map((v) => v.cle);
const sans = (...retirees: string[]) => VOIX.filter((v) => !retirees.includes(v.cle));

describe("la liste des voix", () => {
  it("compte treize voix, chacune avec sa clé, son nom et son caractère", () => {
    expect(VOIX).toHaveLength(13);
    expect(new Set(cles).size).toBe(13);
    expect(new Set(VOIX.map((v) => v.nom)).size).toBe(13);
    for (const v of VOIX) {
      expect(v.cle).toMatch(/^[a-z]+$/);
      expect(v.nom && v.caractere).toBeTruthy();
    }
  });

  it("donne à chaque voix un identifiant pour chacune des cinq langues", () => {
    expect(LANGUES_VOIX).toHaveLength(5);
    for (const v of VOIX) for (const l of LANGUES_VOIX) expect(v.ids[l], `${v.cle}, ${l}`).toMatch(/^[A-Za-z0-9]{10,40}$/);
  });

  it("n'emploie pas le même identifiant pour deux voix", () => {
    const parVoix = VOIX.flatMap((v) => [...new Set(Object.values(v.ids))]);
    expect(new Set(parVoix).size).toBe(parVoix.length);
  });

  it("donne à chaque mascotte une voix de départ qui est dans la liste", () => {
    expect(Object.keys(VOIX_DE_DEPART).sort()).toEqual([...MASCOTTES].sort());
    for (const m of MASCOTTES) expect(cles).toContain(VOIX_DE_DEPART[m]);
  });

  it("se montre à l'écran dans le même ordre, sans aucun identifiant", () => {
    expect(VOIX_MONTREES.map((v) => v.cle)).toEqual(cles);
    for (const v of VOIX_MONTREES) expect(Object.keys(v).sort()).toEqual(["caractere", "cle", "nom"]);
    const montre = JSON.stringify(VOIX_MONTREES);
    for (const id of VOIX.flatMap((v) => Object.values(v.ids))) expect(montre).not.toContain(id);
  });
});

describe("la voix d'un agent", () => {
  it("est celle qu'il a choisie", () => {
    for (const c of cles) expect(voixDe(c, "Nilo").cle).toBe(c);
  });

  it("est celle de sa mascotte quand la clé est absente ou invalide", () => {
    for (const m of MASCOTTES) for (const c of [null, "", "inconnue", "Douce", "constructor"]) expect(voixDe(c, m).cle).toBe(VOIX_DE_DEPART[m]);
  });

  it("est neutre sans mascotte", () => {
    expect(voixDe(null, null).cle).toBe("neutre");
    expect(voixDe("inconnue", null).cle).toBe("neutre");
    expect(voixDe("grave", null).cle).toBe("grave");
  });

  it("retirée de la liste, laisse la place à la voix de la mascotte, puis à neutre, puis à la première", () => {
    expect(voixDe("grave", "Nilo", sans("grave")).cle).toBe(VOIX_DE_DEPART.Nilo);
    expect(voixDe("grave", "Nilo", sans("grave", VOIX_DE_DEPART.Nilo)).cle).toBe("neutre");
    const reste = sans("grave", VOIX_DE_DEPART.Nilo, "neutre");
    expect(voixDe("grave", "Nilo", reste)).toBe(reste[0]);
    expect(voixPour({ ...AUTO, cle: "grave" }, "Nilo", "de", sans("grave")).id).toBe(voixDe(null, "Nilo").ids.de);
  });
});

describe("la langue", () => {
  const { ids } = voixDe("grave", null);
  const parle = (langue: string | null, conversation?: string | null, liste = VOIX) => {
    const v = voixPour({ ...AUTO, cle: "grave", langue }, null, conversation, liste);
    return [v.langue, v.id];
  };

  it("réglée, l'emporte sur celle de la conversation", () => {
    for (const l of LANGUES_VOIX) for (const c of ["fr", "en", "pt", null]) expect(parle(l, c)).toEqual([l, ids[l]]);
  });

  it("automatique, suit la conversation", () => {
    for (const auto of [null, "auto"]) for (const l of LANGUES_VOIX) expect(parle(auto, l)).toEqual([l, ids[l]]);
  });

  it("se lit quelle que soit l'écriture du code", () => {
    for (const c of ["fr", "FR", "fr-CH", "fr_CH", "FR-ch", " fr "]) expect(parle(null, c), c).toEqual(["fr", ids.fr]);
    for (const c of ["de_AT", "de-Latn-CH"]) expect(parle(null, c), c).toEqual(["de", ids.de]);
  });

  it("hors de la liste, vide ou absente, donne l'anglais", () => {
    for (const c of ["pt", "pt-BR", "ja", "", " ", "-", "constructor", null, undefined]) expect(parle(null, c), String(c)).toEqual(["en", ids.en]);
  });

  it("mal réglée, suit aussi la conversation", () => {
    for (const l of ["pt", "", "FR", "fr-CH", "français"]) expect(parle(l, "it"), l).toEqual(["it", ids.it]);
    expect(parle("pt", "pt")).toEqual(["en", ids.en]);
  });

  it("que la voix n'a pas, la fait parler avec son identifiant anglais", () => {
    const liste = VOIX.map((v) => (v.cle === "grave" ? { ...v, ids: { en: v.ids.en, fr: v.ids.fr } } : v));
    expect(parle("de", "fr", liste)).toEqual(["en", ids.en]);
    expect(parle(null, "de-CH", liste)).toEqual(["en", ids.en]);
    expect(parle(null, "fr", liste)).toEqual(["fr", ids.fr]);
  });
});

describe("la vitesse", () => {
  it("gardée, est rendue telle quelle, bornes comprises", () => {
    for (const v of [VITESSE.min, 0.95, VITESSE.normale, 1.15, VITESSE.max]) expect(vitesseDe(v)).toBe(v);
    expect(voixPour({ ...AUTO, vitesse: 1.15 }, "Nilo", "fr").vitesse).toBe(1.15);
  });

  it("gardée hors bornes, est ramenée à la plus proche", () => {
    for (const v of [VITESSE.max + 0.01, 1.5, 9]) expect(vitesseDe(v), String(v)).toBe(VITESSE.max);
    for (const v of [VITESSE.min - 0.01, 0, -1]) expect(vitesseDe(v), String(v)).toBe(VITESSE.min);
    expect(voixPour({ ...AUTO, vitesse: 1.5 }, null, "fr").vitesse).toBe(1.2);
  });

  it("absente ou invalide, est la normale", () => {
    for (const v of [null, undefined, NaN, Infinity, -Infinity, "1.2", {}]) expect(vitesseDe(v), String(v)).toBe(VITESSE.normale);
    expect(voixPour(AUTO, null, "fr").vitesse).toBe(VITESSE.normale);
  });
});
