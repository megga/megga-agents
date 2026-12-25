import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as accueil } from "@/app/api/accueil/[client]/copilotkit/[[...chemin]]/route";
import { POST as agents } from "@/app/api/copilotkit/[[...chemin]]/route";
import { creer } from "@/lib/agents";
import { TA } from "@/lib/admin/textes";
import { TOUR_MAX } from "@/lib/corps-borne";
import type { Base } from "@/lib/donnees/base";
import { T } from "@/lib/textes";
import { baseEssai, compte, membre } from "./admin/aides";
import { flux, requeteEnFlux, suite } from "./flux-aides";

// Un tour de conversation passe par le vrai runtime de CopilotKit : son corps, borné à 5 000 000 d'octets, arrive entier à
// l'agent, et la réponse repart en flux. Trop lourd, il est refusé après le contrôle d'accès, et l'agent n'est pas appelé.
// Seuls l'agent (derrière fetch) et la session sont simulés.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, sessions: 0 }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    etat.sessions++;
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const appels: { url: string; corps: { messages: { content: string }[] } }[] = [];
let suiteDuFlux: () => void = () => {};
beforeEach(async () => {
  appels.length = 0;
  etat.sessions = 0;
  vi.stubEnv("AGENTS_URL", "http://agents.test");
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  // L'agent commence, puis attend : la fin ne part qu'une fois demandée par l'essai.
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const corps = JSON.parse(String(init.body));
    appels.push({ url: String(url), corps });
    const ids = { threadId: corps.threadId, runId: corps.runId };
    const ligne = (o: object) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
    const reponse = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(ligne({ type: "RUN_STARTED", ...ids }));
        suiteDuFlux = () => {
          c.enqueue(ligne({ type: "RUN_FINISHED", ...ids }));
          c.close();
        };
      },
    });
    return new Response(reponse, { headers: { "content-type": "text/event-stream" } });
  }));
  etat.db = await baseEssai();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const tour = (qui: string, content: string) => ({ threadId: `fil-${qui}`, runId: "tour-1", state: {}, messages: [{ id: "m1", role: "user", content }], tools: [], context: [], forwardedProps: {} });
const ENTETES = { origin: "http://localhost", accept: "text/event-stream" };
/** Le corps d'un tour, remis en morceaux de 64 Kio, sans taille annoncée. */
function* morceaux(corps: object): Generator<Uint8Array> {
  const o = new TextEncoder().encode(JSON.stringify(corps));
  for (let i = 0; i < o.length; i += 65_536) yield o.slice(i, i + 65_536);
}

/** Lit la réponse jusqu'à y trouver ce texte. */
async function lireJusqua(lecteur: ReadableStreamDefaultReader<Uint8Array>, texte: string): Promise<string> {
  const decodeur = new TextDecoder();
  let lu = "";
  while (!lu.includes(texte)) {
    const { done, value } = await lecteur.read();
    if (done) throw new Error(`fin du flux avant ${texte}`);
    lu += decodeur.decode(value, { stream: true });
  }
  return lu;
}

async function preparer(): Promise<{ nom: string; envoyer: (r: { entetes: Record<string, string>; corps: ReturnType<typeof flux> }) => Promise<Response>; refus: string }[]> {
  await compte(etat.db, { id: "u1", courriel: "u1@megga.test" });
  const agent = await creer(etat.db, "u1", { prenom: "Lou", metier: "garage" });
  await membre(etat.db, { utilisateur: "client", role: "administration", externe: true, perimetre: ["boulangerie"] });
  return [
    {
      nom: "u1",
      refus: T.erreurGenerale,
      envoyer: ({ entetes, corps }) => agents(requeteEnFlux(`http://localhost/api/copilotkit/agent/${agent.id}/run`, corps, { entetes })),
    },
    {
      nom: "client",
      refus: TA.corpsObjet,
      envoyer: ({ entetes, corps }) =>
        accueil(requeteEnFlux("http://localhost/api/accueil/boulangerie/copilotkit/agent/accueil/run", corps, { entetes }), { params: Promise.resolve({ client: "boulangerie" }) }),
    },
  ];
}

describe("le corps d'un tour de conversation", () => {
  it("arrive entier à l'agent, et la réponse part en flux avant la fin du tour ; la session n'est lue qu'une fois", async () => {
    const texte = "Zoé 🌿 ".repeat(100_000); // plus de 1 Mo
    for (const { nom, envoyer } of await preparer()) {
      appels.length = etat.sessions = 0;
      const r = await envoyer({ entetes: { ...ENTETES, "x-essai-qui": nom }, corps: flux(morceaux(tour(nom, texte))) });
      expect([r.status, r.headers.get("content-type")]).toEqual([200, "text/event-stream"]);
      const lecteur = r.body!.getReader();
      await lireJusqua(lecteur, "RUN_STARTED"); // le début est là, la fin n'est pas encore partie
      expect(appels).toHaveLength(1);
      expect(appels[0].corps.messages[0].content).toBe(texte);
      expect(etat.sessions).toBe(1);
      suiteDuFlux();
      await lireJusqua(lecteur, "RUN_FINISHED");
      while (!(await lecteur.read()).done); // jusqu'au bout, comme le serveur : la place du corps est rendue là
    }
  });

  it("au-delà de 5 000 000 d'octets : 413, la lecture arrêtée, l'agent jamais appelé", async () => {
    for (const { nom, envoyer, refus } of await preparer()) {
      const f = flux(suite(10_000, 100_000));
      const r = await envoyer({ entetes: { ...ENTETES, "x-essai-qui": nom }, corps: f });
      expect([r.status, await r.json()]).toEqual([413, { erreur: refus }]);
      expect([f.demandes, f.annule]).toEqual([TOUR_MAX / 100_000 + 1, true]);
    }
    expect(appels).toEqual([]);
  });

  it("sans session, le corps n'est pas lu", async () => {
    for (const { envoyer } of await preparer()) {
      const f = flux(suite(10, 100));
      expect((await envoyer({ entetes: ENTETES, corps: f })).status).toBe(401);
      expect(f.demandes).toBe(0);
    }
  });
});
