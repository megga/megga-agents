// Les consignes d'un agent passent le sas sans fuite : sa tâche part vers l'extérieur (le fil du lot F n'est pas vide).
// Deux faux noms trouvés le 03.12.2026 : la fin d'une ligne collée au début de la suivante (« Assistant\nWhen », spécialité
// libre), et un titre du catalogue masqué (« ### Process Automation ») repris plus bas en minuscules. Le gabarit du
// catalogue, reconnu à l'identique, passe désormais tel quel (passerelle/src/catalogue.ts).

import { describe, expect, it } from "vitest";
import { nouvelleTable, pseudonymiser, fuite } from "../passerelle/src/pseudonymes";
import { empreinteSha256, morceaux } from "../passerelle/src/catalogue";
import empreintes from "../passerelle/src/catalogue.json";
import { definition, gabarit } from "../commun/specialistes";
import { delegation } from "../src/titulaire/delegation";
import { tacheDe } from "../src/titulaire/agents";
import { texteDe } from "../src/titulaire/moteur";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { appel, dans, inscrire } from "./c3-outils";

const appelConfier = (demande: string) => ({ type: "outil" as const, id: "toolu_x", nom: "confier", entree: { agent: 2, demande } });
const parent = (mots: string) => ({ id: crypto.randomUUID(), origine: "titulaire" as const, gamme: "standard" as const, cout: 1, systeme: "s", outils: OUTILS_CLONE, tiers: true, nouveaux: [texteDe(mots)] });
const rienLu = { aLu: false, aLuTiers: false };

async function agent(courriel: string, specialite: unknown) {
  const t = await inscrire(courriel);
  expect((await appel("/agents", t.jeton, { prenom: "Margaux", specialite, outils: [] })).statut).toBe(201);
  return t.titulaire;
}

describe("le sas et les consignes des agents", () => {
  for (const [nom, specialite] of [
    ["du catalogue", { catalogue: "finance-bookkeeper-controller" }],
    // Un gabarit dont le vocabulaire (« password ») classerait la tâche en A s'il était lu comme une donnée.
    ["du catalogue au vocabulaire sensible", { catalogue: "engineering-identity-access-engineer" }],
    ["à spécialité libre", { libre: "Assistant" }],
  ] as const) {
    it(`un agent ${nom} : ses consignes passent sans fuite, sa tâche part vers l'extérieur`, async () => {
      const titulaire = await agent(`sas-agent-${"catalogue" in specialite ? specialite.catalogue : "libre"}@exemple.fr`, specialite);
      await dans(titulaire, async (m) => {
        const vrai = m as unknown as VraiMagasin;
        const tache = await tacheDe(vrai, 2, "Prépare le point de la semaine.", false);
        const table = nouvelleTable();
        const s = pseudonymiser(tache.systeme, table, []).texte;
        const v = pseudonymiser(tache.variable, table, []).texte;
        expect(fuite(JSON.stringify({ s, v }), table, [])).toBeNull();
        const r = await (await delegation(vrai))!.executer(appelConfier("Prépare le point de la semaine."), parent("Prépare le point de la semaine."), rienLu);
        expect(r.route).toBe("exterieur");
      });
    });
  }
});

describe("le sas : un nom tient sur une ligne, une valeur masquée l'est partout", () => {
  it("dans les consignes, la fin d'une ligne et le début de la suivante ne font pas un nom", () => {
    const table = nouvelleTable();
    const r = pseudonymiser("Your role: Assistant\nWhen you write, sign.", table, [], true);
    expect(r.texte).toBe("Your role: Assistant\nWhen you write, sign.");
    expect(table.jetons).toEqual({});
  });

  it("un nom sur une ligne reste masqué, espaces doubles compris, et la table ne garde que ce qui est masqué", () => {
    const table = nouvelleTable();
    const r = pseudonymiser("Écris à Julie  Martin demain.", table, []);
    expect(r.texte).not.toContain("Martin");
    expect(fuite(JSON.stringify(r.texte), table, [])).toBeNull();
  });

  it("une valeur masquée l'est aussi en minuscules et coupée par une ligne", () => {
    const table = nouvelleTable();
    const r = pseudonymiser("Julie Martin a écrit. Réponds à julie martin, puis signe Julie\nMartin.", table, []);
    expect(r.texte.toLowerCase()).not.toMatch(/julie|martin/);
    expect(fuite(JSON.stringify(r.texte), table, [])).toBeNull();
  });
});

describe("les gabarits du catalogue dans le sas", () => {
  it("les empreintes de la passerelle sont celles du catalogue (sinon : node outils/empreintes-catalogue.mjs)", async () => {
    const d = definition();
    const attendues = (await Promise.all(d.specialistes.map((s) => empreinteSha256(gabarit(d, s.id) as string)))).sort();
    expect(empreintes).toEqual(attendues);
  });

  it("seul un gabarit identique passe tel quel ; un gabarit changé, ou hors de <role>, repasse par le sas", async () => {
    const role = gabarit(definition(), "finance-bookkeeper-controller") as string;
    expect((await morceaux(`Avant Julie Martin\n<role>\n${role}\n</role>\nAprès`)).filter((m) => m.fixe).map((m) => m.texte)).toEqual([role]);
    expect((await morceaux(`<role>\n${role} Julie Martin\n</role>`)).every((m) => !m.fixe)).toBe(true);
    expect((await morceaux(role)).every((m) => !m.fixe)).toBe(true);
  });
});

describe("le sas : un nom coupé par une ligne, hors des consignes", () => {
  for (const texte of ["Ce matin Claire\nBernard m'a écrit.", "Cordialement,\nJulie\nMartin\nDirectrice", "Signé Anne-Sophie\nLefèvre, notaire"]) {
    it(`masqué dans un message : ${JSON.stringify(texte)}`, () => {
      const table = nouvelleTable();
      const r = pseudonymiser(texte, table, []);
      expect(r.texte).not.toMatch(/Bernard|Martin|Lefèvre/);
      expect(fuite(JSON.stringify(r.texte), table, [])).toBeNull();
    });
  }

  it("les arguments d'un outil tiers, joints par des retours à la ligne, comptent un nom coupé", () => {
    expect(pseudonymiser("contacts\nJulie\nMartin", nouvelleTable(), []).masques).toBeGreaterThan(0);
  });

  it("une valeur connue coupée par une ligne est masquée entière, pas son prénom seul", () => {
    const table = nouvelleTable();
    const r = pseudonymiser("Ce matin Claire\nBernard m'a écrit. Cordialement,\nJulie\nMartin", table, [
      { genre: "personne", valeur: "Claire Bernard" },
      { genre: "titulaire", valeur: "Julie Martin" },
    ]);
    expect(r.texte).toBe("Ce matin [PERSONNE_1] m'a écrit. Cordialement,\n[TITULAIRE]");
  });
});
