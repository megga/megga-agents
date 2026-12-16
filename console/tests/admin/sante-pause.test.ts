import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/sante/pause/route";
import type { RegleAlerte } from "@/lib/admin/atelier";
import { lireJournal } from "@/lib/admin/journal";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// Santé, « Mettre la règle en pause » et son « Annuler » : la liste des règles relue à l'atelier, en_pause changé sur la seule
// règle nommée, la liste renvoyée entière ; alertes.regler sur un périmètre complet seulement.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const faux = vi.hoisted(() => ({ alertesEnvoyees: vi.fn(), reglerAlertes: vi.fn() }));
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  return { ...vrai, atelier: { ...vrai.atelier, ...faux } };
});

const regle = (id: string, en_pause = false): RegleAlerte => ({
  id, nom: id, mesure: "taux_echec", comparaison: ">", alerte: 10, avertissement: null, fenetre_jours: 1, sans_donnees: "ok",
  clients: [], destinations: ["slack"], rappel_heures: 4, en_pause,
});
const REGLES = [regle("echecs"), regle("lentes")];

const requete = (qui: string, corps: unknown) =>
  new Request("http://localhost/api/admin/sante/pause", {
    method: "POST",
    headers: { origin: "http://localhost", "x-essai-qui": qui },
    body: JSON.stringify(corps),
  });
const sans = { params: Promise.resolve({}) };
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;

beforeEach(async () => {
  for (const f of Object.values(faux)) f.mockReset();
  faux.alertesEnvoyees.mockResolvedValue({ regles: REGLES });
  faux.reglerAlertes.mockImplementation(async (regles: RegleAlerte[]) => ({ regles }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "exploitation", role: "exploitation" });
  await membre(etat.db, { utilisateur: "limite", role: "exploitation", perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "lecture", role: "lecture" });
});

describe("mettre une règle d'alerte en pause depuis Santé", () => {
  it("seule la règle nommée change ; la liste part entière ; le journal garde la règle et le sens", async () => {
    const r = await POST(requete("exploitation", { regle: "lentes", pause: true }), sans);
    expect([r.status, await r.json()]).toEqual([200, { regle: "lentes", en_pause: true }]);
    expect(faux.reglerAlertes.mock.calls).toEqual([[[regle("echecs"), regle("lentes", true)]]]);
    expect((await journal())[0]).toMatchObject({ action: "alertes.regles", cible: "regle:lentes", resultat: "ok", detail: { regle: "lentes", pause: true } });
  });

  it("« Annuler » la remet en service", async () => {
    faux.alertesEnvoyees.mockResolvedValue({ regles: [regle("lentes", true)] });
    const r = await POST(requete("exploitation", { regle: "lentes", pause: false }), sans);
    expect(await r.json()).toEqual({ regle: "lentes", en_pause: false });
    expect(faux.reglerAlertes.mock.calls).toEqual([[[regle("lentes")]]]);
  });

  it("refusé sans le droit ou à un périmètre limité ; un corps illisible ou une règle inconnue ne change rien", async () => {
    expect((await POST(requete("lecture", { regle: "lentes", pause: true }), sans)).status).toBe(403);
    expect((await POST(requete("limite", { regle: "lentes", pause: true }), sans)).status).toBe(403);
    expect((await POST(requete("exploitation", { regle: "lentes", pause: "oui" }), sans)).status).toBe(400);
    expect((await POST(requete("exploitation", { regle: "../x", pause: true }), sans)).status).toBe(400);
    expect((await POST(requete("exploitation", { regle: "inconnue", pause: true }), sans)).status).toBe(404);
    expect(faux.reglerAlertes).not.toHaveBeenCalled();
  });
});
