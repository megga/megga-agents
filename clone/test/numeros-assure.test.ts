// Les numéros d'assuré (passerelle/src/assures.ts) : le numéro AVS, le numéro de sécurité sociale français et la carte
// européenne d'assurance maladie sont de classe A quelle que soit leur écriture, et le sas les masque en entier. Un essai par
// écriture, puis ce qui leur ressemble et ne doit pas l'être : téléphones, montants, dates, références, tableaux de nombres.
//
// Tous les numéros sont inventés, ou des exemples publiés (756.9217.0769.85) : aucune personne réelle.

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
  { nom: "sécurité sociale", raison: "secu-fr", chiffres: "185057800608491", usuel: [1, 2, 2, 2, 3, 3, 2] },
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

describe("un numéro d'assuré est de classe A et masqué en entier, quelle que soit son écriture", () => {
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
    for (const x of ["756 92 17 07 69 85", "756.92.17.07.69.85", "756-92-17-07-69-85", "756 9217 07 69 85", "756.9217 0769 85", "756 - 921707 - 6985", "7 5 6 9 2 1 7 0 7 6 9 8 5"]) {
      expect(classer([phrase(x)], true), x).toEqual({ classe: "A", raisons: ["avs"] });
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
    for (const x of ["80 756 01234 5678901234", "80756.01234 567890123-4", "80 75601 2345678901 234"]) {
      expect(classer([phrase(x)], true).raisons, x).toContain("carte-assure");
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
    for (const x of ["1 8505 78 006084 91", "1850578 006084 91", "1.85.05-78 006.084 - 91"]) {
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
    for (const [x, raison] of [["7'569'217'076'985", "avs"], ["7,569,217,076,985", "avs"], ["7.569.217.076.985", "avs"], ["80,756,012,345,678,901,234", "carte-assure"], ["185,057,800,608,491", "secu-fr"]]) {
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
    for (const x of ["1 85 05 2A 006 084 35", "1.85.05.2A.006.084.35", "18505 2A006 08435", "1 85 05 2B 006 084 62", "1.85.05.2b.006.084.62"]) {
      expect(classer([phrase(x)], true).raisons, x).toContain("secu-fr");
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
    expect(classer(["SSN 123-45-6789"], true).raisons).toEqual(["ssn-us"]);
  });

  it("dans ses groupes usuels, un numéro mal recopié reste de classe A : la clé ne sert qu'aux autres écritures", () => {
    for (const [x, raison] of [["756.9217.0769.84", "avs"], ["7569217076984", "avs"], ["756\t9217\t0769\t84", "avs"], ["1 85 05 78 006 084 36", "secu-fr"], ["185057800608436", "secu-fr"], ["1-85-05-78-006-084-36", "secu-fr"]]) {
      expect(classer([phrase(x)], true).raisons, x).toContain(raison);
      expect(masque(phrase(x)), x).toBe(MASQUEE);
    }
  });

  it("deux numéros qui se suivent sont masqués tous les deux", () => {
    const { texte } = pseudonymiser("75 69 21 70 76 98 5 80756 01234 56789 01234", nouvelleTable(), []);
    expect(texte).not.toMatch(/\d{2}/);
  });

  it("deux numéros qui se chevauchent n'ont qu'un jeton, qui les couvre tous les deux", () => {
    // Le numéro AVS d'exemple, au milieu d'une carte française.
    expect([...numerosAssures("80250 7569217076985 01")].map((x) => x.genre).sort()).toEqual(["avs", "carte-assure"]);
    expect(masque(phrase("80250 7569217076985 01"))).toBe(MASQUEE);
  });
});

describe("ce qui ressemble à un numéro d'assuré et n'en est pas un", () => {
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
      "Suivi 1850 5780 0608 492",
      "Lot 1851 5780 0608 457",
      "Code-barres 4006381333931",
      // Nombres décimaux.
      "Latitude 7.56921707698, longitude 46.80250000012",
      "Mesures 1.85057800608491 et 2.85057800608491",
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
      "18\n50\n57\n80\n06\n08\n49\n1",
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
    const lignes = Array.from({ length: 1500 }, (_, i) => [`${1 + (i % 28)}.0${1 + (i % 9)}.2026`, `${100 + tirer(9000)}.${10 + tirer(90)}`, String(tirer(100000)), `0${tirer(90) + 10} ${100 + tirer(900)} ${10 + tirer(90)} ${10 + tirer(90)}`]);
    for (const [colonne, ligne] of [["\t", "\n"], [";", "\n"], [",", "\n"], [" | ", "\n"]]) {
      const t = lignes.map((l) => l.join(colonne)).join(ligne);
      expect([...numerosAssures(t)], JSON.stringify(colonne)).toEqual([]);
    }
  });

  it("deux téléphones qui se suivent restent deux téléphones, même quand leur milieu a la forme d'un numéro", () => {
    for (const t of ["+423 235 01 23 079 555 01 23", "+423 235 01 23\t079 555 01 23"]) {
      expect([...numerosAssures(t)].map((x) => x.sur), t).toEqual([false]);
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
    for (const [x, raison] of [["756 92 17 07 69 85", "avs"], ["8075 6012 3456 7890 1235", "carte-assure"], ["1.85.05.78.006.084.91", "secu-fr"]]) {
      const r = await env.PASSERELLE.generer(requete(`Range ce numéro : ${x}`));
      expect(r, x).toMatchObject({ route: "maison", classe: "A", motif: `classe-A:${raison}` });
    }
    expect(JSON.stringify((await journal()).filter((l) => /anthropic|googleapis/.test(l.hote)))).not.toMatch(/756|8075|1\.85/);
    const r = await env.PASSERELLE.generer(requete("Range cette commande : 75 69 21 70 76 98 4"));
    expect(r).toMatchObject({ route: "exterieur", classe: "B" });
  });
});
