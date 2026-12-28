// Les identifiants que rendent les outils tiers (passerelle/src/classes.ts) : un UUID tiré au hasard porte souvent la forme d'un
// IBAN ou d'une carte. Il ne fait plus passer un texte en classe A, qui garderait sans raison la tâche sur les modèles maison. Un
// vrai numéro y reste, à côté d'un UUID, à cheval dessus ou écrit dedans.
//
// Tous les numéros sont inventés, leur clé calculée ici, ou sont des numéros d'essai publiés : aucun compte réel.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { classer, contientA, contientFormatA } from "../passerelle/src/classes";
import { lisible, nouvelleTable, pseudonymiser } from "../passerelle/src/pseudonymes";
import type { Magasin } from "../src/titulaire/magasin";
import { filtre } from "../src/titulaire/tiers";
import { dans, inscrire, journal, viderJournaux } from "./c3-outils";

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
  const hexa = (n: number) => Array.from({ length: Math.ceil(n / 8) }, () => mot().toString(16).padStart(8, "0")).join("").slice(0, n);
  return {
    entier: (n: number) => mot() % n,
    chiffres: (n: number) => Array.from({ length: n }, () => mot() % 10).join(""),
    /** Un UUID de version 4. */
    uuid: () => `${hexa(8)}-${hexa(4)}-4${hexa(3)}-${"89ab"[mot() % 4]}${hexa(3)}-${hexa(12)}`,
  };
}

const { chiffres, entier, uuid } = hasard(7);

/** Un IBAN dont la clé tombe juste. */
function iban(pays: string, compte: string): string {
  let reste = 0;
  for (const c of `${compte}${pays}00`) for (const ch of /\d/.test(c) ? c : String(c.charCodeAt(0) - 55)) reste = (reste * 10 + Number(ch)) % 97;
  return `${pays}${String(98 - reste).padStart(2, "0")}${compte}`;
}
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
const parQuatre = (s: string, signe: string) => s.match(/.{1,4}/g)!.join(signe);
/** Trente-deux signes écrits comme un UUID. */
const enUuid = (s: string) => s.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

/** Des UUID où se lit un faux IBAN, et d'autres où se lit une fausse carte. */
const COMME_UN_IBAN = ["42ade332-ce08-4d61-ba76-8e92b0b3cb0c", "f6fba65c-fe80-4352-b325-8c1f52a88c4a", "20081933-ff47-4a4b-ba89-9fa3e5137f37"];
const COMME_UNE_CARTE = ["72891519-6872-4110-a463-c3161a96dad1", "89191764-1939-4631-99f6-b21e9b7b311d", "d69bc866-d01b-4a0f-8066-072726514345"];
/** Avec le numéro de la ligne d'avant, une fausse carte de quatorze chiffres. */
const APRES_DOUZE = "17635418-6268-40cb-9ec0-1ff8b9037599";

const FORMES: [string, (u: string) => string][] = [
  ["seul", (u) => u],
  ["en majuscules", (u) => u.toUpperCase()],
  ["entre accolades", (u) => `{${u}}`],
  ["dans une adresse", (u) => `https://app.exemple.test/fiches/${u}?vue=1`],
  ["dans une adresse encodée", (u) => `https://app.exemple.test/fiches?id=%7B${u}%7D`],
  ["en JSON", (u) => JSON.stringify([{ id: u, nom: "Fiche" }])],
  ["en JSON dans du JSON", (u) => JSON.stringify({ texte: JSON.stringify([{ id: u }], null, 1) })],
  ["en CSV", (u) => `id,nom\n${u},Fiche\n`],
  ["dans un tableau", (u) => `id\tnom\n${u}\tFiche\n`],
  ["dans une phrase", (u) => `La fiche ${u} est prête.`],
  ["après un préfixe", (u) => `fiche_${u}, urn:uuid:${u}`],
  ["avec des tirets insécables", (u) => u.replaceAll("-", "\u2011")],
];

describe("un UUID ne passe pas pour un numéro", () => {
  for (const [forme, ecrire] of FORMES)
    it(forme, () => {
      for (const u of [...COMME_UN_IBAN, ...COMME_UNE_CARTE]) expect(classement(ecrire(u)), ecrire(u)).toEqual(B);
    });

  it("à côté d'un autre nombre", () => {
    for (const t of [`n,id\nFiche 12\n${APRES_DOUZE}\n`, `Fiche 12 ${APRES_DOUZE}`]) expect(classement(t), t).toEqual(B);
  });

  it("et ne change pas la lecture des autres nombres du texte", () => {
    // Seize chiffres au format d'une carte, dans des groupes qui n'en sont pas ceux : des quantités, avec ou sans UUID à côté.
    const lots = "Lots 12 5593202 0842 98011";
    // Quarante-huit chiffres d'un trait, dont les seize premiers et les seize derniers ont la clé d'une carte : plus long qu'un UUID.
    const long = `${carte("411111111111111")}0000000000000000${carte("555555555555444")}`;
    for (const t of [lots, long, `${lots}, fiche ${uuid()}`, `${uuid()}\n${lots}\n${uuid()}`]) expect(classement(t), t).toEqual(B);
  });

  it("sans ses tirets, comme une empreinte de la même longueur", () => {
    for (const u of ["aa53091b4f2641b99875b845baf98bbe", "ca61b5e9daf749b8a3c075391437d493", "EF33C62520864601847A90DB296961CE"])
      for (const t of [u, `https://notes.exemple.test/Fiche-${u}`, JSON.stringify([{ id: u }])]) expect(classement(t), t).toEqual(B);
  });

  it("tel qu'il sort du sas, et avec un jeton à la place de son début", () => {
    const { texte } = pseudonymiser(JSON.stringify([{ id: COMME_UN_IBAN[2] }]), nouvelleTable(), []);
    for (const t of [texte, '[{"id":"[NUMERO_1]-ff47-4a4b-ba89-9fa3e5137f37"}]']) expect(classement(t), t).toEqual(B);
  });

  it("sur 2 000 listes de vingt UUID tirés au hasard : aucun faux IBAN, presque aucune fausse carte", () => {
    const { uuid } = hasard(20261226);
    const raisons = Array.from({ length: 2_000 }, () => classement(JSON.stringify(Array.from({ length: 20 }, () => ({ id: uuid() }))))).flatMap((c) => c.raisons);
    expect(raisons.filter((r) => r !== "carte")).toEqual([]);
    // Seize chiffres au début d'un UUID ont parfois tout d'une carte, réseau compris : dans le doute, elle compte. Avant, plus de cent listes.
    expect(raisons.length).toBeLessThan(6);
  }, 30_000);
});

/** Les numéros placés contre un UUID, et leurs écritures. */
const NUMEROS: [string, string, string[]][] = [
  ...["DE", "BE", "CH", "FR"].map((pays): [string, string, string[]] => {
    const v = iban(pays, chiffres({ DE: 18, BE: 12, CH: 17, FR: 23 }[pays]!));
    return [`un IBAN (${pays})`, "iban", [v, parQuatre(v, " "), parQuatre(v, "-"), parQuatre(v, ".")]];
  }),
  ["une carte", "carte", [carte("411111222233334"), parQuatre(carte("555566667777888"), " "), parQuatre(carte("601100001111222"), "-")]],
  ["un numéro AVS", "avs", ["7569217076985", "756.9217.0769.85", "756-9217-0769-85"]],
  ["un numéro de sécurité sociale", "secu-fr", ["185057899009449", "1 85 05 78 990 094 49", "1-85-05-78-990-094-49"]],
];
const SIGNES = [" ", "-", ".", ",", ";", "\n", "\t", "/", " : ", '","iban":"'];

describe("un vrai numéro contre un UUID reste de classe A", () => {
  for (const [nom, raison, ecritures] of NUMEROS)
    it(nom, () => {
      for (const e of ecritures)
        for (const s of SIGNES)
          for (let i = 0; i < 20; i++) {
            const u = entier(2) ? uuid() : uuid().toUpperCase();
            for (const t of [`${e}${s}${u}`, `${u}${s}${e}`, `${uuid()}${s}${e}${s}${u}`]) expect(classement(t).raisons, t).toContain(raison);
          }
    });

  it("même quand un groupe de l'UUID ouvre un faux numéro qui le recouvre", () => {
    const u = "0b1e6f2a-bb12-4b2d-9b5d-ab8dfbbd4bed";
    for (const [, raison, ecritures] of NUMEROS.filter((n) => n[1] === "iban"))
      for (const e of ecritures) expect(classement(`${u} ${e}`).raisons, e).toContain(raison);
    // Douze chiffres au bout de l'UUID, juste devant une carte.
    for (const s of [" ", "-", "."]) expect(classement(`215b00ef-b8df-4eef-9ada-043218944173${s}${parQuatre(carte("411122223333444"), s)}`).raisons, s).toContain("carte");
  });

  it("ni les secrets ni les mots de la classe A ne changent", () => {
    for (const [t, raison] of [
      [`api_key=${COMME_UN_IBAN[0]}`, "cle"],
      [`{"id":"${COMME_UN_IBAN[0]}","note":"mot de passe oublié"}`, "vocabulaire"],
    ])
      expect(classement(t), t).toEqual({ classe: "A", raisons: [raison] });
  });
});

describe("un vrai numéro écrit dans un UUID, ou à cheval dessus, reste de classe A", () => {
  it("un IBAN de chaque pays dont le code s'écrit en hexadécimal", () => {
    // Belgique, Bosnie-Herzégovine, Estonie, Andorre : ils tiennent entre deux tirets.
    const dedans: string[] = [
      enUuid(`${iban("BE", "539007547034").toLowerCase()}a1b2c3d4e5f60718`),
      enUuid(`a1b2c3d4e5f60718${iban("BE", "539007547034")}`),
      enUuid(`${iban("BA", "1290079401028494")}a1b2c3d4e5f6`),
      enUuid(`${iban("EE", "2200221020145685").toLowerCase()}a1b2c3d4e5f6`),
      enUuid(`a1b2c3d4${iban("AD", "00012030200359100100").toLowerCase()}`),
    ];
    // Allemagne, Émirats arabes unis, Centrafrique, Burkina Faso : leur fin dépasse de l'UUID.
    // Le second début a dans chaque groupe celui d'un IBAN.
    for (const debut of ["a1b2c3d4e5f6071829aa", "aa11bb22cc334dd48ee5"])
      for (const v of [iban("DE", "370400440532013000"), iban("AE", "0331234567890123456"), iban("CF", "20001000010120069700160"), iban("BF", "BF0840101300463574000390")])
        dedans.push(`${enUuid(`${debut}${v.slice(0, 12).toLowerCase()}`)} ${parQuatre(v.slice(12), " ")}`);
    for (const t of dedans) {
      expect(t).toMatch(/^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/);
      expect(classement(t).raisons, t).toContain("iban");
      expect(contientA(t), t).toBe(true);
      expect(contientFormatA(t), t).toBe(true);
    }
  });

  it("une carte de chaque réseau, dans l'UUID ou à cheval dessus", () => {
    const seize = ["411111111111111", "510510510510510", "222300312200322", "220012345678901", "353011133330000", "601111111111111", "620000000000000", "675964982643845", "362272062716670", "305693090259041", "385200000232370", "501912345678901", "810012345678901", "979203039444079", "860012345678901", "986012345678901", "970412345678901", "194612345678901"];
    for (const debut of seize) {
      const v = carte(debut);
      const u = enUuid(`${v}a1b2c3d4e5f60718`);
      for (const t of [u, `1788-${u}`, enUuid(`a1b2c3d4e5f60718${v}`), `${v.slice(0, 4)} ${enUuid(`${v.slice(4)}4a1b8c2dc3d4e5f60718`)}`]) expect(classement(t).raisons, t).toContain("carte");
    }
    // Treize, quatorze, quinze, dix-huit et dix-neuf chiffres : à cheval, les premiers devant l'UUID, douze dedans.
    for (const debut of ["422222222222", "3056930902590", "37828224631000", "12345678901234", "21310000000000", "62000000000000000", "411111111111111111", "310000000000000000"]) {
      const v = carte(debut);
      // Le groupe suivant de l'UUID commence par une lettre, ou n'a que des chiffres.
      for (const suite of ["4a1b8c2dc3d4e5f60718", "12348c2dc3d4e5f60718"]) {
        const t = `${v.slice(0, -12)} ${enUuid(`${v.slice(-12)}${suite}`)}`;
        expect(classement(t).raisons, t).toContain("carte");
      }
    }
  });
});

describe("à la passerelle et dans le sas des outils tiers", () => {
  beforeEach(viderJournaux);

  const requete = (blocs: Message["blocs"], variable?: string): RequeteModele => ({
    titulaire: "t_essai_identifiants_tiers",
    tache: `tache-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are the user's personal AI clone.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs }],
    connus: [],
    langue: "fr",
    ...(variable ? { variable } : {}),
  });
  const liste = (ids: string[]) => JSON.stringify(ids.map((id) => ({ id, nom: "Fiche" })));
  const resultat = (contenu: string): Message["blocs"] => [{ type: "resultat", id: "toolu_1", contenu }];

  it("le résultat d'un outil fait d'UUID part au bon modèle ; avec un vrai IBAN, il reste sur les modèles maison", async () => {
    const ids = [...COMME_UN_IBAN, ...COMME_UNE_CARTE];
    const r = await env.PASSERELLE.generer(requete(resultat(liste(ids))));
    expect({ route: r.route, motif: r.motif }).toEqual({ route: "exterieur", motif: undefined });
    // Ce qui part porte les identifiants, entiers. Le dernier finit comme un téléphone : il est masqué, entier lui aussi.
    const parti = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n");
    for (const id of ids.slice(0, -1)) expect(parti).toContain(id);
    expect(parti).not.toMatch(/d69bc866|072726514345/);
    expect(await env.PASSERELLE.generer(requete(resultat(liste([...ids, parQuatre(iban("DE", "370400440532013000"), " ")]))))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:iban" });
  });

  it("le contrôle de sortie laisse passer un UUID des consignes du tour", async () => {
    expect(await env.PASSERELLE.generer(requete([{ type: "texte", texte: "Bonjour" }], `Dernières fiches : ${liste(COMME_UN_IBAN)}`))).toMatchObject({ route: "exterieur" });
  });

  it("un UUID envoyé à un outil tiers n'est pas refusé comme une donnée sensible, un vrai numéro si", async () => {
    const { titulaire } = await inscrire("identifiants-tiers@exemple.fr");
    const juger = (t: string) => dans(titulaire, (m) => filtre(m as unknown as Magasin, t));
    for (const id of COMME_UN_IBAN) expect(await juger(JSON.stringify({ id })), id).not.toBe("refus");
    expect(await juger(JSON.stringify({ id: COMME_UN_IBAN[0], note: iban("BE", "539007547034") }))).toBe("refus");
  });
});

it("un long texte fait d'UUID, ou de leurs débuts, est lu en temps linéaire", () => {
  const { uuid } = hasard(3);
  for (const t of [
    JSON.stringify(Array.from({ length: 12_000 }, () => ({ id: uuid() }))),
    Array.from({ length: 12_000 }, uuid).join(" "),
    "0".repeat(500_000),
    "a1b2c3d4-".repeat(60_000),
    "12345678-1234-1234-1234-".repeat(20_000),
  ]) {
    const debut = Date.now();
    contientA(t);
    expect(Date.now() - debut).toBeLessThan(2000);
  }
}, 30_000);
