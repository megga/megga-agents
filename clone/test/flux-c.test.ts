// Le flux de la conversation en AG-UI (lot C du multi-agents, src/titulaire/flux.ts) : la console voit qui travaille, le
// clone ou l'agent à qui il a confié, outil par outil (son nom et sa décision), jamais un argument ni un résultat.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { etape } from "../src/titulaire/trace";
import { appel, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const ENVOI = { a: "julie@exemple.fr", sujet: "Facture de novembre", corps: "Bonjour Julie, voici la facture." };

async function flux(jeton: string, texte: string) {
  const r = await SELF.fetch("https://clone.megga.ai/messages/agui", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
    body: JSON.stringify({ threadId: "fil-1", runId: "tour-1", messages: [{ id: "m1", role: "user", content: texte }] }),
  });
  const brut = await r.text();
  return { statut: r.status, type: r.headers.get("content-type"), brut, ev: brut.split("\n\n").filter((x) => x.startsWith("data: ")).map((x) => JSON.parse(x.slice(6)) as Json) };
}

beforeEach(viderJournaux);

describe("le flux de la conversation", () => {
  it("une tâche à deux agents montre qui parle : le clone, l'agent, puis le clone ; chaque outil par son nom et sa décision", async () => {
    const { jeton } = await inscrire("flux-deux@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: "finance-bookkeeper-controller" }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    const f = await flux(jeton, suite([["confier", { agent: 2, demande: suite([["chercher_mails", {}], ["envoyer_mail", ENVOI]]) }]]));
    expect(f.statut).toBe(200);
    expect(f.type).toContain("text/event-stream");
    expect(f.ev[0]).toMatchObject({ type: "RUN_STARTED", threadId: "fil-1", runId: "tour-1" });
    expect(f.ev.at(-1)).toMatchObject({ type: "RUN_FINISHED" });
    expect(f.ev.filter((e) => e.type === "STEP_STARTED").map((e) => e.stepName)).toEqual(["agent:1", "agent:2", "agent:1"]);
    expect(f.ev.filter((e) => e.type === "STEP_FINISHED").map((e) => e.stepName)).toEqual(["agent:1", "agent:2", "agent:1"]);
    expect(f.ev.filter((e) => e.type === "CUSTOM" && e.name === "decision").map((e) => [e.value.agent, e.value.outil, e.value.decision])).toEqual([
      [2, "chercher_mails", "lu"],
      [2, "envoyer_mail", "proposer"],
      [1, "confier", "agir"],
    ]);
    expect(f.ev.find((e) => e.type === "TEXT_MESSAGE_CONTENT")?.delta).toBe("Fini.");
    // Le résultat, comme POST /messages le rend, sans la réponse.
    expect(f.ev.find((e) => e.type === "STATE_SNAPSHOT")?.snapshot).toMatchObject({ actions: [{ outil: "chercher_mails" }, { outil: "envoyer_mail", decision: "proposer", agent: 2 }] });
    // Jamais un argument, un résultat d'outil ni la réponse de l'agent au clone.
    for (const mot of ["julie@exemple.fr", "Facture de novembre", "Bonjour Julie", "waiting_approval", "SUITE"]) expect(f.brut).not.toContain(mot);
    // La demande est gardée comme par POST /messages.
    expect(((await appel("/conversation", jeton)).corps as Json[]).filter((e) => e.canal === "app")).toHaveLength(2);
  });

  it("un outil tiers part par son service et son genre ; une étape d'une autre trace n'entre pas dans le flux", async () => {
    const { jeton, titulaire } = await inscrire("flux-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    // Pendant la demande, une étape d'une autre trace (une autre tâche de l'instance) : elle ne part pas dans ce flux.
    const brut = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
      const x = o as unknown as { m: VraiMagasin; messageFlux(t: string, ids: { threadId: string; runId: string }): Promise<ReadableStream<Uint8Array>> };
      const vraie = x.m.depenser.bind(x.m);
      x.m.depenser = (micro: number) => {
        etape(x.m, { trace: "autre", tache: "autre", agent: 7, genre: "outil", nom: "voir_agenda", decision: "lu" });
        vraie(micro);
      };
      try {
        return await new Response(await x.messageFlux(suite([["t_essai__lire_notes", { requete: "pain" }]]), { threadId: "f", runId: "r" })).text();
      } finally {
        x.m.depenser = vraie;
      }
    });
    const ev = brut.split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)) as Json);
    expect(ev.filter((e) => e.type === "CUSTOM" && e.name === "decision").map((e) => [e.value.agent, e.value.outil, e.value.decision])).toEqual([[1, "essai:lire", "lu"]]);
    expect(ev.filter((e) => e.type === "TOOL_CALL_START").map((e) => e.toolCallName)).toEqual(["essai:lire"]);
    expect(ev.filter((e) => e.type === "STEP_STARTED").map((e) => e.stepName)).toEqual(["agent:1"]);
  });

  it("le clone seul : une étape, ses cartes, sa réponse ; un tour sans message du titulaire est refusé", async () => {
    const { jeton } = await inscrire("flux-seul@exemple.fr");
    const f = await flux(jeton, suite([["proposer_connexion", { service: "essai" }]]));
    expect(f.ev.filter((e) => e.type === "STEP_STARTED").map((e) => e.stepName)).toEqual(["agent:1"]);
    expect(f.ev.filter((e) => e.type === "TOOL_CALL_START").map((e) => e.toolCallName)).toEqual(["proposer_connexion", "carte_connexion"]);
    expect(JSON.parse(f.ev.find((e) => e.type === "TOOL_CALL_RESULT")!.content)).toMatchObject({ genre: "connexion", service: "essai" });

    const r = await SELF.fetch("https://clone.megga.ai/messages/agui", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ messages: [{ role: "assistant", content: "Bonjour." }] }),
    });
    expect(r.status).toBe(400);
  });
});
