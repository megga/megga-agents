import { describe, expect, it } from "vitest";
import {
  jourCourt,
  jourDuJour,
  jourTape,
  JOURS_MAX_RECHARGE,
  lireJour,
  lireMontant,
  lireRecharge,
  partRestante,
  vueSolde,
  type Solde,
} from "@/lib/admin/soldes-vue";

// Les soldes des fournisseurs vus par l'écran (toile Console MEGGA, Sante.dc.html, bloc Soldes) : la part de l'arc, ce que
// l'anneau et sa légende disent, et la lecture d'une recharge tapée, la même pour la fenêtre et pour la route.

const telnyx: Solde = { id: "telnyx", nom: "Telnyx", unite: "USD", restant: 84.2, reference: 100, estime: false, remiseAZero: null, etat: "bon" };
const elevenlabs: Solde = { id: "elevenlabs", nom: "ElevenLabs", unite: "caracteres", restant: 21_840_000, reference: 33_000_000, estime: false, remiseAZero: "2027-01-04", etat: "bon" };
const google: Solde = { id: "google", nom: "Google", unite: "USD", restant: 37.1, reference: 50, estime: true, remiseAZero: null, etat: "bon" };

describe("la part de l'arc", () => {
  it("va de 0 à 1 ; sans rien lu ou sans rien de reste, 0 ; sans référence, plein", () => {
    expect(partRestante(84.2, 100)).toBeCloseTo(0.842);
    expect(partRestante(150, 100)).toBe(1);
    expect(partRestante(0, 100)).toBe(0);
    expect(partRestante(-3, 100)).toBe(0);
    expect(partRestante(null, 100)).toBe(0);
    expect(partRestante(12, null)).toBe(1);
    expect(partRestante(12, 0)).toBe(1);
  });
});

describe("un fournisseur à l'écran", () => {
  it("Telnyx : deux décimales et l'unité, un nom accessible qui dit la valeur, l'arc à sa part, aucun mot d'état", () => {
    expect(vueSolde(telnyx)).toMatchObject({
      id: "telnyx", nom: "Telnyx", teinte: 1, nombre: "84,20", unite: "USD", libelle: "Telnyx 84,20 USD", part: 84.2,
      arcPanne: false, pistePanne: false, tiretee: false, etat: null, estime: false, date: null, recharge: false,
    });
  });

  it("ElevenLabs : des millions à une décimale, « caractères », la date courte de la remise à zéro", () => {
    const v = vueSolde(elevenlabs);
    expect(v).toMatchObject({ teinte: 2, unite: "caractères", part: 66.2, recharge: false });
    expect(v.nombre).toBe("21,8 M");
    expect(v.libelle).toBe("ElevenLabs 21,8 M caractères");
    expect(v.date).toBe("Remise à zéro le 4 janv.");
  });

  it("ElevenLabs sous le million de caractères : le nombre entier, jamais « 0,0 M »", () => {
    const v = vueSolde({ ...elevenlabs, restant: 40_000, reference: 500_000, etat: "bas" });
    expect(v.nombre).toBe("40'000");
    expect(v.libelle).toBe("ElevenLabs 40'000 caractères");
    expect(vueSolde({ ...elevenlabs, restant: 999_999 }).nombre).toBe("999'999");
    expect(vueSolde({ ...elevenlabs, restant: 1_000_000 }).nombre).toBe("1,0\u00a0M");
  });

  it("Google : estimé, la piste en tirets, un badge « Estimé », le « + »", () => {
    expect(vueSolde(google)).toMatchObject({ teinte: 3, nombre: "37,10", part: 74.2, tiretee: true, estime: true, recharge: true });
  });

  it("Bas : l'arc passe au rouge et le mot est « Bas » ; Vide : la piste passe au rouge, plus d'arc, « Vide »", () => {
    expect(vueSolde({ ...telnyx, restant: 6.4, etat: "bas" })).toMatchObject({ arcPanne: true, pistePanne: false, part: 6.4, etat: { ton: "panne", texte: "Bas" } });
    expect(vueSolde({ ...telnyx, restant: 0, etat: "vide" })).toMatchObject({ arcPanne: false, pistePanne: true, part: 0, nombre: "0,00", etat: { ton: "panne", texte: "Vide" } });
  });

  it("Indisponible : un tiret court, aucune unité, le nom seul comme nom accessible, aucune date", () => {
    const v = vueSolde({ ...elevenlabs, restant: null, reference: null, remiseAZero: null, etat: "indisponible" });
    expect(v).toMatchObject({ nombre: "-", unite: "", libelle: "ElevenLabs", part: 0, date: null, etat: { ton: "silence", texte: "Indisponible" } });
    // Même avec une date reçue, un solde indisponible ne la montre pas.
    expect(vueSolde({ ...elevenlabs, restant: null, remiseAZero: "2027-01-04", etat: "indisponible" }).date).toBeNull();
  });

  it("Google pas encore estimé : l'anneau vide, le « + » seul, ni mot d'état ni badge « Estimé »", () => {
    const v = vueSolde({ ...google, restant: null, reference: null, etat: "pas_estime" });
    expect(v).toMatchObject({ nombre: "-", unite: "", libelle: "Google", part: 0, tiretee: true, etat: null, estime: false, recharge: true });
  });

  it("un jour de remise à zéro illisible ne se montre pas", () => {
    expect(vueSolde({ ...elevenlabs, remiseAZero: "demain" }).date).toBeNull();
    expect(jourCourt("2027-02-30")).toBeNull();
    expect(jourCourt(null)).toBeNull();
    expect(jourCourt("4 janvier")).toBeNull();
    expect(jourCourt("2026-12-05")).toBe("5 déc.");
  });
});

describe("un montant tapé", () => {
  it("se lit avec la virgule ou le point, les espaces et les apostrophes des milliers", () => {
    expect(lireMontant("50")).toBe(50);
    expect(lireMontant("50,25")).toBe(50.25);
    expect(lireMontant("50.5")).toBe(50.5);
    expect(lireMontant("1 250,00")).toBe(1250);
    expect(lireMontant("1'250")).toBe(1250);
    expect(lireMontant("1 250")).toBe(1250);
    expect(lireMontant("999999,99")).toBe(999999.99);
    expect(lireMontant(50)).toBe(50);
  });

  it("refuse zéro, le négatif, trois décimales, trop de chiffres, du texte et tout ce qui n'est pas un texte ou un nombre", () => {
    for (const x of ["", "0", "0,00", "-5", "5,123", "1000000", "abc", "5 USD", "5,", ",5", "1e3", null, undefined, {}, [], true]) expect(lireMontant(x)).toBeNull();
    expect(lireMontant(Number.NaN)).toBeNull();
    expect(lireMontant(0)).toBeNull();
  });
});

describe("un jour tapé", () => {
  const AUJOURDHUI = "2026-12-13";

  it("JJ.MM.AAAA se lit AAAA-MM-JJ, aujourd'hui compris, jusqu'à 400 jours en arrière", () => {
    expect(lireJour("13.12.2026", AUJOURDHUI)).toBe("2026-12-13");
    expect(lireJour(" 05.12.2026 ", AUJOURDHUI)).toBe("2026-12-05");
    expect(lireJour("29.02.2024", "2024-03-01")).toBe("2024-02-29");
    // 400 jours avant le 13.12.2026 : le 08.11.2025
    expect(lireJour("08.11.2025", AUJOURDHUI)).toBe("2025-11-08");
    expect(JOURS_MAX_RECHARGE).toBe(400);
  });

  it("refuse un jour futur, un jour trop ancien, un jour qui n'existe pas et toute autre forme", () => {
    expect(lireJour("14.12.2026", AUJOURDHUI)).toBeNull();
    expect(lireJour("01.01.2027", AUJOURDHUI)).toBeNull();
    expect(lireJour("07.11.2025", AUJOURDHUI)).toBeNull();
    expect(lireJour("31.02.2026", AUJOURDHUI)).toBeNull();
    expect(lireJour("29.02.2026", AUJOURDHUI)).toBeNull();
    expect(lireJour("00.12.2026", AUJOURDHUI)).toBeNull();
    expect(lireJour("13.13.2026", AUJOURDHUI)).toBeNull();
    for (const x of ["", "2026-12-13", "13/12/2026", "13.12.26", "1.2.2026", "demain", null, undefined, 20261213, {}]) expect(lireJour(x, AUJOURDHUI)).toBeNull();
  });

  it("jourTape remet AAAA-MM-JJ en JJ.MM.AAAA, et le jour du jour est le jour UTC, celui de la porte", () => {
    expect(jourTape("2026-12-05")).toBe("05.12.2026");
    expect(jourDuJour(new Date("2026-12-12T23:30:00Z"))).toBe("2026-12-12");
    expect(jourDuJour(new Date("2026-12-13T00:00:00Z"))).toBe("2026-12-13");
    expect(jourDuJour(new Date("2026-07-01T23:59:59Z"))).toBe("2026-07-01");
  });
});

describe("une recharge tapée", () => {
  it("se lit entière, le montant en nombre et le jour en AAAA-MM-JJ ; un seul des deux illisible la refuse", () => {
    expect(lireRecharge({ montant: "50,00", date: "05.12.2026" }, "2026-12-13")).toEqual({ montant: 50, date: "2026-12-05" });
    expect(lireRecharge({ montant: "0", date: "05.12.2026" }, "2026-12-13")).toBeNull();
    expect(lireRecharge({ montant: "50", date: "14.12.2026" }, "2026-12-13")).toBeNull();
    expect(lireRecharge({ montant: "50" }, "2026-12-13")).toBeNull();
    for (const x of [null, undefined, "50", 5, []]) expect(lireRecharge(x, "2026-12-13")).toBeNull();
  });
});
