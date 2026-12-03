// La trace d'une demande (lot C du multi-agents, src/titulaire/trace.ts) : un identifiant par tâche de départ, repris par
// les tâches qu'elle confie ; des étapes qui ne gardent que la structure, 30 jours.

import { beforeEach, describe, expect, it } from "vitest";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as trace from "../src/titulaire/trace";
import { appel, dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));

beforeEach(viderJournaux);

describe("la trace", () => {
  it("la tâche de l'agent porte la tâche qui l'a confiée et la trace de la demande ; ses étapes y sont, dans l'ordre", async () => {
    const { jeton, titulaire } = await inscrire("trace-deux@exemple.fr");
    await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: "finance-bookkeeper-controller" }, outils: [...OUTILS_AGENT] });
    await appel("/messages", jeton, { texte: suite([["confier", { agent: 2, demande: suite([["chercher_mails", {}]]) }]]) });
    const [clone] = await lignes(titulaire, "SELECT id, parent, trace FROM taches WHERE agent IS NULL");
    const [agent] = await lignes(titulaire, "SELECT id, parent, trace FROM taches WHERE agent = 2");
    expect(clone).toEqual({ id: clone.id, parent: null, trace: clone.id });
    expect(agent).toEqual({ id: agent.id, parent: clone.id, trace: clone.id });

    const etapes = (await appel(`/trace?tache=${agent.id}`, jeton)).corps as Json[];
    expect(etapes.map((e) => [e.agent, e.genre, e.nom === null ? null : e.genre === "tour" ? "palier" : e.nom, e.decision])).toEqual([
      [1, "tour", "palier", "outils"],
      [2, "tour", "palier", "outils"],
      [2, "outil", "chercher_mails", "lu"],
      [2, "tour", "palier", "fin"],
      [2, "fin", null, "fin"],
      [1, "outil", "confier", "agir"],
      [1, "tour", "palier", "fin"],
      [1, "fin", null, "fin"],
    ]);
    expect((await appel(`/trace?tache=${clone.id}`, jeton)).corps).toEqual(etapes);
    expect((await appel("/trace?tache=inconnue", jeton)).statut).toBe(404);
    expect((await appel("/trace?tache=a%20b", jeton)).statut).toBe(400);
  });

  it("aucun texte du titulaire : ni nom, ni adresse, ni IBAN, dans les étapes ni dans leur journal", async () => {
    const { jeton, titulaire } = await inscrire("trace-temoin@exemple.fr");
    const temoin = { a: "jeanne.durand@exemple.fr", sujet: "Jeanne Durand", corps: "Mon IBAN : FR76 3000 6000 0112 3456 7890 189" };
    const journalise: string[] = [];
    const vrai = console.log;
    console.log = (...x: unknown[]) => {
      journalise.push(x.map(String).join(" "));
      vrai(...x);
    };
    try {
      await appel("/messages", jeton, { texte: suite([["envoyer_mail", temoin]]) });
    } finally {
      console.log = vrai;
    }
    const tout = JSON.stringify(await lignes(titulaire, "SELECT * FROM etapes"));
    expect(tout).toContain("envoyer_mail");
    const lignesEtapes = journalise.filter((l) => l.includes('"instance":"etape"'));
    for (const mot of ["Jeanne", "Durand", "jeanne.durand", "FR76", "3000 6000", "SUITE"]) {
      expect(tout).not.toContain(mot);
      for (const l of lignesEtapes) expect(l).not.toContain(mot);
    }
  });

  it("un outil que le modèle invente n'entre pas dans la trace par son nom", async () => {
    const { jeton, titulaire } = await inscrire("trace-invente@exemple.fr");
    await appel("/messages", jeton, { texte: suite([["Jeanne_Durand", {}], ["voir_agenda", {}]]) });
    expect(await lignes(titulaire, "SELECT nom FROM etapes WHERE genre = 'outil' ORDER BY id")).toEqual([{ nom: null }, { nom: "voir_agenda" }]);
  });

  it("un outil tiers : son service et son genre, jamais son nom chez l'éditeur ; ouvrir un service est une étape", async () => {
    const { jeton, titulaire } = await inscrire("trace-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    await appel("/messages", jeton, { texte: suite([["ouvrir_service", { service: "essai" }], ["t_essai__lire_notes", { requete: "pain" }], ["t_essai__supprimer_tout", {}]]) });
    const [{ id }] = await lignes(titulaire, "SELECT id FROM taches");
    expect(await lignes(titulaire, "SELECT nom, decision FROM etapes WHERE genre = 'outil' ORDER BY id")).toEqual([
      { nom: "ouvrir_service", decision: "agir" },
      { nom: "essai:lire", decision: "lu" },
      { nom: "essai:engager", decision: "proposer" },
    ]);
    const vue = JSON.stringify((await appel(`/trace?tache=${id}`, jeton)).corps);
    const exporte = JSON.stringify(((await appel("/export", jeton)).corps as Json).etapes);
    for (const t of [vue, exporte]) {
      expect(t).toContain("essai:engager");
      expect(t).not.toMatch(/t_essai__|lire_notes|supprimer_tout/);
    }
  });

  it("au-delà de 30 jours, les étapes sont purgées ; au plus 200 par trace", async () => {
    const { titulaire } = await inscrire("trace-purge@exemple.fr");
    const n = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      m.sql("INSERT INTO etapes (trace, tache, agent, genre, debut) VALUES ('vieille', 'vieille', 1, 'tour', ?)", Date.now() - 31 * 86_400_000);
      m.sql("INSERT INTO etapes (trace, tache, agent, genre, debut) VALUES ('recente', 'recente', 1, 'tour', ?)", Date.now() - 29 * 86_400_000);
      for (let i = 0; i < trace.ETAPES_MAX + 5; i++) trace.etape(v, { trace: "longue", tache: "longue", agent: 1, genre: "outil", nom: "voir_agenda", decision: "lu" });
      // Un nom qui n'est pas un identifiant de MEGGA n'est pas gardé.
      trace.etape(v, { trace: "nom", tache: "nom", agent: 1, genre: "outil", nom: "Jeanne Durand <jeanne@x.fr>" });
      return trace.purger(v);
    });
    expect(n).toBe(1);
    expect(await lignes(titulaire, "SELECT trace, COUNT(*) AS n FROM etapes GROUP BY trace ORDER BY trace")).toEqual([
      { trace: "longue", n: trace.ETAPES_MAX },
      { trace: "nom", n: 1 },
      { trace: "recente", n: 1 },
    ]);
    expect(await lignes(titulaire, "SELECT nom FROM etapes WHERE trace = 'nom'")).toEqual([{ nom: null }]);
  });
});
