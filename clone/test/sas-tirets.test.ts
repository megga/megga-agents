// Un texte copié du web ou d'un traitement de texte porte souvent un autre tiret que « - ». Le sas lit chacun d'eux comme
// « - » dans un téléphone et une adresse e-mail, et le retour rend la valeur avec le tiret qu'elle portait.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Connu, RequeteModele } from "../commun/modele";
import { fuite, nouvelleTable, pseudonymiser, pseudonymiserLu, reidentifier } from "../passerelle/src/pseudonymes";
import { journal, viderJournaux } from "./c3-outils";

/** Tous les tirets d'Unicode, le signe moins compris, sauf « - ». */
const TIRETS = Array.from({ length: 0x20000 }, (_, i) => String.fromCodePoint(i)).filter((c) => c !== "-" && /[\p{Pd}\u2212]/u.test(c));
/** Ceux qu'on rencontre : insécable, demi-cadratin, cadratin, signe moins. */
const COURANTS = ["\u2010", "\u2011", "\u2013", "\u2014", "\u2212"];
/** Ceux d'un mot composé. Les autres séparent plus souvent deux valeurs. */
const TRAITS = ["\u2010", "\u2011", "\ufe63", "\uff0d"];
/** Ceux d'une incise (« écrivez-moi—paul@… ») : jamais d'une adresse avant son « @ ». */
const INCISES = ["\u2014", "\u2015", "\u2e3a", "\u2e3b", "\ufe31", "\ufe58"];
const avec = (t: string, tiret: string) => t.replaceAll("-", tiret);

/** L'aller du sas, dont le retour doit rendre le texte de départ, sans rien que le contrôle de sortie trouve. */
function sas(texte: string, connus: Connu[] = [], masquer = pseudonymiserLu) {
  const table = nouvelleTable();
  const sorti = masquer(texte, table, connus).texte;
  expect(reidentifier(sorti, table)).toBe(texte);
  expect(fuite(JSON.stringify(sorti), table, connus, [sorti])).toBeNull();
  return { sorti, jetons: table.jetons };
}

/** Ce qui sort, et les valeurs de ses jetons dans l'ordre. */
function lus(texte: string, connus: Connu[] = []): [string, string[]] {
  const { sorti, jetons } = sas(texte, connus);
  return [sorti, (sorti.match(/\[[A-Z]+_\d+\]/g) ?? []).map((j) => jetons[j])];
}
/** « _ » est le tiret, sauf dans un jeton. */
const colle = (t: string, tiret: string) => t.replace(/_(?!\d+\])/g, tiret);

describe("les tirets d'Unicode", () => {
  it("un téléphone est masqué entier, et revient avec son tiret", () => {
    expect(TIRETS).toEqual(expect.arrayContaining(COURANTS));
    for (const tel of ["+41-79-555-01-23", "+41 79 555-01-23", "0041-79-555-01-23", "079-555-01-23", "079 555-0123", "06-12-34-56-78", "415-555-0134", "(415) 555-0134", "1-415-555-0134", "030-12345678", "+41 (0)79-555-01-23", "079 - 555 01 23"])
      for (const tiret of TIRETS) {
        const ecrit = avec(tel, tiret);
        for (const masquer of [pseudonymiser, pseudonymiserLu]) expect(sas(`Appelez le ${ecrit}, merci`, [], masquer), ecrit).toEqual({ sorti: "Appelez le [TELEPHONE_1], merci", jetons: { "[TELEPHONE_1]": ecrit } });
      }
  });

  it("un téléphone réparti dans des cellules est masqué entier", () => {
    for (const tel of ["+41 79\t555-01-23", "079\t555-01-23", "+41\t79-555-01-23", "+41-79-5\t55-01-23"])
      for (const tiret of TIRETS) expect(sas(`Paul\t${avec(tel, tiret)}`).sorti, avec(tel, tiret)).toBe("Paul\t[TELEPHONE_1]");
  });

  it("un signe réservé à la lecture, dans un texte reçu, n'est qu'un signe", () => {
    for (const tiret of COURANTS) expect(sas(`a \uFDD0 b \uFDD1 c ${avec("079-555-01-23", tiret)}`).sorti).toBe("a \uFDD0 b \uFDD1 c [TELEPHONE_1]");
  });

  it("une adresse e-mail est masquée entière, et revient avec son tiret", () => {
    for (const adresse of ["jean-pierre.dupont@exemple.ch", "a@mon-domaine.ch", "jean-pierre@mon-domaine.co.uk", "a@mail.mon-domaine.ch"])
      for (const tiret of TIRETS) {
        if (INCISES.includes(tiret) && adresse.startsWith("jean")) continue;
        if (!TRAITS.includes(tiret) && adresse.includes("mail.")) continue;
        const ecrit = avec(adresse, tiret);
        for (const texte of [`Écrire à ${ecrit}.`, `Écrire à ${ecrit}.Merci`]) expect(sas(texte), ecrit).toEqual({ sorti: texte.replace(ecrit, "[COURRIEL_1]"), jetons: { "[COURRIEL_1]": ecrit } });
        expect(sas(`Bonjour,\\n${ecrit}`).jetons, ecrit).toEqual({ "[COURRIEL_1]": ecrit });
        expect(sas(JSON.stringify({ a: `Bonjour,\n${ecrit}\nvoir "x"` })).jetons, ecrit).toEqual({ "[COURRIEL_1]": ecrit });
      }
  });

  it("un trait d'union insécable reste à l'adresse, avec ses majuscules et ses chiffres", () => {
    for (const tiret of TRAITS)
      for (const [devant, a] of [["Écrire à ", "Jean-Pierre@exemple.ch"], ["Écrire à ", "Jean-Pierre.Dupont@exemple.ch"], ["Contact ", "JEAN-PIERRE@EXEMPLE.CH"], ["Écrire à ", "j.dupont75-pro@exemple.ch"], ["Écrire à ", "a@mail.Mon-Domaine.ch"]])
        expect(lus(devant + avec(a, tiret)), a).toEqual([`${devant}[COURRIEL_1]`, [avec(a, tiret)]]);
    for (const tiret of TRAITS) expect(sas(`14 bis, avenue Tissot${tiret}Marc-Roy@exemple.fr`).sorti).toBe("[ADRESSE_1][COURRIEL_1]");
    expect(lus(avec("paul@exemple.co.uk-24.12.2026-julie.martin@exemple.ch", "\u2011"))[1]).toEqual(["paul@exemple.co.uk", "julie.martin@exemple.ch"]);
    expect(lus(avec("voir\\n+41 79 555 01 23-jean-pierre@exemple.ch", "\u2011"))).toEqual(["voir\\n[TELEPHONE_1]\u2011[COURRIEL_1]", ["+41 79 555 01 23", "jean\u2011pierre@exemple.ch"]]);
    expect(lus(avec("voir\\n+41-79-555-01-23-jean@exemple.ch", "\u2011"))[0]).toBe("voir\\n[TELEPHONE_1]\u2011[COURRIEL_1]");
    expect(lus("admin@localhost\u2013paul.durand@client.ch")[1]).toEqual(["paul.durand@client.ch"]);
  });

  it("une adresse connue n'est pas prise pour la fin ou le début d'une autre", () => {
    const connus: Connu[] = [{ genre: "courriel", valeur: "dupont@exemple.ch" }, { genre: "courriel", valeur: "paul@exemple.co" }, { genre: "personne", valeur: "Claire Bernard" }];
    for (const tiret of TRAITS)
      for (const adresse of ["jean-dupont@exemple.ch", "paul@exemple.co-op.ch", "claire-anne@exemple.ch"].map((a) => avec(a, tiret)))
        for (const texte of [`Voir ${adresse}`, `Merci,\\n${adresse}`]) expect(sas(texte, connus).jetons, texte).toEqual({ "[COURRIEL_1]": adresse });
  });

  it("un téléphone qu'un tiret sépare de ce qui le précède reste masqué entier", () => {
    for (const tiret of COURANTS)
      for (const tel of ["079 555 01 23", "+41 79 555 01 23", "06 12 34 56 78", "079/555 01 23", "079\t555 01 23", "020 7946 0958", "0041 79 555 01 23", "415-555-0134"])
        for (const devant of ["079 555 01 24", "8", "0", "0505", "Lot 12", "2026", "14h30", "24.12.2026", "Paul", "1250.00"])
          for (const s of [tiret, ` ${tiret} `, `${tiret} `, ` ${tiret}`]) expect(sas(`${devant}${s}${tel}`).sorti, `${devant}${s}${tel}`).toMatch(/\[TELEPHONE_\d\]$/);
  });

  it("un tiret long entre deux valeurs n'en fait pas une", () => {
    for (const tiret of ["\u2013", "\u2014", "\u2212"])
      for (const [avant, apres, jetons] of [
        ["Paul Durand", "julie@exemple.fr", ["Paul Durand", "julie@exemple.fr"]],
        ["02 555 01 23", "julie@exemple.fr", ["02 555 01 23", "julie@exemple.fr"]],
        ["julie@exemple.fr", "02 555 01 23", ["julie@exemple.fr", "02 555 01 23"]],
        ["079/555 01 23", "12 rue du Lac", ["079/555 01 23", "12 rue du Lac"]],
      ] as [string, string, string[]][])
        for (const connus of [[], [{ genre: "courriel", valeur: "julie@exemple.fr" }]] as Connu[][]) expect(Object.values(sas(`${avant}${tiret}${apres}`, connus).jetons).sort(), `${avant}${tiret}${apres}`).toEqual([...jetons].sort());
  });

  it("deux valeurs collées par un autre tiret se masquent chacune", () => {
    for (const tiret of COURANTS)
      for (const [valeurs, sorti] of [
        [["julie.martin@exemple.fr", "paul.durand@client.ch"], "[COURRIEL_1]-[COURRIEL_2]"],
        [["paul@exemple.ch", "julie.martin@exemple.ch", "marc.dupont@exemple.ch"], "[COURRIEL_1]-[COURRIEL_2]-[COURRIEL_3]"],
        [["a@mail.mon-domaine.ch", "paul@exemple.ch"], "[COURRIEL_1]-[COURRIEL_2]"],
        [["a@mail.mon-domaine.ch", "paul.durand@exemple.ch"], "[COURRIEL_1]-[COURRIEL_2]"],
        [["02 555 01 23", "julie@exemple.fr"], "[TELEPHONE_1]-[COURRIEL_1]"],
        [["020 7946 0958", "a@exemple.co.uk"], "[TELEPHONE_1]-[COURRIEL_1]"],
        [["Paul Durand", "julie@exemple.fr"], "[PERSONNE_1]-[COURRIEL_1]"],
        [["1003 Lausanne", "info@exemple.ch"], "[ADRESSE_1]-[COURRIEL_1]"],
      ] as [string[], string][]) expect(lus(valeurs.join(tiret)), valeurs.join(tiret)).toEqual([avec(sorti, tiret), valeurs]);
    for (const tiret of COURANTS)
      for (const [t, sorti] of [
        ["paul@exemple.ch._julie.martin@exemple.ch", "[COURRIEL_1]._[COURRIEL_2]"],
        ["paul@exemple.ch_Dr.Martin Durand", "[COURRIEL_1]_Dr.[PERSONNE_1]"],
        ["paul@exemple.ch_dr.martin durand", "[COURRIEL_1]_dr.[PERSONNE_1]"],
        ["paul@exemple.ch_réf.AB12345", "[COURRIEL_1]_réf.[NUMERO_1]"],
      ]) expect(sas(colle(t, tiret), (t.match(/martin durand/i) ?? []).map((valeur) => ({ genre: "personne", valeur }))).sorti, colle(t, tiret)).toBe(colle(sorti, tiret));
  });

  it("« - » sépare aussi deux adresses, ou un téléphone et une adresse", () => {
    for (const valeurs of [
      ["julie.martin@exemple.fr", "paul.durand@client.ch"], ["paul@exemple.ch", "julie.martin@exemple.ch", "marc.dupont@exemple.ch"], ["a@mail.mon-domaine.ch", "paul@exemple.ch"],
      ["a@mail.mon-domaine.ch", "paul.durand@exemple.ch"], ["paul@exemple.co-op.ch", "julie@exemple.ch"], ["paul@mail.mon-client.ch", "jean-paul.durand@exemple.ch"],
      ["02 555 01 23", "julie@exemple.fr"], ["(415) 555-0134", "julie@exemple.fr"], ["+41 79 555-01-23", "julie@exemple.fr"], ["079/555 01 23", "julie@exemple.fr"],
    ]) expect(lus(valeurs.join("-"))[1], valeurs.join("-")).toEqual(valeurs);
    expect(lus("a@aide.ma-boutique.com.julie@exemple.fr")[1]).toEqual(["a@aide.ma-boutique.com", "julie@exemple.fr"]);
    expect(lus("a@mail.mon-domaine.ch\u2014paul.durand@exemple.ch")[1]).toEqual(["a@mail.mon-domaine.ch", "paul.durand@exemple.ch"]);
  });

  it("« - » sépare un nom de son adresse, et une adresse du titre ou de la référence qui la suit", () => {
    for (const [t, sorti, adresse] of [
      ["Paul Durand-paul.durand@exemple.fr", "[PERSONNE_1]-[COURRIEL_1]", "paul.durand@exemple.fr"],
      ["Paul Durand-pdurand@exemple.fr", "[PERSONNE_1]-[COURRIEL_1]", "pdurand@exemple.fr"],
      ["Hélène Müller-Roy-helene.mueller.muller-roy@exemple.fr", "[PERSONNE_1]-[COURRIEL_1]", "helene.mueller.muller-roy@exemple.fr"],
      ["paul@exemple.ch-Dr.Martin Durand", "[COURRIEL_1]-Dr.[PERSONNE_1]", "paul@exemple.ch"],
      ["paul@exemple.ch-réf.AB12345", "[COURRIEL_1]-réf.[NUMERO_1]", "paul@exemple.ch"],
      ["paul@exemple.ch-réf.AB1234", "[COURRIEL_1]1234", "paul@exemple.ch-réf.AB"],
    ]) expect([sas(t).sorti, sas(t).jetons["[COURRIEL_1]"]], t).toEqual([sorti, adresse]);
    // Si une autre personne connue a ce prénom, le nom partirait en clair, seul entre deux jetons.
    expect(sas("Paul Durand-paul.durand@exemple.fr", [{ genre: "personne", valeur: "Paul Roy" }]).sorti).toBe("[PRENOM_1] [COURRIEL_1]");
    expect(sas("Paul Durand-paul.durand@exemple.fr", [{ genre: "personne", valeur: "Paul Durand" }]).sorti).toBe("[PERSONNE_1]-[COURRIEL_1]");
    // Derrière un autre nom, « Paul » serait pris avec lui, et « Durand » resterait seul.
    for (const devant of ["Mme Claire Bernard ", "Mme Claire Bernard - ", "1003 Lausanne-"]) expect(sas(`${devant}Paul Durand-paul.durand@exemple.fr`).sorti).not.toContain("Durand");
    expect(sas("Mme Claire Bernard Paul Durand-paul.durand@exemple.fr").jetons["[COURRIEL_1]"]).toBe("Durand-paul.durand@exemple.fr");
    // Une description d'outil ne masque pas les noms : le nom reste à l'adresse.
    const table = nouvelleTable();
    expect(pseudonymiser("Paul Durand-paul.durand@exemple.fr", table, [], false, undefined, false).texte).toBe("Paul [COURRIEL_1]");
  });

  it("une adresse n'est séparée du nom qui la précède que si elle répète le prénom et le nom", () => {
    for (const [nom, a] of [["Dupont", "Jean-Pierre.Dupont@exemple.ch"], ["Écrire à Dupont", "Jean-Pierre.Dupont@exemple.ch"], ["Roy", "Marie-Claire.Roy@exemple.ch"], ["Claire", "Marie-claire@exemple.ch"], ["Pierre", "Jean-Pierre.Dupont@exemple.ch"], ["Hélène", "Müller-Roy-helene@exemple.fr"]])
      expect(sas(`${nom} ${a}`).jetons["[COURRIEL_1]"], nom + a).toBe(a);
  });

  it("une adresse reste masquée devant une note, une heure ou une date collée, même connue", () => {
    for (const tiret of ["-", ...COURANTS])
      for (const note of ["1", "\u00b9", ".14h30", ".24.12.2026", ".B", ".1"])
        for (const connus of [[], [{ genre: "courriel", valeur: "julie.martin@exemple.fr" }]] as Connu[][]) {
          const t = `Voir julie.martin@exemple.fr${note}${tiret}paul.durand@client.ch`;
          const { sorti, jetons } = sas(t, connus);
          expect(sorti, t).not.toMatch(/julie|martin|paul|durand|client/);
          expect(Object.values(jetons), t).toContain("julie.martin@exemple.fr");
        }
  });

  it("une adresse en capitales se coupe et se garde comme les autres", () => {
    for (const tiret of COURANTS) {
      expect(sas(`MARIE.ROY@EXEMPLE.CH${tiret}Dr.Martin Vial`).sorti).toBe(`[COURRIEL_1]${tiret}Dr.[PERSONNE_1]`);
      expect(lus(`MARIE.ROY@EXEMPLE.CH${tiret}JULIE.VIAL@CLIENT.CH`)[1]).toEqual(["MARIE.ROY@EXEMPLE.CH", "JULIE.VIAL@CLIENT.CH"]);
    }
    for (const tiret of ["-", ...TRAITS]) expect(lus(`MARIE@MAIL.MON${tiret}DOMAINE.CH`)[1]).toEqual([`MARIE@MAIL.MON${tiret}DOMAINE.CH`]);
    for (const tiret of ["-", ...COURANTS])
      for (const note of ["1", "\u00b9", ".1", ".14h30", ".B"]) expect(sas(`info@exemple.ch${note}${tiret}Dr.Martin Vial`).sorti, note + tiret).toBe(`[COURRIEL_1]${note}${tiret}Dr.[PERSONNE_1]`);
  });

  it("un « \\t » écrit entre une rue et une adresse revient tel quel", () => {
    for (const tiret of COURANTS) expect(sas(`12 rue du Moulin ${tiret} \\t${tiret}info@exemple.ch`).jetons["[COURRIEL_1]"]).toBe("info@exemple.ch");
  });

  it("un numéro collé à une adresse par « - » reste masqué", () => {
    for (const t of ["paul@exemple.ch-client.ABC4829173", "paul@exemple.ch-dossier.FR20260012", "paul@exemple.ch-police.AB1234.ch"]) expect(sas(t).sorti, t).not.toMatch(/\d{4}/);
  });

  it("un numéro court s'arrête aussi à ce qu'un tiret long lui colle", () => {
    for (const tiret of COURANTS)
      for (const [t, sorti] of [
        ["02 555 01 23_14:30", "[TELEPHONE_1]_14:30"],
        ["02 555 01 23_24.12.2026", "[TELEPHONE_1]_24.12.2026"],
        ["02 555 01 23_2026", "[TELEPHONE_1]_2026"],
        ["02 555 01 23_100.50 CHF", "[TELEPHONE_1]_100.50 CHF"],
        ["02 555 01 23_12 rue du Lac", "[TELEPHONE_1]_[ADRESSE_1]"],
        ["+352 26 12 34_079\t555 01 23", "[TELEPHONE_1]_[TELEPHONE_2]"],
        ["+352 26 12 34_1003 Lausanne\n1003 Lausanne", "[TELEPHONE_1]_[ADRESSE_1]\n[ADRESSE_1]"],
        ["+423 235 01 23_9490 Vaduz", "[TELEPHONE_1]_9490 Vaduz"],
        ["02 555 01 23_079\t555 01 23", "[TELEPHONE_1]_[TELEPHONE_2]"],
        ["02 555 01 23_079\\t555 01 23", "[TELEPHONE_1]_[TELEPHONE_2]"],
        ["voir\\n+41 79\t555 01 23_24.12.2026", "voir\\n[TELEPHONE_1]_24.12.2026"],
        ["voir\\n079\t555 01 23_1250.00", "voir\\n[TELEPHONE_1]_1250.00"],
        ["8_0041_79_555_01_23", "8_[TELEPHONE_1]"],
      ]) expect(sas(colle(t, tiret)).sorti, colle(t, tiret)).toBe(colle(sorti, tiret));
    for (const tiret of ["\u2013", "\u2014", "\u2212"])
      for (const apres of ["12.01.2027", "1250.00 CHF"]) expect(sas(`Facture FR-2026-0042${tiret}${apres}`).sorti).toBe(`Facture [NUMERO_1]${tiret}${apres}`);
  });

  it("les chiffres d'une adresse ne sont pas la fin d'un numéro complet qui la précède", () => {
    for (const [t, a] of [["+352 26 12 34 2024-paul@exemple.ch", "2024-paul@exemple.ch"], ["02 555 01 23 24-paul@exemple.ch", "24-paul@exemple.ch"], ["+41 79 555 01\n24-paul@exemple.ch", "24-paul@exemple.ch"], ["+41 79 555 01 23 24-paul@exemple.ch", "24-paul@exemple.ch"]])
      expect(sas(t).jetons["[COURRIEL_1]"], t).toBe(a);
  });

  it("un trait d'union insécable derrière une société, un serveur ou un domaine en deux parties", () => {
    for (const tiret of TRAITS) {
      expect(sas(`Boulangerie SA${tiret}INFO@EXEMPLE.CH`).sorti).toBe(`[ORGANISATION_1]${tiret}[COURRIEL_1]`);
      expect(sas(`paul@serveur${tiret}paul.durand@exemple.ch`).jetons).toEqual({ "[COURRIEL_1]": "paul.durand@exemple.ch" });
      const connue: Connu[] = [{ genre: "courriel", valeur: "paul@exemple.co" }];
      expect(lus(`paul@exemple.co.uk${tiret}julie@exemple.ch`, connue)[1]).toEqual(["paul@exemple.co.uk", "julie@exemple.ch"]);
    }
  });

  it("une adresse à « - » reste entière", () => {
    for (const a of ["Jean-pierre@exemple.ch", "Anne-marianne@exemple.ch", "Jean-Pierre.Dupont@exemple.ch", "2024-paul@exemple.ch", "a@mail.mon-domaine.ch", "Paul@Mail.Mon-Domaine.CH", "a@mail.mon-client.ch", "paul@exemple.ch-claire.bernard", "paul@exemple.ch-Claire.Bernard", "paul@exemple.ch-Dr.Martin.Durand"])
      for (const devant of ["", "Contact ", "Lot 12 ", "+352 26 12 34 56\n", "dossier FR-2026-00123 "]) expect(lus(devant + a)[1].at(-1), devant + a).toBe(a);
    expect(sas("paul@agence.immo-nord.ch079 555 01 24").sorti).toBe("[COURRIEL_1][TELEPHONE_1]");
    expect(sas("fax a@exemple.fr 26-12-34-56-julie@exemple.fr").sorti).toBe("fax [COURRIEL_1] [COURRIEL_2]");
    expect(sas("Julie Durand-julie.durand@exemple.fr", [{ genre: "personne", valeur: "Julie Martin" }]).sorti).toBe("[PRENOM_1] [COURRIEL_1]");
  });

  it("un mot devant une incise n'est pas à l'adresse, même connue", () => {
    for (const tiret of INCISES)
      for (const connus of [[], [{ genre: "courriel", valeur: "paul@exemple.ch" }]] as Connu[][])
        for (const mot of ["adresse", "mail", "me"]) expect(sas(`${mot}${tiret}paul@exemple.ch${tiret}merci`, connus), mot).toEqual({ sorti: `${mot}${tiret}[COURRIEL_1]${tiret}merci`, jetons: { "[COURRIEL_1]": "paul@exemple.ch" } });
  });

  it("un tiret long devant une adresse connue n'est pas à elle", () => {
    for (const tiret of ["\u2013", "\u2014", "\u2212"]) expect(lus(`contact${tiret}paul@exemple.ch`, [{ genre: "courriel", valeur: "paul@exemple.ch" }])).toEqual([`contact${tiret}[COURRIEL_1]`, ["paul@exemple.ch"]]);
  });

  it("une adresse connue que le motif général ne lit pas reste masquée à côté d'un tiret", () => {
    for (const tiret of COURANTS)
      for (const valeur of ["paul@serveur", "o'brien@exemple.ch"])
        expect(sas(`mail${tiret}${valeur}${tiret}bureau`, [{ genre: "courriel", valeur }]).jetons, valeur).toEqual({ "[COURRIEL_1]": valeur });
  });

  it("un téléphone s'arrête à l'heure, à l'année ou au numéro qu'un tiret long lui colle", () => {
    for (const tiret of COURANTS)
      for (const [t, sorti] of [
        ["079 555 01 23_14:30", "[TELEPHONE_1]_14:30"],
        ["415-555-0134_2026 12 rue du Lac", "[TELEPHONE_1]_2026 [ADRESSE_1]"],
        ["dossier FR-2026-00123_02 555 01 23", "dossier [NUMERO_1]_[TELEPHONE_1]"],
        ["dossier FR-2026-00987_1003 Lausanne", "dossier [NUMERO_1]_1003 Lausanne"],
        ["1 250.00_1 250.00\\n12 rue du Moulin", "1 250.00_1 250.00\\n[ADRESSE_1]"],
        ["01.02_079 555 01 23", "01.02_[TELEPHONE_1]"],
        ["+41 44 123 45_67_89", "[TELEPHONE_1]"],
        ["+49 171 1234_5678 Paul", "[TELEPHONE_1] Paul"],
        ["1003 Lausanne 02 555 01 23_1003 Lausanne", "[ADRESSE_1] [TELEPHONE_1]_[ADRESSE_1]"],
        ["06 12 34 56 78_02 555 01 23 1003 Lausanne", "[TELEPHONE_1]_[TELEPHONE_2] [ADRESSE_1]"],
        ["08.00-12.00_1003 Lausanne", "08.00-12.00_1003 Lausanne"],
        ["Ouvert 08.00-12.00_12 rue du Lac", "Ouvert 08.00-12.00_[ADRESSE_1]"],
        ["+41 79\t555-01-23_12 rue du Lac", "[TELEPHONE_1]_[ADRESSE_1]"],
        ["079 555 01 23_24.12", "[TELEPHONE_1]_24.12"],
        ["044 555 01 23_100 CHF", "[TELEPHONE_1]_100 CHF"],
        ["Tél :\\n079 555 01 23_24.12.2026", "Tél :\\n[TELEPHONE_1]_24.12.2026"],
        ["Tél :\\n415-555-0134_1250.00", "Tél :\\n[TELEPHONE_1]_1250.00"],
        ["tel-079\t555 01 23_415-555-0134", "tel-[TELEPHONE_2]_[TELEPHONE_1]"],
        ["079\t555 01 23_079-555-01-24", "[TELEPHONE_1]_[TELEPHONE_2]"],
        ["https://carte.exemple.ch/a,0.143212345 _ voir", "[LIEN_1] _ voir"],
      ]) expect(sas(colle(t, tiret)).sorti, colle(t, tiret)).toBe(colle(sorti, tiret));
  });

  it("une plage de dates, d'heures ou de montants reste lisible", () => {
    for (const t of ["Contrat du 01.05-31.12.2026", "05.01.26-12.01.26", "Vacances du 05-09.01.2026", "09.2026-12.2026", "Horaires 08.00-12.00 13.30-17.00", "08.00 - 12.00 13.30 - 17.00", "Budget 100 000-250 000 CHF", "100 000 - 250 000", "01.05-11.12.26", "Horaires 0800-1200 1300-1700"])
      for (const tiret of COURANTS) for (const masquer of [pseudonymiser, pseudonymiserLu]) expect(sas(avec(t, tiret), [], masquer).sorti, avec(t, tiret)).toBe(avec(t, tiret));
  });

  it("une date, une plage de nombres ou un identifiant reste lisible", () => {
    for (const t of [
      "24-12-2026", "2026-12-24", "le 05-11-2026 à 14h30", "du 24-12-2026 au 05-01-2027", "24.12.2026 - 05.01.2027", "24.12-05.01", "2019-2026", "2026-2027", "10-12", "8h-12h", "08:00-12:00", "0700-1200", "0800 - 1200 1300", "pages 125-250", "1000-1200 CHF", "1 250-2 500 CHF", "1250.00-2500.00",
      "FR-2026-00123", "2026-00123", "CHE-123.456.789", "REF-612-345-678", "612-345-678-90", "Pièce 345-678-9012", "ISO-9001-2015", "A-12-34-56", "3-4 jours", "- 1250.00", "-12.50", "05-01\n12-01\n19-01", "Tél. 1000-1200",
    ]) for (const tiret of TIRETS) for (const masquer of [pseudonymiser, pseudonymiserLu]) expect(sas(avec(t, tiret), [], masquer).sorti, avec(t, tiret)).toBe(avec(t, tiret));
    // Autour d'un téléphone, une date garde la sienne.
    for (const tiret of COURANTS) expect(sas(`le ${avec("05-11-2026", tiret)} 06 12 34 56 78`).sorti).toBe(`le ${avec("05-11-2026", tiret)} [TELEPHONE_1]`);
  });

  it("un long texte se lit en un temps court", () => {
    for (const x of [" 111", " 08.00", " 1 250", ".hh1"]) {
      const t0 = Date.now();
      sas(`${x[0] === "." ? "a@x" : "111"}${x.repeat(100_000 / x.length)} \u2013 x`);
      expect(Date.now() - t0, x).toBeLessThan(2_000);
    }
    for (const x of ["-", "0-", "00-41-79-", "415-555-013", "079-555-01-23 ", "+41-", "a-", "a-b@c-", "a@b-", "a@b.cc-", "a.bb-", "Aa-", "05-01\n", "2019-2026 "])
      for (const tiret of ["\u2011", "\u2013"]) {
        const t0 = Date.now();
        sas(avec(x, tiret).repeat(Math.ceil(50_000 / x.length)));
        expect(Date.now() - t0, x).toBeLessThan(2_000);
      }
  });
});

describe("à la passerelle", () => {
  beforeEach(viderJournaux);

  it("un téléphone et une adresse à tiret insécable ne partent pas vers un fournisseur extérieur", async () => {
    const texte = avec("Appelez le +41-79-555-01-23 ou 415-555-0134, sinon jean-pierre.dupont@exemple.ch et a@mon-domaine.ch", "\u2011");
    const requete: RequeteModele = {
      titulaire: "t_essai_tirets",
      tache: `tirets-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: "standard",
      systeme: "You are the user's personal AI clone.",
      outils: [],
      nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte }] }],
      connus: [],
      langue: "fr",
    };
    expect(await env.PASSERELLE.generer(requete)).toMatchObject({ route: "exterieur" });
    const partis = (await journal()).filter((x) => x.chemin === "/v1/messages");
    expect(partis.length).toBeGreaterThan(0);
    for (const x of partis) expect(x.corps).not.toMatch(/555|0134|pierre|dupont|domaine/);
    expect(partis[0].corps).toContain("Appelez le [TELEPHONE_1] ou [TELEPHONE_2], sinon [COURRIEL_1] et [COURRIEL_2]");
  });
});
