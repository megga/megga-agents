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

  it("deux valeurs collées par un tiret se masquent chacune", () => {
    for (const tiret of COURANTS)
      for (const [t, sorti] of [
        ["julie.martin@exemple.fr-paul.durand@client.ch", "[COURRIEL_1]-[COURRIEL_2]"],
        ["paul@exemple.ch-julie.martin@exemple.ch-marc.dupont@exemple.ch", "[COURRIEL_1]-[COURRIEL_2]-[COURRIEL_3]"],
        ["paul@exemple.ch.-julie.martin@exemple.ch", "[COURRIEL_1].-[COURRIEL_2]"],
        ["02 555 01 23-julie@exemple.fr", "[TELEPHONE_1]-[COURRIEL_1]"],
        ["020 7946 0958-a@exemple.co.uk", "[TELEPHONE_1]-[COURRIEL_1]"],
        ["Paul Durand-julie@exemple.fr", "[PERSONNE_1]-[COURRIEL_1]"],
        ["1003 Lausanne-info@exemple.ch", "[ADRESSE_1]-[COURRIEL_1]"],
        ["paul@exemple.ch-Dr.Martin Durand", "[COURRIEL_1]-Dr.[PERSONNE_1]"],
        ["paul@exemple.ch-dr.martin durand", "[COURRIEL_1]-dr.[PERSONNE_1]"],
        ["paul@exemple.ch-réf.AB12345", "[COURRIEL_1]-réf.[NUMERO_1]"],
      ]) expect(sas(avec(t, tiret), (t.match(/martin durand/i) ?? []).map((valeur) => ({ genre: "personne", valeur }))).sorti, avec(t, tiret)).toBe(avec(sorti, tiret));
  });

  it("deux valeurs collées par « - » se masquent chacune aussi", () => {
    for (const [t, sorti] of [
      ["julie.martin@exemple.fr-paul.durand@client.ch", "[COURRIEL_1]-[COURRIEL_2]"],
      ["paul@exemple.ch-julie.martin@exemple.ch-marc.dupont@exemple.ch", "[COURRIEL_1]-[COURRIEL_2]-[COURRIEL_3]"],
      ["a@mail.mon-domaine.ch\u2014paul.durand@exemple.ch", "[COURRIEL_1]\u2014[COURRIEL_2]"],
      ["02 555 01 23-julie@exemple.fr", "[TELEPHONE_1]-[COURRIEL_1]"],
      ["(415) 555-0134-julie@exemple.fr", "[TELEPHONE_1]-[COURRIEL_1]"],
      ["+41 79 555-01-23-julie@exemple.fr", "[TELEPHONE_1]-[COURRIEL_1]"],
      ["079/555 01 23-julie@exemple.fr", "[TELEPHONE_1]-[COURRIEL_1]"],
      ["Paul Durand-paul.durand@exemple.fr", "[PERSONNE_1]-[COURRIEL_1]"],
      ["Hélène Müller-Roy-helene@exemple.fr", "[PERSONNE_1]-[COURRIEL_1]"],
      ["paul@exemple.ch-Dr.Martin Durand", "[COURRIEL_1]-Dr.[PERSONNE_1]"],
      ["paul@exemple.ch-réf.AB12345", "[COURRIEL_1]-réf.[NUMERO_1]"],
    ]) expect(sas(t).sorti, t).toBe(sorti);
  });

  it("une adresse à « - » reste entière", () => {
    for (const a of ["Jean-pierre@exemple.ch", "Jean-Pierre.Dupont@exemple.ch", "2024-paul@exemple.ch", "a@mail.mon-domaine.ch", "Paul@Mail.Mon-Domaine.CH", "a@mail.mon-client.ch", "paul@exemple.ch-claire.bernard", "paul@exemple.ch-Claire.Bernard"])
      for (const devant of ["", "Contact ", "Lot 12 "]) expect(sas(devant + a), devant + a).toEqual({ sorti: `${devant}[COURRIEL_1]`, jetons: { "[COURRIEL_1]": a } });
    // Une description d'outil ne masque pas les noms : le nom reste à l'adresse.
    const table = nouvelleTable();
    expect(pseudonymiser("Paul Durand-paul.durand@exemple.fr", table, [], false, undefined, false).texte).toBe("Paul [COURRIEL_1]");
  });

  it("un mot devant une incise n'est pas à l'adresse, même connue", () => {
    for (const tiret of INCISES)
      for (const connus of [[], [{ genre: "courriel", valeur: "paul@exemple.ch" }]] as Connu[][])
        for (const mot of ["adresse", "mail", "me"]) expect(sas(`${mot}${tiret}paul@exemple.ch${tiret}merci`, connus), mot).toEqual({ sorti: `${mot}${tiret}[COURRIEL_1]${tiret}merci`, jetons: { "[COURRIEL_1]": "paul@exemple.ch" } });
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
        ["https://carte.exemple.ch/a,0.143212345 _ voir", "[LIEN_1] _ voir"],
      ]) expect(sas(t.replaceAll("_", tiret)).sorti, t).toBe(sorti.replaceAll("_", (_, i) => (/[A-Z]/.test(sorti[i - 1] ?? "") ? "_" : tiret)));
  });

  it("une plage de dates, d'heures ou de montants reste lisible", () => {
    for (const t of ["Contrat du 01.05-31.12.2026", "05.01.26-12.01.26", "Vacances du 05-09.01.2026", "09.2026-12.2026", "Horaires 08.00-12.00 13.30-17.00", "08.00 - 12.00 13.30 - 17.00", "Budget 100 000-250 000 CHF", "100 000 - 250 000", "01.05-11.12.26"])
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
