// L'accueil en AG-UI (lot C2.3) : la porte rend un flux d'événements que CopilotKit lit dans la console. Les cartes partent
// comme des appels d'outils « carte_… » avec leur résultat, la réponse d'un bloc, puis l'état de l'accueil ; le fil gardé
// est le même que par POST /accueil.

import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, entetes: r.headers, texte: await r.text() };
}

const inscrire = async (courriel: string) =>
  JSON.parse((await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).texte) as Json;

/** Un tour, comme CopilotKit l'envoie : toute la conversation, le dernier message du titulaire à la fin. */
async function tour(jeton: string, texte: string, avant: Json[] = []) {
  const r = await appel("/accueil/agui", jeton, {
    threadId: "fil-1",
    runId: "tour-1",
    state: {},
    tools: [],
    context: [],
    forwardedProps: {},
    messages: [...avant, { id: crypto.randomUUID(), role: "user", content: texte }],
  });
  const evenements = r.texte.split("\n\n").filter((b) => b.startsWith("data: ")).map((b) => JSON.parse(b.slice(6)) as Json);
  return { ...r, evenements };
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("l'accueil en AG-UI", () => {
  it("rend les cartes, la réponse et l'état, dans l'ordre, et garde le même fil", async () => {
    const { jeton } = await inscrire("agui1@exemple.fr");
    const r = await tour(jeton, "Je déteste relancer les factures impayées.", [{ id: "x", role: "user", content: "un ancien message ignoré" }]);
    expect(r.statut).toBe(200);
    expect(r.entetes.get("content-type")).toMatch(/^text\/event-stream/);
    const types = r.evenements.map((e) => e.type);
    expect(types).toEqual([
      "RUN_STARTED",
      "TOOL_CALL_START", "TOOL_CALL_ARGS", "TOOL_CALL_END", "TOOL_CALL_RESULT",
      "TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END",
      "STATE_SNAPSHOT", "RUN_FINISHED",
    ]);
    expect(r.evenements[0]).toMatchObject({ threadId: "fil-1", runId: "tour-1" });
    const appelOutil = r.evenements[1];
    expect(appelOutil.toolCallName).toBe("carte_mission");
    const carte = JSON.parse(r.evenements[2].delta);
    expect(carte).toEqual({ genre: "mission", id: expect.any(Number) });
    expect(r.evenements[4]).toMatchObject({ toolCallId: appelOutil.toolCallId, role: "tool", content: JSON.stringify(carte) });
    expect(r.evenements[6].delta).toMatch(/C'est noté/);
    expect(r.evenements[8].snapshot).toMatchObject({ etape: "connaissance", termine: false, restants: 79 });
    // Le fil gardé est celui de POST /accueil : l'ouverture, le message, la réponse avec sa carte.
    const fil = JSON.parse((await appel("/conversation", jeton)).texte) as Json[];
    expect(fil.map((e) => [e.auteur, e.canal])).toEqual([["clone", "accueil"], ["titulaire", "accueil"], ["clone", "accueil"]]);
    expect(fil[1].texte).toBe("Je déteste relancer les factures impayées.");
    expect(fil[2].cartes).toEqual([carte]);
    // L'ancien message envoyé par la console n'a rien fait : seul le dernier compte.
    expect(JSON.stringify(await (await env.FAUX.fetch("https://x/__journal")).json())).not.toContain("un ancien message ignoré");
  });

  it("dit l'erreur par un code stable, sans détail ; refuse un message vide et une session absente", async () => {
    const { jeton } = await inscrire("agui2@exemple.fr");
    await tour(jeton, "C'est tout.");
    const fin = await tour(jeton, "Encore un mot.");
    expect(fin.evenements.map((e) => e.type)).toEqual(["RUN_STARTED", "RUN_ERROR"]);
    expect(fin.evenements[1]).toMatchObject({ code: "termine", message: "accueil" });
    expect((await tour(jeton, "   ")).statut).toBe(400);
    // Un tour relancé sans message neuf du titulaire : refusé, rien n'est rejoué.
    const relance = await appel("/accueil/agui", jeton, { messages: [{ id: "u", role: "user", content: "Bonjour" }, { id: "a", role: "assistant", content: "Bonjour !" }] });
    expect(relance.statut).toBe(400);
    expect((await appel("/accueil/agui", undefined, { messages: [] })).statut).toBe(401);
  });

  it("ne garde aucun secret, ici non plus", async () => {
    const { jeton } = await inscrire("agui3@exemple.fr");
    const r = await tour(jeton, "Mon mot de passe Gmail est Tournesol-8841-Brume.");
    expect(JSON.stringify(r.evenements)).not.toContain("Tournesol");
    expect(JSON.stringify(await (await env.FAUX.fetch("https://x/__journal")).json())).not.toContain("Tournesol");
  });
});
