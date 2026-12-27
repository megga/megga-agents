// Les numéros d'assuré (passerelle/src/assures.ts) : le numéro AVS, le numéro de sécurité sociale français et la carte
// européenne d'assurance maladie sont de classe A, et le sas les masque en entier. Un essai par écriture lue, puis ce qui leur
// ressemble et ne doit pas l'être : téléphones, montants, dates, références, listes et tableaux de nombres.
//
// Tous les numéros sont inventés, ou des exemples publiés (756.9217.0769.85) : aucune personne réelle. Les numéros français portent
// une commune qui n'existe pas (990).

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { RequeteModele } from "../commun/modele";
import { numerosAssures } from "../passerelle/src/assures";
import { classer, contientA, contientFormatA } from "../passerelle/src/classes";
import { fuite, nouvelleTable, pseudonymiser, pseudonymiserLu, reidentifier } from "../passerelle/src/pseudonymes";
import { journal, viderJournaux } from "./c3-outils";

const NUMEROS = [
  { nom: "AVS", raison: "avs", chiffres: "7569217076985", usuel: [3, 4, 4, 2] },
  { nom: "carte d'assuré suisse", raison: "carte-assure", chiffres: "80756012345678901234", usuel: [5, 5, 10] },
  { nom: "carte d'assuré française", raison: "carte-assure", chiffres: "80250000012345678901", usuel: [10, 10] },
  { nom: "sécurité sociale", raison: "secu-fr", chiffres: "185057899009449", usuel: [1, 2, 2, 2, 3, 3, 2] },
] as const;

/** Un numéro coupé en groupes de ces tailles, la dernière répétée jusqu'au bout. */
function groupes(chiffres: string, tailles: readonly number[]): string[] {
  const l: string[] = [];
  for (let i = 0, k = 0; i < chiffres.length; i += tailles[Math.min(k++, tailles.length - 1)]) l.push(chiffres.slice(i, i + tailles[Math.min(k, tailles.length - 1)]));
  return l;
}
const SEPARATEURS: [nom: string, signe: string][] = [
  ["espaces", " "],
  ["points", "."],
  ["tirets", "-"],
  ["espaces insécables", "\u00a0"],
  ["espaces fines insécables", "\u202f"],
  ["tirets demi-cadratins", "\u2013"],
  ["barres", "/"],
  ["apostrophes", "'"],
  ["espace, tiret, espace", " - "],
];

const phrase = (x: string) => `Bonjour, voici mon numéro : ${x}, merci de le noter.`;
/** Le texte masqué, contrôlé : rien du numéro ne reste, et le retour le rend tel qu'il est écrit. */
function masque(brut: string, passer: typeof pseudonymiser | typeof pseudonymiserLu = pseudonymiser): string {
  const table = nouvelleTable();
  const { texte } = passer(brut, table, []);
  expect(reidentifier(texte, table), brut).toBe(brut);
  expect(fuite(texte, table, []), brut).toBeNull();
  return texte;
}
const MASQUEE = phrase("[NUMERO_1]");

describe("un numéro d'assuré est de classe A et masqué en entier, par les règles et par le sas", () => {
  for (const n of NUMEROS) {
    it(`${n.nom}, d'un trait et dans ses groupes usuels`, () => {
      for (const x of [n.chiffres, groupes(n.chiffres, n.usuel).join(" ")]) {
        expect(classer([phrase(x)], true), x).toEqual({ classe: "A", raisons: [n.raison] });
        expect(contientFormatA(phrase(x)), x).toBe(true);
        expect(masque(phrase(x))).toBe(MASQUEE);
      }
    });

    for (const taille of [2, 3, 4, 5])
      it(`${n.nom}, par groupes de ${taille}`, () => {
        for (const [nom, s] of SEPARATEURS) {
          const x = groupes(n.chiffres, [taille]).join(s);
          expect(classer([phrase(x)], true).raisons, `${nom} : ${x}`).toContain(n.raison);
          expect(masque(phrase(x)), `${nom} : ${x}`).toBe(MASQUEE);
        }
      });

    it(`${n.nom}, collé à un mot`, () => {
      for (const x of [`AVS${n.chiffres}`, `carte_${n.chiffres}_recto.pdf`]) {
        expect(classer([x], true).raisons, x).toContain(n.raison);
        expect(masque(x)).toBe(x.replace(n.chiffres, "[NUMERO_1]"));
      }
    });

    it(`${n.nom}, coupé par une fin de ligne`, () => {
      const g = groupes(n.chiffres, [5]);
      for (const saut of ["\n", "\r\n", " \n  "]) {
        const x = phrase(`${g[0]} ${g[1]}${saut}${g.slice(2).join(" ")}`);
        expect(classer([x], true).raisons, JSON.stringify(x)).toContain(n.raison);
        expect(masque(x), JSON.stringify(x)).toBe(MASQUEE);
      }
    });

    it(`${n.nom}, dans le JSON d'un outil`, () => {
      const x = JSON.stringify({ note: `Numéro\n${groupes(n.chiffres, [5]).join(" ")}\nà vérifier`, suite: [1, 2] });
      expect(classer([x], true).raisons).toContain(n.raison);
      expect(masque(x, pseudonymiserLu)).toBe(JSON.stringify({ note: "Numéro\n[NUMERO_1]\nà vérifier", suite: [1, 2] }));
    });

    it(`${n.nom}, à côté d'autres nombres`, () => {
      const x = groupes(n.chiffres, [4]).join(" ");
      for (const t of [`né le 12.03.1980 ${x}`, `${x} 1003 Lausanne`, `12 ${x} 34`]) {
        expect(classer([t], true).raisons, t).toContain(n.raison);
        const { texte } = pseudonymiser(t, nouvelleTable(), []);
        for (const g of groupes(n.chiffres, [4]).filter((y) => y.length === 4)) expect(texte, t).not.toContain(g);
      }
    });
  }

  it("des groupes inégaux et des séparateurs mêlés", () => {
    for (const x of ["756 92 17 07 69 85", "756.92.17.07.69.85", "756-92-17-07-69-85", "756 9217 07 69 85", "756.9217 0769 85", "756 - 921707 - 6985", "756 92 17 076 985", "7 5 6 9 2 1 7 0 7 6 9 8 5"]) {
      expect(classer([phrase(x)], true), x).toEqual({ classe: "A", raisons: ["avs"] });
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
    for (const x of ["80 756 01234 5678901234", "80756.01234 - 5678901234", "80 756 01234 56789 01234", "80 756 012 345 678 901 234", "80 7560 1234 5678 9012 34", "80276 88123 9912345678", "8027688123 9912345678", "8075-6112-3456\n7891-1234"]) {
      expect(classer([phrase(x)], true).raisons, x).toContain("carte-assure");
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
    for (const x of ["1 8505 78 990094 49", "1850578 990094 49", "1.85.05-78 990.094 - 49"]) {
      expect(classer([phrase(x)], true).raisons, x).toContain("secu-fr");
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
  });

  it("coupé par un signe invisible, en pleine chasse ou en chiffres d'une autre écriture", () => {
    const large = (s: string) => s.replace(/[0-9]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
    const devanagari = (s: string) => s.replace(/[0-9]/g, (c) => String.fromCodePoint(0x966 + Number(c)));
    for (const n of NUMEROS) {
      const g = groupes(n.chiffres, [4]);
      for (const x of [g.join("\u200b"), g.join(" \u2060"), large(g.join(" ")), devanagari(g.join("-"))]) expect(classer([phrase(x)], true).raisons, JSON.stringify(x)).toContain(n.raison);
    }
  });

  it("un numéro lu comme un nombre par un tableur, ses milliers séparés", () => {
    for (const [x, raison] of [["7'569'217'076'985", "avs"], ["7,569,217,076,985", "avs"], ["7,561,234,567,897", "avs"], ["7.569.217.076.985", "avs"], ["80,756,012,345,678,901,234", "carte-assure"], ["80'756'012'345'678'901'234", "carte-assure"], ["185,057,899,009,449", "secu-fr"]]) {
      expect(classer([phrase(x)], true).raisons, x).toContain(raison);
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
  });

  it("la carte de chaque pays qui la délivre, sans clé à vérifier", () => {
    const PAYS = ["040", "056", "100", "191", "196", "203", "208", "233", "246", "250", "276", "300", "348", "352", "372", "380", "428", "438", "440", "442", "470", "528", "578", "616", "620", "642", "703", "705", "724", "752", "756", "826"];
    for (const p of PAYS) {
      const x = `80 ${p} 000 000 000 000 007`;
      expect(classer([phrase(x)], true).raisons, x).toContain("carte-assure");
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
  });

  it("le numéro français garde ses lettres corses, et le numéro américain ses tirets", () => {
    // 2A se lit 19 et 2B se lit 18 pour la clé.
    for (const x of ["1 85 05 2A 990 094 90", "1.85.05.2A.990.094.90", "18505 2A990 09490", "1 85 05 2B 990 094 20", "1.85.05.2b.990.094.20"]) {
      expect(classer([phrase(x)], true).raisons, x).toContain("secu-fr");
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
    expect(classer(["SSN 123-45-6789"], true).raisons).toEqual(["ssn-us"]);
  });

  it("dans ses groupes usuels, un numéro mal recopié reste de classe A : la clé ne sert qu'aux autres écritures", () => {
    for (const [x, raison] of [["756.9217.0769.84", "avs"], ["7569217076984", "avs"], ["756\t9217\t0769\t84", "avs"], ["1 85 05 78 990 094 50", "secu-fr"], ["185057899009450", "secu-fr"], ["1-85-05-78-990-094-50", "secu-fr"]]) {
      expect(classer([phrase(x)], true).raisons, x).toContain(raison);
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
    // Hors d'eux, la clé décide.
    expect([...numerosAssures("Commande 75 69 21 70 76 98 0")]).toEqual([]);
  });

  it("de larges blancs entre les groupes usuels, avec ou sans lettre corse", () => {
    for (const g of [["1", "85", "05", "2A", "990", "094", "90"], ["1", "85", "05", "2B", "990", "094", "20"], ["1", "85", "05", "78", "990", "094", "49"], ["756", "9217", "0769", "85"]])
      for (const s of ["    ", "\u00a0\u00a0\u00a0\u00a0", "\r\n   ", " \n          ", "\t\t"]) {
        // Partout, puis à une seule place.
        for (const x of [g.join(s), ...g.slice(1).map((_, i) => `${g.slice(0, i + 1).join(" ")}${s}${g.slice(i + 1).join(" ")}`)]) {
          expect(classer([phrase(x)], true).raisons, JSON.stringify(x)).toContain(g[0] === "756" ? "avs" : "secu-fr");
          expect(masque(phrase(x)), JSON.stringify(x)).toBe(MASQUEE);
        }
      }
  });

  it("hors de ses groupes usuels, jusqu'à trois signes entre deux groupes, « _ » compris, et huit blancs après une fin de ligne", () => {
    for (const x of ["7569   2170   7698   5", "7569_2170_7698_5", "7569 _ 2170 _ 7698 _ 5", "7569 2170\n        7698 5"]) {
      expect(classer([phrase(x)], true).raisons, JSON.stringify(x)).toEqual(["avs"]);
      expect(masque(phrase(x)), JSON.stringify(x)).toBe(MASQUEE);
    }
    // Au-delà, ce sont des colonnes de valeurs : celles-ci ont la clé d'un numéro AVS par hasard.
    for (const x of ["Stock 7560    1200    3400    0", "Stock 7560 1200\n         3400 0", "Stock 7560 1200\n3400\n0"]) expect([...numerosAssures(x)], JSON.stringify(x)).toEqual([]);
  });

  it("une carte dont les groupes n'ont pas de forme connue, quand un mot de l'assurance l'annonce", () => {
    for (const x of ["807561 1234 5678 9112 34", "8075 6112 3456 78911234", "80756112 345678911234", "80 75611 2345678911 234", "80756.11234-567891 1234", "80 756 112 345 678 911 234", "80,756,112,345,678,911,234"]) {
      for (const t of [`Carte d'assuré suisse n° ${x}`, `Versichertenkarte: ${x}`, `CEAM ${x}`, `${x}, ma carte d'assurance maladie`]) {
        expect(classer([t], true).raisons, t).toContain("carte-assure");
        expect(masque(t), t).toBe(t.replace(x, "[NUMERO_1]"));
      }
    }
    // Sans lui, des valeurs quelconques qui commencent comme elle n'en sont pas une.
    for (const t of ["Relevés 802501 1200 3400 5600 78", "Relevés 80250.12003-400560 0780", "Relevés 80 250 1 120 340 560 780 12", "Relevés 80 250 120 340 560 780912", "Relevés 8025000 8200340056007", "Relevés 8025 0000-1200 3400/5600"]) expect([...numerosAssures(t)], t).toEqual([]);
  });

  it("chaque mot de l'assurance annonce un numéro, en français, en allemand, en italien et en anglais", () => {
    const MOTS = [
      "NIR", "sécu", "secu", "SSN", "CEAM", "EHIC", "assuré", "assurée", "assurés", "n° SS", "N° de SS", "no SS", "numéro SS", "num. SS", "CPAM", "INSEE", "sécurité sociale", "securite sociale", "caisse maladie", "assurance maladie", "assurance-maladie", "carte vitale",
      "AHV-Nummer", "AHVN", "Sozialversicherungsnummer", "Versicherungsnummer", "Versicherungs-Nr.", "Versicherungskarte", "Versichertenkarte", "Krankenkasse", "Krankenversicherung",
      "sicurezza sociale", "assicurazione malattia", "cassa malati", "tessera sanitaria", "assicurato",
      "social security", "health insurance", "insurance card", "insurance number",
      "numeroSecu", "numero_secu", "noSecu", "numNir", "securiteSociale", "socialSecurityNumber", "healthInsurance",
      // Coupés par une fin de ligne, ou dont les accents sont écrits à part.
      "sécurité\nsociale", "caisse\r\nmaladie", "health\ninsurance", "se\u0301curite\u0301 sociale", "nume\u0301ro SS",
    ];
    for (const m of MOTS)
      for (const [x, raison] of [["80 756 112 345 678 911 234", "carte-assure"], ["1850578990094", "secu-fr"]])
        for (const t of [`Paul, ${m} : ${x}`, `Paul, ${x} (${m})`]) {
          expect(classer([t], true).raisons, t).toEqual([raison]);
          expect(masque(t), t).toBe(t.replace(x, "[NUMERO_1]"));
        }
    // Trop courts, ou au milieu d'un autre mot.
    for (const m of ["SS", "le SS", "n° SSL", "souvenir", "insecure", "classe", "message", "casse maladroite", "assurément"]) expect([...numerosAssures(`Paul, ${m} : 80 756 112 345 678 911 234`)], m).toEqual([]);
  });

  it("le mot est à trente signes au plus, devant ou derrière, sans autre nombre que d'un ou deux chiffres entre les deux", () => {
    const x = "80 756 112 345 678 911 234";
    const lu = (t: string) => [...numerosAssures(t)].length > 0;
    for (const entre of [" ".padEnd(30, "."), " (13 chiffres) : ", " 2 : ", " de l'enfant 1, le "]) {
      expect(lu(`NIR${entre}${x}`), entre).toBe(true);
      expect(lu(`${x}${entre}NIR`), entre).toBe(true);
    }
    for (const entre of [" ".padEnd(31, "."), " 123 : ", " 2026, lot ", " {a} ", " [a] "]) {
      expect(lu(`NIR${entre}${x}`), entre).toBe(false);
      expect(lu(`${x}${entre}NIR`), entre).toBe(false);
    }
    // Le mot le plus long, au plus loin, et un nom que le sas a déjà remplacé.
    expect(lu(`assicurazione - malattia${" ".padEnd(30, ".")}${x}`)).toBe(true);
    expect(lu(`${x}${" ".padEnd(30, ".")}assicurazione - malattia`)).toBe(true);
    for (const nom of ["[PERSONNE_12]", "[TITULAIRE]"]) expect(lu(`Caisse maladie de ${nom} : ${x}`), nom).toBe(true);
  });

  it("les milliers d'un numéro français sans zéro en tête d'un groupe demandent aussi un mot qui l'annonce", () => {
    // Né en novembre : « 185,117,899,118,425 ».
    const x = "185,117,899,118,425";
    expect(classer([`Numéro de sécurité sociale : ${x}`], true).raisons).toEqual(["secu-fr"]);
    expect([...numerosAssures("[125,125,111,110,126]")]).toEqual([]);
  });

  it("un numéro corse devant un autre, de part et d'autre d'une adresse e-mail", () => {
    expect(masque("1 85 05 2A 990 094 90, paul@exemple.fr, 756.9217.0769.85")).toBe("[NUMERO_1], [COURRIEL_1], [NUMERO_2]");
  });

  it("deux numéros qui se suivent sont masqués tous les deux", () => {
    const { texte } = pseudonymiser("75 69 21 70 76 98 5 80756 01234 56789 01234", nouvelleTable(), []);
    expect(texte).not.toMatch(/\d{2}/);
  });

  it("deux numéros qui se chevauchent n'ont qu'un jeton, qui les couvre tous les deux", () => {
    // Le numéro AVS d'exemple, au milieu d'une carte française.
    const t = "Carte d'assuré : 80250 7569217076985 01";
    expect([...numerosAssures(t)].map((x) => x.genre).sort()).toEqual(["avs", "carte-assure"]);
    expect(masque(t)).toBe("Carte d'assuré : [NUMERO_1]");
  });

  it("un signe collé derrière le numéro, que la lecture signe à signe joint à ses chiffres, ne le cache pas", () => {
    for (const [x, raison] of [["AVS 756.1234.5678.97\u00b2", "avs"], ["AVS 7561234567897\u200b12", "avs"], ["NIR 185057899009449\u00ad2", "secu-fr"]]) expect(classer([x], true), JSON.stringify(x)).toEqual({ classe: "A", raisons: [raison] });
  });
});

describe("un numéro français écrit sans sa clé", () => {
  const SANS_CLE = ["1850578990094", "2991278990123", "1 85 05 78 990 094", "1850578 990 094", "1.85.05.78.990.094", "1    85    05    78    990    094", "1 85 05\n78 990 094", "1  85 05 78  990 094", "1 85 05 2A 990 094", "185052B990094"];

  it("un mot de l'assurance ou sa clé écrite à part en font une donnée de classe A", () => {
    for (const x of SANS_CLE)
      for (const t of [`Mon numéro de sécu : ${x}`, `Numéro de sécurité sociale\n${x}`, `NIR ${x}`, `n° d'assuré ${x}`, `${x} est mon numéro de sécurité sociale`, `Voici : ${x} clé 49`, `Voici : ${x} (clé : 07)`]) {
        expect(classer([t], true), JSON.stringify(t)).toEqual({ classe: "A", raisons: ["secu-fr"] });
        expect(masque(t), JSON.stringify(t)).toBe(t.replace(x, "[NUMERO_1]"));
      }
    expect(classer([JSON.stringify({ nir: "1850578990094", cle: "49" })], true).raisons).toEqual(["secu-fr"]);
    const x = JSON.stringify({ note: "Numéro\n1850578990094\nà vérifier" });
    expect(masque(x, pseudonymiserLu)).toBe(JSON.stringify({ note: "Numéro\n[NUMERO_1]\nà vérifier" }));
    // Collé au mot, ou dans des groupes quelconques.
    for (const x of ["NIR1850578990094", "NIR 18505 78990 094", "secu_1850578990094.pdf"]) expect(classer([x], true).raisons, x).toEqual(["secu-fr"]);
  });

  it("sans rien qui l'annonce, il est masqué et le texte garde sa classe", () => {
    for (const x of SANS_CLE) {
      expect(classer([phrase(x)], true), JSON.stringify(x)).toEqual({ classe: "B", raisons: [] });
      expect(masque(phrase(x)), JSON.stringify(x)).toBe(MASQUEE);
    }
    for (const [t, attendu] of [["Voici mon n° 1.85.05.78.990.094.50", "Voici mon n° [NUMERO_1]"], ["Mon numéro est 1850578990094.50", "Mon numéro est [NUMERO_1]"], ["Numéro 1850578 990 094", "Numéro [NUMERO_1]"], ["Mon numéro, 1 85 05 78 990 094", "Mon numéro, [NUMERO_1]"]]) {
      expect(classer([t], true).classe, t).toBe("B");
      expect(masque(t), t).toBe(attendu);
    }
  });

  it("une référence ou une adresse qui le contient a un seul jeton, qui la couvre toute", () => {
    for (const [t, attendu] of [
      ["Vu le 1.85.05.78.990.094 18 chemin du Lac", "Vu le [NUMERO_1] [ADRESSE_1]"],
      ["Vu le 1.85.05.78.990.094\n18 chemin du Lac", "Vu le [NUMERO_1]\n[ADRESSE_1]"],
      ["Au 12 rue (1.85.05.78.990.094) bâtiment B", "Au 12 rue ([NUMERO_1]) bâtiment B"],
      ["dossier 1850578990094/2026/00123 : Dupont", "dossier [NUMERO_1] : Dupont"],
      ["dossier 18505-78-990-094-2026 : Dupont", "dossier [NUMERO_1] : Dupont"],
      ["Facture 1791112345678-0042, à payer", "Facture [NUMERO_1], à payer"],
      ["Mon numéro est le dossier 1850578990094/2026", "Mon numéro est le dossier [NUMERO_1]"],
      ["Adresse : 12 rue des Lilas (1850578990094) bâtiment B, chez Martin", "Adresse : [ADRESSE_1], chez [PRENOM_1]"],
      ["Adresse : 12 rue des Lilas (1850578 990 094) bâtiment B, chez Martin", "Adresse : [ADRESSE_1], chez [PRENOM_1]"],
    ]) {
      expect(classer([t], true).classe, t).toBe("B");
      expect(masque(t), t).toBe(attendu);
    }
  });

  it("d'un trait et sans annonce, il est masqué dans une phrase et reste lisible dans une donnée, où c'est un horodatage", () => {
    const h = "1800612345991";
    for (const t of [`Mon numéro est ${h}, merci.`, `Voici : ${h}`, `Bonjour,\nmon numéro est ${h}`, `C'est ${h}.`, `Jean Dupont (${h})`, `Né en 1980, il a le numéro\u00a0: ${h}`, `<p>Mon numéro est ${h}</p>`, `<p id=a>Mon numéro est ${h}</p>`, `id=4\tmon numéro est ${h}`, `| 4 | mon numéro est ${h} |`, `Sauvegarde du 26.12.2026, mon numéro est ${h}`]) {
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(pseudonymiser(t, nouvelleTable(), []).texte, t).not.toContain(h);
    }
    // La phrase est lue jusqu'au nom que le sas a déjà remplacé, et dans la valeur d'un JSON.
    expect(pseudonymiserLu(`Bonjour, pour Julie Martin : ${h}`, nouvelleTable(), [{ genre: "personne", valeur: "Julie Martin" }]).texte).toBe("Bonjour, pour [PERSONNE_1] : [NUMERO_1]");
    expect(pseudonymiserLu(`Pages {4}\\npour Julie Martin : ${h}`, nouvelleTable(), [{ genre: "personne", valeur: "Julie Martin" }]).texte).toBe("Pages {4}\\npour [PERSONNE_1] : [NUMERO_1]");
    expect(masque(JSON.stringify({ le: 4, note: `Bonjour, mon numéro est ${h}.` }), pseudonymiserLu)).toBe('{"le":4,"note":"Bonjour, mon numéro est [NUMERO_1]."}');
    for (const t of [
      `{"date_updated":${h}}`, `Résultat : {"date_updated":${h},"id":4}`, `{"date_updated": "${h}", "id": 4}`, `[{"le":${h}},{"le":${h}}]`, `[${h}, ${h}]`, `{date mise à jour : ${h}}`,
      `date_updated=${h}`, `status=ok relu à ${h}`, `mis à jour = ${h}`, `mis_à_jour le ${h}`, `Mis à jour: ${h}`, `created: ${h}`,
      `nom;le;total\nPaul;${h};12`, `Paul,${h},12`, `Vu par Paul ; ${h}`, `Vu par Paul\t${h}\tLyon`, `Vu par Paul\n${h}\n${h}`, `| Vu par Paul | ${h} | 12 |`, `Vu par, ${h}`,
      `2027-01-20 service en route ${h}`, `INFO 10:42:07 service en route ${h}`, `[INFO] service en route ${h}`, `${h} service en route`, `event ${h}`, h, `le,\n${h}\n${h}`,
    ]) {
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(masque(t), t).toBe(t);
      expect(masque(t, pseudonymiserLu), t).toBe(t);
    }
  });

  it("dans une donnée, le mot de l'assurance qui la nomme l'emporte ; celui d'une autre valeur ne compte pas", () => {
    const h = "1800612345991";
    for (const t of [`{"numeroSecu":${h}}`, `{"numero_secu": "${h}"}`, `{"nir":${h},"id":4}`, `nir=${h}`, `NIR;${h}`, `| Sécurité sociale | ${h} |`, `["NIR","${h}"]`]) {
      expect(classer([t], true).raisons, t).toEqual(["secu-fr"]);
      expect(masque(t), t).toBe(t.replace(h, "[NUMERO_1]"));
    }
    for (const t of [`{"nir":null,"le":${h}}`, `{"le":${h},"nir":null}`, `{"assure":"Paul", "le" : ${h}}`]) {
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(masque(t), t).toBe(t);
    }
  });

  it("sa clé écrite à part : « clé », « clef », « clé de contrôle », ou la bonne clé entre parenthèses", () => {
    const x = "1 85 05 78 990 094";
    for (const suite of [" clé 49", " clef 49", " clef : 49", " clé de contrôle 49", ", clé de contrôle : 49", " (clef 49)", " (49)", " ( 49 )", "(49)", " cle\u0301 49", " cle\u0301 de contro\u0302le 49"]) {
      expect(classer([`${x}${suite}`], true).raisons, suite).toEqual(["secu-fr"]);
      expect(masque(`${x}${suite}`), suite).toBe(`[NUMERO_1]${suite}`);
    }
    for (const suite of [" (48)", " (490)", " (4)", " (49 ans)", " clé de la porte 49", " clef 491"]) expect(classer([`${x}${suite}`], true), suite).toEqual({ classe: "B", raisons: [] });
    expect(classer(["1 85 31 78 990 094 (77)"], true).classe).toBe("B");
    // Un horodatage ordinaire devant deux chiffres entre parenthèses.
    expect(classer(["1700000000000 (39)", "1851578990094 (59)"], true).classe).toBe("B");
  });

  it("annoncé, il peut porter un mois qui n'en est pas un : une naissance sans date connue", () => {
    for (const x of ["1.85.31.78.990.094", "1 85 31 78 990 094", "1855078990094", "1 85 99 78 990 094", "1 85 13 78 990 094"]) {
      expect(classer([`NIR ${x}`], true).raisons, x).toEqual(["secu-fr"]);
      expect(masque(`NIR ${x}`), x).toBe("NIR [NUMERO_1]");
      expect([...numerosAssures(phrase(x))], x).toEqual([]);
    }
    // Avec sa clé, dans d'autres groupes que les siens.
    expect(masque("NIR 1.85.31.78.990.094.77")).toBe("NIR [NUMERO_1]");
    expect([...numerosAssures("Lot 185 3178 9900 9477")]).toEqual([]);
    // Un département, une commune ou un ordre à zéro n'existent pas, même annoncés.
    for (const x of ["1700000000000", "1850500990094", "1850578000094", "1850578990000"]) expect([...numerosAssures(`NIR ${x}`)], x).toEqual([]);
  });

  it("un horodatage, une décimale, un nom de fichier ou une quantité devant un téléphone restent lisibles", () => {
    // Le mois, le département, la commune ou l'ordre d'un numéro n'y sont pas plausibles.
    for (const t of ["C'est le 1798243200000", "C'est le 1700000000000", "C'est le 1800500000000", "C'est le 1800500512345", "C'est le 1800512000123", "C'est le 1800512345000", "La mesure est 46.1850578990094", "La mesure est 1.850578990094", "La mesure est 18505.78990094", "La mesure est 1.85057899009450", "C'est le 1800500500123.50", "C'est la photo_1850578990094.jpg", "C'est la photo-1850578990094.jpg", "C'est dans a/1850578990094", "C'est l'image a1850578990094"]) {
      expect(classer([t], true).classe, t).toBe("B");
      expect(masque(t), t).toBe(t);
    }
    // La suite d'une référence ou d'un mot n'en est pas un, en groupes non plus.
    for (const x of ["a1-85-05-78-990-094", "a-1-85-05-78-990-094", "a/1/85/05/78/990/094", "a.1.85.05.78.990.094", "1 85 05 78 990 094kg", "1 85 05 78 990 094_2"]) expect([...numerosAssures(x)], x).toEqual([]);
    expect(masque("Lot 125 0612345678")).toBe("Lot 125 [TELEPHONE_1]");
    expect(masque("Lot 1 12 0612345678")).toBe("Lot 1 12 [TELEPHONE_1]");
    // Deux séparateurs différents : une date entre deux nombres.
    expect([...numerosAssures("Lot 2 12.05.26 123 456")]).toEqual([]);
    // N'annoncent rien : un mot qui contient « sécu » ou finit par « nir », un mot de l'assurance devant un autre nombre ou hors de
    // l'objet, « clé » sans ses deux chiffres.
    for (const t of ["insecure 1850578990094, security 1850578990094", "Un souvenir : 1850578990094", "Sécu 1234, lot 1850578990094", '{"assure":{"le":1850578990094}}', "1850578990094, clé de la porte", "1850578990094 clé 491"])
      expect(classer([t], true).classe, t).toBe("B");
    expect([...numerosAssures("Lot 18505 7899 0094")]).toEqual([]);
  });
});

describe("ce qui ressemble à un numéro d'assuré et n'en est pas un", () => {
  it("une liste de valeurs, même quand ses chiffres commencent comme une carte ou finissent par une clé juste", () => {
    for (const t of [
      "Tailles disponibles : 80/100/120/140/160/180/200 cm",
      '{"axe":[0,20,40,60,80,100,120,140,160,180,200]}',
      "Tuyaux DN 50 65 80 100 125 150 200 250 300",
      "Disjoncteurs 63 80 100 125 160 200 250 315 A",
      "ISO 80 100 125 160 200 250 320 400",
      "Relevés 80 100 150 120 200 100 250",
      "Livraison : 80100 80200 80300 80400",
      "Zones 8020 8030 8040 8050 8060",
      "Pointures 40/50/55/60/70/80/90/100/105/115/125/130/140/145",
      "[125,125,111,110,126]",
      "125,125,111,110,126\n",
      "Prix 7,569 217 076 985",
      "Prix 7569,217,076,985",
      "Lots 7,5692,1707,6985",
      // D'autres nombres le touchent par une virgule, devant ou derrière.
      "12,7,569,217,076,985",
      "7,569,217,076,985,12",
      "12,185,057,899,009,449",
      "185,057,899,009,449,12",
    ]) {
      expect([...numerosAssures(t)], t).toEqual([]);
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(masque(t), t).toBe(t);
    }
  });

  it("des tableaux de valeurs séparées par des virgules, tirés au hasard", () => {
    let graine = 733;
    const tirer = (a: number, b: number) => a + ((graine = (graine * 48271) % 2147483647) % (b - a + 1));
    const suite = (n: number, a: number, b: number) => Array.from({ length: n }, () => tirer(a, b));
    for (let i = 0; i < 300; i++) {
      const json = JSON.stringify(suite(30, 100, 130));
      expect([...numerosAssures(json)], json).toEqual([]);
    }
    for (const colonnes of [5, 6]) {
      const csv = Array.from({ length: 5000 }, () => suite(colonnes, 100, 300).join(",")).join("\n");
      expect([...numerosAssures(csv)], `${colonnes} colonnes`).toEqual([]);
    }
  });

  it("deux téléphones suisses autour d'une barre, même quand leurs chiffres ont la clé d'un numéro AVS", () => {
    for (const [a, s, b] of [["022 756 12 34", " / ", "079 123 46 67"], ["022 756 12 34", " ", "079 123 46 67"], ["022 756 1234", " / ", "079 123 46 67"], ["+41 22 756 12 34", " / ", "079 123 46 67"], ["(022) 756 12 34", " / ", "079 123 46 67"], ["022 7561234", " / ", "079 123 46 67"], ["073 264 10 14", " / ", "037 604 70 72"]]) {
      const t = `Tél. ${a}${s}${b}`;
      expect([...numerosAssures(t)].filter((n) => n.genre === "avs"), t).toEqual([]);
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(masque(t), t).toMatch(/^Tél\. \(?\[TELEPHONE_1\][ /]+\[TELEPHONE_2\]$/);
    }
    // Annoncée, la même suite est un numéro.
    expect(classer(["NIR 115/125/130/140/145"], true).raisons).toContain("secu-fr");
    // Un vrai numéro garde ses groupes, même derrière un nombre qui commence par zéro.
    for (const x of ["756 92 17 07 69 85", "756 9217 0769 85", "756 12 34 567 897"]) expect(classer([`Dossier 012 ${x}`], true).raisons, x).toContain("avs");
  });

  it("téléphones, montants, dates, références et nombres restent en classe B", () => {
    for (const t of [
      // Téléphones, seuls ou en liste.
      "Appelez le 021 756 12 34 ou le 079 123 45 67",
      "+41 21 756 12 34, +41 79 123 45 67",
      "04 80 25 01 23\n06 12 34 56 78\n07 98 76 54 32",
      "Tél. 0475 69 21 70, fax 0475 69 21 71",
      // Montants.
      "Total 756.50 CHF, dont TVA 56.70",
      "756.50 1200.00 34.20 81.00",
      "Budget 80'250'000 CHF sur 2026, 7'569'217 CHF en 2027",
      "80 250 000 EUR en 2026 et 75 692 170 EUR en 2027",
      // Dates et heures.
      "Du 12.03.2026 au 15.04.2026, puis le 2026-12-26 à 14:05:30",
      "Sauvegardes 2026-12-26 2026-12-27 2026-12-28",
      // Références : le préfixe sans la clé, la clé sans le préfixe, une longueur voisine.
      "Commande 75 69 21 70 76 98 4",
      "Commande 7560 0012 3456 1",
      "Commande 40 06 38 13 33 93 1",
      "Commande 7570 0123 4561 9",
      "Commande 756 92 17 07 69 8",
      "Commande 8099 9012 3456 7890 1235",
      "Commande 8075 6012 3456 7890 123",
      "Commande abc7569217076984f",
      "Suivi 1850 5789 9009 450",
      "Lot 1851 5789 9009 415",
      "Code-barres 4006381333931",
      // Nombres décimaux.
      "Latitude 7.56921707698, longitude 46.80250000012",
      "Mesures 1.85057899009449 et 2.85057899009496",
    ]) {
      expect([...numerosAssures(t)], t).toEqual([]);
      expect(contientA(t), t).toBe(false);
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
    }
  });

  it("deux cellules, deux colonnes ou une liste de valeurs ne font pas un numéro", () => {
    for (const t of [
      // Les chiffres du numéro d'exemple, répartis en cellules : jamais réunis, hors des groupes usuels.
      "75\t69\t21\t70\t76\t98\t5",
      "756921\t7076985",
      "75\n69\n21\n70\n76\n98\n5",
      "75,69,21,70,76,98,5",
      "8075\t6012\t3456\t7890\t1234",
      "8075,6012,3456,7890,1234",
      "18\n50\n57\n89\n90\n09\n44\n9",
      "75; 69; 21; 70; 76; 98; 5",
      "| 7569 | 2170 | 7698 | 5 |",
    ])
      expect([...numerosAssures(t)], t).toEqual([]);
    // Les règles non plus, qui lisent aussi le texte ses blancs réunis en une espace.
    for (const t of ["75\t69\t21\t70\t76\t98\t5", "75\n69\n21\n70\n76\n98\n5", "8075\t6012\t3456\t7890\t1235"]) expect(classer([t], true, [], [t]), t).toEqual({ classe: "B", raisons: [] });
  });

  it("un grand tableau de nombres ordinaires reste hors de la classe A", () => {
    // Un tirage fixe : le même tableau à chaque passage.
    let graine = 26;
    const tirer = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    // Un mot entre les nombres : leurs chiffres réunis n'ont pas la clé d'une carte bancaire.
    const lignes = Array.from({ length: 1500 }, (_, i) => [`${1 + (i % 28)}.0${1 + (i % 9)}.2026`, "facture", `${100 + tirer(9000)}.${10 + tirer(90)}`, "stock", String(tirer(100000)), "appeler", `0${tirer(90) + 10} ${100 + tirer(900)} ${10 + tirer(90)} ${10 + tirer(90)}`, "fin"]);
    for (const [colonne, ligne] of [["\t", "\n"], [";", "\n"], [",", "\n"], [" | ", "\n"]]) {
      const t = lignes.map((l) => l.join(colonne)).join(ligne);
      expect([...numerosAssures(t)], JSON.stringify(colonne)).toEqual([]);
      expect(classer([t], true), JSON.stringify(colonne)).toEqual({ classe: "B", raisons: [] });
    }
  });

  it("deux téléphones qui se suivent restent deux téléphones, même quand leur milieu a la forme d'un numéro", () => {
    for (const t of ["+423 235 01 23 079 555 01 23", "+423 235 01 23\t079 555 01 23"]) {
      expect([...numerosAssures(t)].every((x) => x.niveau !== "sur"), t).toBe(true);
      expect(pseudonymiser(t, nouvelleTable(), []).texte.replace(/\s/, " "), t).toBe("[TELEPHONE_1] [TELEPHONE_2]");
    }
    // Un seul bord dans un téléphone suffit : celui de gauche, ou celui de droite.
    expect(masque("+49 171 0055501\n74095 Paris")).toMatch(/^\[TELEPHONE_1\]\n/);
    expect(masque("1230112 079 555 01 23")).toBe("[NUMERO_1] [TELEPHONE_1]");
    // La clé tombe juste, par hasard : un seul jeton, et rien ne reste au bord.
    expect(masque("+423 235 01 23 079 555 87 23")).toBe("[NUMERO_1]");
  });

  it("un téléphone, une adresse et une adresse e-mail gardent leur jeton", () => {
    expect(masque("Appelez le 021 756 12 34 ou le 079 123 45 67")).toBe("Appelez le [TELEPHONE_1] ou le [TELEPHONE_2]");
    expect(masque("Écrire à 7569217076985@exemple.ch")).toBe("Écrire à [COURRIEL_1]");
  });
});

describe("à la passerelle", () => {
  beforeEach(viderJournaux);
  const requete = (texte: string): RequeteModele => ({
    titulaire: "t_essai_assures",
    tache: `tache-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are Kumo.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte }] }],
    connus: [],
    langue: "fr",
  });

  it("un message qui porte un numéro d'assuré reste sur les modèles maison ; une commande qui lui ressemble part", async () => {
    for (const [x, raison] of [["756 92 17 07 69 85", "avs"], ["8075 6012 3456 7890 1235", "carte-assure"], ["1.85.05.78.990.094.49", "secu-fr"]]) {
      const r = await env.PASSERELLE.generer(requete(`Range ce numéro : ${x}`));
      expect(r, x).toMatchObject({ route: "maison", classe: "A", motif: `classe-A:${raison}` });
    }
    expect(JSON.stringify((await journal()).filter((l) => /anthropic|googleapis/.test(l.hote)))).not.toMatch(/756|8075|1\.85/);
    const r = await env.PASSERELLE.generer(requete("Range cette commande : 75 69 21 70 76 98 4"));
    expect(r).toMatchObject({ route: "exterieur", classe: "B" });
  });

  it("un texte échappé des consignes se juge comme celui des messages", async () => {
    const echappe = JSON.stringify({ note: "756\t9217\t0769\t85" });
    for (const ou of ["systeme", "variable"] as const) {
      const r = await env.PASSERELLE.generer({ ...requete("Range ce dossier."), [ou]: echappe });
      expect(r, ou).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:avs" });
      const o = await env.PASSERELLE.generer({ ...requete("Range ce dossier."), [ou]: JSON.stringify({ note: "Commande\t48\nLivraison lundi" }) });
      expect(o, ou).toMatchObject({ route: "exterieur", classe: "B" });
    }
  });

  it("le dernier contrôle relit ce qui sort : un numéro que le masquage rapproche de son annonce reste", async () => {
    const t = (mot: string) => `ligne\t${mot}\tjean-christophe.montgolfier@exemple-invente.ch\t1850578990094`;
    expect(await env.PASSERELLE.generer(requete(t("nir")))).toMatchObject({ route: "maison", motif: "fuite-evitee:classe-A" });
    expect(await env.PASSERELLE.generer(requete(t("ref")))).toMatchObject({ route: "exterieur" });
  });
});
