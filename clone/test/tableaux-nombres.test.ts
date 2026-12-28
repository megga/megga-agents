// Les tableaux que rendent les outils (passerelle/src/classes.ts) : un téléphone, des montants et une date se suivent, et leurs chiffres
// réunis ont une fois sur dix la clé d'une carte. Ils ne font plus passer un texte en classe A, qui garderait sans raison la tâche sur
// les modèles maison. Une vraie carte y reste, d'un trait, en groupes, en cellules ou coupée par une fin de ligne.
//
// Tous les numéros sont inventés, leur clé calculée ici, ou sont des numéros d'essai publiés : aucun compte réel.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { RequeteModele } from "../commun/modele";
import { classer, contientA } from "../passerelle/src/classes";
import { lisible } from "../passerelle/src/pseudonymes";
import { viderJournaux } from "./c3-outils";

/** Le classement d'un résultat d'outil, comme la passerelle le fait : tel quel, et sans ses échappements. */
const classement = (t: string) => classer([t], true, [], [lisible(t)]);
const enJson = (t: string) => JSON.stringify({ corps: t });
const B = { classe: "B", raisons: [] };
/** Une carte y est-elle lue ? */
const lue = (t: string) => classement(t).raisons.includes("carte");

/** Un générateur à graine fixe, repris au début de chaque essai : les mêmes tirages, que l'essai soit lancé seul ou avec les autres. */
let etat = 0;
beforeEach(() => void (etat = 20261226));
const entier = (n: number) => {
  etat = (etat + 0x6d2b79f5) | 0;
  let x = Math.imul(etat ^ (etat >>> 15), 1 | etat);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) % n;
};
const chiffres = (n: number) => Array.from({ length: n }, () => entier(10)).join("");
const parmi = <T>(l: readonly T[]): T => l[entier(l.length)];

/** Un numéro de carte dont la clé tombe juste. */
function carte(debut: string): string {
  for (let k = 0; ; k++) {
    let somme = 0;
    const s = `${debut}${k}`;
    for (let i = 0; i < s.length; i++) {
      const d = Number(s[s.length - 1 - i]) * (i % 2 ? 2 : 1);
      somme += d > 9 ? d - 9 : d;
    }
    if (somme % 10 === 0) return s;
  }
}

type Ligne = Record<string, string | number>;
const lignes = (r: Ligne[], signe: string) => [Object.keys(r[0]), ...r.map(Object.values)].map((x) => x.join(signe)).join("\n");
const FORMES: [string, (r: Ligne[]) => string][] = [
  ["en texte", (r) => r.map((x) => Object.values(x).join(" ")).join("\n")],
  ["en TSV", (r) => lignes(r, "\t")],
  ["en CSV", (r) => lignes(r, ",")],
  ["en tableau Markdown", (r) => lignes(r, " | ").replace(/^|$/gm, "|")],
  ["en JSON", (r) => JSON.stringify(r)],
  ["en texte dans du JSON", (r) => enJson(r.map((x) => Object.values(x).join(" ")).join("\n"))],
  ["en TSV dans du JSON", (r) => enJson(lignes(r, "\t"))],
];

const deux = (n: number) => String(n).padStart(2, "0");
const montant = () => `${1 + entier(9999)}.${chiffres(2)}`;
const jour = () => [2020 + entier(7), deux(1 + entier(12)), deux(1 + entier(28))] as const;
/** Un tableau, et la part de fausses cartes admise : trois montants de suite ont l'air d'une carte à points coupée deux fois, qui reste lue. */
const TABLEAUX: [string, () => Ligne, number][] = [
  [
    "un téléphone, des montants, une date",
    () => {
      const [a, m, j] = jour();
      const telephone = parmi([`07${5 + entier(5)} ${chiffres(3)} ${chiffres(2)} ${chiffres(2)}`, `+41 7${5 + entier(5)} ${chiffres(3)} ${chiffres(2)} ${chiffres(2)}`, `06 ${chiffres(2)} ${chiffres(2)} ${chiffres(2)} ${chiffres(2)}`]);
      return { nom: "Paul Durand", telephone, montant: montant(), solde: montant(), date: parmi([`${a}-${m}-${j}`, `${j}.${m}.${a}`]) };
    },
    0,
  ],
  [
    "un téléphone français, un montant et une date",
    () => {
      const telephone = [`0${1 + entier(9)}`, chiffres(2), chiffres(2), chiffres(2), chiffres(2)].join(parmi([" ", "."]));
      return { nom: "Paul Durand", telephone, montant: montant(), date: [...jour()].reverse().join("/") };
    },
    0,
  ],
  [
    "des factures",
    () => ({ facture: `${jour()[0]}-${chiffres(4)}`, date: jour().join("-"), ht: montant(), tva: "8.1", ttc: montant() }),
    0.4,
  ],
  [
    "des écritures de compte",
    () => ({ date: [...jour()].reverse().join("."), debit: montant(), credit: montant(), solde: montant() }),
    0.3,
  ],
];

describe("un tableau de nombres ne passe pas pour une carte", () => {
  for (const [nom, ligne, part] of TABLEAUX)
    for (const [forme, ecrire] of FORMES)
      it(`${nom}, ${forme}`, () => {
        // Avant, plus de la moitié des tableaux en texte et en TSV.
        const faux = Array.from({ length: 60 }, () => ecrire(Array.from({ length: 10 }, ligne))).filter((t) => lue(t));
        expect(faux.length, faux[0]).toBeLessThanOrEqual(60 * part);
      });

  it("des valeurs qui se suivent, avec la clé et le début d'une carte", () => {
    for (const t of [
      // Un montant et une date.
      "3811.83 2021-04-26",
      "2435.16 14/03/2026",
      "5457.20\t14.03.2026",
      "2455.0 2026-03-14 68",
      "11.12.2026 3108.474",
      "48 923 980 640.36",
      "4 765 624 565 912.90 917",
      "51620 2026-03-14 3657",
      "55904 14/03/2026 5916",
      "5918 180.2 1586 8.1",
      // Un montant, et la facture de la ligne suivante.
      "3381.42\n2026-0702",
      // Le passage lu, dix-neuf chiffres au plus, commence ou finit au milieu d'une valeur.
      "57\t200\t24464\t894\n2026-03-14",
      "73776 9195 51580 432.51 5057 9831 5694",
      "84793 3050 42047 2975.65 3702 9378 1794",
      // Un téléphone, puis un numéro dont les chiffres ont une clé juste.
      "+41795556259\t348 40565 59415",
      "Lot 57\n079 555 04 64 1125",
    ])
      for (const x of [t, enJson(t), enJson(`Total\n${t}`)]) expect(classement(x), x).toEqual(B);
  });

  it("un téléphone français et un nombre, une date et un montant, une date au-dessus d'un UUID", () => {
    for (const t of [
      "06 39 98 73 78\n4565",
      "06.39.98.17.12\t2.641",
      "06 39 98 42 28\t1.8434",
      "14/03/2026  518.2892",
      // Un zéro après des nombres qui n'ont pas de clé ensemble.
      "5.5694  8354\t36068 0",
      "28.04.2026\n56746045-5e24-4cf6-d647-5f7a235eb78e",
      "22.06.2026\n63549333-5049-5159-8582-22318f2641b8",
    ])
      expect(classement(t), t).toEqual(B);
  });

  it("un mobile en 07 et des nombres entiers : sans son zéro, il a le début d'une carte de carburant", () => {
    const suite = () => `${1 + entier(9)}${chiffres(3)} ${1 + entier(9)}${chiffres(3)}`;
    const mobiles = [() => `079 555 ${chiffres(2)} ${chiffres(2)}`, () => `079555${chiffres(4)}`, () => `079 555 ${chiffres(4)}`, () => `079.555.${chiffres(2)}.${chiffres(2)}`, () => `0721 555 ${chiffres(3)}`, () => `0721.555.${chiffres(3)}`, () => `0721-555-${chiffres(3)}`, () => `07700 900${chiffres(3)}`, () => `07700 900 ${chiffres(3)}`, () => `07700900${chiffres(3)}`];
    for (const mobile of mobiles) {
      const faux = Array.from({ length: 300 }, () => `${mobile()} ${suite()}`).filter((t) => lue(t) || lue(enJson(t)));
      // Une ligne sur dix sans la règle.
      expect(faux.length, faux[0]).toBeLessThanOrEqual(9);
    }
  });

  it("quatre cellules d'un début qui n'est celui d'aucune carte", () => {
    for (const t of ["8378\t7810\t7650\t4499", "8378\n7810\n7650\n4499", "Total\u200b\u200b\u200b 8476\t9772\t6995\t3565"]) expect(classement(t), t).toEqual(B);
  });

  it("un nombre voisin et une carte sans sa clé, même si leurs chiffres réunis en ont une", () => {
    expect(classement("8 4111 1111 1111 1105")).toEqual(B);
  });

  it("quatre colonnes de nombres à quatre chiffres, dans du JSON", () => {
    const quatre = () => `${1 + entier(9)}${chiffres(3)}`;
    const faux = Array.from({ length: 200 }, () => enJson(Array.from({ length: 4 }, () => `${quatre()}\t${quatre()}\t${quatre()}\t${quatre()}\tx`).join("\n"))).filter(lue);
    expect(faux.length, faux[0]).toBe(0);
  });

  it("un identifiant dont une partie des tirets manque", () => {
    for (const t of ["d12db39634f9 a369-7995791367767130", "1376496393439942-2c5b-06f4d89a634f 8097", "3749 366094278848 26c5-a381 112d8017dc80", "2753647a6ff0 f455-7258-475499326179\n2752"])
      for (const x of [t, enJson(t)]) expect(classement(x), x).toEqual(B);
  });

  it("un numéro qui commence par zéro ou par une année", () => {
    for (const t of ["2026-0516 2026-03-14", "20260314095635", "2024\t2025\t2026\t2023", "0988 6743 2785 7643", "1998 6800 3865 6741", "079 555 40 15\n1063 Lausanne"]) {
      expect(classement(t), t).toEqual(B);
      expect(classement(enJson(t)), t).toEqual(B);
    }
    expect(classement(enJson("Total 2021 2025\n2058 2019"))).toEqual(B);
  });
});

/** Le début d'une carte de chaque réseau, et sa longueur. */
const RESEAUX: [string, number][] = [
  ["1", 15], ["1946", 16], ["2131", 15], ["2200", 16], ["2204", 19], ["2221", 16], ["2720", 16], ["30", 14], ["31", 19], ["34", 15], ["36", 14], ["37", 15],
  ["3528", 16], ["3589", 19], ["4", 13], ["4", 16], ["4", 19], ["5018", 13], ["51", 16], ["55", 16], ["58", 18], ["6011", 16], ["62", 16], ["62", 19], ["6521", 16],
  ["6759", 18], ["70", 16], ["7", 18], ["7", 19], ["8172", 16], ["8600", 16], ["9704", 19], ["9792", 16], ["9860", 16],
];
const vraies = () => RESEAUX.map(([debut, n]) => carte(debut + chiffres(n - debut.length - 1)));
const groupes = (s: string, tailles: number[]) => {
  const g: string[] = [];
  for (let i = 0, k = 0; i < s.length; i += tailles[k++ % tailles.length]) g.push(s.slice(i, i + tailles[k % tailles.length]));
  return g;
};
/** Les groupes usuels, puis d'autres. */
const DECOUPES = [[4], [4, 6, 5], [4, 6, 4], [4, 4, 5], [6, 13], [8], [5], [3], [2], [1], [5, 7, 2]];
const SIGNES = [" ", "-", ".", "/", "·", "\u00a0", "  ", "\u2011"];
const FINS = ["\n", "\r\n", " \n  ", "\t", "\u2028"];

describe("une vraie carte de chaque réseau reste de classe A", () => {
  it("d'un trait, ou coupée une fois à chaque place", () => {
    for (const v of vraies()) {
      for (const t of [v, `Carte ${v}, merci`, enJson(v), enJson(`Paul\t${v}\t12.50`)]) expect(lue(t), t).toBe(true);
      for (let i = 1; i < v.length; i++) for (const fin of FINS) expect(lue(`Carte ${v.slice(0, i)}${fin}${v.slice(i)}`), `${v} ${i}`).toBe(true);
    }
  });

  it("en groupes, avec chaque séparateur", () => {
    for (const v of vraies())
      for (const d of DECOUPES)
        for (const s of SIGNES) {
          const t = groupes(v, d).join(s);
          for (const x of [t, `Carte : ${t} merci`, enJson(t)]) expect(lue(x), x).toBe(true);
        }
  });

  it("en groupes, avec deux séparateurs qui alternent", () => {
    for (const v of vraies())
      for (const d of [[4, 6, 4], [4, 4, 5], [8]]) {
        const t = groupes(v, d).reduce((a, g, i) => `${a}${i % 2 ? "." : " "}${g}`);
        expect(lue(t), t).toBe(true);
      }
  });

  it("un groupe par cellule ou par ligne", () => {
    for (const v of vraies())
      for (const fin of ["\t", "\n", "\r\n"]) {
        for (const d of DECOUPES) expect(lue(groupes(v, d).join(fin)), `${v} ${d}`).toBe(true);
        // Avec une cellule d'un chiffre de chaque côté.
        if (v.length === 16) expect(lue(["7", ...groupes(v, [4]), "2"].join(fin)), v).toBe(true);
      }
  });

  it("en groupes usuels sur deux lignes, avec un signe et un nombre collés à sa fin", () => {
    expect(lue("4111 1111\n1111 1111.50 CHF")).toBe(true);
  });

  it("à côté d'un zéro ou d'un montant nul", () => {
    for (const v of vraies().filter((x) => x.length < 17))
      for (const d of DECOUPES) {
        const t = groupes(v, d).join(" ");
        for (const x of [`Solde 0.00 ${t}`, `Reste 0\n${t}`, `${t} 00`, enJson(`Solde 0.00 ${t}`)]) expect(lue(x), x).toBe(true);
      }
  });

  it("dans une cellule qui commence par un blanc, sous une ligne qui finit par un nombre", () => {
    for (const tete of ["", " ", "· ", "/ ", "·· "]) expect(lue(`{"c":"Lot 7\\n${tete}411111/1111\\u00a0111111 2026-03-14"}`), tete).toBe(true);
    expect(contientA("12\n 7088 1234 5678 9015", true)).toBe(true);
  });

  it("écrite avec des points, avec un signe collé à sa fin ou coupée deux fois dans ses groupes usuels", () => {
    for (const t of ["4111.11\n11.1111.1111-VISA", "4111.11\n11.1111.1111/", "4111.11\n11.1111\n1111", "3782.82\n2463\n10005"]) expect(lue(t), t).toBe(true);
  });

  it("complétée à gauche par des zéros, ou après un montant rond", () => {
    for (const v of vraies())
      for (const x of [v.padStart(19, "0"), `0${v}`].filter((y) => y.length < 20))
        for (const t of [x, enJson(x), JSON.stringify({ pan: x, exp: "2712" }), groupes(x, [4]).join(" ")]) expect(lue(t), t).toBe(true);
    for (const v of vraies().filter((x) => x.length < 18))
      for (const avant of ["100,00 ", "14:00 ", "100,00\t", "Total 0,00\n"])
        for (const d of [[4, 6, 4], [8], [5]]) expect(lue(`${avant}${groupes(v, d).join(" ")}`), `${avant}${v} ${d}`).toBe(true);
    // Coupée après ses deux premiers chiffres, eux-mêmes complétés par des zéros.
    for (let i = 0; i < 20; i++) expect(lue(`00062\n${groupes(carte(`62${chiffres(14)}`).slice(2), [1, 3]).join(" ")}`)).toBe(true);
    // Coupée deux fois dans ses premiers chiffres.
    for (let i = 0; i < 20; i++) for (const t of [`6\n2\n${groupes(carte(`62${chiffres(14)}`).slice(2), [5]).join(" ")}`]) for (const x of [t, enJson(t)]) expect(lue(x), x).toBe(true);
    // Un numéro complété par des zéros et écrit par paires commence comme un téléphone français.
    for (const v of vraies())
      for (const n of [16, 17, 19].filter((x) => x > v.length)) {
        const t = groupes(v.padStart(n, "0"), [2]).join(" ");
        for (const x of [t, `Carte ${t}.`, enJson(t)]) expect(lue(x), x).toBe(true);
      }
    // Un zéro devant une carte de carburant ne suffit pas à en faire un mobile.
    for (const t of ["0725 816852 3773157", "0757 170 138708 8567"]) for (const x of [t, enJson(t)]) expect(lue(x), x).toBe(true);
  });

  it("écrite avec des points et coupée deux fois, dans des groupes inhabituels", () => {
    for (const v of vraies())
      for (const d of [[4, 6, 4], [4, 4, 5], [8], [3]])
        for (let i = 0; i < 6; i++) {
          let t = groupes(v, d).join(".");
          for (const fin of ["\n", "\t"]) {
            const places = [...t.matchAll(/(?<=\d)(?=\d)/g)].map((m) => m.index);
            if (places.length) t = ((k) => `${t.slice(0, k)}${fin}${t.slice(k)}`)(parmi(places));
          }
          expect(lue(t), JSON.stringify(t)).toBe(true);
        }
  });

  it("devant une date, ou après un autre numéro", () => {
    for (const v of vraies().filter((x) => x.length > 15)) for (const d of DECOUPES) for (const s of [" ", "-"]) expect(lue(`Réf. 1234567890123, ${groupes(v, d).join(s)} 2026-03-14`), `${v} ${d}`).toBe(true);
  });

  it("quand un bout d'une carte à points ressemble à une date impossible", () => {
    for (const t of ["5476.14\n45.07.2012", "5304.18\n05.17.2012"]) expect(lue(t), t).toBe(true);
  });

  it("en groupes, et coupée une fois à chaque place", () => {
    for (const v of vraies())
      for (const d of DECOUPES.slice(0, 5))
        for (const s of [" ", "-", ".", "/"]) {
          const t = groupes(v, d).join(s);
          for (let i = 1; i < t.length; i++) {
            const [a, b] = [t.slice(0, i), t.slice(i)];
            // La coupe tient lieu de séparateur.
            const x = `${a.endsWith(s) ? a.slice(0, -1) : a}${parmi(FINS)}${b.startsWith(s) ? b.slice(1) : b}`;
            expect(lue(x), JSON.stringify(x)).toBe(true);
          }
        }
  });

  it("à sa place dans un tableau, entre un téléphone, une date et des montants", () => {
    for (const v of vraies())
      for (const t of [v, ...[" ", "-", "."].map((s) => groupes(v, [4]).join(s))])
        for (const signe of ["\t", ",", ";", " | "]) {
          const x = ["Paul Durand", "+41 79 555 00 08", t, "2026-03-14", "1250.00"].join(signe);
          for (const y of [x, `${x}\n${x}`, enJson(x)]) expect(lue(y), y).toBe(true);
        }
  });

  it("dans un résultat en JSON, coupée une fois entre deux groupes", () => {
    for (const v of vraies().filter((x) => x.length !== 13 && x.length !== 14))
      for (let i = 1; i < 4; i++) {
        const g = groupes(v, [4]);
        const x = enJson(`Carte ${g.slice(0, i).join(" ")}\n${g.slice(i).join(" ")}`);
        expect(lue(x), x).toBe(true);
      }
  });

  it("coupée après ses premiers chiffres, quand le reste a lui aussi une clé juste", () => {
    const autour = [["", ""], ["2026-07-16\t", "\t307.66"], ["5040\n", "\n822"], ["Solde 3557.98 ", " CHF"]];
    const cas: [string, number, number[]][] = [["62", 17, [2, 3, 4]], ["62", 17, [2, 15]], ["986", 16, [3, 13]], ["222", 16, [3, 4]], ["6759", 18, [4, 4, 5]], ["6759", 18, [1, 3, 6, 5]]];
    for (const [debut, n, d] of cas)
      for (let i = 0; i < 20; i++) {
        const [premier, ...reste] = groupes(carte(debut + chiffres(n - debut.length - 1)), d);
        for (const s of [" ", "-"])
          for (const [avant, apres] of autour) {
            const x = `${avant}${premier}${parmi(["\n", "\t", "\r\n"])}${reste.join(s)}${apres}`;
            // Coupée après un seul chiffre : dans le JSON, la fin de ligne écrite « \\n » touche le groupe suivant.
            for (const y of d[0] === 1 ? [enJson(x)] : [x, enJson(x)]) expect(lue(y), y).toBe(true);
          }
      }
    for (const t of ["986\n0472152516309 45.35", "3581\n6.2\n  4.0.6.6.5.3.8.8.0.1.4.2.8.5.4.9.9\n289", "22 2 1682 8290 6894 \n3\t747.99", "622.1472\t6741\n5159\t3", "0006759\n13433\n570328789", "14.03.2026  0003093\n381891008\n1", enJson("22 2 1682 8290 6894 \n3")]) expect(lue(t), t).toBe(true);
  });

  it("précédée de zéros et coupée, à côté d'autres nombres", () => {
    for (const t of [
      "6415.53\n0514\n0128403039158\n7183.77",
      "0471\n4075970089\t0",
      "0 49.798 3727.06\r\n45",
      enJson("8683\n06\t759\t4995-2-485-8761-9-2\n3551.99"),
      enJson("06\r\n759 0902 8 462 0535 4 9\t0643"),
      enJson("06759 7359 3666\n9563 27\n0"),
    ])
      expect(lue(t), t).toBe(true);
  });

  it("avec des centimes, dans un nombre en groupes de trois, ou à côté d'un montant", () => {
    for (const v of [...vraies(), "4111111111111111"]) {
      const nombre = `${v.replace(/\B(?=(?:\d{3})+$)/g, " ")}.00`;
      for (const t of [nombre, `Solde ${nombre} CHF`, `26.12.2026\n${nombre}\n12`]) for (const x of [t, enJson(t)]) expect(lue(x), x).toBe(true);
    }
    for (const t of ["5194\n9557\n9332\n7487 8719.369 1601.883", "892 8171\n9025\n1601\n9901 5836 8552.97"]) expect(lue(enJson(t)), t).toBe(true);
  });

  it("avec des centimes, un montant nul ou deux zéros collés devant elle", () => {
    for (const v of vraies().filter((x) => x.length > 13))
      for (const zeros of ["0.00", "00"])
        for (const [avant, apres] of [["", ""], ["Solde ", " 2102"], ["12\n", "\n3087.14"], ["", "_98 39 68"]]) {
          const t = `${avant}${zeros}${v.replace(/\B(?=(?:\d{3})+$)/g, " ")}.33${apres}`;
          for (const x of [t, t.replace(/ /g, "  "), t.replace(/ /g, "   "), t.replace(".33", ",33"), enJson(t)]) expect(lue(x), x).toBe(true);
        }
    // Sans le début d'une carte, ou sans sa clé, c'est un nombre.
    const inconnu = carte("838812345678901").replace(/\B(?=(?:\d{3})+$)/g, " ");
    for (const t of [`0.00${inconnu}.33 2102`, "0.004 111 111 111 111 112.33 2102"]) expect(classement(t), t).toEqual(B);
    // Des zéros qui finissent un autre nombre, ou trois décimales.
    for (const t of ["50.005 325 346 943 040 828.49", "005 152 984 415 565 415.669 12"]) expect(classement(t), t).toEqual(B);
  });

  it("en groupes, avec un point parmi d'autres signes, sans autre nombre dans son texte ou dans sa chaîne", () => {
    const seule = (x: string) => [x, `Voici ma carte ${x} merci`, enJson(x), enJson(enJson(x)), JSON.stringify({ a: "12", corps: `Carte ${x}`, b: "34" }), JSON.stringify([x]),
      // Sous une autre ligne, dans une cellule, au bout d'un long texte, dans une liste.
      `Carte\n${x}`, enJson(`Carte\n${x}`), enJson(`Carte\n${x}\nmerci`), enJson(enJson(`Carte\n${x}`)), enJson(`Carte\t${x}\tvisa`), JSON.stringify({ a: 12, corps: `Carte\n${x}`, b: "34" }),
      `${"a ".repeat(300)}${x}${" a".repeat(300)}`, enJson(`${"a ".repeat(300)}${x}`), JSON.stringify(["Paul", x, "visa"]), JSON.stringify([x, "visa"]), `"Paul","${x}","visa"`,
      // Dans un objet dont les champs sont numérotés.
      ...[x, `Carte\n${x}`, `${"a ".repeat(120)}${x}`].flatMap((v) => [JSON.stringify({ ligne1: v, ligne2: "Paul" }), JSON.stringify({ ligne1: v, ligne2: "Paul" }, null, 2), enJson(JSON.stringify({ ligne1: v, ligne2: "Paul" })), `{"ligne1" : ${JSON.stringify(v)} , "ligne2" : "Paul"}`]),
      // Des guillemets et un chiffre dans la même chaîne qu'elle, et des guillemets que rien ne suit.
      JSON.stringify({ note: `${x}","5` }), JSON.stringify({ note: `${x}","` }),
      // Un autre nombre, mais loin d'elle, ou dans une autre case d'un CSV à points-virgules.
      `12 ${"mot ".repeat(60)}${x}`, enJson(`Tome 3\n${"mot ".repeat(60)}\n${x}`), enJson(`12 ${x} m\n${"mot ".repeat(60)}\n${x}\n${"mot ".repeat(60)}`), `"12";"${x}";"visa"`, `"visa";"${x}";"12"`];
    for (const v of vraies().filter((x) => x.length === 16 && !x.startsWith("7"))) {
      const [a, b, c, d] = groupes(v, [4]);
      for (const t of [`${a} ${b} ${c} ${d.slice(0, 2)}.${d.slice(2)}`, `${v.slice(0, 2)} ${v.slice(2, 4)}.${v.slice(4, 6)} ${v.slice(6, 13)} ${v.slice(13)}`, `${a}-${b} ${c}${d.slice(0, 2)}.${d.slice(2)}`])
        for (const x of seule(t)) expect(lue(x), x).toBe(true);
      // Son dernier chiffre changé, il n'y a plus de clé juste (une Visa : ses quatorze premiers chiffres n'ont pas la longueur d'une carte).
      if (!v.startsWith("4")) continue;
      const faux = `${a} ${b} ${c} ${d.slice(0, 2)}.${d[2]}${(Number(d[3]) + 1) % 10}`;
      for (const x of seule(faux)) expect(lue(x), x).toBe(false);
    }
  });

  it("à côté de lettres accentuées, échappées dans un JSON que personne n'a encore lu", () => {
    // Un document importé se juge tel quel, sans la lecture que la passerelle fait du JSON.
    for (const e of ["\\u00e9", "\\u00C9"]) for (const t of [`{"corps":"Ma carte priv${e}e : 4111 1111 1111 11.11, r${e}serv${e}e"}`, `["Ren${e}","4111 1111 1111 11.11"]`]) expect(classer([t], true).raisons, t).toContain("carte");
    // Où que tombe la fin de ce qui se lit autour d'elle.
    const e = "\\u00e9";
    for (let n = 185; n <= 205; n++) {
      const mots = "a".repeat(n);
      for (const t of [`${e}${mots} 4111 1111 1111 11.11`, `4111 1111 1111 11.11 ${mots}${e}`]) expect(classer([t], true).raisons, `${n} ${t}`).toContain("carte");
    }
  });

  it("un tableau de quantités et de prix, deux nombres à décimales ou un montant en milliers restent des nombres", () => {
    const [ligne, autre] = ["2350 1200 5600 18.01", "1300 2400 5700 68.20"];
    for (const l of [[ligne, autre], [autre, ligne], [autre, ligne, autre]])
      for (const t of [l.join("\n"), enJson(l.join("\n")), enJson(`Prix\n${l.join("\n")}`), JSON.stringify(l), JSON.stringify(l, null, 2), enJson(JSON.stringify(l)), JSON.stringify({ lignes: l }), l.map((x) => `"${x}"`).join(",")]) expect(classement(t), t).toEqual(B);
    for (const t of [`${ligne} ${"article ".repeat(18)}\n${autre}`, `12 articles\nPrix\n${ligne}`, `Prix\n${ligne}\n12 articles`, `12 articles ${"mot ".repeat(30)}${ligne}`]) for (const x of [t, enJson(t)]) expect(classement(x), x).toEqual(B);
    expect(classement(enJson(`١٢ articles\nPrix\n${ligne}`))).toEqual(B);
    // Une date garde ses tirets, même loin sous un autre nombre.
    expect(classement(enJson(`Tome 3\n${"mot ".repeat(60)}\n6281 6784 2026-04-16`))).toEqual(B);
    for (const t of ["48 923 980 640.36", "5918 180.2 1586 8.1", "62 289.89  565 180"]) expect(classement(t), t).toEqual(B);
    // Un montant en milliers est un nombre entier à lui seul, sans signe collé.
    for (const t of ["5-6 460.46 825258", "3.8 988 065.07-00087"]) expect(lue(t), t).toBe(true);
  });

  it("dont les blancs répétés tombent entre les groupes d'une autre cellule", () => {
    expect(lue("Total  252880\n501887  8491.791\t\t183")).toBe(true);
    expect(lue(enJson("Total\n21976  55545103\n94257551\t63"))).toBe(true);
  });

  it("en groupes inégaux, avec plusieurs signes entre eux et des nombres autour", () => {
    for (const t of ["2084 7508   795542   60373   109", "079 555 65 90 45883 - 68024 - 394\n  6341"]) for (const x of [t, enJson(t)]) expect(lue(x), x).toBe(true);
  });

  it("dans une cellule qui commence par plusieurs blancs", () => {
    for (const blancs of ["", " ", "  ", "   ", " \u00a0 "]) for (const fin of ["\n", "\t"]) expect(contientA(`Total${fin}${blancs}628398  0834.0859  6355.3\nfin`, true), JSON.stringify(blancs + fin)).toBe(true);
    expect(contientA("25.11.2025\n   7018  251974  07568.5 1774.80 8517.44", true)).toBe(true);
    // Des cellules sans chiffre devant elle ne décalent pas sa lecture.
    for (const n of [0, 1, 2, 3, 4, 8]) expect(lue(enJson(`4471\t${"payé\t".repeat(n)}36 148 900 647 913.00\t26.12.2026`)), String(n)).toBe(true);
    // Un montant, lui, reste un montant.
    expect(lue(enJson("7972\n  44 908 675 983.01"))).toBe(false);
  });

  it("après un « + »", () => {
    for (const v of vraies()) for (const d of DECOUPES) expect(lue(`+${groupes(v, d).join(" ")}`), `${v} ${d}`).toBe(true);
  });

  it("et un numéro en quatre groupes sur une ligne garde sa classe, même d'un réseau inconnu", () => {
    for (const s of [" ", "-", "/", "  "]) expect(lue(groupes(carte("838812345678901"), [4]).join(s)), s).toBe(true);
    expect(lue(carte("838812345678901"))).toBe(true);
    // Des signes sans largeur avant sa ligne ne décalent pas sa lecture.
    expect(lue(`Total${"\u200b".repeat(9)}\n${groupes(carte("838812345678901"), [4]).join("/")}`)).toBe(true);
  });
});

describe("un vrai numéro à côté d'une date, d'un téléphone ou d'un montant garde le texte en classe A", () => {
  // Dans chaque texte, un passage a la clé d'une carte et touche le numéro.
  it.each([
    ["des espaces", "17.12.2026 4246 4241 2270 5971"],
    ["des tirets", "10.11.2026 4263-8115-2083-6937"],
    ["deux espaces", "17.12.2026 4965  5155  2533  6428"],
    ["des barres", "12.10.2026 4527/1400/2623/7362"],
    ["des tabulations", "11.10.2026 4881\t1732\t5379\t4037"],
    ["des signes mêlés", "13.10.2026 4849 5633-5299 1487"],
    ["deux lignes", "13.11.2026 4802 0364\n4554 1770"],
    ["un groupe coupé par la fin de la ligne", "22.10.2026 4931 69\n51 6110 1459"],
    ["des points, et un groupe coupé par la fin de la ligne", "26.10.2026 4188.26\n05.6861.0667"],
    ["des groupes de deux", "18.11.2026 44 59 13 72 90 45 78 19"],
    ["des groupes de deux, comme un montant", "12.10.2026 41 49 75 16 89.85 17 66"],
    ["deux groupes de huit", "10.11.2026 43315093 82240457"],
    ["des groupes 4-6-4", "10.12.2026 3613 580806 3640"],
    ["treize chiffres", "21.10.2026 6730 5416 3037 8"],
    ["des groupes irréguliers", "27.11.2026 416596 9650443 145"],
    ["un téléphone devant", "079 555 53 48 4148 5049 5538 0395"],
    ["un montant devant", "114.76 4323 3104 5838 3515"],
    ["des groupes irréguliers, deux espaces et un téléphone derrière", "671407  7627776 079 555 71 93"],
  ])("une carte, %s", (_, t) => {
    expect(classement(t)).toEqual({ classe: "A", raisons: ["carte"] });
    // Son dernier chiffre changé, il n'y a plus de clé juste.
    expect(lue(t.replace(/\d$/, (c) => String((Number(c) + 1) % 10))), "sans sa clé").toBe(false);
  });

  it.each([
    ["au bout d'une ligne", "20.11.2026 4940 1915 6871 2220\n96"],
    ["une cellule par groupe", "4986\t0705\t7360\t8968 2140.41"],
    ["une cellule par groupe, au-dessus d'un autre passage", "4986\t0705\t7360\t8968 2140.41\nx\n3811.83 2021-04-26"],
  ])("une carte dans un résultat en JSON, %s", (_, t) => expect(lue(enJson(t))).toBe(true));

  it.each(["IT 60 X 61062 11583 352064710848", "FR 42 39073 32995 84314110584 82", "DE 09 08735876 9032876653", "CH 63 8739 2088 3919 4729 1"])("un IBAN avec une espace après son pays : %s", (t) => {
    expect(classement(t).classe).toBe("A");
    expect(classement(t.replace(/\d$/, (c) => String((Number(c) + 1) % 10))), "sans sa clé").toEqual(B);
  });

  it.each([
    ["des mots de deux lettres et des montants", "ab 1159\t510.21 1413"],
    ["un nombre avant une date", "6144\n58 6087447\t12.12.2026\n079 555 86 55"],
    ["des quantités après une date", "13708 27.11.2026\t364 688 298\n137 62"],
    ["un téléphone à points et une référence", "04.65.71.52.20 85905 474"],
    ["un montant, une date et un nombre dessous", "991.60 10.10.2026\n14238"],
    ["une colonne de nombres au-dessus d'un UUID", "3725\n515077\n4769\n796.82\nfc010697-83ff-4d45-aa72-03216feb4d41"],
    ["deux colonnes de nombres dans du JSON", enJson("6041\t4226\n438117 12869")],
    ["des nombres dans trois cellules de suite", enJson("\n 084695\t7443\n1785 7674\t82 79588742330880 1")],
    ["un téléphone et des nombres au-dessus d'un UUID", enJson("079 555 20 70 7147\n512864 55758\n329aa295-56e6-405d-ab44-f1117fb10021")],
  ])("sans vrai numéro, le texte part en classe B : %s", (_, t) => expect(classement(t)).toEqual(B));
});

it("une carte collée à un mot ou placée après une date, et un IBAN en groupes nationaux, se lisent aussi dans un tableau", () => {
  const suite = "Lina Rossi\t078 555 43 21\t980.50\t27.12.2026";
  for (const [t, raison] of [
    ["Paul Durand\t079 555 12 34\t1250.00\tref_4111111111111111\t26.12.2026", "carte"],
    ["Paul Durand\t26.12.2026 4111 1111 1111 1111\t1250.00", "carte"],
    ["Paul Durand\tFR14 20041 01005 0500013M026 06\t1250.00", "iban"],
    ["Paul Durand\tref_BE68539007547034\t1250.00", "iban"],
  ])
    for (const x of [`${t}\n${suite}`, enJson(`${suite}\n${t}`)]) expect(classement(x).raisons, x).toContain(raison);
});

describe("à la passerelle", () => {
  beforeEach(viderJournaux);
  const requete = (contenu: string): RequeteModele => ({
    titulaire: "t_essai_tableaux_nombres",
    tache: `tache-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are the user's personal AI clone.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu }] }],
    connus: [],
    langue: "fr",
  });

  it("le tableau que rend un outil part au bon modèle ; avec une vraie carte, il reste sur les modèles maison", async () => {
    // Leurs chiffres voisins ont la clé et le début d'une carte.
    const tableau = ["nom\tmontant\tdate", "Paul Durand\t3811.83\t2021-04-26", "Lina Rossi\t2435.16\t2026-03-14"].join("\n");
    const r = await env.PASSERELLE.generer(requete(tableau));
    expect({ route: r.route, motif: r.motif }).toEqual({ route: "exterieur", motif: undefined });
    expect(await env.PASSERELLE.generer(requete(`${tableau}\nMarc Weber\t${groupes(carte("411111111111111"), [4]).join(" ")}\t2026-03-14`))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:carte" });
  });
});

it("un long tableau de nombres se lit en un temps court", () => {
  const ligne = TABLEAUX[0][1];
  for (const t of [
    Array.from({ length: 2_500 }, () => Object.values(ligne()).join("\t")).join("\n"),
    // Chaque passage a la clé d'une carte, et aucun n'en est une.
    "0000 ".repeat(20_000),
    "3811.83 2021-04-26 x ".repeat(5_000),
    "4 0 0 0 0 0 0 0 0 0 0 0 0 0 0 6 ".repeat(2_500),
    enJson("4000\n".repeat(20_000)),
    enJson("12.12.2026 4111 1111\n".repeat(5_000)),
  ]) {
    const debut = Date.now();
    contientA(t);
    contientA(t, true);
    classement(t);
    expect(Date.now() - debut, t.slice(0, 20)).toBeLessThan(4000);
  }
}, 30_000);
