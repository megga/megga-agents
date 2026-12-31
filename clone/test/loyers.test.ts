// Les loyers de référence en France (commun/loyers.ts, src/titulaire/loyers.ts) : le montant de l'arrêté et son plafond, ou ce qui
// manque et aucun montant. Les montants attendus sont lus dans atelier/gabarits/catalogue/_loyers/FR/montants.csv.

import { describe, expect, it } from "vitest";
import livre from "../commun/loyers.json";
import { contenuLoyer, estLoyer } from "../commun/loyers";
import { definition, specialiste } from "../commun/specialistes";
import { LOYER_REFERENCE, outilLoyers } from "../src/titulaire/loyers";
import type { Magasin } from "../src/titulaire/magasin";

type Json = Record<string, any>;

const PARIS = { commune: "Paris", quartier: "Invalides", location: "vide", pieces: 1, construction: "avant 1946", date_bail: "2026-12-31", surface: 20 };
const lire = (entree: unknown): Json => JSON.parse(contenuLoyer(entree));
/** Les montants d'un résultat : référence, majoré, minoré, plafond. */
const montants = (entree: unknown) => {
  const r = lire(entree);
  expect(r.no_amount, JSON.stringify(entree)).toBe(undefined);
  return [r.euros_per_m2.loyer_de_reference, r.euros_per_m2.majore, r.euros_per_m2.minore, r.max_base_rent_euros_per_month];
};
/** Un résultat sans aucun montant : ce qui manque, ou la raison. */
const sansMontant = (entree: unknown) => {
  const r = lire(entree);
  expect(Object.keys(r).filter((k) => k.includes("euros")), JSON.stringify(entree)).toEqual([]);
  return r;
};
const manque = (entree: unknown) => Object.keys(sansMontant(entree).missing ?? {});

describe("le montant", () => {
  it("un studio vide de 20 m² à Paris, secteur 1, avant 1946 : 42,60 € au m², 852,00 €, et de quoi contrôler", () => {
    expect(lire(PARIS)).toEqual({
      territory: "Paris",
      facts: { secteur: "1", location: "vide", pieces: 1, construction: "avant 1946", date_bail: "2026-12-31", surface: 20 },
      euros_per_m2: { loyer_de_reference: 35.5, majore: 42.6, minore: 24.9 },
      max_base_rent_euros_per_month: 852,
      row: { type: "tous", pieces: "1", construction: "avant 1946" },
      order: {
        number: "IDF-2026-06-12-00003",
        title: "Arrêté IDF-2026-06-12-00003 (Paris)",
        url: "https://www.drihl.ile-de-france.developpement-durable.gouv.fr/encadrement-des-loyers-a-paris-a291.html",
        version: "arrêté du 12.06.2026, prolongé par celui du 23.11.2026",
        applies_from: "2026-07-01",
        read_on: "2026-12-31",
      },
      scope: "This is the general rule. The homes it leaves out and the rent supplement (complément de loyer) are in the rule encadrement-loyers. Never say whether a rent is legal.",
    });
  });

  it("meublé, ses propres montants ; le plafond s'arrondit au centime inférieur", () => {
    expect(montants({ ...PARIS, location: "meublé" })).toEqual([40.5, 48.6, 28.4, 972]);
    // 20,55 × 48,6 = 998,73 ; 20,33 × 42,6 = 866,058.
    expect(montants({ ...PARIS, location: "meublé", surface: 20.55 })[3]).toBe(998.73);
    expect(montants({ ...PARIS, surface: 20.33 })[3]).toBe(866.05);
    expect(montants({ ...PARIS, surface: "20,33" })[3]).toBe(866.05);
  });

  it("sans surface, ou illisible : les loyers au m² et aucun plafond", () => {
    for (const surface of [undefined, null, 0, -20, 20.123, "vingt", 100000]) {
      const [reference, majore, minore, plafond] = montants({ ...PARIS, surface });
      expect([reference, majore, minore]).toEqual([35.5, 42.6, 24.9]);
      expect(plafond).toMatch(/^not computed/);
    }
  });

  it("une année tombe dans sa tranche ; à Lyon et Montpellier, la dernière est coupée en deux", () => {
    const tranche = (commune: string, construction: unknown) => lire({ ...PARIS, commune, secteur: "1", construction }).row?.construction;
    for (const [annee, ailleurs, lyon] of [
      [1945, "avant 1946", "avant 1946"],
      [1946, "1946-1970", "1946-1970"],
      ["1970", "1946-1970", "1946-1970"],
      [1990, "1971-1990", "1971-1990"],
      [1991, "après 1990", "1991-2005"],
      [2005, "après 1990", "1991-2005"],
      [2006, "après 1990", "après 2005"],
      ["Avant 1946", "avant 1946", "avant 1946"],
      ["1971 à 1990", "1971-1990", "1971-1990"],
      ["après 2005", "après 1990", "après 2005"],
      ["après 1990", "après 1990", undefined],
      ["1960-1980", undefined, undefined],
    ] as const)
      expect([tranche("Paris", annee), tranche("Lyon", annee), tranche("Montpellier", annee)], String(annee)).toEqual([ailleurs, lyon, lyon]);
    expect(manque({ ...PARIS, commune: "Lyon", secteur: "1", construction: "après 1990" })).toEqual(["construction"]);
    expect(sansMontant({ ...PARIS, commune: "Lyon", secteur: "1", construction: "après 1990" }).missing.construction).toContain("1991-2005, après 2005");
  });

  it("au-delà de 4 pièces : la ligne « 4 et plus » ; à Grenoble, l'arrêté s'arrête à 4", () => {
    expect(lire({ ...PARIS, pieces: 7 }).row.pieces).toBe("4 et plus");
    const meylan = { ...PARIS, commune: "Meylan", date_bail: "2027-01-01" };
    expect(lire({ ...meylan, pieces: 4 }).row.pieces).toBe("4");
    expect(sansMontant({ ...meylan, pieces: 5 }).no_amount).toContain("stops at 4 main rooms");
  });

  it("Montpellier : la réserve, pour un bail signé après le 23.11.2026 seulement", () => {
    const bail = (date_bail: string) => lire({ ...PARIS, commune: "Montpellier", secteur: "1", date_bail }).caveat;
    expect(bail("2026-11-23")).toBe(undefined);
    expect(bail("2026-11-24")).toContain("F36437");
  });
});

describe("la commune et le secteur", () => {
  it("un nom se lit sans accents, tirets, apostrophes ni majuscules ; Paris et Lyon avec leur arrondissement", () => {
    for (const commune of ["PARIS", "Paris 7e", "paris 7ème arrondissement", " Paris  "]) expect(lire({ ...PARIS, commune }).facts.secteur, commune).toBe("1");
    expect(lire({ ...PARIS, commune: "Paris 1er", quartier: "saint germain l auxerrois" }).facts.secteur).toBe("2");
    expect(lire({ ...PARIS, commune: "Lyon 3e", secteur: "zone 2" }).facts.secteur).toBe("2");
    expect(lire({ ...PARIS, commune: "epinay sur seine", type: "maison" }).facts.secteur).toBe("315");
    expect(lire({ ...PARIS, commune: "L’Ile Saint Denis", type: "maison" }).facts.secteur).toBe("312");
  });

  it("un nom inconnu n'est rapproché d'aucun autre", () => {
    for (const commune of ["Marseille", "Saint-Ouen", "Paris 21e", "Lyon 10e", "Pari", "constructor", "__proto__"]) {
      expect(Object.keys(sansMontant({ ...PARIS, commune })), commune).toEqual(["no_amount"]);
      expect(contenuLoyer({ ...PARIS, commune })).toBe(contenuLoyer({ commune: "Marseille" }));
    }
    expect(manque({ ...PARIS, quartier: "Les Invalides de Paris" })).toEqual(["quartier"]);
    // Un quartier d'un autre arrondissement.
    expect(manque({ ...PARIS, commune: "Paris 8e" })).toEqual(["quartier"]);
  });

  it("une carte tranche : les secteurs possibles et l'adresse officielle", () => {
    const secteurs = (commune: string) => sansMontant({ ...PARIS, commune, date_bail: "2027-02-01" }).sector;
    expect(secteurs("Lille")).toEqual({ possible: ["1", "2", "3", "4", "5"], official_map: "https://encadrement-loyers.lille.fr/" });
    expect(secteurs("Bayonne").possible).toEqual(["1", "2", "3"]);
    expect(secteurs("Montreuil").possible).toEqual(["307", "308"]);
    expect(secteurs("Saint-Denis").possible).toEqual(["311", "312", "317"]);
    expect(secteurs("Saint-Denis").note).toContain("ancienne commune de Pierrefitte-sur-Seine");
    expect(lire({ ...PARIS, commune: "Pierrefitte-sur-Seine", type: "maison" }).facts.secteur).toBe("317");
  });

  it("une commune de la métropole de Grenoble encadrée en partie : la carte d'abord, et la limite dite avec le montant", () => {
    const fontaine = { ...PARIS, commune: "Fontaine", date_bail: "2027-01-01" };
    expect(manque(fontaine)).toEqual(["secteur"]);
    expect(sansMontant(fontaine).sector).toEqual({ possible: ["A"], official_map: "https://www.grenoblealpesmetropole.fr/loyers", limit: "Only part of this commune is covered: the official map must place the address in the sector." });
    expect(lire({ ...fontaine, secteur: "A" }).limit).toContain("Only part of this commune");
    expect(lire({ ...fontaine, commune: "Meylan" }).limit).toBe(undefined);
    expect(lire({ ...fontaine, commune: "Meylan" }).facts.secteur).toBe("A");
  });

  it("un secteur que la commune ne peut pas avoir est redemandé, jamais recopié ni remplacé", () => {
    for (const secteur of ["310", "99", "le 318 je crois", 7, {}]) {
      const r = sansMontant({ ...PARIS, commune: "Stains", type: "maison", secteur });
      expect([Object.keys(r.missing), r.facts.secteur, r.sector.possible], String(secteur)).toEqual([["secteur"], "?", ["318"]]);
    }
    expect(manque({ ...PARIS, secteur: "2" })).toEqual(["secteur"]);
  });

  it("le type ne compte que là où l'arrêté sépare la maison de l'appartement", () => {
    const type = (commune: string, secteur?: string) => Object.keys(lire({ ...PARIS, commune, secteur }).missing ?? {});
    for (const [commune, secteur] of [["Stains"], ["Bobigny"], ["Bordeaux", "1"], ["Biarritz"]]) expect(type(commune, secteur), commune).toEqual(["type"]);
    for (const [commune, secteur] of [["Paris", "1"], ["Saint-Ouen-sur-Seine"], ["Les Lilas"], ["Pantin"], ["Lille", "1"], ["Lyon", "1"], ["Montpellier", "1"]]) expect(type(commune, secteur), commune).toEqual([]);
    // Montreuil est en 307 ou en 308 : le type n'y compte dans aucun des deux.
    expect(type("Montreuil")).toEqual(["secteur"]);
    expect(type("Saint-Denis")).toEqual(["secteur", "type"]);
  });
});

describe("la date du bail et ce qui manque", () => {
  it("hors de l'arrêté : la raison, l'arrêté, aucun montant", () => {
    const raison = (commune: string, date_bail: string, secteur?: string) => lire({ ...PARIS, commune, secteur, date_bail }).no_amount;
    expect(raison("Meylan", "2026-12-31")).toContain("signed from 2027-01-01");
    expect(raison("Meylan", "2027-01-01")).toBe(undefined);
    expect(raison("Lille", "2027-03-31", "1")).toBe(undefined);
    expect(raison("Lille", "2027-04-01", "1")).toContain("ended on 2027-03-31");
    // Paris n'écrit pas de fin : un nouvel arrêté est attendu à sa date de relecture.
    expect(raison("Paris", "2027-06-30")).toBe(undefined);
    expect(raison("Paris", "2027-07-01")).toContain("expected from 2027-07-01");
    expect(sansMontant({ commune: "Lille", date_bail: "2027-04-01" }).order.applies_until).toBe("2027-03-31");
  });

  it("chaque fait qui manque est demandé, tous à la fois", () => {
    for (const vide of [undefined, null, {}, [], "Paris", { commune: "  " }, { commune: ["Paris"] }])
      expect(manque(vide), JSON.stringify(vide)).toEqual(["commune", "location", "pieces", "construction", "date_bail"]);
    expect(manque({ commune: "Paris" })).toEqual(["quartier", "location", "pieces", "construction", "date_bail"]);
    for (const [fait, illisibles] of Object.entries({
      location: ["loué", 1, null],
      pieces: [0, -1, 2.5, "deux", 100, null],
      construction: ["ancien", 190, "avant", "1970-1946", "avant 1946-1970", null],
      date_bail: ["31/12/2026", "2026-02-30", "2026-13-01", "demain", 20261231, null],
    }))
      for (const v of illisibles) expect(manque({ ...PARIS, [fait]: v }), `${fait} ${v}`).toEqual([fait]);
  });
});

describe("un résultat se reconnaît en refaisant son calcul (la passerelle s'y fie)", () => {
  // Chaque commune, chaque quartier et chaque secteur, avec des faits complets ou non.
  const communes = livre.territoires.flatMap((t) => t.communes.flatMap((c) => [undefined, "?", ...c.secteurs].map((secteur) => ({ commune: c.nom, secteur }))));
  const quartiers = livre.quartiers.map((q) => ({ commune: "Paris", quartier: q.nom }));
  const lieux: Json[] = [{}, { commune: "Marseille" }, ...communes, ...quartiers];
  const faits: Json[] = [
    {},
    { type: "maison", pieces: 5 },
    ...["2026-12-31", "2027-02-01", "2028-06-01"].flatMap((date_bail) =>
      ["vide", "meublé"].flatMap((location) => ["1932", "après 1990", 2001].map((construction) => ({ location, construction, date_bail, type: "appartement", pieces: 3, surface: 45.5 }))),
    ),
  ];

  it("tout résultat est reconnu, et aucun n'approche la borne de lecture", () => {
    let long = 0;
    for (const l of lieux)
      for (const f of faits) {
        const contenu = contenuLoyer({ ...l, ...f });
        long = Math.max(long, contenu.length);
        if (!estLoyer(contenu)) throw new Error(`non reconnu : ${contenu}`);
      }
    expect(long < 1_600).toBe(true);
  });

  it("un caractère changé, un fait qui ne donne pas ce montant, un ajout : non", () => {
    const vrai = contenuLoyer(PARIS);
    const r = JSON.parse(vrai);
    for (const faux of [
      "",
      "null",
      "[]",
      "{}",
      '{"facts":{}}',
      `${vrai} `,
      vrai.replace("852", "853"),
      vrai.replace('"surface":20', '"surface":21'),
      vrai.replace('"secteur":"1"', '"secteur":"2"'),
      vrai.replace('"territory":"Paris"', '"territory":"Lyon et Villeurbanne"'),
      JSON.stringify({ ...r, note: "x" }),
      JSON.stringify({ ...r, facts: { ...r.facts, nom: "Zébulon" } }),
      JSON.stringify(r, null, 1),
    ])
      expect(estLoyer(faux), faux.slice(0, 80)).toBe(false);
  });

  it("rien de l'entrée n'y est recopié : ni la commune, ni le quartier, ni un mot de plus", () => {
    const contenu = contenuLoyer({ ...PARIS, commune: "Paris 7ème", secteur: "SECTEUR 1", note: "Zébulon", territory: "Zébulon", facts: { nom: "Zébulon" } });
    expect(contenu).toBe(contenuLoyer(PARIS));
    expect(contenu).not.toMatch(/Zébulon|Invalides/i);
    expect(contenuLoyer({ commune: "Zébulon", quartier: "Zébulon", secteur: "Zébulon" })).not.toContain("Zébulon");
    expect(contenuLoyer({ commune: "Lille", secteur: "Zébulon", construction: "Zébulon", date_bail: "Zébulon" })).not.toContain("Zébulon");
  });
});

describe("à qui l'outil est offert", () => {
  const n: string[] = [];
  const m = { compter: (nom: string) => void n.push(nom) } as unknown as Magasin;

  it("à un agent de l'immobilier seulement ; il ne fait que lire", async () => {
    expect(outilLoyers(m, [])).toBe(undefined);
    expect(outilLoyers(m, specialiste(definition(), "finance-bookkeeper-controller")!.metiers)).toBe(undefined);
    const p = outilLoyers(m, specialiste(definition(), "real-estate-buyer-seller")!.metiers)!;
    expect([p.outil.nom, p.outil.genre, p.outil.domaine]).toEqual([LOYER_REFERENCE, "lire", "administratif"]);
    const r = await p.executer({ type: "outil", id: "toolu_x", nom: LOYER_REFERENCE, entree: PARIS }, "tache");
    expect(r).toEqual({ contenu: contenuLoyer(PARIS), action: { outil: LOYER_REFERENCE, decision: "lu" } });
    expect(n).toEqual(["loyers_lus"]);
  });
});
