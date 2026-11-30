import { afterEach, describe, expect, it, vi } from "vitest";
import { lireInvitation } from "@/lib/admin/invitations";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { moteursEssai } from "../moteurs";
import { baseEssai } from "./aides";

// La route interne de l'invitation d'un superadmin (phase 6, lot 3) : ce que l'objet de la console appelle pour la commande
// npm run admin:inviter en ligne. Le jeton interne exigé, sinon la route n'existe pas ; le lien rendu, l'invitation en base,
// le geste au journal, comme la commande sur un poste.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));

const JETON = "c".repeat(64);
afterEach(() => vi.unstubAllEnvs());

const poster = async (corps: unknown, jeton: string | null = JETON) => {
  const { POST } = await import("@/app/interne/inviter/route");
  return POST(new Request("http://container/interne/inviter", {
    method: "POST",
    headers: { "content-type": "application/json", ...(jeton === null ? {} : { "x-megga-interne": jeton }) },
    body: JSON.stringify(corps),
  }));
};

describe.each(moteursEssai())("POST /interne/inviter, sous %s", (moteur) => {
  it("sans le jeton interne, ou avec un autre, ou sans INTERNE_TOKEN : la route n'existe pas, rien n'est écrit", async () => {
    etat.db = await baseEssai(moteur);
    vi.stubEnv("INTERNE_TOKEN", JETON);
    for (const jeton of [null, "d".repeat(64), "court", `${JETON}x`]) expect((await poster({ courriel: "chef@megga.test" }, jeton)).status).toBe(404);
    vi.stubEnv("INTERNE_TOKEN", "");
    expect((await poster({ courriel: "chef@megga.test" })).status).toBe(404);
    expect(await etat.db.tous("SELECT id FROM admin_invitation")).toEqual([]);
  });

  it("avec le jeton interne : l'invitation superadmin créée, son lien rendu, le geste au journal sans le jeton", async () => {
    etat.db = await baseEssai(moteur);
    vi.stubEnv("INTERNE_TOKEN", JETON);
    vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
    const r = await poster({ courriel: "Chef@Megga.test" });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const { lien } = (await r.json()) as { lien: string };
    expect(lien).toMatch(/^https:\/\/console\.megga\.ai\/admin\/invitation\/[A-Za-z0-9_-]{43}$/);
    const invitation = await lireInvitation(etat.db, lien.split("/").at(-1)!);
    expect(invitation).toMatchObject({ courriel: "chef@megga.test", role: "superadmin" });
    const journal = await etat.db.tous<{ action: string; detail: string }>("SELECT action, detail FROM admin_journal");
    expect(journal.map((l) => l.action)).toEqual(["invitations.commande"]);
    expect(JSON.stringify(journal)).not.toContain(lien.split("/").at(-1)!);
  });

  it("un e-mail refusé : 400 et le message de la console, rien écrit", async () => {
    etat.db = await baseEssai(moteur);
    vi.stubEnv("INTERNE_TOKEN", JETON);
    const r = await poster({ courriel: "chef.megga.test" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erreur: TA.courrielInvalide });
    expect(await etat.db.tous("SELECT id FROM admin_invitation")).toEqual([]);
  });
});
