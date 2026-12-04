// La reprise des demandes directes à un agent (lot G du multi-agents, choix de Julien du 03.12.2026) : une demande à l'agent 3
// qui propose un envoi reprend après le « Oui », avec la tâche de cet agent, et sa réponse revient dans sa conversation.

import { beforeEach, describe, expect, it } from "vitest";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { appel, dans, inscrire, journal, jouer, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const COMPTABLE = "finance-bookkeeper-controller";
const ENVOI = { a: "julie@exemple.fr", sujet: "Facture de novembre", corps: "Bonjour Julie, voici la facture." };
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);

beforeEach(viderJournaux);

describe("la reprise d'une demande directe à un agent", () => {
  it("l'agent 3 propose ; « Oui » ; la réponse revient dans sa conversation, avec sa tâche, sans crédit de plus", async () => {
    const { jeton, titulaire } = await inscrire("reprise-agent-g@exemple.fr");
    for (const prenom of ["Margaux", "Inès"])
      expect((await appel("/agents", jeton, { prenom, specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    const r = (await appel("/agents/3/messages", jeton, { texte: suite([["envoyer_mail", ENVOI]]) })).corps as Json;
    expect(r.actions.map((a: Json) => [a.outil, a.decision])).toEqual([["envoyer_mail", "proposer"]]);
    const [tache] = await lignes(titulaire, "SELECT id, agent FROM taches");
    expect(tache.agent).toBe(3);
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache.id)).toEqual([{ etat: "attend" }]);
    const credits = await utilises(titulaire);

    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    await viderJournaux();
    await jouer(titulaire, "reprise");

    // Les consignes de l'agent 3 : sa tâche est reconstruite, pas celle du clone.
    const appels = (await journal()).filter((x) => x.chemin === "/v1/messages" && (JSON.parse(x.corps).tools ?? []).length > 0);
    expect(appels).toHaveLength(1);
    expect(JSON.stringify(JSON.parse(appels[0].corps).system)).toContain("Inès");
    expect((JSON.parse(appels[0].corps).tools as Json[]).map((o) => o.name)).not.toContain("confier");
    expect(await lignes(titulaire, "SELECT etat, declencheur, nombre FROM reprises WHERE tache = ?", tache.id)).toEqual([{ etat: "faite", declencheur: "validation", nombre: 1 }]);
    expect(await utilises(titulaire)).toBe(credits);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches")).toEqual([{ n: 1 }]);

    // La réponse reprise : dans la conversation de l'agent 3, avec sa tâche ; jamais dans celle du clone.
    const sienne = (await appel("/agents/3/conversation", jeton)).corps as Json[];
    expect(sienne.filter((e) => e.auteur === "clone" && e.texte === "Fini.")).toHaveLength(2);
    expect(((await appel("/conversation", jeton)).corps as Json[]).filter((e) => e.texte === "Fini.")).toHaveLength(0);
    expect(await lignes(titulaire, "SELECT agent, tache FROM echanges WHERE auteur = 'clone' AND canal = 'app' ORDER BY id")).toEqual([
      { agent: 3, tache: tache.id },
      { agent: 3, tache: tache.id },
    ]);
  });
});
