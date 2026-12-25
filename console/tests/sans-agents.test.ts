import { afterEach, describe, expect, it, vi } from "vitest";
import { T } from "@/lib/textes";

// En ligne, AGENTS_URL n'est pas posée : la route de CopilotKit des agents dit qu'elle n'est pas branchée, sans toucher à la
// base.

vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async () => ({ user: { id: "u", email: "u@megga.test", name: "U" } }),
}));
vi.mock("@/lib/base", () => {
  const interdit = () => {
    throw new Error("sans serveur d'agents, la base n'est pas touchée");
  };
  return { donnees: interdit, pret: interdit, preparer: interdit, cheminBase: interdit };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sans serveur d'agents (AGENTS_URL vide)", () => {
  it("serveurAgents rend null ; posée, son adresse sans barre finale", async () => {
    const { serveurAgents } = await import("@/lib/serveur-agents");
    vi.stubEnv("AGENTS_URL", "");
    expect(serveurAgents()).toBeNull();
    vi.stubEnv("AGENTS_URL", "http://127.0.0.1:8100//");
    expect(serveurAgents()).toBe("http://127.0.0.1:8100");
  });

  it("/api/copilotkit répond 503, la phrase de T", async () => {
    vi.stubEnv("AGENTS_URL", "");
    const { POST } = await import("@/app/api/copilotkit/[[...chemin]]/route");
    const r = await POST(new Request("http://x/api/copilotkit", { method: "POST", body: "{}" }));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ erreur: T.agentsNonBranches });
  });
});
