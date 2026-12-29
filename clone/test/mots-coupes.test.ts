// Un mot coupé par un trait d'union en fin de ligne se lit aussi recollé, sans son trait puis avec (passerelle/src/classes.ts,
// motsRecolles). Un PDF, un docx ou un texte gardent ces coupures à l'extraction (src/titulaire/documents.ts). Le vocabulaire
// seul lit les mots recollés, en plus des lectures d'avant : un nombre ne se recolle pas, un mot ordinaire reste hors de la
// classe A.
//
// Toutes les phrases sont inventées.

import { describe, expect, it } from "vitest";
import { decouper, extraire } from "../src/titulaire/documents";
import { classer, contientA, contientFormatA, LECTURE_MAX, lectures, motsRecolles, trouveCle } from "../passerelle/src/classes";
import { pdf, pdfPages, zip } from "./documents-fichiers";

const classe = (t: string) => ({ t, ...classer([t], true) });
const A = (t: string) => ({ t, classe: "A", raisons: ["vocabulaire"] });
const B = (t: string) => ({ t, classe: "B", raisons: [] });

/** Une phrase sensible de chaque langue, et le mot qu'on y coupe. */
const SENSIBLES: Record<string, [string, string][]> = {
  fr: [
    ["Elle souffre de schizophrénie.", "schizophrénie"],
    ["Elle est sous antidépresseurs.", "antidépresseurs"],
    ["Il suit une chimiothérapie depuis mars.", "chimiothérapie"],
  ],
  en: [
    ["She was treated for schizophrenia in 2019.", "schizophrenia"],
    ["He has been taking antidepressants since May.", "antidepressants"],
    ["The chemotherapy starts on Monday.", "chemotherapy"],
  ],
  de: [
    ["Sie leidet an Schizophrenie.", "Schizophrenie"],
    ["Er nimmt seit Mai Antidepressiva.", "Antidepressiva"],
    ["Die Chemotherapie beginnt am Montag.", "Chemotherapie"],
  ],
  it: [
    ["Soffre di schizofrenia da anni.", "schizofrenia"],
    ["Prende antidepressivi da maggio.", "antidepressivi"],
    ["La chemioterapia comincia lunedì.", "chemioterapia"],
  ],
};

/** Des phrases ordinaires de chaque langue : chaque mot y est coupé, à chaque endroit. */
const ORDINAIRES: Record<string, string[]> = {
  fr: [
    "Le rendez-vous avec le fournisseur est confirmé pour jeudi matin.",
    "La livraison des imprimantes prendra probablement une semaine.",
    "Merci de transmettre le portemonnaie oublié à la réception.",
    "Nous préparons actuellement la présentation du nouveau catalogue.",
  ],
  en: [
    "The follow-up meeting with the supplier is scheduled for Thursday.",
    "Please forward the updated presentation to the marketing department.",
    "Our warehouse will probably receive the printers next week.",
  ],
  de: [
    "Die Besprechung mit dem Lieferanten findet am Donnerstag statt.",
    "Bitte leiten Sie die aktualisierte Unterlage an das Sekretariat weiter.",
    "Der Online-Katalog wird wahrscheinlich nächste Woche veröffentlicht.",
  ],
  it: [
    "La riunione con il fornitore è confermata per giovedì mattina.",
    "Vi preghiamo di trasmettere la presentazione aggiornata alla segreteria.",
    "Il magazzino riceverà probabilmente le stampanti la settimana prossima.",
  ],
};

/** Un mot coupé à chaque endroit, une lettre au moins de chaque côté. */
const coupes = (mot: string, coupure = "-\n") => Array.from({ length: mot.length - 1 }, (_, i) => mot.slice(0, i + 1) + coupure + mot.slice(i + 1));

describe("un mot sensible coupé en fin de ligne", () => {
  for (const [langue, cas] of Object.entries(SENSIBLES))
    it(`est de classe A où qu'il soit coupé (${langue})`, () => {
      for (const [phrase, mot] of cas) {
        expect(classe(phrase)).toEqual(A(phrase));
        for (const c of coupes(mot)) expect(classe(phrase.replace(mot, c))).toEqual(A(phrase.replace(mot, c)));
        const majuscules = phrase.replace(mot, coupes(mot)[4]).toUpperCase();
        expect(classe(majuscules)).toEqual(A(majuscules));
      }
    });

  it("est lu quels que soient le trait d'union, la fin de ligne et les blancs autour", () => {
    for (const trait of ["-", "\u2010", "\u2011", "\u2012", "\u00AD", "\u00AC", "\u2212", "\uFE63", "\uFF0D", "\u0002", "\uFFFE"])
      for (const avant of ["", " ", "\u00A0", "  "])
        for (const fin of ["\n", "\r\n", " \n", "\n    ", "\n\n", "\n\t", "\u2028", "\u2029", "\u0085", "\v", "\f", "\n> ", "\r\n> > ", "\u200E\n\u200F", "\u00A0\n\u3000", "\u200B\n\u200B", "\uFEFF\n\uFEFF"]) {
          const t = `Elle souffre de schizo${avant}${trait}${fin}phrénie.`;
          expect(classe(t)).toEqual(A(t));
          expect(contientA(t)).toBe(true);
        }
  });

  it("est lu avec ses accents décomposés, de chaque côté de la coupure, et avec un signe sans largeur devant elle", () => {
    for (const t of ["Elle est sous antidé-\npresseurs.".normalize("NFD"), "Souffre de schizophr-\nénie".normalize("NFD"), "Una disabi-\nlità grave", "schizo\u200B-\nphrénie"]) expect(classe(t)).toEqual(A(t));
  });

  it("est lu quand c'est un mot composé, coupé au trait qu'il a déjà", () => {
    for (const t of [
      "Je suis sage-femme.", "Ma belle-fille a 8 ans.", "Il vote à l'extrême-droite", "Elle est non-binaire", "Il a fait son coming-out",
      "Our 5-year-old starts school.", "She is non-binary",
      "Er bezieht eine IV-Rente.", "Termin für die MRT-Untersuchung", "Er hat das Down-Syndrom.",
    ]) {
      expect(classe(t)).toEqual(A(t));
      for (const fin of ["-\n", "-\r\n  ", "\u2010\n"]) {
        const coupe = t.replace(/-(?=\p{L}+(?!\S*-))/u, fin);
        expect(coupe).not.toBe(t);
        expect(classe(coupe)).toEqual(A(coupe));
      }
    }
  });

  it("est lu dans une tournure avec un nom, ce nom coupé", () => {
    for (const t of ["Ma-\nrie gagne 7000 CHF", "Le salaire de MA-\nRIE"]) expect(classe(t)).toEqual(A(t));
  });

  it("est lu avec plusieurs coupures dans le texte, et deux dans le même mot", () => {
    for (const t of ["La réu-\nnion est repor-\ntée : elle souffre de schizo-\nphrénie depuis l'an-\nnée passée.", "Elle souffre de schi-\nzophré-\nnie.", "Elle s-\nu-\ni-\nt une chimio-\nthérapie."]) expect(classe(t)).toEqual(A(t));
  });
});

/** Ce qu'une page écrit de son numéro, seul sur sa ligne. */
const NUMEROS = ["12", "- 12 -", "– 12 –", "— 12 —", "| 12 |", "12/40", "12 / 40", "Page 12", "PAGE 12", "page 12/40", "Page 12 sur 40", "Page 12 of 40", "Seite 12 von 40", "Pagina 12 di 40", "Pag. 12", "p. 12", "S. 12", "Page\u00A012", "Page: 12", "Page | 1", "1 | Page", "(12)", "[12]", "12.", "12\t", "12   ", "Page 1\nPage 2", "12\n13"];

describe("un mot sensible coupé entre deux pages, le numéro de page entre ses deux moitiés", () => {
  it("est lu, dans chaque langue et où qu'il soit coupé", () => {
    for (const cas of Object.values(SENSIBLES))
      for (const [phrase, mot] of cas)
        for (const c of coupes(mot, "-\n12\n")) expect(classe(phrase.replace(mot, c))).toEqual(A(phrase.replace(mot, c)));
  });

  it("est lu quelle que soit l'écriture du numéro et des lignes autour", () => {
    for (const n of NUMEROS)
      for (const [avant, apres] of [["\n", "\n"], ["\r\n", "\r\n"], ["\n\n  ", " \n\n"], ["\f", "\f"]]) {
        const t = `Elle souffre de schizo-${avant}${n}${apres}phrénie.`;
        expect(classe(t)).toEqual(A(t));
      }
    const compose = "Er bezieht eine IV-\n12\nRente.";
    expect(classe(compose)).toEqual(A(compose));
  });

  it("laisse un texte ordinaire hors de la classe A, chaque mot coupé à chaque endroit", () => {
    for (const phrase of Object.values(ORDINAIRES).flat())
      for (const m of phrase.matchAll(/\p{L}{4,}/gu))
        for (const c of coupes(m[0], "-\nPage 12 sur 40\n")) {
          const t = phrase.slice(0, m.index) + c + phrase.slice(m.index + m[0].length);
          expect(classe(t)).toEqual(B(t));
        }
  });

  it("ne saute qu'une ligne qui n'est qu'un numéro de page", () => {
    for (const n of NUMEROS) expect([n, motsRecolles(`schizo-\n${n}\nphrénie`, "", true)]).toEqual([n, "schizophrénie"]);
    for (const n of ["12 chaises", "12345", "le 12", "1.2", "12-10", "2026-12-29", "Page", "12 40", "12\n13\n14"]) expect([n, motsRecolles(`a-\n${n}\nb`, "", true).endsWith("\nb")]).toEqual([n, true]);
    for (const t of ["a-\n12", "a-\n12\n", "a-\n12\n13", "a-12\nb", "a\n12\nb"]) expect(motsRecolles(t, "", true)).toBe(t);
    // Sans l'option, la lecture d'avant : le numéro reste.
    expect(motsRecolles("schizo-\n12\nphrénie")).toBe("schizo-\n12\nphrénie");
  });

  it("garde la lecture sans saut du numéro : ce qu'elle trouvait reste trouvé", () => {
    for (const t of ["Confidentiel -\nPage 12 sur 40\nschizo-\nphrénie depuis 2019.", "Confidentiel -\n12\nanti-\ndépresseurs", "He had hepatiti-\ns. 12\nand more"]) expect(classe(t)).toEqual(A(t));
  });
});

describe("un mot sensible écrit avec un trait d'union qu'il n'a pas", () => {
  it("est lu aussi sans son trait", () => {
    for (const t of ["Elle prend des anti-dépresseurs", "Il est séro-positif", "Il est bi-polaire", "ELLE PREND DES ANTI-DÉPRESSEURS", "Elle souffre de schizo\u2011phrénie", "Sie hat Brust-krebs", "Elle prend des anti-dépres-\nseurs"]) expect(classe(t)).toEqual(A(t));
  });

  it("laisse un mot composé ordinaire, et chaque mot ordinaire écrit avec un trait, hors de la classe A", () => {
    for (const t of ["Velo-Klinik Bern", "A dermatologist-tested cream.", "Notre porte-parole et le vice-président arrivent.", "Der Online-Katalog, die Nord-Süd-Achse", "State-of-the-art follow-up"]) expect(classe(t)).toEqual(B(t));
    for (const phrase of Object.values(ORDINAIRES).flat())
      for (const m of phrase.matchAll(/\p{L}{4,}/gu))
        for (const c of coupes(m[0], "-")) {
          const t = phrase.slice(0, m.index) + c + phrase.slice(m.index + m[0].length);
          expect(classe(t)).toEqual(B(t));
        }
  });
});

describe("un texte ordinaire coupé en fin de ligne reste hors de la classe A", () => {
  for (const [langue, phrases] of Object.entries(ORDINAIRES))
    it(`chaque mot coupé à chaque endroit (${langue})`, () => {
      let n = 0;
      for (const phrase of phrases) {
        expect(classe(phrase)).toEqual(B(phrase));
        for (const m of phrase.matchAll(/\p{L}{4,}/gu))
          for (const c of coupes(m[0])) {
            const t = phrase.slice(0, m.index) + c + phrase.slice(m.index + m[0].length);
            expect(classe(t)).toEqual(B(t));
            n++;
          }
      }
      expect(n).toBeGreaterThan(80);
    });

  it("un mot composé, un nombre, une liste, une incise", () => {
    for (const t of [
      "Le rendez-\nvous est à 14 h.",
      "Notre porte-\nparole et le vice-\nprésident arrivent.",
      "Un accord franco-\nsuisse et un code e-\ncommerce",
      "Les salles 12-\n10 et 12-\n11 sont libres.",
      "Le 2026-\n12-\n27, de 9-\n10 h",
      "À prendre :\n- du papier\n- des stylos\n-\n- des enveloppes",
      "Le prix -\nhors taxes -\nest fixé.",
      "Titre\n-----\nTexte",
      "Un well-\nknown supplier, state-of-the-\nart",
      "Der E-\nMail-\nVerteiler, die Nord-\nSüd-\nAchse",
      "Un non-\nstop, l'ex-\ndirettore",
      "Jean-\nPierre et Marie-\nClaire arrivent à Yverdon-\nles-\nBains",
      "Signature\n-- \nPaul",
    ])
      expect(classe(t)).toEqual(B(t));
  });
});

describe("la lecture des mots recollés", () => {
  it("ne recolle que deux lettres autour d'un trait d'union et d'une fin de ligne", () => {
    for (const [t, attendu] of [
      ["schizo-\nphrénie", "schizophrénie"],
      ["SCHIZO -\r\n  PHRÉNIE", "SCHIZOPHRÉNIE"],
      ["a-\nb-\nc", "abc"],
    ])
      expect(motsRecolles(t)).toBe(attendu);
    // Un nombre, un tiret dans la ligne, un tiret de liste ou un demi-cadratin : tels quels.
    for (const t of ["", "rendez-vous", "12-\n10", "B12-\nx", "x-\n12", "a - b\nc", "a\n- b", "a --\nb", "le prix –\nhors taxes", "a\nb", "a-\n"]) {
      expect(motsRecolles(t)).toBe(t);
      expect(motsRecolles(t, "-")).toBe(t);
    }
    expect(motsRecolles("sage\u00AD\n  femme", "-")).toBe("sage-femme");
  });

  it("s'ajoute à la lecture d'avant : un mot sensible entier devant un trait d'union en fin de ligne reste lu", () => {
    for (const t of ["Il a un cancer-\non le sait depuis mars.", "Her cancer-\nit was found in March."]) {
      expect(classer([motsRecolles(t)], true).classe).toBe("B");
      expect(classe(t)).toEqual(A(t));
    }
  });

  it("ne change ni les lectures des autres détecteurs, ni celle des secrets", () => {
    const t = "schizo-\nphrénie";
    expect(lectures(t)!.some((l) => l.includes("schizophr"))).toBe(false);
    expect(contientFormatA(t)).toBe(false);
    // Une clé coupée ne se recolle pas : c'est l'affaire de la recherche des secrets.
    expect(trouveCle(`gh-\np_${"a1".repeat(18)}`)).toBe(false);
  });

  it("un long texte plein de coupures, ou de ce qui leur ressemble, est lu en un temps linéaire", () => {
    const plein = (motif: string) => motif.repeat(Math.floor(LECTURE_MAX / motif.length));
    for (const [t, fin] of [
      [plein("a-\n"), "B"],
      [plein("a-\n12\n"), "B"],
      [plein("a-\nPage 1 sur 2 -\n"), "B"],
      ["a-\n12\n".padEnd(LECTURE_MAX, " "), "B"],
      ["a-".padEnd(LECTURE_MAX / 2, "\n") + "12".padEnd(LECTURE_MAX / 2, "\n"), "B"],
      [plein("-"), "B"],
      [plein("a "), "B"],
      ["a-".padEnd(LECTURE_MAX, "\n"), "B"],
      ["a-".padEnd(LECTURE_MAX, " "), "B"],
      ["a-\n".padEnd(LECTURE_MAX, "\u200B"), "B"],
      ["a-".padEnd(LECTURE_MAX, "\uFEFF"), "B"],
      ["a-\n".padEnd(LECTURE_MAX, "\uFEFF"), "B"],
      ["a".padEnd(LECTURE_MAX, "\u0301"), "B"],
      [plein(" -\n"), "B"],
      [plein("a\u00AD\n"), "B"],
      [plein("ﬃ-\n"), "B"],
      ["a-\n".padEnd(LECTURE_MAX, ">"), "B"],
      [plein("La réu-\nnion est repor-\ntée à l'après-midi. "), "B"],
    ]) {
      const debut = Date.now();
      expect(classer([t], true).classe).toBe(fin);
      // Large : seul un temps qui s'emballe avec la longueur la dépasse.
      expect(Date.now() - debut).toBeLessThan(15_000);
    }
  }, 180_000);
});

describe("un document déposé", () => {
  const PDF = "application/pdf";
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const lu = async (o: Uint8Array, type: typeof PDF | typeof DOCX | "text/plain") => decouper(await extraire(o as Uint8Array<ArrayBuffer>, type)).morceaux.join("\n");
  const docx = (corps: string) => zip([{ nom: "word/document.xml", octets: new TextEncoder().encode(`<w:document><w:body>${corps}</w:body></w:document>`) }]);

  it("garde la coupure dans son texte, et sort en classe A", async () => {
    for (const t of [
      await lu(pdf(["She was treated for schizo-", "phrenia in 2019."]), PDF),
      await lu(pdfPages([["She was treated for schizo-"], ["phrenia in 2019."]]), PDF),
      await lu(await docx("<w:p><w:r><w:t>Elle souffre de schizo-</w:t><w:br/><w:t>phrénie.</w:t></w:r></w:p>"), DOCX),
      await lu(new TextEncoder().encode("Elle souffre de schizo\u00AD\r\nphrénie."), "text/plain"),
    ]) {
      expect(t).toMatch(/schizo[-\u00AD]\nphr/);
      expect(classe(t)).toEqual(A(t));
    }
    const numerotees = await lu(pdfPages([["She was treated for schizo-", "Page 1 of 2"], ["phrenia in 2019.", "Page 2 of 2"]]), PDF);
    expect(numerotees).toContain("schizo-\nPage 1 of 2\nphrenia");
    expect(classe(numerotees)).toEqual(A(numerotees));
    const ordinaire = await lu(pdf(["The follow-", "up meeting is sche-", "duled for Thursday."]), PDF);
    expect(ordinaire).toContain("sche-\nduled");
    expect(classe(ordinaire)).toEqual(B(ordinaire));
  });

  const run = (milieu: string, avant = "Elle souffre de schizo-", apres = "phrénie.") => docx(`<w:p><w:r><w:t>${avant}</w:t>${milieu}<w:t>${apres}</w:t></w:r></w:p>`);

  it("garde chaque saut d'un docx, quels que soient ses attributs et son écriture", async () => {
    for (const saut of [
      "<w:br/>", "<w:br />", "<w:br\n/>", "<w:br></w:br>", '<w:br w:type="page"/>', '<w:br w:type="column" />', '<w:br w:type="textWrapping"/>', '<w:br w:type="textWrapping" w:clear="all"/>',
      "<w:cr/>", "<w:cr />", "<w:cr></w:cr>",
    ]) {
      const t = await lu(await run(saut), DOCX);
      expect([saut, t]).toEqual([saut, "Elle souffre de schizo-\nphrénie."]);
      expect(classe(t)).toEqual(A(t));
    }
  });

  it("garde le trait insécable d'un docx", async () => {
    for (const trait of ["<w:noBreakHyphen/>", "<w:noBreakHyphen />", "<w:noBreakHyphen></w:noBreakHyphen>"]) {
      const t = await lu(await run(trait, "Er bezieht eine IV", "Rente."), DOCX);
      expect([trait, t]).toEqual([trait, "Er bezieht eine IV-Rente."]);
      expect(classe(t)).toEqual(A(t));
    }
    // Un mot que le vocabulaire connaît sans trait reste lu.
    for (const [avant, apres] of [["Elle prend des anti", "dépresseurs"], ["Il est séro", "positif"], ["Sie hat Brust", "krebs"]]) {
      const t = await lu(await run("<w:noBreakHyphen/>", avant, apres), DOCX);
      expect(t).toBe(`${avant}-${apres}`);
      expect(classe(t)).toEqual(A(t));
    }
    // Le trait insécable, puis un saut : une coupure comme une autre.
    const t = await lu(await run('<w:noBreakHyphen/><w:br w:type="page"/>', "Elle souffre de schizo"), DOCX);
    expect(classe(t)).toEqual(A(t));
  });

  it("garde la tabulation d'un docx, sans prendre un taquet pour elle", async () => {
    for (const tab of ["<w:tab/>", "<w:tab />", "<w:tab></w:tab>"]) expect([tab, await extraire((await run(tab, "Cancer", "2019")) as Uint8Array<ArrayBuffer>, DOCX)]).toEqual([tab, "Cancer\t2019\n"]);
    const taquets = await docx('<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>Bonjour</w:t></w:r></w:p>');
    expect(await extraire(taquets as Uint8Array<ArrayBuffer>, DOCX)).toBe("Bonjour\n");
  });

  it("ne prend pas une balise au nom voisin pour un saut ou un trait", async () => {
    const t = await lu(await run("<w:brX/><w:crX/><w:noBreakHyphenX/><w:softHyphen/><w:lastRenderedPageBreak/>", "Elle souffre de schizo"), DOCX);
    expect(t).toBe("Elle souffre de schizophrénie.");
    expect(classe(t)).toEqual(A(t));
  });
});
