// Les consignes d'un agent passent le sas sans fuite : sa tâche part vers l'extérieur (le fil du lot F n'est pas vide).
// Deux faux noms trouvés le 03.12.2026 : la fin d'une ligne collée au début de la suivante (« Assistant\nWhen », spécialité
// libre), et un titre du catalogue masqué (« ### Process Automation ») repris plus bas en minuscules. Le gabarit du
// catalogue, reconnu à l'identique, passe désormais tel quel (passerelle/src/catalogue.ts), avec le nom de son spécialiste :
// une tâche se classe sur son contenu, jamais sur le nom du rôle (« Psychologist », choix de Julien, PR 648).

import { describe, expect, it } from "vitest";
import { nouvelleTable, pseudonymiser, fuite } from "../passerelle/src/pseudonymes";
import { empreinteSha256, morceaux } from "../passerelle/src/catalogue";
import empreintes from "../passerelle/src/catalogue.json";
import roles from "../passerelle/src/catalogue-roles.json";
import noms from "../passerelle/src/catalogue-noms.json";
import { classer } from "../passerelle/src/classes";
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

describe("le nom d'un spécialiste du catalogue ne compte pas pour la classe", () => {
  for (const id of ["academic-psychologist", "organizational-psychologist"]) {
    it(`${id} : une tâche neutre part vers l'extérieur, une tâche de santé reste aux modèles maison`, async () => {
      const titulaire = await agent(`sas-role-${id}@exemple.fr`, { catalogue: id });
      await dans(titulaire, async (m) => {
        const vrai = m as unknown as VraiMagasin;
        for (const [demande, classe, route] of [
          ["Prépare le point de la semaine.", "B", "exterieur"],
          ["Résume le dossier de Paul, suivi pour une dépression depuis mars.", "A", "maison"],
        ] as const) {
          const tache = await tacheDe(vrai, 2, demande, false);
          // Le nom est dans les consignes, hors du rôle : la passerelle le reconnaît et le laisse de côté, comme le gabarit.
          expect(tache.systeme).toMatch(/Your role: (?:Organizational )?Psychologist\./);
          const libre = (await morceaux(tache.systeme)).filter((x) => !x.fixe).map((x) => x.texte).join("\n");
          expect(libre).not.toMatch(/Psychologist/);
          expect(classer([libre, tache.variable, demande], true).classe).toBe(classe);
          const r = await (await delegation(vrai))!.executer(appelConfier(demande), parent(demande), rienLu);
          expect(r.route).toBe(route);
        }
      });
    });
  }

  it("un nom qui n'est pas celui du gabarit, ou une ligne changée, compte comme avant", async () => {
    const d = definition();
    const role = gabarit(d, "academic-psychologist") as string;
    const ligne = (nom: string, fin = " Where it gives you another name, your name stays Kumo.") => `Your role: ${nom}. It comes from a catalogue of professions.${fin}\n<role>\n${role}\n</role>`;
    const fixes = async (t: string) => (await morceaux(t)).filter((x) => x.fixe).map((x) => x.texte);
    expect(await fixes(ligne("Psychologist"))).toEqual(["Psychologist", role]);
    expect(await fixes(ligne("Psychologist, suivi pour une dépression"))).toEqual([role]);
    expect(await fixes(ligne("Accountant"))).toEqual([role]);
    expect(await fixes(`Your role: Psychologist.\n<role>\n${role}\n</role>`)).toEqual([role]);
  });

  it("les empreintes des noms sont celles du catalogue (sinon : node outils/empreintes-catalogue.mjs)", async () => {
    const d = definition();
    const attendues = (await Promise.all(d.specialistes.map((s) => empreinteSha256(`${s.nom}\n${gabarit(d, s.id) as string}`)))).sort();
    expect(roles).toEqual(attendues);
  });

  it("les empreintes des noms seuls sont celles du catalogue (sinon : node outils/empreintes-catalogue.mjs)", async () => {
    const attendues = [...new Set(await Promise.all(definition().specialistes.map((s) => empreinteSha256(s.nom))))].sort();
    expect(noms).toEqual(attendues);
  });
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
  it("les empreintes de la passerelle sont celles du catalogue, gabarits et garde-fous des métiers (sinon : node outils/empreintes-catalogue.mjs)", async () => {
    const d = definition();
    const gardes = [...new Set(Object.values(d.metiers).flatMap((m) => m.garde_fous))].map((g) => d.garde_fous[g]);
    const attendues = (await Promise.all([...gardes, ...d.specialistes.map((s) => gabarit(d, s.id) as string)].map(empreinteSha256))).sort();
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
