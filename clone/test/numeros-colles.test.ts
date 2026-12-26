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
    // Le Burkina Faso a aussi une écriture plus courte.
    for (const v of [...IBANS, "BF30BF492500435597333491121"]) for (const t of [`ref_${v}`, `ref%2F${v}`, `ref${parQuatre(v, " ")}pour`]) expect(classement(t).raisons, t).toContain("iban");
  });

  it("ses groupes séparés par des espaces encodées", () => {
    for (const t of ["compte=BE68%205390%200754%207034", "https://a.exemple.test/?q=refBE68%205390%200754%207034%20merci"]) expect(classement(t).raisons, t).toContain("iban");
  });

  it("à côté d'un UUID, et dans toutes les lectures du texte", () => {
    const u = "279ff18e-fe32-4b44-80af-4ac5331ce062";
    for (const t of [`${u}_BE68539007547034`, `${u}%2FBE68539007547034`, `ref_BE68539007547034_${u}`, `ref_ＢＥ６８５３９００７５４７０３４`, `ref_BE68\u200b539007547034`, `ref_BE68\t5390\t0754\t7034`]) expect(classement(t).raisons, t).toContain("iban");
    for (const t of ["ref_BE68539007547034", "refBE68 5390 0754 7034"]) expect([contientA(t), contientFormatA(t)], t).toEqual([true, true]);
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
      "BE475390075470341230", // trop long pour la Belgique, la clé juste
    ])
      expect(classement(t), t).toEqual(B);
    // Une lettre à la première place des chiffres qui suivent une partie mixte, la clé juste.
    for (const t of ["ref_BY62YEXXJ001TEFUWYXUKLIEPRRH", "ref_DO81VODNZ2736698828135121234", "ref_FR770120862472UGXERGONDCYB6", "ref_MC646320057671SPFMVXYCRATL8", "ref_MK83487QPBNKXQQXCA8", "ref_BF54BVS848906394361918583188", "ref_BJ79UTA276918372599055783128", "ref_GW56XJR962428864485669875", "ref_ML92JNT485149482388545859708"])
      expect(classement(t), t).toEqual(B);
  });
});

/** Le début de chaque réseau, sans la clé : Visa, Mastercard, Mir, American Express, Discover, UnionPay, JCB, Diners Club, Maestro, UATP, Troy, NAPAS, RuPay, Ouzbékistan. */
const CARTES = ["411111111111111", "422222222222", "411111111111111111", "555555555555444", "222300312200322", "220012345678901", "37828224631000", "34343434343434", "601111111111111", "620000000000000", "620000000000000000", "353011133330000", "3056930902590", "3622720627166", "675964982643845", "67596498264384512", "10012345678901", "979203039444079", "970412345678901", "810012345678901", "860012345678901"].map(avecCle);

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
      "card4111111111111111CAD",
      "carte=4111%201111%201111%201111",
      "%34111111111111111", // le premier chiffre encodé, lui aussi
      "411111111111111%31", // le dernier
      "279ff18e-fe32-4b44-80af-4ac5331ce062_4111111111111111",
    ])
      expect(classement(t).raisons, t).toContain("carte");
    for (const t of ["ref_4111111111111111", "ref%2F4111111111111111"]) expect([contientA(t), contientFormatA(t)], t).toEqual([true, true]);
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
      "x4111 1111 1111, 1111",
    ])
      expect(classement(t), t).toEqual(B);
  });
});

describe("un identifiant, une adresse ou un nom de fichier garde sa classe", () => {
  /** Le premier tirage d'une forme dont les chiffres ont la clé d'une carte : le cas où une fausse alarme serait possible. */
  const alarmant: [string, string[]][] = [
    ["un horodatage", [`evt_${avecCle("176677000000")}`, `evt${avecCle("176677000000000")}`, `backup_${avecCle("2026122618451")}.zip`, `backup_${avecCle("2026122618451212")}.zip`, `FB_IMG_${avecCle("176677000000")}.jpg`]],
    ["un numéro d'entreprise, d'article ou d'appareil", [`SIRET${avecCle("5234567890001")}`, `siret_${avecCle("6234567890001")}`, `ref_${avecCle("51234567890123")}`, "EAN5901234123457", `EAN${avecCle("590123412345")}`, `gid%3A%2F%2Fboutique%2FOrder%2F${avecCle("551234567890")}`, `IMEI_${avecCle("35693803564380")}`]],
    ["une empreinte", [`c3d4${avecCle("411111111111111")}b2e95f0a71cc48d2e6ab`, `${avecCle("411111111111111")}b2e95f0a71cc48d2e6ab00ff`, `9f8e7d6c5b4a392817ff${avecCle("411111111111111")}cafe`.toUpperCase()]],
    ["un UUID, même quand ses chiffres ont la clé d'une carte", ["279ff18e-4111-4111-8111-1110abcdefab", "ref_279ff18e-4111-4111-8111-1110abcdefab"]],
    ["deux identifiants liés", [`4111111111111111_${avecCle("71234567890123456")}`, `102345678901234_${avecCle("611111111111111")}`, `${avecCle("611111111111111")}_102345678901234`, `1234567890123456789_${avecCle("411111111111111")}`, `123456789_${avecCle("411111111111111")}_1234567890123456789_n.jpg`]],
    ["un nombre décimal", [`-3.${avecCle("411111111111111")}e-05`, `0.${avecCle("411111111111111")}f`]],
  ];
  for (const [nom, textes] of alarmant)
    it(nom, () => {
      for (const t of textes) for (const x of [t, JSON.stringify([{ id: t }])]) expect(classement(x), x).toEqual(B);
    });

  it("un nombre que rien ne touche se lit comme avant", () => {
    // Des groupes d'une carte au milieu d'une longue suite de nombres : une liste, avec ou sans adresse encodée à côté.
    const suite = "10 20 30 40 50 60 4242 4242 4242 4242 10 20 30 40 50 60";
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
  for (const t of ["BE68".repeat(120_000), "be68 5390 ".repeat(50_000), "%25".repeat(160_000), "x4111 1111 ".repeat(45_000), "ref_4111111111111111".slice(0, 19).repeat(25_000), "a4111111111111111b2_".repeat(25_000)]) {
    const debut = Date.now();
    contientA(t);
    expect(Date.now() - debut, t.slice(0, 20)).toBeLessThan(2000);
  }
}, 30_000);
