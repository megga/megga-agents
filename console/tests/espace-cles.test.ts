import { cloneElement, isValidElement, Suspense, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EcranCles } from "@/app/accueil/[client]/(pages)/cles/cles";
import { ListeCles } from "@/app/accueil/[client]/(pages)/cles/liste";
import ClesEspace from "@/app/accueil/[client]/(pages)/cles/page";
import { DELETE } from "@/app/api/accueil/[client]/cles/[cle]/route";
import { POST } from "@/app/api/accueil/[client]/cles/route";
import { DELETE as DELETE_MEGGA } from "@/app/api/admin/clients/[id]/cles/[cle]/route";
import { accueil } from "@/lib/accueil";
import { atelier, ATTENTE_CLES_MS } from "@/lib/admin/atelier";
import { lireJournal } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import { clesEnService, LOGICIEL, nomLogiciel } from "@/lib/cles-client";
import type { Base } from "@/lib/donnees/base";
import { T } from "@/lib/textes";
import { acces, baseEssai, membre } from "./admin/aides";

// Les clés d'API dans l'espace du client : créées et retirées en son nom, à lui seul ; la clé ne va ni au journal ni à la liste.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const de = (qui: string | null) => (qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null);
  return { ...(await original<typeof import("@/lib/auth")>()), session: async () => de(etat.qui), sessionDe: async (r: Request) => de(r.headers.get("x-essai-qui")) };
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));

const CLIENT = "agence-essai";
const CLE = "mga_secret-montre-une-fois";
const ID = "d15a76f57ee4";
const LISTE = [
  { id: ID, logiciel: "caisse", par_minute: 30, cree: 1_800_000_000, retiree: null },
  { id: "aaaaaaaaaaaa", logiciel: "ancien", par_minute: 30, cree: 1_700_000_000, retiree: 1_750_000_000 },
];
const simule = { appels: [] as { quoi: string; corps: unknown; client: string | null }[], enService: 2 as number | null, refus: null as [number, string] | null, retiree: true };

beforeEach(async () => {
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname.replace(`/atelier/clients/${CLIENT}`, "");
    simule.appels.push({ quoi: `${init.method} ${chemin}`, corps: init.body ? JSON.parse(String(init.body)) : null, client: new Headers(init.headers).get("x-megga-client") });
    if (chemin === "") return Response.json({ id: CLIENT, entreprise: "Agence", version_en_service: simule.enService, config: null });
    if (simule.refus) return Response.json({ erreur: simule.refus[1] }, { status: simule.refus[0] });
    if (init.method === "POST") return Response.json({ client: CLIENT, id: ID, logiciel: "caisse", par_minute: 30, cle: CLE }, { status: 201 });
    if (init.method === "DELETE") return Response.json({ client: CLIENT, id: ID, retiree: simule.retiree });
    return Response.json({ client: CLIENT, cles: LISTE });
  }));
  Object.assign(simule, { appels: [], enService: 2, refus: null, retiree: true });
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "client", role: "exploitation", externe: true, perimetre: [CLIENT] });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  etat.qui = "client";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const requete = (qui: string, methode: string, corps?: unknown) =>
  new Request(`http://localhost/api/accueil/${CLIENT}/cles`, { method: methode, headers: { origin: "http://localhost", "x-essai-qui": qui }, body: corps === undefined ? undefined : JSON.stringify(corps) });
const p = (client = CLIENT) => ({ params: Promise.resolve({ client }) });
const pc = (cle: string, client = CLIENT) => ({ params: Promise.resolve({ client, cle }) });
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;
const html = (n: unknown) => renderToStaticMarkup(n as ReactNode);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");
function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

/** La page une fois la liste arrivée : ce qu'elle montre en attendant est le fallback de Suspense. */
async function page(client?: string): Promise<ReactElement> {
  const n = (await ClesEspace(p(client) as never)) as ReactElement<{ children: ReactNode[] }>;
  const [titre, suite] = n.props.children as [ReactNode, ReactElement<{ children: ReactElement<{ client: string }> }>];
  return suite.type === Suspense ? cloneElement(n, {}, titre, await ListeCles(suite.props.children.props)) : n;
}
/** Les délais posés pendant un geste. */
async function delais(geste: () => Promise<unknown>): Promise<unknown[]> {
  const pose = vi.spyOn(globalThis, "setTimeout");
  await geste();
  const lus = pose.mock.calls.map((x) => x[1]);
  pose.mockRestore();
  return lus;
}

describe("créer et retirer une clé", () => {
  it("au nom du client, le seul nom du logiciel part (jamais un débit) ; la clé revient une fois, hors du journal", async () => {
    const r = await POST(requete("client", "POST", { logiciel: "caisse", par_minute: 600 }), p());
    expect([r.status, await r.json()]).toEqual([201, { cle: CLE }]);
    expect(simule.appels).toEqual([{ quoi: "POST /cles", corps: { logiciel: "caisse" }, client: CLIENT }]);
    const lignes = await journal();
    expect(lignes[0]).toMatchObject({ action: "accueil.cle_creee", resultat: "ok" });
    expect(lignes[0].detail).toEqual({ logiciel: "caisse" });
    expect(JSON.stringify(lignes)).not.toContain(CLE);
    for (const action of ["accueil.cle_creee", "accueil.cle_retiree"]) expect(TA.actionsJournal).toHaveProperty([action]);
  });

  it("retirer : par son identifiant", async () => {
    expect((await DELETE(requete("client", "DELETE"), pc(ID))).status).toBe(204);
    expect(simule.appels.map((a) => [a.quoi, a.client])).toEqual([[`DELETE /cles/${ID}`, CLIENT]]);
    expect((await journal())[0]).toMatchObject({ action: "accueil.cle_retiree", detail: { id: ID } });
  });

  it("une clé inconnue ou déjà retirée : 404, et le journal ne la dit pas retirée ; côté MEGGA aussi", async () => {
    simule.retiree = false;
    const r = await DELETE(requete("client", "DELETE"), pc(ID));
    expect([r.status, (await r.json()).erreur]).toEqual([404, TA.cleHorsService]);
    expect((await journal())[0]).toMatchObject({ action: "accueil.cle_retiree", resultat: "refuse 404" });
    const m = await DELETE_MEGGA(requete("chef", "DELETE"), { params: Promise.resolve({ id: CLIENT, cle: ID }) });
    expect([m.status, (await m.json()).erreur]).toEqual([404, TA.cleHorsService]);
    expect((await journal())[0]).toMatchObject({ action: "acces.cle_retiree", resultat: "refuse 404" });
  });

  it("un agent endormi se réveille en 20 à 60 s, et l'atelier l'attend 90 s : la console attend plus que lui, pour les clés seules", async () => {
    expect(ATTENTE_CLES_MS).toBeGreaterThan(90_000);
    expect(await delais(() => POST(requete("client", "POST", { logiciel: "caisse" }), p()))).toContain(ATTENTE_CLES_MS);
    expect(await delais(() => DELETE(requete("client", "DELETE"), pc(ID)))).toContain(ATTENTE_CLES_MS);
    expect(await delais(() => ListeCles({ client: CLIENT }))).toContain(ATTENTE_CLES_MS);
    expect(await delais(() => DELETE_MEGGA(requete("chef", "DELETE"), { params: Promise.resolve({ id: CLIENT, cle: ID }) }))).toContain(ATTENTE_CLES_MS);
    expect(await delais(() => atelier.creerCle(CLIENT, { logiciel: "caisse" }))).toContain(ATTENTE_CLES_MS);
    expect(await delais(() => accueil.client(CLIENT))).not.toContain(ATTENTE_CLES_MS);
  });

  it("ni l'équipe de MEGGA, ni une autre entreprise, ni une forme inconnue : rien ne part à l'atelier", async () => {
    expect((await POST(requete("chef", "POST", { logiciel: "caisse" }), p())).status).toBe(403);
    expect((await DELETE(requete("chef", "DELETE"), pc(ID))).status).toBe(403);
    expect((await POST(requete("client", "POST", { logiciel: "caisse" }), p("garage-essai"))).status).toBe(404);
    expect((await DELETE(requete("client", "DELETE"), pc(ID, "garage-essai"))).status).toBe(404);
    for (const corps of [{}, { logiciel: "Ma Caisse" }, { logiciel: "" }, []]) expect((await POST(requete("client", "POST", corps), p())).status).toBe(400);
    expect((await DELETE(requete("client", "DELETE"), pc("../jetons"))).status).toBe(400);
    expect(simule.appels).toEqual([]);
  });

  it("cinq clés au plus : l'atelier refuse, sa raison arrive à l'écran", async () => {
    simule.refus = [409, "5 clés en service au plus : retirez-en une, ou demandez à MEGGA"];
    const r = await POST(requete("client", "POST", { logiciel: "caisse" }), p());
    expect([r.status, (await r.json()).erreur]).toEqual([409, simule.refus[1]]);
  });
});

describe("l'écran", () => {
  it("les clés en service, sans leur valeur, et l'adresse à appeler", async () => {
    const vue = await page();
    expect(elements(vue, EcranCles)[0].props).toEqual({
      client: CLIENT, adresse: `https://api.megga.ai/api/${CLIENT}/messages`, cles: [{ id: ID, logiciel: "caisse", creeLe: TA.moment(1_800_000_000).slice(0, 10) }],
    });
    expect(html(vue)).toContain(">caisse<");
    expect(html(vue)).toContain(enHtml(T.clesRestent));
    expect(simule.appels.every((a) => a.client === CLIENT)).toBe(true);
  });

  it("sans version en service : la raison, sans demander les clés ; un agent installé chez le client : la sienne", async () => {
    simule.enService = null;
    expect(html(await page())).toContain(enHtml(T.clesSansAgent));
    expect(simule.appels.map((a) => a.quoi)).toEqual(["GET "]);
    simule.enService = 2;
    simule.refus = [409, "hors Cloudflare, les clés se créent chez le client : python -m noyau.cles creer <logiciel> (docs/api.md)"];
    const vue = await page();
    expect(html(vue)).toContain(enHtml(T.clesChezVous));
    expect(html(vue)).not.toMatch(/cloudflare|python/i);
    expect(elements(vue, EcranCles)).toEqual([]);
  });

  it("le titre n'attend pas les clés ; en attendant, l'écran dit que l'agent se réveille", async () => {
    const n = await ClesEspace(p() as never);
    expect(simule.appels.map((a) => a.quoi)).toEqual(["GET "]);
    expect(html(elements(n, Suspense)[0].props.fallback)).toContain(enHtml(T.agentSeReveille));
    expect(html(n)).toContain(enHtml(T.menuCles));
  });

  it("une panne : la phrase simple ; au client seul, dans son entreprise : 404 sans appel", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    simule.refus = [504, "clés indisponibles : le conteneur ne répond pas"];
    const h = html(await page());
    expect(h).toContain(enHtml(T.serviceIndisponible));
    expect(h).not.toContain("conteneur");
    simule.appels = [];
    await expect(ClesEspace(p("garage-essai") as never)).rejects.toThrow("404");
    etat.qui = "chef";
    await expect(ClesEspace(p() as never)).rejects.toThrow("404");
    expect(simule.appels).toEqual([]);
  });
});

describe("le nom d'un logiciel et la liste", () => {
  it("ce qui est tapé devient un nom que l'atelier admet", () => {
    expect(nomLogiciel("Ma Caisse")).toBe("ma-caisse");
    expect(nomLogiciel(" Été_2027 !")).toBe("ete-2027-");
    expect(nomLogiciel("--x")).toBe("x");
    for (const s of ["Dossier médical du cabinet central", "caisse", "É"]) expect(nomLogiciel(s), s).toMatch(LOGICIEL);
    expect(nomLogiciel("日本")).toBe("");
  });

  it("une clé retirée ou d'une autre forme est écartée", () => {
    expect(clesEnService({ cles: [...LISTE, { id: "court", logiciel: "x" }, null, { id: "bbbbbbbbbbbb", logiciel: "site" }] })).toEqual([
      { id: ID, logiciel: "caisse", cree: 1_800_000_000 },
      { id: "bbbbbbbbbbbb", logiciel: "site", cree: null },
    ]);
    expect(clesEnService(null)).toEqual([]);
  });
});
