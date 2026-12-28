// Les UUID que rendent les outils tiers, dans le sas (passerelle/src/pseudonymes.ts). Un UUID en sort entier : lisible, ou remplacé
// par un seul jeton, jamais coupé. Un vrai numéro écrit contre lui, ou caché dedans, reste masqué.
//
// Tous les numéros sont inventés, ou sont des numéros d'essai publiés.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Connu, RequeteModele } from "../commun/modele";
import { fuite, masquerValeursLues, nouvelleTable, poserUuid, pseudonymiser, pseudonymiserLu, reidentifier, reidentifierCle } from "../passerelle/src/pseudonymes";
import type { Magasin } from "../src/titulaire/magasin";
import { filtre } from "../src/titulaire/tiers";
import { dans, inscrire, journal, viderJournaux } from "./c3-outils";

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
  return { entier: (n: number) => mot() % n, uuid: () => `${hexa(8)}-${hexa(4)}-4${hexa(3)}-${"89ab"[mot() % 4]}${hexa(3)}-${hexa(12)}` };
}

/** Le texte qui sort du sas, sa table, et ce que le retour en refait. */
function sas(t: string, connus: Connu[] = [], masquer: typeof pseudonymiser = pseudonymiser) {
  const table = nouvelleTable();
  const { texte, masques } = masquer(t, table, connus);
  expect(reidentifier(texte, table), t).toBe(t);
  expect(fuite(texte, table, connus, [texte]), t).toBeNull();
  return { texte, masques, table: table.jetons };
}

const FORME = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** Chaque UUID de `t` est-il entier, dans le texte qui sort ou dans la valeur d'un jeton ? */
const entiers = (t: string, s: { texte: string; table: Record<string, string> }) => (t.match(FORME) ?? []).every((u) => [s.texte, ...Object.values(s.table).filter((v) => s.texte.includes(Object.keys(s.table).find((j) => s.table[j] === v)!))].some((x) => x.includes(u)));

/** Le premier groupe n'a que des chiffres : le sas y voyait un numéro. */
const COMME_UN_NUMERO = ["42292677-ed92-40ca-8d6b-dc4910ee64fd", "68096816-8e6f-4234-b543-0ce8c8587104", "20081933-ff47-7a4b-ba89-9fa3e5137f37"];
/** Douze chiffres en « 0 » de suite : le sas y voyait un téléphone, et le doute reste. */
const COMME_UN_TELEPHONE = ["4bdf58ac-2406-44ba-8d5a-014329374291", "05170518-5499-4a74-a80a-b85a6b9042d9", "a1b2c3d4-0151-4345-8901-b85a6b9042d9"];

const FORMES: [string, (u: string) => string][] = [
  ["seul", (u) => u],
  ["en majuscules", (u) => u.toUpperCase()],
  ["entre accolades", (u) => `{${u}}`],
  ["après un préfixe", (u) => `fiche_${u}, urn:uuid:${u}`],
  ["dans un chemin", (u) => `GET /fiches/${u}/notes`],
  ["dans une adresse encodée", (u) => `fiches?id=%7B${u}%7D`],
  ["en JSON", (u) => JSON.stringify([{ id: u, nom: "Fiche" }])],
  ["en CSV", (u) => `id,nom,etat\n${u},Fiche,ouvert\n12,${u},ouvert`],
  ["dans un tableau", (u) => `n\tid\tnom\n0\t${u}\tfiche\n12\t${u}\tfiche\n`],
  ["dans une phrase", (u) => `La fiche ${u} est prête.`],
  ["dans un journal", (u) => `2026-12-11 05:54:03 ${u} reçu\n2026-12-11T05:54:03Z ${u} payé\n2026-12-09 ${u}`],
  ["après un montant ou une date", (u) => `135.07 ${u}\n24.12.2026 ${u}`],
  ["avant un montant ou une date", (u) => `${u} 135.07\n${u} 2026-12-24`],
  ["avec des tirets insécables", (u) => u.replaceAll("-", "\u2011")],
];

describe("un UUID traverse le sas sans être touché", () => {
  for (const [forme, ecrire] of FORMES)
    it(forme, () => {
      for (const u of COMME_UN_NUMERO) {
        const t = ecrire(u);
        expect(sas(t), t).toEqual({ texte: t, masques: 0, table: {} });
        expect(sas(t, [], pseudonymiserLu), t).toEqual({ texte: t, masques: 0, table: {} });
      }
    });

  it("en JSON dans du JSON", () => {
    for (const u of COMME_UN_NUMERO) {
      const t = JSON.stringify({ texte: JSON.stringify([{ id: u }], null, 1) });
      expect(sas(t, [], pseudonymiserLu).texte, t).toBe(t);
    }
  });

  it("dans un lien, il est masqué avec lui", () => {
    for (const u of [...COMME_UN_NUMERO, ...COMME_UN_TELEPHONE]) {
      const lien = `https://app.exemple.test/fiches/${u}?vue=1`;
      expect(sas(`Voir ${lien}`)).toMatchObject({ texte: "Voir [LIEN_1]", table: { "[LIEN_1]": lien } });
    }
  });

  it("sur 4 000 UUID tirés au hasard : aucun coupé, presque aucun masqué", () => {
    const { uuid, entier } = hasard(20261227);
    let masques = 0;
    for (let i = 0; i < 4_000; i++) {
      const [, ecrire] = FORMES[entier(FORMES.length - 1)];
      const t = ecrire(uuid());
      const s = sas(t);
      expect(entiers(t, s), t).toBe(true);
      if (s.masques) masques++;
    }
    // Douze chiffres en « 0 » ont tout d'un téléphone : dans le doute, l'UUID est masqué, entier. Avant, plus de quatre-vingts.
    expect(masques).toBeLessThan(16);
  }, 30_000);
});

describe("un UUID que le sas masque l'est entier, et revient tel quel", () => {
  it("quand il a la forme d'un téléphone", () => {
    for (const u of COMME_UN_TELEPHONE) for (const x of [u, u.toUpperCase()]) expect(sas(`La fiche ${x} est prête.`)).toMatchObject({ texte: "La fiche [NUMERO_1] est prête.", masques: 1 });
  });

  it("quand un mot l'annonce, qu'il finisse par un chiffre ou par une lettre", () => {
    for (const u of [...COMME_UN_NUMERO, "b8829f5c-6d01-4fea-a7d2-239126bd675b", "b8829f5c6d014feaa7d2239126bd675b", "b8829f5c-6d01-4fea-a7d2-239126bd6abc"])
      for (const mot of ["dossier", "client", "réf.", "facture n°", "ticket #", "dossier de"]) {
        expect(sas(`Le ${mot} ${u} est ouvert.`), `${mot} ${u}`).toEqual({ texte: `Le ${mot} [NUMERO_1] est ouvert.`, masques: 1, table: { "[NUMERO_1]": u } });
        // Masqué une fois, il l'est partout.
        expect(sas(`Fiche ${u}, ${mot} ${u}, fiche ${u}`).texte).toBe(`Fiche [NUMERO_1], ${mot} [NUMERO_1], fiche [NUMERO_1]`);
      }
  });

  it("quand une adresse postale l'atteint", () => {
    const u = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
    for (const adresse of ["12 rue des Lilas", "12 rue des Lilas 1003 Lausanne", "12 rue des Lilas et des Marronniers 1003 Lausanne"]) {
      const s = sas(`${adresse} ${u} ouvert`);
      expect(s.texte, adresse).toMatch(/^\[ADRESSE_\d\]/);
      expect(s.texte, adresse).not.toMatch(/[0-9a-f]{4}/);
    }
  });

  it("quand une valeur connue ou déjà masquée est l'un de ses groupes", () => {
    const u = "48291730-ab12-4c3d-8e5f-0a1b2c3d4e5f";
    const connus: Connu[] = [{ valeur: "48291730", genre: "identifiant" }, { valeur: "Dede", genre: "personne" }];
    for (const t of [`{"id":"${u}"}`, `Fiche ${u.replace("ab12", "dede")}`, `Fiche ${u.toUpperCase()} et ${u.toUpperCase()}`]) {
      const s = sas(t, connus);
      expect(s.texte, t).not.toMatch(/48291730|dede|4c3d/i);
      expect(s.texte, t).toMatch(/\[NUMERO_\d\]/);
      expect(entiers(t, s), t).toBe(true);
    }
    // Un numéro que le même texte dit aussi hors d'un UUID.
    const s = sas(`Compte client 48291730. Fiche ${u}.`);
    expect(s.texte).toBe("Compte client [NUMERO_1]. Fiche [NUMERO_2].");
    expect(s.table["[NUMERO_2]"]).toBe(u);
    // Une valeur connue qui déborde l'UUID, qui en réunit deux, ou qui coupe celui qu'une autre règle prend aussi.
    const seule = (valeur: string, t: string, genre: Connu["genre"] = "identifiant") => sas(t, [{ valeur, genre }]).texte.replace(/\d+(?=\])/g, "");
    expect(seule("0a1b2c3d4e5f-2026", `Fiche ${u}-2026 ouverte`)).toBe("Fiche [NUMERO_] ouverte");
    expect(seule("0a1b2c3d4e5f 48291730", `Fiches ${u} ${u} ouvertes`)).toBe("Fiches [NUMERO_] ouvertes");
    expect(seule("48291730", "Fiche 48291730-ab12-4c3d-8e5f-014329374291 ouverte")).toBe("Fiche [NUMERO_] ouverte");
    expect(seule("48291730", "Fiche 48291730-ab12-4c3d-8e5f-014329374291 ouverte", "telephone")).toBe("Fiche [TELEPHONE_] ouverte");
    expect(seule("079 48291730", `Tél. 079 ${u}`, "telephone")).toBe("Tél. [TELEPHONE_]");
    // Une valeur masquée après coup : celles des listes d'un outil tiers.
    const table = { jetons: { "[VALEUR_1]": "ab12" }, compteurs: { VALEUR: 1 } };
    const r = masquerValeursLues(`Choix ab12, fiche ${u}`, [["[VALEUR_1]", "ab12"]], table);
    expect(r.texte).toBe("Choix [VALEUR_1], fiche [NUMERO_1]");
    expect(reidentifier(r.texte, table)).toBe(`Choix ab12, fiche ${u}`);
  });

  it("dans un message qui porte des échappements", () => {
    const u = "48291730-ab12-4c3d-8e5f-0a1b2c3d4e5f";
    for (const t of [`{"texte":"Client\\n48291730\\n${u}"}`, `Dossier\\n${u}`, `C:\\\\notes\\\\${u}`]) {
      const s = sas(t, [{ valeur: "48291730", genre: "identifiant" }], pseudonymiserLu);
      expect(s.texte, t).not.toMatch(/48291730|4c3d/);
    }
  });

  it("masqué après coup, il a un jeton neuf dans la table de la tâche, et ne revient pas sous un autre numéro", () => {
    // Derrière un chemin, une lecture prend « \\f » pour un échappement : l'UUID n'est vu qu'au dernier passage.
    for (const [u, code] of [["f70588f9-7f79-4a34-a640-0b523a93dc50", "f70588f9"], ["ba72b655-3312-4267-841d-c00d49c5ab93", "ba72b655-3312"]]) {
      const t = `commande 12345678901\\nréf. ${code}\\nC:\\docs\\${u}`;
      const s = sas(t, [], pseudonymiserLu);
      expect(s.texte).toBe("commande [NUMERO_1]\\nréf. [NUMERO_2]\\nC:\\docs\\[NUMERO_3]");
      expect(s.table).toEqual({ "[NUMERO_1]": "12345678901", "[NUMERO_2]": code, "[NUMERO_3]": u });
    }
  });
});

/** Des numéros de plusieurs écritures, qui se lisent seuls. */
const TELEPHONES = ["079 555 01 23", "0795550123", "+41 79 555 01 23", "+41795550123", "0041 79 555 01 23", "06 12 34 56 78", "06.12.34.56.78", "+33 6 12 34 56 78", "0475 12 34 56", "0151 23456789", "(079) 555 01 23", "079/555 01 23", "415-555-0134"];
const ASSURES = ["756.9217.0769.85", "7569217076985", "1 85 05 78 990 094 49", "185057899009449", "1-85-05-78-990-094-49"];
const NOMBRES = ["48291730", "123456789", "5829173046"];
const SIGNES = [" ", ", ", "; ", " / ", " : ", "\n", "\t", " (", '","numero":"'];

describe("un vrai numéro contre un UUID reste masqué", () => {
  const { uuid, entier } = hasard(11);
  const tirer = () => [uuid(), uuid().toUpperCase(), COMME_UN_NUMERO[entier(3)]][entier(3)];
  for (const [nom, numeros] of [["un téléphone", TELEPHONES], ["un numéro d'assuré", ASSURES], ["un numéro de sept chiffres ou plus", NOMBRES]] as const)
    it(nom, () => {
      for (const n of numeros)
        for (const signe of SIGNES)
          for (let i = 0; i < 6; i++) {
            const [u, v] = [tirer(), tirer()];
            for (const t of [`${n}${signe}${u}`, `${u}${signe}${n}`, `${v}${signe}${n}${signe}${u}`]) {
              const s = sas(t);
              expect(s.masques, t).toBeGreaterThan(0);
              // Aucun de ses groupes ne reste devant ou derrière les UUID.
              expect(s.texte.replace(FORME, "").replace(/\[[A-Z]+_\d+\]/g, ""), t).not.toMatch(/\d/);
              expect(entiers(t, s), t).toBe(true);
            }
          }
    });

  it("même collé à lui par un tiret, un point ou une barre", () => {
    for (const u of COMME_UN_NUMERO) expect(sas(`${u}+41 79 555 01 23`).texte).toBe(`${u}[TELEPHONE_1]`);
    for (const n of ["079 555 01 23", "0795550123", "+41 79 555 01 23", "06 12 34 56 78", "756.9217.0769.85", "1 85 05 78 990 094 49"])
      for (const signe of ["-", ".", "/", "|", "="])
        for (const u of [...COMME_UN_NUMERO, uuid(), uuid()])
          for (const t of [`${n}${signe}${u}`, `${u}${signe}${n}`]) {
            const s = sas(t);
            expect(s.texte.replace(FORME, "").replace(/\[[A-Z]+_\d+\]/g, ""), t).not.toMatch(/\d/);
            expect(entiers(t, s), t).toBe(true);
          }
  });
});

describe("un téléphone ou un numéro d'assuré qui touche un UUID, ou s'y trouve", () => {
  /** Rien de ce numéro ne reste lisible. */
  const cache = (t: string, ...morceaux: string[]) => {
    const { texte } = sas(t);
    for (const m of morceaux) expect(texte, t).not.toContain(m);
  };

  it("un téléphone écrit dans l'UUID, ou à cheval dessus, reste masqué", () => {
    cache("abcdefab-cdef-4abc-8abc-015123456789", "015123456789");
    cache("01512345-6789-4abc-8abc-abcdefabcdef", "01512345", "6789");
    cache("abcdefab-0151-2345-8901-abcdefabcdef", "0151", "2345");
    cache("abcdefab-cdef-4abc-8abc-004532123456", "004532123456");
    // Ce qui le précède ne cache pas le téléphone qu'il porte : un « 0 » seul, la fin d'une heure ou d'un montant, une adresse mail collée.
    for (const tete of ["0 ", "Total : 0 ", "05:54:03 ", "135.07 ", "julie@exemple.fr"]) cache(`${tete}01512345-6789-4abc-8abc-abcdefabcdef`, "01512345", "6789");
    // De même entre des tirets insécables.
    for (const tiret of ["\u2010", "\u2011"]) for (const tete of ["", "Tél. ", "0 ", "+41 79 "]) cache(`${tete}01512345-6789-4abc-8abc-abcdefabcdef`.replaceAll("-", tiret), "01512345", "6789");
    // Deux dans le même UUID : un seul jeton.
    expect(sas("Tél. +41 79 55501234-4abc-4abc-8abc-015123456789 merci").texte).toBe("Tél. [TELEPHONE_1] merci");
    for (const tete of ["+41 79 ", "+4179", "+41 ", "0041 79 ", "079 ", "079-", "(079) ", "06 ", "Tél. 06 ", "+41 79\t", "12/06 ", "7837/079 ", "1.079 ", "4;079\n", "+41 0 ", "0 2 6\t", "079.151 079-0041\t", "0049 (0) 151 "]) cache(`${tete}55501234-4abc-4abc-8abc-abcdefabcdef`, "55501234", tete.trim());
  });

  it("un téléphone lu jusque dans un UUID reste masqué, tirets insécables compris", () => {
    for (const tiret of ["\u2010", "\u2011"]) {
      const s = sas(`Tél. ${["079", "835", "32", "08"].join(tiret)} 48825085-ac98-4b1d-9eb2-ee9a7302d2b9`);
      expect(s.masques).toBe(1);
      expect(s.texte).not.toContain("48825085");
    }
  });

  it("un numéro d'assuré sans sa clé reste masqué dans une phrase qui cite un UUID", () => {
    // D'un trait et sans clé, seule la phrase le fait reconnaître : l'UUID en fait partie.
    for (const t of ["La fiche U, patient 1850578990094.", "Fiche U pour 1850578990094 merci", "Dossier de Paul : U, assuré 2790675123456."]) cache(t.replace("U", "3f2504e0-4f89-41d3-9a0c-0305e82c33ab"), "1850578990094", "2790675123456");
  });

  it("un téléphone qui suit un numéro d'assuré et finit dans l'UUID reste masqué", () => {
    // Le numéro d'assuré, d'un trait, a son propre jeton : ses chiffres ne cachent pas l'indicatif collé derrière lui.
    for (const n of ["246042307763858", "7569217076985"]) cache(`${n}:079\t55501234-4abc-4abc-8abc-abcdefabcdef`, n, "079", "55501234");
  });

  it("un numéro d'assuré dont la clé est juste, à cheval sur l'UUID, reste masqué", () => {
    cache("756.92 17076985-4abc-4abc-8abc-abcdefabcdef", "756", "17076985");
  });

  it("ce qui n'est pas un UUID se lit comme tout texte", () => {
    for (const t of [
      "48291730-1234-4123-8123-123456789012",
      "48291730-ab12-0c3d-8e5f-0a1b2c3d4e5f",
      "48291730-ab12-4c3d-7e5f-0a1b2c3d4e5f",
      "48291730-ab1-4c3d-8e5f-0a1b2c3d4e5f",
      "48291730-ab12-4c3d-8e5f-0a1b2c3d4e5",
      "48291730-ab12-4c3d-8e5f-0a1b2c3d4e5f0",
      "48291730-ab12-4c3d-8e5g-0a1b2c3d4e5f",
      "48291730 ab12 4c3d 8e5f 0a1b2c3d4e5f",
      "48291730-ab12 4c3d-8e5f 0a1b2c3d4e5f",
      "148291730-ab12-4c3d-8e5f-0a1b2c3d4e5f",
    ])
      cache(`Voici ${t} merci`, "48291730");
  });
});

describe("ce qui est masqué juste devant un UUID", () => {
  it("garde son jeton à lui, et l'UUID reste lisible", () => {
    const u = "48291730-ab12-4c3d-8e5f-0a1b2c3d4e5f";
    expect(sas(`julie@exemple.fr${u}`)).toMatchObject({ texte: `[COURRIEL_1]${u}`, masques: 1 });
    expect(sas(`山田太郎${u}`, [{ genre: "personne", valeur: "山田太郎" }])).toMatchObject({ texte: `[PERSONNE_1]${u}`, masques: 1 });
  });
});

describe("une adresse postale contre un UUID", () => {
  const u = "02798467-b69e-41b7-bcb8-19f4cc3ae378";

  it("la rue garde son numéro, et l'UUID reste lisible", () => {
    for (const masquer of [pseudonymiser, pseudonymiserLu])
      for (const rue of ["chemin du Lac, 12", "Rue du Lac 12 bis", "Bahnhofstrasse, 3", "12, rue du Lac"])
        for (const x of [u, "b283fc2e-65c3-4773-bdf2-66565a3706ad"]) {
          const s = sas(`${rue}\n${x}`, [], masquer);
          expect(s.texte, rue).toBe(`[ADRESSE_1]\n${x}`);
          if (/^12/.test(rue)) continue;
          expect(sas(`${rue} ${x}`, [], masquer).texte, rue).toBe(`[ADRESSE_1] ${x}`);
        }
  });

  it("les chiffres d'un UUID ne sont pas la suite du numéro de la rue, quel que soit ce qui les sépare", () => {
    for (const masquer of [pseudonymiser, pseudonymiserLu])
      for (const x of ["54486559-e810-42a8-bba5-44dfb18a0921", "5448655a-e810-42a8-bba5-44dfb18a0921", "123a5678-e810-42a8-bba5-44dfb18a0921"])
        for (const entre of [" ", " - ", " : ", ":", " / ", ", "])
          for (const suite of ["", "\\nmerci"]) {
            const s = sas(`Livraison place du Marché 27${entre}${x}${suite}`, [], masquer);
            expect(s.texte, entre + x).toBe(`Livraison [ADRESSE_1]${entre}${x}${suite}`);
          }
  });

  it("une référence annoncée qui se poursuit par un UUID n'a qu'un jeton", () => {
    const x = "3f2504e0-4f89-41d3-9a0c-0305e82c33ab";
    for (const mot of ["réf.", "ticket"]) expect(sas(`${mot} 48291-${x} merci`).texte, mot).toBe(`${mot} [NUMERO_1] merci`);
  });

  it("un mot collé à un UUID annonce encore un numéro", () => {
    const x = "A682A4A9-8FB8-42A6-893B-0B2468BF36AD";
    expect(sas(`${x}réf. 415-555-5704 suite`).texte).toBe(`${x}réf. [NUMERO_1] suite`);
  });

  it("deux rues à la suite d'un UUID ont chacune leur jeton", () => {
    expect(sas(`${u}\nRue du Marché 3\nRue du Lac 5 1204 Genève`).texte).toBe(`${u}\n[ADRESSE_1]\n[ADRESSE_2]`);
  });

  it("un UUID que l'adresse entame est pris entier, même quand le texte se lit deux fois", () => {
    for (const t of ["3, rue du Lac\\t+41 79 585 20 98 07783757-1a01-48a8-9337-7c448f575129", "3000 Berne-db5ffa7e-58c2-4833-8846-719783795491\\nfiche"]) {
      const s = sas(t, [], pseudonymiserLu);
      expect(s.texte, t).toMatch(/^\[ADRESSE_\d\](?:\\nfiche)?$/);
      expect(entiers(t, s), t).toBe(true);
    }
  });

  it("au retour, un JSON reste un JSON, et une vraie tabulation reste elle-même", () => {
    const deux = `${u}/359f91b4-ccc7-4226-be6a-3a5a8452a0a5`;
    const table = nouvelleTable();
    const { texte } = pseudonymiserLu(JSON.stringify({ a: `3, rue du Lac\t${deux}` }), table, []);
    expect(texte).toMatch(/^\{"a":"\[ADRESSE_\d\]"\}$/);
    expect(JSON.parse(reidentifier(texte, table))).toEqual({ a: `3, rue du Lac ${deux}` });
    expect(sas(`28, rue du Lac\\t${u}\t359f91b4-ccc7-4226-be6a-3a5a8452a0a5`, [], pseudonymiserLu).texte).toMatch(/^\[ADRESSE_\d\]$/);
  });
});

describe("le nombre de données masquées", () => {
  it("un UUID tout en chiffres, pris entier par la règle des numéros, n'a qu'un jeton", () => {
    for (const u of ["29787681-5818-4625-8405-531140411639", "73424618-5954-4782-8682-502662891785"])
      for (const x of [u, u.replaceAll("-", "\u2011")]) for (const masquer of [pseudonymiser, pseudonymiserLu]) expect(sas(`à ${x} fin`, [], masquer), x).toMatchObject({ texte: "à [NUMERO_1] fin", masques: 1 });
  });

  it("compte un UUID pour une, même quand plusieurs règles en ont pris une part", () => {
    const [u] = COMME_UN_NUMERO;
    const connu: Connu[] = [{ genre: "identifiant", valeur: "42292677" }];
    for (const [t, connus, n] of [
      [`Fiche ${u}`, connu, 1],
      [`Fiche ${u}`, [...connu, { genre: "identifiant", valeur: "dc4910ee64fd" }], 1],
      [`Fiche ${u}, code 42292677`, connu, 2],
      [`dossier ${u} et dossier ${u}`, [], 2],
      ["Tél. +41 79 55501234-4abc-4abc-8abc-015123456789 merci", [], 1],
      // Une valeur à cheval sur deux UUID : un seul jeton pour les deux.
      [`Fiche ${u} 55501234-4abc-4abc-8abc-abcdefabcdef`, [{ genre: "personne", valeur: "dc4910ee64fd 55501234" }], 1],
      [`Fiche ${u} 55501234-4abc-4abc-8abc-abcdefabcdef`, [...connu, { genre: "identifiant", valeur: "dc4910ee64fd 55501234" }, { genre: "identifiant", valeur: "abcdefabcdef" }], 1],
    ] as [string, Connu[], number][]) {
      for (const masquer of [pseudonymiser, pseudonymiserLu]) expect(sas(t, connus, masquer).masques, t).toBe(n);
    }
  });

  it("le compte de même quand un texte a deux lectures, et quand les valeurs des listes sont posées après coup", () => {
    const [u] = COMME_UN_NUMERO;
    const groupes = ["42292677", "dc4910ee64fd"];
    expect(sas(`voir C:\\docs\\${u} et \\nPaul Durand`, groupes.map((valeur) => ({ genre: "identifiant", valeur })), pseudonymiserLu).masques).toBe(2);
    const table = nouvelleTable();
    const entrees = groupes.map((v, i): [string, string] => [`[VALEUR_${i + 1}]`, v]);
    expect(masquerValeursLues(`Fiche ${u}`, entrees, table)).toEqual({ texte: "Fiche [NUMERO_1]", masques: 1 });
    expect(masquerValeursLues(`voir C:\\docs\\${u} et \\nautre`, entrees, table)).toEqual({ texte: "voir C:\\docs\\[NUMERO_1] et \\nautre", masques: 1 });
  });
});

describe("un UUID qu'un autre texte du tour annonce, ou dont il donne un groupe", () => {
  const [id, autre] = ["b8829f5c-6d01-4fea-a7d2-239126bd6abc", "c1d2e3f4-6d01-4fea-a7d2-239126bd6abc"];

  it("a son jeton dans tous, et revient tel quel", () => {
    const table = nouvelleTable();
    const textes = [JSON.stringify({ id, [autre]: "Fiche" }), `Ticket ${id} ouvert`];
    const lus = textes.map((t) => pseudonymiserLu(t, table, []).texte);
    expect(lus[0]).toBe(textes[0]);
    expect(fuite(JSON.stringify(lus), table, [], lus)).toBe("[NUMERO_1]");
    const poses = lus.map(poserUuid(table));
    expect(poses).toEqual([{ texte: JSON.stringify({ id: "[NUMERO_1]", [autre]: "Fiche" }), masques: 1 }, { texte: "Ticket [NUMERO_1] ouvert", masques: 0 }]);
    const sortants = poses.map((x) => x.texte);
    expect(fuite(JSON.stringify(sortants), table, [], sortants)).toBeNull();
    expect(sortants.map((t) => reidentifier(t, table))).toEqual(textes);
  });

  it("a son jeton quand un ou plusieurs de ses groupes sont masqués seuls plus loin", () => {
    const [u] = COMME_UN_NUMERO;
    for (const code of ["42292677", "ED92", "dc4910ee64fd", "42292677-ed92", "ed92-40ca-8d6b"]) {
      for (const [ecrit, tiret] of [[u, "-"], [u.toUpperCase(), "-"], [u, "\u2011"]]) {
        const x = ecrit.replaceAll("-", tiret);
        const table: ReturnType<typeof nouvelleTable> = { jetons: { "[NUMERO_1]": code.replaceAll("-", tiret) }, compteurs: { NUMERO: 1 } };
        const t = JSON.stringify({ [x]: autre, id: x });
        const { texte, masques } = poserUuid(table)(t);
        expect(texte, code).toMatch(/^\{"(\[NUMERO_\d\])":"c1d2e3f4-6d01-4fea-a7d2-239126bd6abc","id":"\1"\}$/);
        expect(masques).toBe(2);
        expect(fuite(texte, table, [], [texte]), code).toBeNull();
        expect(reidentifier(texte, table)).toBe(t);
      }
    }
    // Ni une part d'un groupe, ni une valeur qui n'y est pas entière.
    for (const code of ["4229", "2677-ed92", "42292677-ed92-40ca-8d6b-dc49", "42292677ed92"]) expect(poserUuid({ jetons: { "[NUMERO_1]": code }, compteurs: {} })(u), code).toEqual({ texte: u, masques: 0 });
  });

  it("a son jeton quand un téléphone masqué dans un autre texte finit en lui ; au bout d'une adresse web, il reste lisible", () => {
    const u = "55501234-4abc-4abc-8abc-abcdefabcdef";
    const tour = (textes: string[]) => {
      const table = nouvelleTable();
      const lus = textes.map((t) => pseudonymiserLu(t, table, []).texte);
      const sortants = lus.map(poserUuid(table)).map((x) => x.texte);
      expect(fuite(JSON.stringify(sortants), table, [], sortants)).toBeNull();
      expect(sortants.map((t) => reidentifier(t, table))).toEqual(textes);
      return sortants;
    };
    for (const id of [u, u.toUpperCase()]) expect(tour([`Tél. 079 ${u}`, JSON.stringify({ id })])).toEqual(["Tél. [TELEPHONE_1]", '{"id":"[NUMERO_1]"}']);
    expect(tour([`Voir https://exemple.fr/fiches/${id}`, JSON.stringify({ id })])).toEqual(["Voir [LIEN_1]", JSON.stringify({ id })]);
    // De même une référence masquée qui finit en lui.
    const ref = "b8829f5c-6d01-4fea-a7d2-239126bd6123";
    expect(tour([`ticket SAV-${ref} ouvert`, JSON.stringify({ id: ref })])).toEqual(["ticket [NUMERO_1] ouvert", '{"id":"[NUMERO_2]"}']);
  });

  it("beaucoup d'UUID qui partagent un groupe masqué ont chacun leur jeton, en un temps court", () => {
    const h = hasard(17);
    const uuids = Array.from({ length: 4000 }, () => h.uuid().replace(/^.{8}/, "42292677"));
    const table = nouvelleTable();
    table.jetons["[NUMERO_1]"] = "42292677";
    const debut = performance.now();
    const { texte, masques } = poserUuid(table)(uuids.join("\n"));
    expect(performance.now() - debut).toBeLessThan(1000);
    expect(masques).toBe(uuids.length);
    expect(new Set(texte.split("\n")).size).toBe(uuids.length);
    expect(reidentifier(texte, table)).toBe(uuids.join("\n"));
  });

  it("dans une clé d'objet, seul le jeton d'un UUID est rendu", () => {
    const jetons = { "[NUMERO_1]": id, "[NUMERO_2]": "48291730", "[TELEPHONE_1]": `079 ${id}`, "[PERSONNE_1]": "Paul Durand" };
    const rendre = (cle: string) => reidentifierCle(cle, { jetons, compteurs: {} });
    expect(rendre("fiche_[NUMERO_1]/[NUMERO_1]")).toBe(`fiche_${id}/${id}`);
    for (const cle of ["[NUMERO_2]", "[TELEPHONE_1]", "[PERSONNE_1]", "[NUMERO_9]", "nom"]) expect(rendre(cle)).toBe(cle);
    // Une valeur plus longue qu'un UUID n'est pas relue à chaque clé.
    const longue = { jetons: { "[NUMERO_3]": "1a2b3c4d-".repeat(11_000) }, compteurs: {} };
    const debut = performance.now();
    for (let i = 0; i < 1000; i++) expect(reidentifierCle(`[NUMERO_3]${i}`, longue)).toBe(`[NUMERO_3]${i}`);
    expect(performance.now() - debut).toBeLessThan(1000);
  });

  it("le jeton d'une valeur de liste, lié à elle au signe près, n'est pas repris ailleurs", () => {
    const table = nouvelleTable();
    table.jetons["[VALEUR_1]"] = id;
    expect(poserUuid(table)(`Fiche ${id.toUpperCase()}`)).toEqual({ texte: `Fiche ${id.toUpperCase()}`, masques: 0 });
  });
});

describe("à la passerelle et dans le sas des outils tiers", () => {
  beforeEach(viderJournaux);

  it("les UUID d'un résultat d'outil partent entiers, un numéro à côté d'eux est masqué", async () => {
    const requete: RequeteModele = {
      titulaire: "t_essai_identifiants_sas",
      tache: `tache-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: "standard",
      systeme: "You are the user's personal AI clone.",
      outils: [],
      nouveaux: [{ role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu: JSON.stringify([...COMME_UN_NUMERO.map((id) => ({ id })), { id: 1, tel: "079 555 01 23" }]) }] }],
      connus: [],
      langue: "fr",
    };
    expect(await env.PASSERELLE.generer(requete)).toMatchObject({ route: "exterieur" });
    const parti = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n");
    for (const id of COMME_UN_NUMERO) expect(parti).toContain(id);
    expect(parti).not.toContain("079 555 01 23");
  });

  it("un UUID lisible dans un texte et annoncé dans un autre a le même jeton partout, et la tâche part au bon modèle", async () => {
    const id = "b8829f5c-6d01-4fea-a7d2-239126bd6abc";
    const tour = (tache: string, nouveaux: RequeteModele["nouveaux"]): RequeteModele => ({
      titulaire: "t_essai_identifiants_sas",
      tache,
      gamme: "standard",
      niveau: "standard",
      systeme: "You are the user's personal AI clone.",
      outils: [],
      nouveaux,
      connus: [],
      langue: "fr",
    });
    const resultat = (n: number, contenu: unknown) => ({ role: "titulaire" as const, blocs: [{ type: "resultat" as const, id: `toolu_${n}`, contenu: JSON.stringify(contenu) }] });
    for (const nouveaux of [
      [resultat(1, { id, nom: "Fiche" }), resultat(2, { message: `Ticket ${id} ouvert` })],
      [resultat(1, [{ id, titre: `Dossier ${id} ouvert` }])],
      [resultat(1, { [id]: { nom: "Fiche" } }), resultat(2, { message: `Ticket ${id} ouvert` })],
    ]) {
      await viderJournaux();
      const tache = `tache-${crypto.randomUUID()}`;
      expect(await env.PASSERELLE.generer(tour(tache, nouveaux))).toMatchObject({ route: "exterieur", masques: 2 });
      const parti = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n");
      expect(parti).not.toContain(id);
      expect(parti.match(/\[NUMERO_1\]/g)?.length).toBeGreaterThanOrEqual(2);
      expect(await env.PASSERELLE.generer(tour(tache, [resultat(3, { id })]))).toMatchObject({ route: "exterieur" });
    }
    // Un groupe de l'UUID, masqué seul plus loin, le désignerait encore : il a son jeton, le même partout.
    const [groupe] = COMME_UN_NUMERO[0].split("-");
    for (const nouveaux of [
      [resultat(1, { id: COMME_UN_NUMERO[0], code: groupe })],
      [resultat(1, { [COMME_UN_NUMERO[0]]: COMME_UN_NUMERO[1] }), resultat(2, { code: groupe }), resultat(3, { id: COMME_UN_NUMERO[0] })],
    ]) {
      await viderJournaux();
      expect(await env.PASSERELLE.generer(tour(`tache-${crypto.randomUUID()}`, nouveaux))).toMatchObject({ route: "exterieur" });
      expect((await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n")).not.toContain(groupe);
    }
    // Lu en clair à un tour, annoncé au suivant.
    const tache = `tache-${crypto.randomUUID()}`;
    for (const contenu of [{ id, nom: "Fiche" }, { message: `Ticket ${id} ouvert` }, { id }])
      expect(await env.PASSERELLE.generer(tour(tache, [resultat(1, contenu)]))).toMatchObject({ route: "exterieur" });
  });

  it("un numéro annoncé, écrit de nouveau contre un UUID, reste masqué en entier ou garde la tâche en maison", async () => {
    const x = "42292677-ed92-40ca-8d6b-dc4910ee64fd";
    const parti = async (r: Partial<RequeteModele>) => {
      await viderJournaux();
      const { route, fil } = await env.PASSERELLE.generer({
        titulaire: "t_essai_identifiants_sas",
        tache: `tache-${crypto.randomUUID()}`,
        gamme: "standard",
        niveau: "standard",
        systeme: "You are the user's personal AI clone.",
        outils: [],
        nouveaux: [],
        connus: [],
        langue: "fr",
        ...r,
      });
      return { route, fil, corps: (await journal()).filter((y) => y.chemin === "/v1/messages").map((y) => y.corps).join("\n") };
    };
    const dit = (texte: string) => ({ role: "titulaire" as const, blocs: [{ type: "texte" as const, texte }] });
    const rendu = (texte: string) => ({ role: "titulaire" as const, blocs: [{ type: "resultat" as const, id: "toolu_1", contenu: JSON.stringify({ note: texte }) }] });
    for (const [numero, ecrit, reste] of [
      ["4512-42292677", `4512-${x}`, "4512"],
      ["dc4910ee64fd/7788", `${x}/7788`, "7788"],
    ])
      for (const ville of ["", "Rue du Lac 3, 2000 Neuchâtel. "]) {
        const annonce = `${ville}Dossier ${x}. N° client : ${numero}.`;
        const ailleurs = `Voir ${ecrit}${ville && ", 2000 neuchâtel"}.`;
        // Dans un texte lu avant que le numéro soit retenu : aux consignes, au dossier du tour, dans un message, dans un résultat.
        for (const r of [
          { systeme: ailleurs, nouveaux: [dit(annonce)] },
          { variable: ailleurs, nouveaux: [dit(annonce)] },
          { nouveaux: [dit(ailleurs), dit(annonce)] },
          { nouveaux: [rendu(ailleurs), dit(annonce)] },
        ])
          expect(await parti(r), JSON.stringify(r)).toMatchObject({ route: "maison", corps: "" });
        // De même quand l'UUID a son jeton depuis un tour d'avant.
        const { fil: avant } = await parti({ nouveaux: [dit(`Dossier ${x}.`)] });
        for (const r of [{ systeme: ailleurs, nouveaux: [dit(annonce)] }, { variable: ailleurs, nouveaux: [rendu(annonce)] }, { nouveaux: [rendu(ailleurs), dit(annonce)] }])
          expect(await parti({ ...r, fil: avant }), JSON.stringify(r)).toMatchObject({ route: "maison", corps: "" });
        // Dans le même texte, puis au tour suivant : un seul jeton, et la tâche part.
        let fil: string | undefined;
        for (const r of [{ nouveaux: [dit(`${annonce} Voir ${ecrit}.`)] }, { systeme: ailleurs, nouveaux: [rendu(ailleurs)] }, { variable: ailleurs, nouveaux: [dit(ailleurs)] }]) {
          const tour = await parti({ ...r, fil });
          const { route, corps } = tour;
          fil = tour.fil;
          expect(route, JSON.stringify(r)).toBe("exterieur");
          expect(corps.match(/Voir [^"]*/g)?.join("|")).toMatch(/Voir \[NUMERO_\d+\][.,]/);
          for (const morceau of [reste, "42292677", "dc4910ee64fd"]) expect(corps, JSON.stringify(r)).not.toContain(morceau);
        }
      }
    // De même derrière un échappement écrit en toutes lettres.
    const echappe = { nouveaux: [dit(`Voir :\\n4512-${x} ici`), dit(`Dossier ${x}. N° client : 4512-42292677.`)] };
    expect(await parti(echappe)).toMatchObject({ route: "maison", corps: "" });
    // Une valeur connue compte comme une valeur de la table, dans un message et dans la description d'un outil.
    const outil = (description: string, valeurs: string[]) => [{ nom: "t_fiches__ouvrir", description, schema: { type: "object", properties: { fiche: { type: "string", enum: valeurs } } } }];
    const connue = "047443754163/2537";
    const lie = `Voir 3340-10540b06-786f-44e3-9120-${connue}`;
    for (const r of [{ nouveaux: [dit(lie)] }, { outils: outil(lie, ["ouvert", "actif"]), nouveaux: [dit("Bonjour.")] }])
      expect(await parti({ ...r, connus: [{ valeur: connue, genre: "identifiant" }] }), JSON.stringify(r)).toMatchObject({ route: "maison", corps: "" });
    // Un numéro retenu dans le tour est masqué en entier dans la description et dans la liste de valeurs d'un outil.
    const { fil: ouvert } = await parti({ nouveaux: [dit(`Dossier ${x}.`)] });
    const outille = await parti({ outils: outil(`Lit la fiche 4512-${x} du dossier.`, [`4512-${x}`, "actif"]), nouveaux: [dit("N° client : 4512-42292677.")], fil: ouvert });
    expect(outille.route).toBe("exterieur");
    expect(outille.corps).toContain("Lit la fiche [VALEUR_1] du dossier.");
    expect(outille.corps).toContain('"enum":["[VALEUR_1]","actif"]');
    for (const morceau of ["4512", "42292677", "dc4910ee64fd"]) expect(outille.corps).not.toContain(morceau);
    // L'UUID seul garde son jeton, ou reste entier.
    const { route, corps } = await parti({ nouveaux: [rendu(`Voir ${x}.`), dit("N° client : 4512-3381.")] });
    expect(route).toBe("exterieur");
    expect(corps).toContain(`Voir ${x}.`);
  });

  it("une valeur à cheval sur un UUID n'a qu'un jeton avec lui, et revient telle quelle", () => {
    const x = "42292677-ed92-40ca-8d6b-dc4910ee64fd";
    for (const [numero, ecrit] of [["4512-42292677", `4512-${x}`], ["dc4910ee64fd/7788", `${x}/7788`]]) {
      const { texte } = sas(`N° client : ${numero}. Ticket ${x}. Voir ${ecrit} merci, puis ${x}.`);
      expect(texte).toMatch(/^N° client : (\[NUMERO_\d+\])\. Ticket (\[NUMERO_\d+\])\. Voir (\[NUMERO_\d+\]) merci, puis \2\.$/);
    }
  });

  it("un UUID a son jeton aussi derrière un échappement écrit avec une lettre", () => {
    const table = nouvelleTable();
    const x = "b8829f5c-6d01-4fea-a7d2-239126bd6abc";
    pseudonymiser(`ticket ${x}`, table, []);
    for (const e of ["\\f", "\\b", "\\n"]) expect(poserUuid(table)(`{"a":"${e}${x}"}`).texte, e).toBe(`{"a":"${e}[NUMERO_1]"}`);
    // De même entre des tirets d'Unicode.
    for (const tiret of ["\u2010", "\u2011"]) {
      const [y, t] = [x.replaceAll("-", tiret), nouvelleTable()];
      pseudonymiser(`ticket ${y}`, t, []);
      for (const e of ["\\f", "\\b"]) expect(poserUuid(t)(`{"a":"${e}${y}"}`).texte, e).toBe(`{"a":"${e}[NUMERO_1]"}`);
    }
  });

  it("un UUID ne commence pas au milieu d'une suite plus longue de chiffres hexadécimaux", () => {
    const table = nouvelleTable();
    const x = "b8829f5c-6d01-4fea-a7d2-239126bd6abc";
    pseudonymiser(`ticket ${x}`, table, []);
    for (const devant of ["b", "xb", "xf", "0", "a1"]) expect(poserUuid(table)(`{"a":"${devant}${x}"}`), devant).toEqual({ texte: `{"a":"${devant}${x}"}`, masques: 0 });
  });

  it("un UUID masqué dans une clé d'objet revient tel quel à l'outil", async () => {
    const id = "b8829f5c-6d01-4fea-a7d2-239126bd6abc";
    const r = await env.PASSERELLE.generer({
      titulaire: "t_essai_identifiants_sas",
      tache: `tache-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: "standard",
      systeme: "You are the user's personal AI clone.",
      outils: [{ nom: "maj_fiche", description: "Update a record.", schema: { type: "object", properties: { proprietes: { type: "object" } } } }],
      nouveaux: [`SUITE ${JSON.stringify([["maj_fiche", { proprietes: { [id]: "ok", [`fiche_${id}`]: id, "Claire Bernard": "ok" } }]])}`, `Ticket ${id} ouvert`].map((texte) => ({ role: "titulaire" as const, blocs: [{ type: "texte" as const, texte }] })),
      connus: [{ valeur: "Claire Bernard", genre: "personne" }],
      langue: "fr",
    });
    expect(r).toMatchObject({ route: "exterieur" });
    expect((await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n")).not.toContain(id);
    // Seul l'UUID revient dans une clé : le nom y garde son jeton.
    expect(r.blocs).toContainEqual(expect.objectContaining({ entree: { proprietes: { [id]: "ok", [`fiche_${id}`]: id, "[PERSONNE_1]": "ok" } } }));
  });

  it("un UUID dont une liste d'outil porte un groupe a un jeton neuf, et ne revient pas sous un autre numéro", async () => {
    const message = `commande 12345678901, id ${COMME_UN_NUMERO[0]}`;
    const r = await env.PASSERELLE.generer({
      titulaire: "t_essai_identifiants_sas",
      tache: `tache-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: "standard",
      systeme: "You are the user's personal AI clone.",
      outils: [{ nom: "t_fiches__ouvrir", description: "Ouvre une fiche.", schema: { type: "object", properties: { code: { type: "string", enum: ["42292677", "ouvert"] } } } }],
      nouveaux: [
        { role: "titulaire", blocs: [{ type: "texte", texte: message }] },
        // Une clé d'objet, que la pose des valeurs des listes ne lit pas.
        { role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu: JSON.stringify({ [COMME_UN_NUMERO[0]]: "Fiche" }) }] },
      ],
      connus: [],
      langue: "fr",
    });
    expect(r).toMatchObject({ route: "exterieur" });
    const { table } = JSON.parse(r.fil);
    expect((await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n")).toContain("commande [NUMERO_1], id [NUMERO_2]");
    expect(reidentifier("commande [NUMERO_1], id [NUMERO_2]", table)).toBe(message);
  });

  it("un UUID masqué dans le tour l'est aussi dans la liste d'un outil, et la tâche part au bon modèle", async () => {
    const id = "55501234-4abc-4abc-8abc-abcdefabcdef";
    const r = await env.PASSERELLE.generer({
      titulaire: "t_essai_identifiants_sas",
      tache: `tache-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: "standard",
      systeme: "You are the user's personal AI clone.",
      outils: [{ nom: "t_fiches__ouvrir", description: "Ouvre une fiche.", schema: { type: "object", properties: { code: { type: "string", enum: [id, "ouvert"] } } } }],
      nouveaux: [
        { role: "titulaire", blocs: [{ type: "texte", texte: `Tél. 079 ${id}` }] },
        { role: "titulaire", blocs: [{ type: "resultat", id: "toolu_1", contenu: JSON.stringify({ id }) }] },
      ],
      connus: [],
      langue: "fr",
    });
    expect(r).toMatchObject({ route: "exterieur" });
    expect((await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n")).not.toContain(id);
  });

  it("un UUID envoyé à un outil tiers est libre ; avec un vrai numéro, il est personnel", async () => {
    const { titulaire } = await inscrire("identifiants-sas@exemple.fr");
    const juger = (t: string) => dans(titulaire, (m) => filtre(m as unknown as Magasin, t));
    for (const id of COMME_UN_NUMERO) {
      expect(await juger(JSON.stringify({ id })), id).toBe("libre");
      expect(await juger(JSON.stringify({ id, note: "Rappeler au 079 555 01 23" })), id).toBe("personnel");
      expect(await juger(JSON.stringify({ id, client: "48291730" })), id).toBe("personnel");
    }
  });
});

it("un long texte fait d'UUID, ou de leurs débuts, se masque en un temps court", () => {
  const { uuid } = hasard(3);
  for (const t of [JSON.stringify(Array.from({ length: 3_000 }, () => ({ id: uuid() }))), "12345678-1234-4234-8234-".repeat(3_000), "a1b2c3d4-".repeat(9_000), `${COMME_UN_NUMERO[0]} 05 `.repeat(2_000)]) {
    const debut = Date.now();
    pseudonymiser(t, nouvelleTable(), []);
    expect(Date.now() - debut).toBeLessThan(4000);
  }
  // Des milliers de valeurs masquées qui commencent comme un groupe : leur recherche dans les UUID reste courte.
  const table = nouvelleTable();
  for (let i = 0; i < 5_000; i++) table.jetons[`[TELEPHONE_${i + 1}]`] = `0041 79 555 ${i}`;
  const debut = Date.now();
  poserUuid(table)(Array.from({ length: 5_000 }, () => uuid().replace(/-.{4}-/, "-0041-")).join(" "));
  expect(Date.now() - debut).toBeLessThan(1000);
}, 30_000);
