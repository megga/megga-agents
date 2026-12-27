// Une carte écrite après un autre nombre (une date, un montant, un code), et un IBAN dans les groupes de son pays
// (passerelle/src/classes.ts) : tous deux gardent la tâche sur les modèles maison. Une référence, une liste de nombres ou une colonne
// d'années ne le font pas pour autant.
//
// Tous les numéros sont inventés, leur clé calculée ici, ou sont des numéros d'essai publiés : aucun compte réel.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { classer } from "../passerelle/src/classes";
import { lisible } from "../passerelle/src/pseudonymes";
import { journal, viderJournaux } from "./c3-outils";

/** Les raisons d'un résultat d'outil, comme la passerelle le lit : tel quel, et sans ses échappements. */
const raisons = (t: string) => classer([t], true, [], [lisible(t)]).raisons;
const enJson = (t: string) => JSON.stringify({ corps: t });

/** Un générateur à graine fixe : les mêmes tirages à chaque passage. */
function hasard(graine: number) {
  let etat = graine;
  const mot = () => {
    etat = (etat + 0x6d2b79f5) | 0;
    let x = Math.imul(etat ^ (etat >>> 15), 1 | etat);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return (x ^ (x >>> 14)) >>> 0;
  };
  const chiffres = (n: number) => Array.from({ length: n }, () => mot() % 10).join("");
  const deux = (n: number) => String(1 + (mot() % n)).padStart(2, "0");
  return {
    entier: (n: number) => mot() % n,
    parmi: <T>(l: readonly T[]) => l[mot() % l.length],
    chiffres,
    jour: () => `${deux(28)}.${deux(12)}.${2020 + (mot() % 8)}`,
    jourIso: () => `${2020 + (mot() % 8)}-${deux(12)}-${deux(28)}`,
    montant: () => `${mot() % 9999}.${chiffres(2)}`,
    uuid: () => crypto.randomUUID(),
  };
}
type Hasard = ReturnType<typeof hasard>;

/** Un numéro de carte de `n` chiffres dont la clé tombe juste. */
function carte(h: Hasard, debut: string, n: number): string {
  const s = debut + h.chiffres(n - 1 - debut.length);
  for (let k = 0; ; k++) {
    let somme = 0;
    const essai = `${s}${k}`;
    for (let i = 0; i < n; i++) {
      const d = Number(essai[n - 1 - i]) * (i % 2 ? 2 : 1);
      somme += d > 9 ? d - 9 : d;
    }
    if (somme % 10 === 0) return essai;
  }
}
/** Un IBAN dont la clé tombe juste. */
function iban(pays: string, compte: string): string {
  let reste = 0;
  for (const c of `${compte}${pays}00`) for (const ch of /\d/.test(c) ? c : String(c.charCodeAt(0) - 55)) reste = (reste * 10 + Number(ch)) % 97;
  return `${pays}${String(98 - reste).padStart(2, "0")}${compte}`;
}
/** Un numéro coupé en groupes des longueurs données. */
function groupes(s: string, longueurs: readonly number[]): string[] {
  let i = 0;
  return longueurs.map((n) => s.slice(i, (i += n)));
}

describe("une carte après un autre nombre", () => {
  it.each([
    "26.12.2026 4111 1111 1111 1111 MIGROS LAUSANNE -45.20",
    "Le 2026-12-26 4111 1111 1111 1111",
    "Facture 2026 4111 1111 1111 1111",
    "Total 45.20 4111 1111 1111 1111",
    "code 1234 4111 1111 1111 1111",
    "215b00ef-b8df-4eef-9ada-043218944173 1234 4111 1111 1111 1111",
    "2026-12-26 3782 822463 10005 45.20",
    "079 555 12 34 3056 930902 5904 12/27",
    "Commande 88 5555-5555-5555-4444 12/27",
    "45.90 5555.5555.5555.4444",
    "1234 4111 1111 1111 1111 1227",
    "Ref 2026 6212 3456 7890 1232 003",
    "Facture 2026 4111 1111 1111 1111 1227 003",
    "26.12.2026  4111  1111  1111  1111  45.20",
    "26.12.2026 4111/1111/1111/1111",
    "26.12.2026 4111-1111-1111-1111 5555-5555-5555-4444",
    "Zones 1003 1004 1005 1006 1007 4111-1111-1111-1111",
    "Zones 1003 1004 1005 1006 1007 1008 1009 1010 4111-1111-1111-1111",
    "26.12.2026 4111-1111-1111-1111 1003 1004 1005 1006 1007 1008 1009 1010",
    "Zones 1003 1004 1005 1006 1007 1008 1009 1010 1011 4111-1111-1111-1111",
    "26.12.2026 4111 1111 1111 1111 1003 1004 1005",
    "26.12.2026-4111-1111-1111-1111/1003/1004/1005",
  ])("%s", (t) => {
    expect(raisons(t)).toContain("carte");
    expect(raisons(enJson(`Relevé\n${t}\nMerci`))).toContain("carte");
    expect(raisons(`Relevé\t${t}\nMerci`)).toContain("carte");
  });

  it("dans un JSON dont les espaces sont échappées", () => {
    expect(raisons(String.raw`{"corps":"26.12.2026 4111\u00a01111\u00a01111\u00a01111"}`)).toContain("carte");
  });

  it("au hasard : chaque réseau, dans ses groupes, après une date, un montant, un code, un téléphone ou un UUID", () => {
    const h = hasard(11);
    const FORMES: [debuts: string[], n: number, longueurs: number[]][] = [
      [["4", "51", "55", "2221", "2720", "6011", "65", "3528", "62", "9792"], 16, [4, 4, 4, 4]],
      [["62"], 19, [4, 4, 4, 4, 3]],
      [["34", "37"], 15, [4, 6, 5]],
      [["36", "38", "300"], 14, [4, 6, 4]],
    ];
    const AVANT = [h.jour, h.jourIso, h.montant, () => h.chiffres(4), () => String(h.entier(99999)), () => `079 555 ${h.chiffres(2)} ${h.chiffres(2)}`, () => `${h.uuid()} ${h.chiffres(4)}`];
    const APRES = [() => "", () => " 12/27", () => ` -${h.montant()}`, () => " CHF", () => ".", () => `, le ${h.jour()}`];
    for (let i = 0; i < 6_000; i++) {
      const [debuts, n, longueurs] = h.parmi(FORMES);
      const ecrite = groupes(carte(h, h.parmi(debuts), n), longueurs).join(h.parmi([" ", " ", "-", ".", "\u00a0", "  ", "/"]));
      const t = `${h.parmi(["", "Paiement ", "Le "])}${h.parmi(AVANT)()} ${ecrite}${h.parmi(APRES)()}`;
      expect(raisons(i % 3 ? t : enJson(t)), t).toContain("carte");
    }
  });

  it.each([
    ["une mauvaise clé", "26.12.2026 4111 1111 1111 1112"],
    ["le début d'aucun réseau", "Le 26.12.2026 7000 0000 0000 0005"],
    ["les groupes d'un UUID", "a1b2c3d4-4532-4015-8112-1000abcdef12"],
    ["une liste de codes postaux", "4004 4005 4006 4007 4008 4009 4010 4011"],
  ])("ce n'en est pas une : %s", (_, t) => expect(raisons(t)).toEqual([]));

  // Des nombres voisins ont la clé d'une carte une fois sur dix, quelle que soit la lecture : ces textes n'en font pas davantage une.
  const quatre = (h: Hasard, n: number) => Array.from({ length: n }, () => h.chiffres(4));
  it.each<[quoi: string, auPlus: number, ecrire: (h: Hasard) => string]>([
    ["un téléphone et trois nombres", 0.15, (h) => `079 555 ${h.chiffres(2)} ${h.chiffres(2)} ${h.parmi(["5", "6"])}${h.chiffres(3)} ${quatre(h, 2).join(" ")} ${h.chiffres(2)}`],
    ["une date et trois nombres", 0.15, (h) => `26.12.2026 ${h.parmi(["5", "6"])}${h.chiffres(3)} ${quatre(h, 2).join(" ")} ${h.chiffres(2)}`],
    ["une colonne, une ligne par nombre", 0.15, (h) => ["1003", `4${h.chiffres(3)}`, ...quatre(h, 3)].join("\n")],
    ["une colonne, à la façon de Windows", 0.15, (h) => ["1003", `4${h.chiffres(3)}`, ...quatre(h, 3)].join("\r\n")],
    ["une ligne d'un tableau", 0.15, (h) => ["1003", `4${h.chiffres(3)}`, ...quatre(h, 3)].join("\t")],
    ["une longue liste de quantités", 0.25, (h) => Array.from({ length: 10 }, () => 100 + h.entier(9900)).join(" ")],
    ["une longue liste de codes à tirets", 0.28, (h) => quatre(h, 8 + h.entier(5)).join("-")],
    ["une longue liste de codes à points", 0.28, (h) => quatre(h, 8 + h.entier(5)).join(".")],
    ["des coordonnées", 0.15, (h) => `Lots 2026 4${h.chiffres(3)}.${h.chiffres(4)} ${quatre(h, 2).join(".")}`],
    ["la fin d'une empreinte et des nombres", 0.02, (h) => `9f86d081ab${h.chiffres(1)}a4${h.chiffres(3)} ${quatre(h, 3).join(" ")}`],
  ])("au hasard : %s", (_, auPlus, ecrire) => {
    const h = hasard(14);
    let lues = 0;
    for (let i = 0; i < 1_500; i++) if (raisons(ecrire(h)).includes("carte")) lues++;
    expect(lues / 1_500).toBeLessThan(auPlus);
  });
});

/** Les groupes du compte, comme les écrivent les banques du pays ou d'après les champs du registre. */
const NATIONAUX: [pays: string, longueurs: number[], compte: (h: Hasard) => string][] = [
  ["FR", [5, 5, 11, 2], (h) => `${h.chiffres(17)}${h.parmi(["M", "7", "Q"])}${h.chiffres(5)}`],
  ["MC", [5, 5, 11, 2], (h) => h.chiffres(23)],
  ["IT", [1, 5, 5, 12], (h) => `${h.parmi(["X", "A", "Q"])}${h.chiffres(22)}`],
  ["SM", [1, 5, 5, 12], (h) => `U${h.chiffres(22)}`],
  ["ES", [4, 4, 2, 10], (h) => h.chiffres(20)],
  ["PT", [4, 4, 11, 2], (h) => h.chiffres(21)],
  ["BE", [3, 7, 2], (h) => h.chiffres(12)],
  ["CH", [5, 12], (h) => h.chiffres(17)],
  ["LI", [5, 12], (h) => h.chiffres(17)],
  ["DE", [8, 10], (h) => h.chiffres(18)],
  ["AT", [5, 11], (h) => h.chiffres(16)],
  ["LU", [3, 13], (h) => h.chiffres(16)],
  ["GB", [4, 6, 8], (h) => `${h.parmi(["NWBK", "BARC", "LOYD"])}${h.chiffres(14)}`],
  ["GB", [4, 2, 2, 2, 8], (h) => `${h.parmi(["NWBK", "BARC", "LOYD"])}${h.chiffres(14)}`],
  ["GB", [4, 2, 2, 2, 4, 4], (h) => `${h.parmi(["NWBK", "BARC", "LOYD"])}${h.chiffres(14)}`],
  ["IE", [4, 6, 8], (h) => `AIBK${h.chiffres(14)}`],
];

/** Les exemples du registre des IBAN (ISO 13616), un par pays : des numéros publiés, sans compte derrière eux. */
const REGISTRE = (
  "AD1200012030200359100100 AE070331234567890123456 AL47212110090000000235698741 AT611904300234573201 " +
  "AZ21NABZ00000000137010001944 BA391290079401028494 BE68539007547034 BG80BNBG96611020345678 BH67BMAG00001299123456 " +
  "BI4210000100010000332045181 BR1800360305000010009795493C1 BY13NBRB3600900000002Z00AB00 CH9300762011623852957 " +
  "CR05015202001026284066 CY17002001280000001200527600 CZ6508000000192000145399 DE89370400440532013000 " +
  "DJ2100010000000154000100186 DK5000400440116243 DO28BAGR00000001212453611324 EE382200221020145685 " +
  "EG380019000500000000263180002 ES9121000418450200051332 FI2112345600000785 FK88SC123456789012 FO6264600001631634 " +
  "FR1420041010050500013M02606 GB29NWBK60161331926819 GE29NB0000000101904917 GI75NWBK000000007099453 GL8964710001000206 " +
  "GR1601101250000000012300695 GT82TRAJ01020000001210029690 HN88CABF00000000000250005469 HR1210010051863000160 " +
  "HU42117730161111101800000000 IE29AIBK93115212345678 IL620108000000099999999 IQ98NBIQ850123456789012 " +
  "IS140159260076545510730339 IT60X0542811101000000123456 JO94CBJO0010000000000131000302 KW81CBKU0000000000001234560101 " +
  "KZ86125KZT5004100100 LB62099900000001001901229114 LC55HEMM000100010012001200023015 LI21088100002324013AA " +
  "LT121000011101001000 LU280019400644750000 LV80BANK0000435195001 LY83002048000020100120361 " +
  "MC5811222000010123456789030 MD24AG000225100013104168 ME25505000012345678951 MK07250120000058984 MN121234123456789123 " +
  "MR1300020001010000123456753 MT84MALT011000012345MTLCAST001S MU17BOMM0101101030300200000MUR " +
  "NI45BAPR00000013000003558124 NL91ABNA0417164300 NO9386011117947 OM810180000001299123456 PK36SCBL0000001123456702 " +
  "PL61109010140000071219812874 PS92PALS000000000400123456702 PT50000201231234567890154 QA58DOHB00001234567890ABCDEFG " +
  "RO49AAAA1B31007593840000 RS35260005601001611379 RU0304452522540817810538091310419 SA0380000000608010167519 " +
  "SC18SSCB11010000000000001497USD SD2129010501234001 SE4550000000058398257466 SI56263300012039086 " +
  "SK3112000000198742637541 SM86U0322509800000000270100 SO211000001001000100141 ST23000100010051845310146 " +
  "SV62CENR00000000000000700025 TL380080012345678910157 TN5910006035183598478831 TR330006100519786457841326 " +
  "UA213223130000026007233566001 VA59001123000012345678 VG96VPVG0000012345678901 XK051212012345678906 " +
  "YE15CBYE0001018861234567891234"
).split(" ");

describe("un IBAN dans les groupes de son pays", () => {
  it.each([
    "FR14 20041 01005 0500013M026 06",
    "FR76 30006 00001 12345678901 89",
    "IT60 X 05428 11101 000000123456",
    "IT60X 05428 11101 000000123456",
    "ES91 2100 0418 45 0200051332",
    "BE68 539-0075470-34",
    "GB29 NWBK 601613 31926819",
    "GB29 NWBK 60-16-13 31926819",
    "GB29 NWBK 60-16-13 3192 6819",
    "GB29 NWBK 601613 3192 6819",
    "IE29 AIBK 931152 12345678",
    "fr14-20041-01005-0500013m026-06",
  ])("%s", (t) => {
    for (const x of [t, `Compte ${t}, merci`, `26.12.2026 ${t} 45.20`, enJson(`Bonjour\n${t}`)]) expect(raisons(x), x).toContain("iban");
  });

  it("au hasard : quatorze pays, chaque signe entre les groupes, et la clé qui décide", () => {
    const h = hasard(12);
    for (let i = 0; i < 4_000; i++) {
      const [pays, longueurs, compte] = NATIONAUX[i % NATIONAUX.length];
      const s = iban(pays, compte(h));
      const signe = h.parmi([" ", "-", ".", "\u00a0"]);
      const ecrire = (x: string) => [x.slice(0, 4), ...groupes(x.slice(4), longueurs)].join(signe);
      expect(raisons(`Compte ${ecrire(s)}${h.parmi(["", ".", " merci", "\n1003 Lausanne"])}`), ecrire(s)).toContain("iban");
      // La même écriture, une clé fausse : ce n'est pas un IBAN.
      const faux = `${pays}${String((Number(s.slice(2, 4)) % 97) + 2).padStart(2, "0")}${s.slice(4)}`;
      expect(raisons(ecrire(faux)), ecrire(faux)).not.toContain("iban");
    }
  });

  it("chaque pays du registre se lit dans son format exact, d'un trait ou par quatre", () => {
    expect(REGISTRE.length).toBe(89);
    for (const s of REGISTRE) for (const t of [s, s.match(/.{1,4}/g)!.join(" "), s.toLowerCase()]) expect(raisons(`IBAN ${t}`), t).toContain("iban");
  });

  it("un ancien format du registre, ou l'un des deux du Burkina Faso, se lit aussi, à sa longueur exacte", () => {
    const h = hasard(15);
    for (const [pays, lettres, chiffres] of [["CR", "", 17], ["EG", "", 23], ["BI", "", 12], ["NI", "BAMC", 24], ["BF", "BF", 22], ["BF", "BF", 21]] as const)
      for (let i = 0; i < 20; i++) {
        const s = iban(pays, lettres + h.chiffres(chiffres));
        for (const t of [s, s.match(/.{1,4}/g)!.join(" ")]) expect(raisons(`IBAN ${t}`), t).toContain("iban");
        const court = iban(pays, lettres + h.chiffres(chiffres - 2));
        expect(raisons(court), court).not.toContain("iban");
      }
  });

  it("un pays du registre dans un autre format que le sien n'est pas un IBAN ; un pays hors du registre garde la forme générale", () => {
    // La clé tombe juste, mais des chiffres manquent ou sont en trop, ou un chiffre tient la place d'une lettre.
    for (const [pays, compte] of [["FR", "2004101005050001306"], ["CH", "0076201162385"], ["CH", "007620116238529571234"], ["NO", "860111179471234"], ["GB", "123460161331926819"], ["NL", "91640417164300"]])
      expect(raisons(iban(pays, compte)), pays).not.toContain("iban");
    for (const [pays, compte] of [["MA", "011519000001205000534921"], ["SN", "K00100152000025690007542"], ["DZ", "04000174401001050486"]]) expect(raisons(iban(pays, compte)), pays).toContain("iban");
  });

  it("des références de facture, une par ligne, n'en font pas un", () => {
    const h = hasard(13);
    for (let i = 0; i < 1_500; i++) {
      const pays = h.parmi(["FR", "IT", "ES", "GB", "NL"]);
      const t = Array.from({ length: 5 }, () => `${pays}26-${h.chiffres(4)}-${h.chiffres(4)}`).join("\n");
      expect(raisons(t), t).not.toContain("iban");
    }
  });
});

describe("à la passerelle", () => {
  beforeEach(viderJournaux);

  const requete = (contenu: string): RequeteModele => ({
    titulaire: "t_essai_cartes_apres_nombre",
    tache: `tache-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are the user's personal AI clone.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu }] as Message["blocs"] }],
    connus: [],
    langue: "fr",
  });
  /** Ce qui est parti chez les modèles maison, ou au dehors. */
  const parti = async (maison: boolean) => (await journal()).filter((x) => (x.hote === "maison.exemple") === maison).map((x) => x.corps).join("\n");

  it.each([
    ["carte", "26.12.2026 4111 1111 1111 1111 MIGROS LAUSANNE -45.20", "4111 1111 1111 1111"],
    ["iban", "Virement vers FR14 20041 01005 0500013M026 06", "0500013M026"],
    ["iban", "Bonifico IT60 X 05428 11101 000000123456", "000000123456"],
  ])("un résultat d'outil avec un numéro (%s) reste sur les modèles maison, et le numéro ne part pas", async (raison, texte, numero) => {
    expect(await env.PASSERELLE.generer(requete(JSON.stringify([{ texte }])))).toMatchObject({ route: "maison", classe: "A", motif: `classe-A:${raison}` });
    expect(await parti(true)).toContain(numero);
    expect(await parti(false)).toBe("");
  });

  it("le même relevé sans numéro de carte part au bon modèle", async () => {
    expect(await env.PASSERELLE.generer(requete(JSON.stringify([{ texte: "26.12.2026 MIGROS LAUSANNE -45.20" }])))).toMatchObject({ route: "exterieur" });
    expect(await parti(false)).toContain("MIGROS LAUSANNE");
  });
});

it("de très longs textes de nombres se lisent sans que le temps s'emballe", () => {
  // Une borne large : seul un temps qui croîtrait plus vite que le texte la dépasse, même sur une machine chargée.
  for (const motif of ["1 ", "4000 ", "4000 000000 ", "FR14 20041 ", "20261226 4111 1111 "]) {
    const t = `215b00ef-b8df-4eef-9ada-043218944173 ${motif.repeat(Math.ceil(400_000 / motif.length))}x`;
    const debut = Date.now();
    raisons(t);
    expect(Date.now() - debut, motif).toBeLessThan(30_000);
  }
}, 200_000);
