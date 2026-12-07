import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("atelierRepond", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("un oui vaut 15 s, un non se revérifie à chaque visite", async () => {
    const { atelierRepond, SANTE_ATELIER_GARDEE_MS } = await import("@/lib/admin/atelier-sante");
    let ok = true;
    const appels: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (appels.push(url), new Response(JSON.stringify({ ok }), { status: 200 })));
    const env = { ATELIER_URL: "http://atelier.essai/" };
    expect(await atelierRepond(env, 1_000)).toBe(true);
    expect(await atelierRepond(env, 1_000 + SANTE_ATELIER_GARDEE_MS - 1)).toBe(true);
    expect(appels).toEqual(["http://atelier.essai/sante"]);
    ok = false;
    expect(await atelierRepond(env, 1_000 + SANTE_ATELIER_GARDEE_MS)).toBe(false);
    expect(await atelierRepond(env, 1_000 + SANTE_ATELIER_GARDEE_MS + 1)).toBe(false);
    expect(appels).toHaveLength(3);
    expect(await atelierRepond({}, 0)).toBeNull();
  });
});
