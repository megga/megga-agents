// Un IBAN ou une carte collé à un mot (passerelle/src/classes.ts) : par « _ », par un signe encodé dans une adresse (« %2F »), ou sans
// aucun signe. Il est lu comme s'il était seul. Les identifiants, les adresses et les noms de fichiers gardent leur classe.
//
// Tous les numéros sont inventés, leur clé calculée, ou sont des numéros d'essai publiés : aucun compte réel.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { RequeteModele } from "../commun/modele";
import { classer, contientA, contientFormatA } from "../passerelle/src/classes";
import { lisible } from "../passerelle/src/pseudonymes";
import type { Magasin } from "../src/titulaire/magasin";
import { filtre } from "../src/titulaire/tiers";
import { dans, inscrire, viderJournaux } from "./c3-outils";

/** Le classement d'un résultat d'outil, comme la passerelle le fait : tel quel, et sans ses échappements. */
const classement = (t: string) => classer([t], true, [], [lisible(t)]);
const B = { classe: "B", raisons: [] };

/** Un générateur à graine fixe : les mêmes tirages à chaque passage. */
function hasard(graine: number) {
  let etat = graine;
  const mot = () => {
    etat = (etat + 0x6d2b79f5) | 0;
    let x = Math.imul(etat ^ (etat >>> 15), 1 | etat);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return (x ^ (x >>> 14)) >>> 0;
  };
  const de = (signes: string, n: number) => Array.from({ length: n }, () => signes[mot() % signes.length]).join("");
  return { entier: (n: number) => mot() % n, de, chiffres: (n: number) => de("0123456789", n), hexa: (n: number) => de("0123456789abcdef", n) };
}

const somme = (s: string) => [...s].reverse().reduce((n, c, i) => n + (i % 2 ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][Number(c)] : Number(c)), 0);
/** Un numéro dont la clé de Luhn tombe juste. */
const avecCle = (debut: string) => `${debut}${(10 - (somme(`${debut}0`) % 10)) % 10}`;
const parQuatre = (s: string, signe: string) => s.match(/.{1,4}/g)!.join(signe);
const enTrois = (s: string, signe: string) => [s.slice(0, 4), s.slice(4, 10), s.slice(10)].join(signe);

/** Ce qui touche le numéro, devant et derrière. */
const COLLAGES: [string, string, string][] = [
  ["« _ » devant", "ref_", ""],
  ["« _ » derrière", "", "_ref"],
  ["« _ » des deux côtés, un nombre à côté", "facture_2026_", "_12.pdf"],
  ["« %2F » devant", "ref%2F", ""],
  ["« %2f » devant et « %3F » derrière", "https://a.exemple.test/r?u=https%3a%2f%2fb.exemple.test%2f", "%3Fvue%3D1"],
  ["« %3D » devant", "compte%3D", "%26vue%3D1"],
  ["une espace encodée devant", "pour%20", "%20merci"],
  ["un signe encodé deux fois", "ref%252F", "%252Fvue"],
  ["un mot devant", "ref", ""],
  ["un mot en majuscules devant", "IBAN", ""],
  ["un mot derrière", "", "merci"],
  ["une devise derrière", "", "CHF"],
  ["un mot de chaque côté", "ref", "pour"],
  ["un mot et une année devant", "Facture2026x", ""],
];

/**
 * Un IBAN de chaque pays, au format de son registre : une partie mixte commence par une lettre après des chiffres, par un
 * chiffre après des lettres, et finit par une lettre : sa place et sa longueur comptent.
 */
const IBANS = `
  AD8548452457MQJNCQMSCL0Q AE977761332536443803248 AL8135738984UT0B88YILBCU2D6B AT874140458470902082
  AZ81ZXCW62DLFMR4BKHGI1BSQKGT BA443920872028748939 BE82792427042713 BG71OLNR733835RP28O3JY BH19KROB42YI4T9LN3QUVY
  BI7983911170676163245650771 BR4560045996619577568520061L7 BY39ROZP6347S7C3ZJDTFRIG6ACC CH2756488A1XC1UET2LGE
  CR62088548385814990058 CY6791816554BLCGCU3JB4W2JNNZ CZ4476934476223934428639 DE59481467097720293372
  DJ7413877161780178658656919 DK8275697724033817 DO11IM2W54780990707946536192 EE687152606633752641
  EG341593891479778727705832765 ES6260359809047314621889 FI7693077875813493 FK05QT155033354477 FO6425435423865705
  FR263212502775UHHTKS2JTWB29 GB14BEMU00015119390695 GE55NK3234316823002592 GI68XAIY2JXYSUMYH37S5LZ GL2236178006467838
  GR124337589SC7AXPNPAVHU3D1B GT66AGFFWV5114KCCC4KL5BCJG1S HN81NSIS40840190127020556279 HR3851771308948239279
  HU80214292127201143982947770 IE19HEYE83063729442223 IL062864970471759606958 IQ79RWBQ593631069933408
  IS675295786813343247992515 IT06Z1060208312PXHY1DAT783D JO42GRML3324FQ1X0IZH8LS1AUM37D KW67DNQF4UAL479ZSM3K264DAZO9OR
  KZ06808E4T652ZDWT6KZ LB397977KDLD5QY7W2K3GPROHMOY LC66HIFA9OYBNP9N37FYGDFSQH0STNIQ LI5610234LZ20YR38NNJN
  LT929814222846381970 LU07146IA4II6R8714EN LV14FRFT87WG3FKO3NJ0Z LY58117146227718044976927 MC869061544448BCZ56QV8D7T15
  MD24DYI7VX6C3BX4I7IHLXCV ME56898099530976707342 MK85867VHI1DSBI0U99 MN673028687957944702 MR3111660810038680227780114
  MT94FKCD89001NRFG8DSKSG3FU413DY MU52HMFH7047638415527696046VBF NI12AYLG82816535788470931975 NL25YEKS5698756946
  NO8348985416131 OM42406P3SYZSO7APCS0S2J PK35SVZR2PRYX4UZLJLRY07H PL07769878446163866850452647 PS82GVIQ98VA3NEH3J7C4M5G37YTM
  PT09746800361144461659225 QA32OTWL0KBDRXIJG6FSPEVBKA8RV RO50GMSA645Z47HMZKS3ORTY RS14968708699953100163
  RU6820919933827622KCCM1VT9LN1CGVN SA7159SVWO1Q1WARUHB8NGZG SC68HEWS44666807193171557049CXL SD2921250239099311
  SE4319584070208387942702 SI80236461186541507 SK2592278499399350156924 SM75C5932491795DJB3XNFJASNR SO225336331405372305297
  ST70866956080317136976887 SV34FFBY49168746753519886697 TL661705475861700954320 TN1444994259601183867446
  TR50366084UJQPGD90RQAY70ZS UA23464621C0AA3R0MYQXJ554WRBE VA08017842845185514078 VG46OAMC2411517659166740
  XK118444341965360761 YE91HGOD8574TWQBGV0FG9AHZYX84L AO03116035299585443619579 BF65ON1995162766398805803342
  BJ31OH0070234579072341148037 CF3904674899423684056526186 CG6239591361518689822220595 CI47WB0127041059199123921973
  CM9044820688639383847228156 CV13057735234215848086929 DZ082341059235196021923685 GA2760887196044555763824594
  GQ4893973086285132113401474 GW24MX5140867079178027855 IR338768847270915428735370 KM4986158407937062057705176
  MA14168895007675973607374766 MG1004122250791233349670863 ML70ND9157324961267620400417 MZ86974359066582004278453
  NE54AZ1911032557417855678195 SN09XE2543277820333575088425 TD8635227554576193286642596 TG98SH1720700999664850718620
`
  .trim()
  .split(/\s+/);

/** Les groupes du compte après les quatre premiers signes, là où il s'écrit aussi comme avant l'IBAN. */
const GROUPES: Record<string, number[]> = { FR: [5, 5, 11, 2], MC: [5, 5, 11, 2], IT: [1, 5, 5, 12], SM: [1, 5, 5, 12], ES: [4, 4, 2, 10], PT: [4, 4, 11, 2], BE: [3, 7, 2], CH: [5, 12], LI: [5, 12], AT: [5, 11], LU: [3, 13], GB: [4, 6, 8], IE: [4, 2, 2, 2, 8] };
function enGroupes(v: string, signe: string) {
  let fin = 4;
  return [v.slice(0, 4), ...GROUPES[v.slice(0, 2)].map((n) => v.slice(fin, (fin += n)))].join(signe);
}

describe("un IBAN collé à un mot est de classe A", () => {
  for (const [nom, devant, derriere] of COLLAGES)
    it(nom, () => {
      for (const v of ["BE68539007547034", "CH2756488A1XC1UET2LGE", "FR263212502775UHHTKS2JTWB29", "DE59481467097720293372", "GB14BEMU00015119390695"])
        for (const e of [v, v.toLowerCase(), ...[" ", "-", "."].map((s) => parQuatre(v, s))]) {
          const t = `Voir ${devant}${e}${derriere} dès demain`;
          expect(classement(t).raisons, t).toContain("iban");
        }
    });

  it("de chaque pays", () => {
    expect(new Set(IBANS.map((v) => v.slice(0, 2))).size).toBe(111);
    // Le Burkina Faso a aussi une écriture plus courte ; en Afrique de l'Ouest, le code de la banque commence par une ou deux lettres.
    for (const v of [...IBANS, "BF30BF492500435597333491121", "SN79B00473182002651903744826", "CI44B00473182002651903744826", "NE54B00473182002651903744826", "TG91B00473182002651903744826"]) for (const t of [`ref_${v}`, `ref%2F${v}`, `ref${parQuatre(v, " ")}pour`]) expect(classement(t).raisons, t).toContain("iban");
  });

  it("ses groupes séparés par des espaces encodées", () => {
    for (const t of ["compte=BE68%205390%200754%207034", "https://a.exemple.test/?q=refBE68%205390%200754%207034%20merci", "q=BE68%C2%A05390%C2%A00754%C2%A07034", "compte%0D%0ABE68%E2%80%AF5390%E2%80%AF0754%E2%80%AF7034"]) expect(classement(t).raisons, t).toContain("iban");
  });

  it("dans les groupes de son pays", () => {
    const nationaux = IBANS.filter((v) => v.slice(0, 2) in GROUPES);
    expect(nationaux).toHaveLength(13);
    for (const v of nationaux)
      for (const [, devant, derriere] of COLLAGES)
        for (const signe of [" ", "-", "."]) {
          const e = enGroupes(v, signe);
          for (const x of [e, e.toLowerCase()]) expect(classement(`Voir ${devant}${x}${derriere} dès demain`).raisons, devant + x + derriere).toContain("iban");
        }
    // Ses espaces ou ses tirets encodés, ou un nombre qui touche sa fin.
    for (const v of nationaux) for (const t of [enGroupes(v, "%20"), enGroupes(v, "%252D"), `${enGroupes(v, " ")}17`, `ref_${enGroupes(v, "-")}2026`]) expect(classement(t).raisons, t).toContain("iban");
    const t = `ref_${enGroupes("BE68539007547034", " ")}`;
    expect([contientA(t), contientFormatA(t), classement(`279ff18e-fe32-4b44-80af-4ac5331ce062_${t}`).raisons]).toEqual([true, true, ["iban"]]);
  });

  it("dans les groupes de son pays, seulement avec sa clé, son format, une seule casse et deux signes au moins", () => {
    for (const t of [
      "ref_BE68 539 0075470 35", // la clé est fausse
      "ref_BE72 A39 0075470 34", // une lettre à la place d'un chiffre, la clé juste
      "ref_Be68 539 0075470 34",
      "OrderLU11202-6032003461234", // la référence d'une commande, faite d'une date et d'une heure
      "OrderFR26-10282-2952",
    ])
      expect(classement(t), t).toEqual(B);
  });

  it("suivi de n'importe quels chiffres, quand le mot « iban » le nomme", () => {
    for (const v of ["LU973965625432210032", "BE68539007547034"])
      for (const devant of ["IBAN ", "iban=", "Iban : ", '"iban":"', "client_iban_", "iban%3D", "IBAN"]) for (const suite of ["17", "2", "20263"]) expect(classement(devant + v + suite).raisons, devant + v + suite).toContain("iban");
    // Sans ce mot juste devant, la référence d'une commande garde sa lecture.
    for (const t of ["Kliban NO20260320034612", "iban, lot NO20260320034612", "iban NO20260320034622"]) expect(classement(t), t).toEqual(B);
  });

  it("après un « % » du texte, que rien n'encode", () => {
    for (const t of ["remise 100%BE68539007547034_x", "100%DE89370400440532013000_x", "remise 100%BE68 539 0075470 34_x"]) expect(classement(t).raisons, t).toContain("iban");
  });

  it("à côté d'un UUID, et dans toutes les lectures du texte", () => {
    const u = "279ff18e-fe32-4b44-80af-4ac5331ce062";
    for (const t of [`${u}_BE68539007547034`, `${u}%2FBE68539007547034`, `ref_BE68539007547034_${u}`, `ref_ＢＥ６８５３９００７５４７０３４`, `ref_BE68\u200b539007547034`, `ref_BE68\t5390\t0754\t7034`]) expect(classement(t).raisons, t).toContain("iban");
    for (const t of ["ref_BE68 5390 0754 7034 250 CHF", "ref_be68-5390-0754-7034 2026", "ref_BE68539007547034.2026"]) expect(classement(t).raisons, t).toContain("iban");
    for (const t of ["ref_BE68539007547034", "refBE68 5390 0754 7034"]) expect([contientA(t), contientFormatA(t)], t).toEqual([true, true]);
  });

  it("en groupes de quatre, même quand un montant ou une année le touche", () => {
    for (const t of ["IBAN CH56 0483 5012 3456 7800 91'250.00", "IBAN BE68 5390 0754 70342026", "releve-CH56-0483-5012-3456-7800-91250.pdf", "ref_be68.5390.0754.70342026", "ref_be68.5390.0754.70349", "ref_GB14-BEMU-0001-5119-3906-959"]) expect(classement(t).raisons, t).toContain("iban");
  });

  it("d'un trait, même quand un montant ou une date le touche", () => {
    for (const v of ["BE68539007547034", "ch5604835012345678009"])
      for (const suite of ["1250.00", "7,50 EUR", "91'250.00", "1 250,00", "1.250,00", "2026", "1998", "20261231.pdf", "31.12.2026", "31/12/2026", "01-02-2026"]) expect(classement(`ref_${v}${suite}`).raisons, v + suite).toContain("iban");
    // La référence d'une commande, faite d'une date et d'une heure, garde sa lecture.
    for (const suite of ["2", "2345", "20263", "20261331", "202612311", "1250.001", "31/13/2026", "32/12/2026", "31/12/20261", "31/12-2026"]) expect(classement(`OrderNO2026032003461${suite}`), suite).toEqual(B);
    expect(classement("OrderNO20-20260320034612")).toEqual(B);
  });

  it("après un autre dont la clé est fausse", () => {
    expect(classement("ref_BE68539007547035 ref_BE68539007547034").raisons).toEqual(["iban"]);
  });

  it("seulement au format de son pays, avec sa clé, dans une seule casse", () => {
    for (const t of [
      "ref_BE68539007547035", // la clé est fausse
      "ref_BE6853900754703", // trop court
      "ref_ZZ68539007547034", // aucun pays
      "ref_ZZ80539007547034", // aucun pays, la clé juste
      "ref_BE72A39007547034", // une lettre à la place d'un chiffre, la clé juste
      "ref_Be68539007547034", // un jeton mêle les casses, un IBAN non
      "ref_gB14bEMU00015119390695",
      "BE475390075470341230", // trop long pour la Belgique
    ])
      expect(classement(t), t).toEqual(B);
    // Une lettre à la première place des chiffres qui suivent une partie mixte, la clé juste.
    for (const t of ["ref_BY62YEXXJ001TEFUWYXUKLIEPRRH", "ref_DO81VODNZ2736698828135121234", "ref_FR770120862472UGXERGONDCYB6", "ref_MC646320057671SPFMVXYCRATL8", "ref_MK83487QPBNKXQQXCA8", "ref_BF54BVS848906394361918583188", "ref_BJ79UTA276918372599055783128", "ref_GW56XJR962428864485669875", "ref_ML92JNT485149482388545859708"])
      expect(classement(t), t).toEqual(B);
  });
});

/** Le début de chaque réseau, sans la clé : Visa, Mastercard, Mir, American Express, Discover, UnionPay, JCB, Diners Club, Maestro, UATP, Troy, NAPAS, RuPay, Ouzbékistan. */
const CARTES = ["411111111111111", "422222222222", "411111111111111111", "555555555555444", "222300312200322", "220012345678901", "37828224631000", "34343434343434", "601111111111111", "620000000000000", "620000000000000000", "353011133330000", "3056930902590", "3622720627166", "675964982643845", "67596498264384512", "10012345678901", "979203039444079", "970412345678901", "810012345678901", "860012345678901", "644511111111111", "220012345678901234"].map(avecCle);

describe("une carte collée à un mot est de classe A", () => {
  for (const [nom, devant, derriere] of COLLAGES)
    it(nom, () => {
      for (const v of CARTES)
        for (const e of [v, ...[" ", "-", "."].map((s) => (v.length === 14 || v.length === 15 ? enTrois(v, s) : parQuatre(v, s)))]) {
          const t = `Voir ${devant}${e}${derriere} dès demain`;
          expect(classement(t).raisons, t).toContain("carte");
        }
    });

  it("suivie de son code ou de sa date, ou à côté d'une autre", () => {
    for (const t of [
      "ref4111 1111 1111 1111 123",
      "ref_4111-1111-1111-1111 12/28",
      "carte4111111111111111exp1228",
      "4111111111111111_1228",
      "41791234567_4111111111111111",
      "20261226184512_4111111111111111",
      "4111111111111111_1766770000000",
      "20261226184512000123_4111111111111111",
      "4111111111111111_20261226184512000123",
      "4111111111111111_5555555555554444",
      "ref_378282246310005_4111111111111111",
      "card4111111111111111CAD",
      "carte=4111%201111%201111%201111",
      "%34111111111111111", // le premier chiffre encodé, lui aussi
      "411111111111111%31", // le dernier
      "279ff18e-fe32-4b44-80af-4ac5331ce062_4111111111111111",
      "279ff18efe324b44a123456789012345_4111111111111111", // un UUID sans ses tirets
    ])
      expect(classement(t).raisons, t).toContain("carte");
    for (const t of ["ref_4111111111111111", "ref%2F4111111111111111"]) expect([contientA(t), contientFormatA(t)], t).toEqual([true, true]);
  });

  it("après un signe encodé hors de l'ASCII, ou un « % » du texte", () => {
    for (const devant of ["%0A", "%0D%0A", "%09", "%250A", "2026%0A", "n%C2%B0", "caf%C3%A9", "remise%20100%"])
      for (const e of ["4111111111111111", "4111%201111%201111%201111", "4111%C2%A01111%C2%A01111%C2%A01111", "4111%E2%80%AF1111%E2%80%AF1111%E2%80%AF1111", "4111%250A1111%250A1111%250A1111", "4111%25201111%25201111%25201111"]) {
        const t = `carte%20${devant}${e}_x`;
        expect(classement(t).raisons, t).toContain("carte");
      }
    // Les deux chiffres qui suivent « % » sont ici ceux de la carte.
    for (const t of ["remise 100%3530111333300000_x", "remise 100%5555555555554444_x", "remise 100 %4012888888881881CHF", "remise 100%6011111111111117_x", "remise 100%2223003122003222_x", "remise 100%9792030394440796_x", "remise%20100%4012%208888%208888%201881"]) expect(classement(t).raisons, t).toContain("carte");
  });

  it("à côté de quelques lettres et chiffres, d'une date ou d'un horodatage", () => {
    for (const t of [
      "4111111111111111CAD50",
      "4111111111111111dec28",
      "4111111111111111dec2027",
      "B2B4111111111111111",
      "facture.2026.4111111111111111_recto.pdf",
      "26.12.4111111111111111_x",
      "3.1.4111111111111111_x",
      "12.4111111111111111_x",
      "4111111111111111AED250",
      "contact_4111111111111111",
      "card_received_4111111111111111",
      "amount_received_5555555555554444",
      "received_378282246310005",
      "received_4111111111111111.pdf",
      "card_received_4111111111111111.jpeg",
      "received_4111111111111111.gifs",
      "received_4111111111111111.pdf, photo (1).jpg",
      "received_4222222222222.jpeg",
      "received_30569309025904.jpeg",
      "received_411111111111111118.jpeg",
      "received_4111 1111 1111 1111.jpeg",
      "ref_4111111111111111 received_|.jpg",
      "received_|.png 4111111111111111CHF",
      "carte_30804398305093",
      "card_number%3D30804398305093",
      "cardNo_30804398305093",
      "card_nr_30804398305093",
      "carte_num_30804398305093",
      "carte-numero_30804398305093",
      "cardNumber%3A4539237165207",
      "PAN%2F4539237165207",
      "carte=%2B4539237165207",
      `card=%2B${avecCle("491511234567")}`,
      `card=%2B${avecCle("440770090010")}`,
      "%2B4404111111111117",
      // Un téléphone commence par son « + », et aucune lettre ne le touche.
      `ref_${avecCle("440770090010")}`,
      `ref%2B${avecCle("440770090010")}`,
      "r4111111111111111",
      "carte=%2B4111111111111111",
      "siret_4111111111111111",
      "siret_3056 930902 5904",
      "backup_20261226184512123_4111111111111111.csv",
      "4111111111111111_20261226184512123",
      "1766770000000000_4111111111111111",
      "4111111111111111_1766770000123000",
      // Des tirets posés à moitié ne font pas un UUID.
      "ref_4111111111111111-2026-202612261234",
    ])
      expect(classement(t).raisons, t).toContain("carte");
    expect(classement("ref_BE82792427042713-2026-202612261234").raisons).toContain("iban");
    // Un UUID à qui il manque un tiret ne cache pas la carte qui le suit, et deux cartes liées par un tiret n'en font pas un.
    for (const t of ["279ff18e-fe32-4b444a80-123456789012 4111 1111 1111 1111", "4111111111111111-5555555555554444"]) expect(classement(t).raisons, t).toContain("carte");
  });

  it("après un nombre qu'une tabulation ou une fin de ligne en sépare", () => {
    // La dernière lecture réunit les deux en un seul nombre : la carte se trouve dans les lectures qui la précèdent.
    for (const signe of ["\t", "\n"])
      for (const carte of ["4111 1111 1111 1111", "41111111 11111111"]) {
        const t = `123456${signe}${carte}`;
        expect([classement(t).raisons, contientA(t)], t).toEqual([["carte"], true]);
      }
  });

  it("après une date, un signe sans largeur dans la carte ou juste après elle", () => {
    // Le premier texte se lit sans son signe invisible, le second avec : sans lui, les deux nombres se touchent.
    for (const t of ["26.12.2026 4111 11\u200b11 1111 1111", "26.12.2026 4111 1111 1111 1111\u200b45"]) expect([classement(t).raisons, contientA(t)], t).toEqual([["carte"], true]);
  });

  it("seulement avec sa clé, son début, sa longueur et ses groupes", () => {
    for (const t of [
      "ref_4111111111111112", // la clé est fausse
      `ref_${avecCle("411111111111111111111")}`, // vingt-deux chiffres
      `ref_${avecCle("411111111111111111")}123pour`, // de même, les dix-neuf premiers ont la clé
      `ref_${avecCle("71111111111111")}`, // aucun réseau
      `ref_${avecCle("4111111111111")}`, // quatorze chiffres : aucune Visa
      "ref_41 11 11 11 11 11 11 11", // des quantités
      "ref_4111 11 1111 111111",
      "M4111.1111 1111.1111L", // le tracé d'une image
      "x4111 1111 1111, 1111",
    ])
      expect(classement(t), t).toEqual(B);
  });
});

describe("un identifiant, une adresse ou un nom de fichier garde sa classe", () => {
  /** Le premier tirage d'une forme dont les chiffres ont la clé d'une carte : le cas où une fausse alarme serait possible. */
  const alarmant: [string, string[]][] = [
    ["un horodatage", [`evt_${avecCle("176677000000")}`, `evt${avecCle("176677000000000")}`, `backup_${avecCle("2026122618451")}.zip`, `backup_${avecCle("2026122618451212")}.zip`, `FB_IMG_${avecCle("176677000000")}.jpg`]],
    ["un numéro d'entreprise, d'article ou d'appareil", [`SIRET${avecCle("5234567890001")}`, `siret_${avecCle("6234567890001")}`, ...["30", "36", "38", "39"].flatMap((d) => [`SIRET${avecCle(`${d}123456700`.padEnd(13, "1"))}`, `siret_${avecCle(`${d}123456700`.padEnd(13, "1"))}`, `siret%3D${avecCle(`${d}123456700`.padEnd(13, "1"))}`]), `ref_${avecCle("51234567890123")}`, "EAN5901234123457", `EAN${avecCle("590123412345")}`, `EAN${avecCle("400638133393")}`, `ean13_${avecCle("400638133393")}`, `gtin_${avecCle("3012345678901")}`, `gid%3A%2F%2Fboutique%2FOrder%2F${avecCle("551234567890")}`, `IMEI_${avecCle("35693803564380")}`]],
    ["une campagne, une photo ou une facture que rien ne nomme", [`Hiver_${avecCle("2385123456789012")}`, `ref_${avecCle("511728394051627384")}`, "4006381330060_1.jpg", "photo4006381330169.jpg", "39555245800071_facture_2026.pdf", "facture_36386112100095.pdf", `${avecCle("3815547650001")}CHF`]],
    ["l'horodatage d'un lien protégé par Outlook", ["https://eur01.safelinks.exemple.test/?url=https%3A%2F%2Fa.test&data=05%7C02%7C0%7C639338968451234567%7CUnknown", "export_639338968451234567.csv", `data=0%7C${avecCle("64012345678901234")}%7C`]],
    ["un SIRET ou un code-barres à côté d'un mot qui finit comme « carte »", ["discard_39555245800071", "ecarte_4006381330060", "carton_36386112100095"]],
    ["un téléphone dans une adresse", [`From=%2B${avecCle("436601234567")}`, `From=%2B${avecCle("491511234567")}`, `From=%2B${avecCle("440770090010")}`, `tel=%2B${avecCle("491511234568")}&nom=x`]],
    ["une photo ou une publication de réseau social", [`123456789_${avecCle("510234567890123")}_${avecCle("470012345678901234")}_n.jpg`, `${avecCle("10234567890123")}_${avecCle("54123456789012")}`, `${avecCle("54123456789012")}_${avecCle("10234567890123")}`, `received_${avecCle("410936303380687")}.jpeg`, `received_${avecCle("15104363303806")}.jpeg`, `received_${avecCle("3510436330380687")}.webp`, `Received_${avecCle("410936303380687")}.jpeg`, ...[".PNG", ".gif", ".mp4", " (1).jpeg", "%20(12).jpeg", "_1.jpeg", "-2.jpg", "-300x225.jpeg", "_1024x768.jpeg", "-scaled.jpeg"].map((fin) => `received_${avecCle("410936303380687")}${fin}`)]],
    ["un contact Google ou un brouillon Gmail", ["people/c4907182635409171233", "people%2Fc4907182635409171233", "r4907182635409171233", `people/c${avecCle("49071826354091712")}`]],
    ["un signe encodé devant un identifiant", [`p%${avecCle("234012345678901")}_a`, `id%3D%${avecCle("224012345678901")}_a`]],
    ["un produit de Google Shopping", [`shopify_FR_${avecCle("465209077781")}`, `shopify_FR_${avecCle("465209077787")}_${avecCle("3927305103580")}`, `shopify_CH_7123456789012_${avecCle("3927305103580")}`]],
    ["un compte publicitaire, de neuf à dix-sept chiffres", ["400638133393", "3012345678901", "10234567890123", "411728394051627", "4117283940516273", "5117283940516273"].flatMap((d) => [`act_${avecCle(d)}`, `/act_${avecCle(d)}/insights`, `%2Fact_${avecCle(d)}`])],
    ["un compte de réseau social ou un suivi de colis", [`user_${avecCle("10001234567890")}`, `colis_${avecCle("99123456789012345")}`, `1Z${avecCle("411728394051627")}`]],
    ["une empreinte", [`c3d4${avecCle("490718263540917")}b2e95f0a71cc48d2e6ab`, `${avecCle("490718263540917")}b2e95f0a71cc48d2e6ab00ff`, `9f8e7d6c5b4a392817ff${avecCle("490718263540917")}cafe`.toUpperCase(), `a1b${avecCle("490718263540917")}c4d5e`]],
    ["un UUID, même quand ses chiffres ont la clé d'une carte", ["279ff18e-4111-4111-8111-1110abcdefab", "ref_279ff18e-4111-4111-8111-1110abcdefab", "u=%252F279ff18e-4111-4111-8111-1110abcdefab", "u=%252F279f4111-4111-4111-8007-abcdefabcdef", "9da2f9c40bbe84938000563536b744d4", "01dabe98082758568333aadfc554fa66"]],
    ["deux identifiants liés", [`${avecCle("490718263540917")}_5102345678901230`, `${avecCle("490718263540917")}_${avecCle("712345678901234")}`, `${avecCle("490718263540917")}_${avecCle("71234567890123456")}`, `102345678901234_${avecCle("611728394051627")}`, `${avecCle("611728394051627")}_102345678901234`, `1234567890123456789_${avecCle("490718263540917")}`, `123456789_${avecCle("490718263540917")}_1234567890123456789_n.jpg`, `17841400123456789_${avecCle("490718263540917")}`, `1766770000123456_${avecCle("490718263540917")}`, ...["20261299184512123", "20261226994512123", "20261226189912123", "20261226184599123"].map((n) => `${n}_${avecCle("490718263540917")}`), `20269926184512123_${avecCle("490718263540917")}`]],
    ["un nombre à virgule", [`-3.${avecCle("490718263540917")}e-05`, `0.${avecCle("490718263540917")}f`, `0.${avecCle("6117283940516273")}_x`, `x:533.${avecCle("490718263540")}px`]],
  ];
  for (const [nom, textes] of alarmant)
    it(nom, () => {
      for (const t of textes) for (const x of [t, JSON.stringify([{ id: t }])]) expect(classement(x), x).toEqual(B);
    });

  it("un nombre que rien ne touche se lit comme avant", () => {
    // Une ligne de montants, avec ou sans adresse encodée à côté.
    const suite = "980 1310 760 4250 3100 1875 2644 540 1120 890";
    for (const t of [suite, `https://a.exemple.test/r?u=https%3A%2F%2Fb.exemple.test%2F ${suite}`]) expect(classement(t), t).toEqual(B);
  });

  it("sur 2 000 listes de vingt : presque aucune fausse alarme", () => {
    const h = hasard(20261226);
    const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    const jour = () => `2026${String(1 + h.entier(12)).padStart(2, "0")}${String(1 + h.entier(28)).padStart(2, "0")}`;
    const heure = () => [24, 60, 60].map((n) => String(h.entier(n)).padStart(2, "0")).join("");
    const formes: (() => string)[] = [
      () => h.hexa(40),
      () => h.hexa(64),
      () => `pi_3${h.de(BASE62, 23)}`,
      () => `https://a.exemple.test/r?u=https%3A%2F%2Fb.exemple.test%2F2026%2F12%2F${h.chiffres(10)}%3Fsuivi%3D${h.de(BASE62, 40)}`,
      () => `evt_${1_700_000_000_000 + h.entier(4e9) * 20}`,
      () => `IMG_${jour()}_${heure()}.jpg`,
      () => `Facture${h.chiffres(4)}_2026-12-26-${heure()}_client${h.chiffres(6)}.pdf`,
      () => `backup_${jour()}${heure()}${h.chiffres(3)}.zip`,
      () => `act_${1 + h.entier(9)}${h.chiffres(8 + h.entier(9))}`,
      () => `SIRET${avecCle(`${3 + h.entier(6)}${h.chiffres(12)}`)}`,
      () => `ean_${1 + h.entier(9)}${h.chiffres(12)}`,
      () => `user_1000${h.chiffres(11)}`,
      () => `Hiver_23${h.chiffres(15)}`,
      () => `people/c${1 + h.entier(8)}${h.chiffres(18)}`,
      () => `https://eur01.safelinks.exemple.test/?data=05%7C02%7C0%7C639${h.chiffres(15)}%7CUnknown`,
      () => `From=%2B4915${h.chiffres(9)}`,
      () => `${1 + h.entier(9)}${h.chiffres(8)}_${1 + h.entier(9)}${h.chiffres(15)}_${1 + h.entier(9)}${h.chiffres(18)}_n.jpg`,
      () => `OrderNO${jour()}${heure()}`,
      () => `shopify_FR_${4 + h.entier(5)}${h.chiffres(12)}_${39 + h.entier(8)}${h.chiffres(12)}`,
    ];
    // Une raison du vocabulaire (« HIV » dans un jeton) ne tient pas à cette lecture.
    const raisons = Array.from({ length: 2_000 }, (_, i) => classement(JSON.stringify(Array.from({ length: 20 }, () => ({ id: formes[i % formes.length]() }))))).flatMap((c) => c.raisons.filter((r) => r === "iban" || r === "carte"));
    expect(raisons.length).toBeLessThan(3);
  }, 60_000);
});

describe("à la passerelle et devant un outil tiers", () => {
  beforeEach(viderJournaux);

  const requete = (contenu: string): RequeteModele => ({
    titulaire: "t_essai_numeros_colles",
    tache: `tache-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are the user's personal AI clone.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu }] }],
    connus: [],
    langue: "fr",
  });

  it("la tâche reste sur les modèles maison", async () => {
    for (const [id, raison] of [
      ["ref_BE68539007547034", "iban"],
      ["ref%2F4111111111111111", "carte"],
    ])
      expect(await env.PASSERELLE.generer(requete(JSON.stringify([{ id }]))), id).toMatchObject({ route: "maison", classe: "A", motif: `classe-A:${raison}` });
    expect(await env.PASSERELLE.generer(requete(JSON.stringify([{ id: "evt_1766770000000" }])))).toMatchObject({ route: "exterieur" });
  });

  it("le numéro n'est pas envoyé à l'outil", async () => {
    const { titulaire } = await inscrire("numeros-colles@exemple.fr");
    const juger = (t: string) => dans(titulaire, (m) => filtre(m as unknown as Magasin, t));
    for (const note of ["ref_BE68539007547034", "refBE68 5390 0754 7034", "ref%2F4111111111111111"]) expect(await juger(JSON.stringify({ note })), note).toBe("refus");
    expect(await juger(JSON.stringify({ note: "evt_1766770000000" }))).not.toBe("refus");
  });
});

it("un long texte fait de débuts de numéros est lu en temps linéaire", () => {
  for (const t of ["BE68".repeat(60_000), "be68 5390 ".repeat(25_000), "%25".repeat(80_000), "x4111 1111 ".repeat(22_000), "ref_4111111111111111".slice(0, 19).repeat(12_000), "act_4111111111111111 ".repeat(12_000), "0.4111111111111111_".repeat(13_000), "%20".repeat(80_000), "1.2.3.4.".repeat(30_000)]) {
    const debut = Date.now();
    contientA(t);
    // Une borne large : une machine lente met près de deux secondes sur le plus long, une lecture au carré des minutes.
    expect(Date.now() - debut, t.slice(0, 20)).toBeLessThan(6000);
  }
}, 60_000);
