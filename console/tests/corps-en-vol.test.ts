import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { InMemoryAgentRunner } from "@copilotkit/runtime/v2";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as accueil } from "@/app/api/accueil/[client]/copilotkit/[[...chemin]]/route";
import { PUT as modifierAgent } from "@/app/api/clone/agents/[id]/route";
import { PUT as poserEtat } from "@/app/api/clone/agents/[id]/etat/route";
import { corpsBorne } from "@/app/api/clone/agents/reponses";
import { POST as creerAgent } from "@/app/api/clone/agents/route";
import { POST as retablirGroupe } from "@/app/api/clone/groupes/[id]/retablir/route";
import { PUT as modifierGroupe } from "@/app/api/clone/groupes/[id]/route";
import { PUT as ranger } from "@/app/api/clone/groupes/membres/route";
import { POST as creerGroupe } from "@/app/api/clone/groupes/route";
import { POST as envoyerReponses } from "@/app/api/clone/premiers-pas/route";
import { POST as agents } from "@/app/api/copilotkit/[[...chemin]]/route";
import { TA } from "@/lib/admin/textes";
import { creer } from "@/lib/agents";
import { oublierSessions } from "@/lib/clone";
import { VERSION, vides } from "@/lib/clone-premiers-pas";
import { CORPS_MAX } from "@/lib/corps-borne";
import { avecPlaceEnFlux, RESERVES, SILENCE_MAX_MS } from "@/lib/corps-en-vol";
import type { Base } from "@/lib/donnees/base";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai, compte, membre } from "./admin/aides";
import { type Flux, flux, requeteEnFlux, suite } from "./flux-aides";

// Les places des gros corps (lib/corps-en-vol.ts), par les vraies routes : une part par compte, un total pour tous, deux
// réserves séparées. La place se prend avant la lecture et se rend à la fin, quelle qu'elle soit. La porte du clone et l'agent
// (derrière fetch), la session et after sont simulés ; la bibliothèque des tours est la vraie, sauf là où un essai la remplace.

const etat = vi.hoisted(() => ({
  db: undefined as unknown as Base,
  apres: [] as unknown[],
  /** À la place de la bibliothèque des tours, pour un essai ; et la dernière réponse rendue à la route. */
  bibliotheque: null as null | ((r: Request) => Promise<Response>),
  rendue: null as Response | null,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {}, after: (f: unknown) => void etat.apres.push(f) }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui")!;
    return { user: { id: qui, email: `${qui}@megga.test`, name: qui } };
  },
}));
vi.mock("@/lib/clone-session", () => {
  // Le même identifiant pour le compte et son clone : seules les réserves séparent les écritures des tours.
  const titulaireDe = async (r: Request) => ({ utilisateur: r.headers.get("x-essai-qui"), lien: { titulaire: r.headers.get("x-essai-qui"), zone: "europe" } });
  return { titulaireDe, titulaireDuCompte: titulaireDe };
});
vi.mock("@copilotkit/runtime/v2", async (original) => {
  const vrai = await original<typeof import("@copilotkit/runtime/v2")>();
  return {
    ...vrai,
    createCopilotRuntimeHandler: (o: Parameters<typeof vrai.createCopilotRuntimeHandler>[0]) => {
      const gerer = vrai.createCopilotRuntimeHandler(o);
      return async (r: Request) => (etat.rendue = await (etat.bibliotheque ?? gerer)(r));
    },
  };
});

type Agent = (tour: { threadId: string; runId: string }, retenue: Promise<void> | null, signal: AbortSignal) => Response | Promise<Response>;
/** `agent` : à la place du tour ordinaire (tourDe), pour un essai. */
const porte = { appels: 0, statut: 200, retenue: null as Promise<void> | null, agent: null as Agent | null };
const agentDe: Record<string, string> = {};
const octets = (t: string) => new TextEncoder().encode(t);

type EnVol = Record<string, { parCompte: Map<string, number>; total: number }>;
const enVol = () => (globalThis as unknown as { corpsEnVol: EnVol }).corpsEnVol;
/** Une place restée d'un essai en échec ne gêne pas les suivants. */
function viderLesReserves() {
  for (const reserve of Object.values(enVol())) {
    reserve.parCompte.clear();
    reserve.total = 0;
  }
}

beforeEach(async () => {
  viderLesReserves();
  Object.assign(porte, { appels: 0, statut: 200, retenue: null, agent: null });
  Object.assign(etat, { apres: [], bibliotheque: null, rendue: null });
  oublierSessions();
  vi.stubEnv("AGENTS_URL", "http://agents.test");
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
    porte.appels++;
    if (u.host !== "porte.test") return (porte.agent ?? tourDe)(JSON.parse(String(init.body)), porte.retenue, init.signal!);
    await porte.retenue;
    return Response.json(u.pathname === "/accueil" ? { termine: true } : { id: 2, prenom: "Lou", groupes: [] }, { status: porte.statut });
  }));
  etat.db = await baseEssai();
  for (const qui of ["u1", "u2", "u3"]) {
    await compte(etat.db, { id: qui, courriel: `${qui}@megga.test` });
    agentDe[qui] = (await creer(etat.db, qui, { prenom: "Lou", metier: "garage" })).id;
    await membre(etat.db, { utilisateur: qui, role: "administration", externe: true, perimetre: ["boulangerie"] });
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** La réponse de l'agent : le tour commence, puis finit une fois `retenue` lâchée ; arrêté, son flux échoue, comme avec fetch. */
const tourDe: Agent = ({ threadId, runId }, retenue, signal) => {
  const ligne = (type: string) => octets(`data: ${JSON.stringify({ type, threadId, runId })}\n\n`);
  const corps = new ReadableStream<Uint8Array>({
    async start(c) {
      signal.addEventListener("abort", () => c.error(signal.reason));
      c.enqueue(ligne("RUN_STARTED"));
      await retenue;
      c.enqueue(ligne("RUN_FINISHED"));
      c.close();
    },
  });
  return new Response(corps, { headers: { "content-type": "text/event-stream" } });
};
/** Ce que la bibliothèque garde d'un fil de ce compte : les types de ses événements, aucun si le fil n'est plus gardé. */
const historique = (fil: string, qui: string) => new InMemoryAgentRunner().getThreadEvents(fil, { ownerId: qui }).map((e) => e.type as string);

type Route = {
  nom: string;
  reserve: keyof typeof RESERVES;
  methode?: string;
  chemin: (qui: string) => string;
  route: (q: Request) => Promise<Response>;
  corps: () => unknown;
  ok: number;
  /** Le statut d'un corps illisible : coupé, bloqué, JSON invalide. */
  illisible: number;
  /** Les textes des refus : la réserve pleine (503), un corps trop lourd (413). */
  pleine: string;
  lourd: string;
};
const id = (n: number) => ({ params: Promise.resolve({ id: String(n) }) });
let fils = 0;
const tour = () => ({ threadId: `fil-${++fils}`, runId: "tour-1", state: {}, messages: [{ id: "m1", role: "user", content: "Bonjour" }], tools: [], context: [], forwardedProps: {} });
const ecriture = { reserve: "ecritures", ok: 200, illisible: 400, pleine: TC.erreurGenerale, lourd: TC.erreurChamps } as const;
const ECRITURES: Route[] = [
  { ...ecriture, nom: "les premiers pas", chemin: () => "/api/clone/premiers-pas", route: envoyerReponses, corps: () => ({ reponses: { ...vides(), version: VERSION, clone: { mascotte: "Nilo" } } }), illisible: 503 },
  { ...ecriture, nom: "un agent créé", chemin: () => "/api/clone/agents", route: creerAgent, corps: () => ({ prenom: "Lou", specialite: { libre: "Relances" }, image: { mascotte: "Nilo" } }), ok: 201 },
  { ...ecriture, nom: "un agent modifié", methode: "PUT", chemin: () => "/api/clone/agents/2", route: (q) => modifierAgent(q, id(2)), corps: () => ({ prenom: "Lou" }) },
  { ...ecriture, nom: "l'état d'un agent", methode: "PUT", chemin: () => "/api/clone/agents/2/etat", route: (q) => poserEtat(q, id(2)), corps: () => ({ pause: true }) },
  { ...ecriture, nom: "un groupe créé", chemin: () => "/api/clone/groupes", route: creerGroupe, corps: () => ({ nom: "Ventes" }), ok: 201 },
  { ...ecriture, nom: "un agent rangé", methode: "PUT", chemin: () => "/api/clone/groupes/membres", route: ranger, corps: () => ({ membres: [{ agent: 2 }], groupe: 3 }) },
  { ...ecriture, nom: "un groupe modifié", methode: "PUT", chemin: () => "/api/clone/groupes/3", route: (q) => modifierGroupe(q, id(3)), corps: () => ({ nom: "Ventes" }) },
  { ...ecriture, nom: "un groupe rétabli", chemin: () => "/api/clone/groupes/3/retablir", route: (q) => retablirGroupe(q, id(3)), corps: () => ({ nom: "Ventes", rang: 1, membres: [{ agent: 4 }] }) },
];
const TOURS: Route[] = [
  { reserve: "tours", nom: "un tour avec un agent", chemin: (qui) => `/api/copilotkit/agent/${agentDe[qui]}/run`, route: agents, corps: tour, ok: 200, illisible: 400, pleine: T.erreurGenerale, lourd: T.erreurGenerale },
  {
    reserve: "tours", nom: "un tour de l'accueil", chemin: () => "/api/accueil/boulangerie/copilotkit/agent/accueil/run",
    route: (q) => accueil(q, { params: Promise.resolve({ client: "boulangerie" }) }), corps: tour, ok: 200, illisible: 400, pleine: T.serviceIndisponible, lourd: TA.corpsObjet,
  },
];
const ROUTES = [...ECRITURES, ...TOURS];
/** Une route par réserve, là où toutes se valent. */
const PAR_RESERVE = [ECRITURES[1], TOURS[0]];

type Controle = ReadableStreamDefaultController<Uint8Array>;
type Envoi = { q: Request; reponse: Promise<Response>; envoyer: (t: string) => void; finir: () => void };
const ENTETES = (qui: string) => ({ origin: "https://app.megga.ai", "content-type": "application/json", accept: "text/event-stream", "x-essai-qui": qui });

/** Un envoi de `qui`, sa taille annoncée (la plus grande admise ; null : aucune) ; son corps reste ouvert jusqu'à finir(). */
function envoi(route: Route, qui: string, annonce: number | string | null = RESERVES[route.reserve].corps, signal?: AbortSignal): Envoi {
  let c!: Controle;
  const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) });
  const headers = { ...ENTETES(qui), ...(annonce === null ? {} : { "content-length": String(annonce) }) };
  const q = new Request(`https://app.megga.ai${route.chemin(qui)}`, { method: route.methode ?? "POST", headers, body, signal, duplex: "half" } as RequestInit);
  const envoyer = (t: string) => c.enqueue(octets(t));
  return { q, reponse: route.route(q), envoyer, finir: () => (envoyer(JSON.stringify(route.corps())), c.close()) };
}
/** Le même, son corps déjà là en entier. */
function complet(route: Route, qui: string, annonce?: number | string | null, signal?: AbortSignal): Envoi {
  const e = envoi(route, qui, annonce, signal);
  e.finir();
  return e;
}

/** Un envoi de u1 dont le corps est ce flux. */
const parFlux = (route: Route, f: Flux, annonce: number = RESERVES[route.reserve].corps) =>
  route.route(requeteEnFlux(`https://app.megga.ai${route.chemin("u1")}`, f, { methode: route.methode, taille: annonce, entetes: ENTETES("u1") }));
/** Deux corps qui n'arrivent pas au bout : coupé en route, plus long que son annonce. */
const coupe = (route: Route) => parFlux(route, flux([octets("{")], { echec: true }));
const tropLong = (route: Route) => parFlux(route, flux(suite(1000, 50_000)), 100_000);

/** Attend sans minuterie : les essais du silence les simulent. */
async function attendre(vrai: () => boolean, quoi: string) {
  for (const fin = performance.now() + 3000; !vrai(); ) {
    if (performance.now() > fin) throw new Error(`attendu en vain : ${quoi}`);
    await new Promise((r) => setImmediate(r));
  }
}
/** Ce que devient un envoi : « lu » dès que son corps l'est ; sinon son refus, et si son corps a été touché. */
async function issue({ q, reponse }: Envoi): Promise<unknown> {
  let r: Response | undefined;
  void reponse.then((x) => (r = x));
  await attendre(() => r !== undefined || q.bodyUsed, "une réponse, ou la lecture du corps");
  return r && !q.bodyUsed ? [r.status, await r.json(), "pas lu"] : "lu";
}
const refusee = (route: Route) => [503, { erreur: route.pleine }, "pas lu"];
/** La réponse d'un envoi lue jusqu'au bout ; son statut. */
async function statut({ reponse }: Pick<Envoi, "reponse">): Promise<number> {
  const r = await reponse;
  await r.text();
  return r.status;
}

/** Les corps pleins d'une part, et du total. */
const part = (route: Route) => RESERVES[route.reserve].compte / RESERVES[route.reserve].corps;
const tous = (route: Route) => RESERVES[route.reserve].total / RESERVES[route.reserve].corps;
/** Des envois ouverts, un par compte cité, tous acceptés ; et de quoi les finir. */
async function ouvrir(route: Route, comptes: string[], annonce?: number | string | null) {
  const envois: Envoi[] = [];
  for (const qui of comptes) {
    const e = envoi(route, qui, annonce);
    expect(await issue(e), `${route.nom}, envoi ${envois.length + 1}`).toBe("lu");
    envois.push(e);
  }
  const finir = async () => {
    for (const e of envois) e.finir();
    for (const e of envois) expect(await statut(e)).toBe(route.ok);
  };
  return { envois, finir };
}
/** La part d'un compte pleine ; toute la réserve pleine, u1 et sa part compris. */
const remplirLaPart = (route: Route, qui: string) => ouvrir(route, Array<string>(part(route)).fill(qui));
const remplirTout = (route: Route) => ouvrir(route, Array.from({ length: tous(route) }, (_, i) => `u${Math.floor(i / part(route)) + 1}`));

describe("la part d'un compte", () => {
  it.each(ROUTES)("$nom : pleine, le corps suivant est refusé sans être lu ; un autre compte passe ; elle revient à la fin", async (route) => {
    const { finir } = await remplirLaPart(route, "u1");
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    const autre = envoi(route, "u2");
    expect(await issue(autre)).toBe("lu");
    autre.finir();
    expect(await statut(autre)).toBe(route.ok);
    await finir();
    expect(await statut(complet(route, "u1"))).toBe(route.ok);
  });

  it("est la même pour toutes les écritures, et pour les deux routes des tours", async () => {
    for (const routes of [ECRITURES, TOURS]) {
      for (const pleine of [routes[0], routes[1]]) {
        const { finir } = await remplirLaPart(pleine, "u1");
        for (const route of routes) expect(await issue(envoi(route, "u1")), `${pleine.nom}, puis ${route.nom}`).toEqual(refusee(route));
        await finir();
      }
    }
  });

  it("laisse passer ensemble plusieurs onglets du même compte, avec des corps de quelques centaines de Ko", async () => {
    for (const [route, taille, onglets] of [[ECRITURES[0], 300_000, 8], [TOURS[0], 500_000, 10], [TOURS[1], 500_000, 10]] as const) {
      const { finir } = await ouvrir(route, Array<string>(onglets).fill("u1"), taille);
      await finir();
    }
  });
});

describe("le total", () => {
  it.each(PAR_RESERVE)("$nom : plein, un compte qui n'a rien en cours est refusé aussi, sans être lu ; il passe quand une place se libère", async (route) => {
    const { envois } = await remplirTout(route);
    const nouveau = `u${tous(route) / part(route) + 1}`;
    expect(await issue(envoi(route, nouveau))).toEqual(refusee(route));
    const premier = envois.shift()!;
    premier.finir();
    expect(await statut(premier)).toBe(route.ok);
    const e = envoi(route, nouveau);
    expect(await issue(e)).toBe("lu");
    for (const x of [...envois, e]) x.finir();
    for (const x of [...envois, e]) expect(await statut(x)).toBe(route.ok);
  });
});

describe("ce qui ne prend pas de place", () => {
  it.each(ROUTES)("$nom : un corps annoncé à 64 Kio ou moins n'est jamais refusé, la réserve pleine ; un octet de plus l'est", async (route) => {
    const { finir } = await remplirTout(route);
    for (const annonce of [CORPS_MAX, 5000]) expect(await statut(complet(route, "u1", annonce)), String(annonce)).toBe(route.ok);
    expect(await issue(envoi(route, "u1", CORPS_MAX + 1))).toEqual(refusee(route));
    await finir();
  });

  it.each(PAR_RESERVE)("$nom : une requête sans corps, ou d'un corps vide, garde sa réponse, la réserve pleine", async (route) => {
    const url = `https://app.megga.ai${route.chemin("u1")}`;
    const vide = () => new ReadableStream({ start: (c) => c.close() });
    const cas = () => [
      new Request(url, { method: "POST", headers: ENTETES("u1") }),
      new Request(url, { method: "POST", headers: { ...ENTETES("u1"), "content-length": "0" }, body: vide(), duplex: "half" } as RequestInit),
    ];
    const libre = await Promise.all(cas().map(async (q) => (await route.route(q)).status));
    expect(libre).toEqual([400, 400]);
    const { finir } = await remplirTout(route);
    expect(await Promise.all(cas().map(async (q) => (await route.route(q)).status))).toEqual(libre);
    await finir();
  });

  it.each(ROUTES)("$nom : annoncé trop lourd, un corps n'est pas lu et garde son refus, la réserve pleine", async (route) => {
    const { finir } = await remplirTout(route);
    expect(await issue(envoi(route, "u1", RESERVES[route.reserve].corps + 1))).toEqual([413, { erreur: route.lourd }, "pas lu"]);
    await finir();
  });
});

describe("la taille d'une place", () => {
  it.each(PAR_RESERVE)("$nom : celle que le corps annonce, à l'octet près", async (route) => {
    const { compte: borne } = RESERVES[route.reserve];
    const a = await ouvrir(route, ["u1"], borne - (part(route) - 1) * RESERVES[route.reserve].corps - CORPS_MAX - 1);
    const b = await ouvrir(route, Array<string>(part(route) - 1).fill("u1"));
    expect(await issue(envoi(route, "u1", CORPS_MAX + 2))).toEqual(refusee(route));
    const c = await ouvrir(route, ["u1"], CORPS_MAX + 1);
    for (const x of [a, b, c]) await x.finir();
  });

  it.each(PAR_RESERVE)("$nom : sans annonce lisible, la plus grande admise", async (route) => {
    for (const annonce of [null, "", "abc", "-1", "1.5"]) {
      const { finir } = await ouvrir(route, Array<string>(part(route)).fill("u1"), annonce);
      expect(await issue(envoi(route, "u1", CORPS_MAX + 1)), String(annonce)).toEqual(refusee(route));
      await finir();
    }
  });

  it.each(PAR_RESERVE)("$nom : un corps plus long que son annonce est refusé comme trop lourd, sa lecture arrêtée là", async (route) => {
    for (const [annonce, demandes] of [[100_000, 3], [10, 1]]) {
      const f = flux(suite(1000, 50_000));
      const r = await parFlux(route, f, annonce);
      expect([r.status, await r.json()]).toEqual([413, { erreur: route.lourd }]);
      expect([f.demandes, f.annule]).toEqual([demandes, true]);
    }
  });
});

describe("la place d'une écriture", () => {
  it.each(ECRITURES)("$nom : tenue jusqu'à la réponse de la porte", async (route) => {
    let lacher = () => {};
    porte.retenue = new Promise<void>((r) => (lacher = r));
    const enCours = Array.from({ length: part(route) }, () => complet(route, "u1"));
    await attendre(() => porte.appels === part(route), "les appels à la porte");
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    lacher();
    for (const e of enCours) expect(await statut(e)).toBe(route.ok);
    expect(await statut(complet(route, "u1"))).toBe(route.ok);
  });

  it.each(ECRITURES)("$nom : rendue après un corps accepté, refusé, illisible, coupé en route, trop long, et la porte en panne", async (route) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const issues: [string, number, () => Pick<Envoi, "reponse">][] = [
      ["accepté", route.ok, () => complet(route, "u1")],
      ["refusé", 400, () => complet({ ...route, corps: () => ({ autre: 1 }) }, "u1")],
      ["illisible", route.illisible, () => complet({ ...route, corps: () => undefined }, "u1")],
      ["coupé en route", route.illisible, () => ({ reponse: coupe(route) })],
      ["trop long", 413, () => ({ reponse: tropLong(route) })],
    ];
    for (const [nom, attendu, un] of issues) for (let i = 0; i <= part(route); i++) expect(await statut(un()), `${nom}, ${i + 1}`).toBe(attendu);
    porte.statut = 500;
    for (let i = 0; i < part(route); i++) expect(await statut(complet(route, "u1"))).toBe(503);
    porte.statut = 200;
    expect(await statut(complet(route, "u1"))).toBe(route.ok);
  });

  it("rendue après une erreur levée, qui passe telle quelle", async () => {
    const leve = (q: Request) => corpsBorne(q, "u1", async () => Promise.reject(new Error("panne")));
    for (let i = 0; i <= part(ECRITURES[0]); i++) await expect(complet({ ...ECRITURES[0], route: leve }, "u1").reponse).rejects.toThrow("panne");
  });
});

describe("la place d'un tour", () => {
  /** La réserve pleine de deux comptes ; puis u1 en est à une seule place, u3 à aucune : rendue une fois, et une seule. */
  const uneSeuleRendue = async (route: Route, autre: { finir: () => Promise<void> }) => {
    const e = envoi(route, "u1");
    expect(await issue(e)).toBe("lu");
    expect(await issue(envoi(route, "u3"))).toEqual(refusee(route));
    etat.bibliotheque = null;
    e.finir();
    expect(await statut(e)).toBe(200);
    await autre.finir();
  };

  it.each(TOURS)("$nom : tenue jusqu'à la fin du flux ; le tour se compte comme avant", async (route) => {
    let lacher = () => {};
    porte.retenue = new Promise<void>((r) => (lacher = r));
    const r = await complet(route, "u1").reponse;
    const lecteur = r.body!.getReader();
    let lu = "";
    const lire = async () => {
      const { done, value } = await lecteur.read();
      lu += new TextDecoder().decode(value);
      return !done;
    };
    while (!lu.includes("RUN_STARTED")) await lire();
    expect(etat.apres).toHaveLength(route === TOURS[0] ? 1 : 0);
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    expect(etat.apres).toHaveLength(route === TOURS[0] ? 1 : 0);
    lacher();
    while (await lire());
    expect(lu).toContain("RUN_FINISHED");
    expect(await statut(complet(route, "u1"))).toBe(200);
  });

  const enFlux = (o?: { echec?: boolean }) => {
    const f = flux(suite(3, 10), o);
    etat.bibliotheque = async () => new Response(f.corps);
    return f;
  };
  /** Les fins d'un tour, chacune avec ce qui la suit parfois : l'arrêt du flux, puis le départ du client. */
  const FINS: { fin: string; jouer: (un: (signal?: AbortSignal) => Promise<Response>) => Promise<unknown> }[] = [
    { fin: "le flux fini", jouer: async (un) => (enFlux(), expect((await (await un()).arrayBuffer()).byteLength).toBe(30)) },
    { fin: "le flux en erreur", jouer: async (un) => (enFlux({ echec: true }), expect((await un()).arrayBuffer()).rejects.toThrow("lecture interrompue")) },
    {
      fin: "la réponse annulée",
      jouer: async (un) => {
        const f = enFlux();
        await (await un()).body!.cancel();
        expect(f.annule).toBe(true);
      },
    },
    {
      fin: "la réponse annulée pendant qu'elle attend la suite",
      jouer: async (un) => {
        etat.bibliotheque = async () => new Response(new ReadableStream({ pull: () => new Promise(() => {}) }));
        const lecteur = (await un()).body!.getReader();
        const lecture = lecteur.read();
        await lecteur.cancel();
        expect((await lecture).done).toBe(true);
      },
    },
    { fin: "une réponse sans corps", jouer: async (un) => ((etat.bibliotheque = async () => new Response(null, { status: 204 })), expect((await un()).status).toBe(204)) },
    { fin: "une erreur levée", jouer: async (un) => ((etat.bibliotheque = async () => Promise.reject(new Error("panne"))), expect(un()).rejects.toThrow("panne")) },
    {
      fin: "le client parti avant la réponse",
      jouer: async (un) => {
        const depart = new AbortController();
        enFlux();
        const suivre = etat.bibliotheque!;
        etat.bibliotheque = (r) => (depart.abort(), suivre(r));
        await un(depart.signal);
      },
    },
    {
      fin: "le client parti avant que la réponse ne soit ouverte",
      jouer: async (un) => {
        const depart = new AbortController();
        enFlux();
        await un(depart.signal);
        depart.abort();
      },
    },
    {
      // Le signal d'une requête ramassée ne prévient plus personne : la réponse, elle, est encore là.
      fin: "le client parti alors que seule la réponse est encore tenue",
      jouer: async (un) => {
        const depart = new AbortController();
        enFlux();
        const r = await un(depart.signal);
        setFlagsFromString("--expose_gc");
        for (let i = 0; i < 5; i++) {
          (runInNewContext("gc") as () => void)();
          await new Promise((ok) => setImmediate(ok));
        }
        depart.abort();
        expect(r.status).toBe(200);
      },
    },
    {
      fin: "le client parti pendant le flux, qui s'arrête ensuite",
      jouer: async (un) => {
        const depart = new AbortController();
        const f = enFlux();
        const lecteur = (await un(depart.signal)).body!.getReader();
        await lecteur.read();
        depart.abort();
        await lecteur.cancel();
        expect(f.annule).toBe(true);
      },
    },
    {
      fin: "la réponse annulée, puis le client parti",
      jouer: async (un) => {
        const depart = new AbortController();
        enFlux();
        await (await un(depart.signal)).body!.cancel();
        depart.abort();
      },
    },
    {
      fin: "le flux en erreur, puis le client parti",
      jouer: async (un) => {
        const depart = new AbortController();
        enFlux({ echec: true });
        await expect((await un(depart.signal)).text()).rejects.toThrow();
        depart.abort();
      },
    },
  ];
  it.each(TOURS.flatMap((route) => FINS.map((f) => ({ ...route, route, ...f }))))("$nom, $fin : rendue, une seule fois", async ({ route, jouer }) => {
    const autre = await ouvrir(route, ["u2"]);
    await jouer((signal) => complet(route, "u1", undefined, signal).reponse);
    await uneSeuleRendue(route, autre);
  });

  it.each(TOURS)("$nom : rendue après un corps trop long, illisible ou coupé en route", async (route) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await statut({ reponse: tropLong(route) })).toBe(413);
    expect(await statut(complet({ ...route, corps: () => undefined }, "u1"))).toBe(400);
    expect(await statut({ reponse: coupe(route) })).toBe(400);
    expect(await statut(complet(route, "u1"))).toBe(200);
  });

  it.each(TOURS)("$nom : tenue tant que la bibliothèque travaille, même le client parti", async (route) => {
    let lacher = () => {};
    const retenue = new Promise<void>((r) => (lacher = r));
    let recu = false;
    etat.bibliotheque = async () => ((recu = true), await retenue, new Response("fini"));
    const depart = new AbortController();
    const e = complet(route, "u1", undefined, depart.signal);
    await attendre(() => recu, "la bibliothèque");
    depart.abort();
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    lacher();
    await e.reponse;
    etat.bibliotheque = null;
    expect(await statut(complet(route, "u1"))).toBe(200);
  });

  /** L'arrêt du dernier tour commencé, demandé par u1. */
  const arreter = (route: Route) =>
    route.route(new Request(`https://app.megga.ai${route.chemin("u1").replace(/run$/, `stop/fil-${fils}`)}`, { method: "POST", headers: ENTETES("u1") }));
  /** Ce que fait l'agent d'un tour, une fois `retenue` lâchée ou l'arrêt demandé. */
  const ISSUES: { issue: string; agent?: Agent; arrete?: true }[] = [
    { issue: "finit" },
    { issue: "n'est plus joignable", agent: async (_, retenue) => (await retenue, Promise.reject(new TypeError("réseau coupé"))) },
    { issue: "répond par une erreur", agent: async (_, retenue) => (await retenue, new Response("panne", { status: 500 })) },
    { issue: "coupe son flux", agent: (t, retenue, signal) => tourDe(t, retenue!.then(() => Promise.reject(new Error("flux coupé"))), signal) },
    { issue: "est arrêté", arrete: true },
  ];
  /** Un tour de u1 chez l'agent, qui attend ; et de quoi le mener à son issue. */
  const commencer = async (route: Route, { agent, arrete }: (typeof ISSUES)[number], annonce?: number) => {
    let lacher = () => {};
    Object.assign(porte, { retenue: new Promise<void>((r) => (lacher = r)), agent: agent ?? null });
    const appels = porte.appels;
    const depart = new AbortController();
    const reponse = await complet(route, "u1", annonce, depart.signal).reponse;
    const fil = `fil-${fils}`;
    await attendre(() => porte.appels === appels + 1, "l'appel à l'agent");
    const partir = async () => (depart.abort(), await reponse.body!.cancel());
    const mener = async () => {
      if (arrete) expect(await (await arreter(route)).json()).toMatchObject({ stopped: true });
      else lacher();
      Object.assign(porte, { retenue: null, agent: null });
    };
    return { reponse, fil, partir, mener };
  };
  const AVEC_L_AGENT = TOURS.flatMap((route) => ISSUES.map((i) => ({ ...route, ...i, route, tour: i })));

  it.each(AVEC_L_AGENT)("$nom, le client parti : tenue tant que l'agent travaille ; l'agent $issue, rendue une seule fois", async ({ route, tour, issue: fin }) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const autre = await ouvrir(route, ["u2"]);
    const { fil, partir, mener } = await commencer(route, tour);
    await partir();
    await new Promise((ok) => setImmediate(ok));
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    await mener();
    await attendre(() => !enVol().tours.parCompte.has("u1"), "la place rendue");
    if (fin === "finit") expect(historique(fil, "u1")).toEqual(["RUN_STARTED", "RUN_FINISHED"]);
    await uneSeuleRendue(route, autre);
  });

  it.each(AVEC_L_AGENT)("$nom, le client resté : l'agent $issue, rendue une seule fois à la fin de la réponse", async ({ route, tour }) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const autre = await ouvrir(route, ["u2"]);
    const { reponse, mener } = await commencer(route, tour);
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    await mener();
    expect(await statut({ reponse: Promise.resolve(reponse) })).toBe(200);
    await uneSeuleRendue(route, autre);
  });

  it.each(TOURS)("$nom : un petit corps n'en tient pas, ni pendant le tour, ni le client parti, ni à la fin", async (route) => {
    const { fil, partir, mener } = await commencer(route, ISSUES[0], 5000);
    const { finir } = await remplirLaPart(route, "u1");
    await partir();
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    await mener();
    await attendre(() => historique(fil, "u1").includes("RUN_FINISHED"), "la fin du tour");
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    await finir();
    expect(enVol().tours).toEqual({ parCompte: new Map(), total: 0 });
  });

  it("tenue de nouveau quand tout est rendu : recomptée, sans refus ; chaque tenue ne se rend qu'une fois", async () => {
    const [route] = TOURS;
    let tenir!: () => () => void;
    const q = requeteEnFlux("https://app.megga.ai/", flux([]), { taille: RESERVES.tours.corps });
    await avecPlaceEnFlux("tours", "u1", q, async (lecture) => ((tenir = lecture.tenir!), new Response(null)));
    const { finir } = await remplirLaPart(route, "u1");
    const [une, deux] = [tenir(), tenir()];
    await finir();
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    une();
    une();
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    deux();
    expect(enVol().tours).toEqual({ parCompte: new Map(), total: 0 });
    expect(await statut(complet(route, "u1"))).toBe(200);
  });

  it.each(TOURS)("$nom : la réponse garde son statut et ses en-têtes, et passe un morceau à la fois, à la demande", async (route) => {
    const f = flux(suite(3, 10));
    etat.bibliotheque = async () => new Response(f.corps, { status: 207, statusText: "Suivi", headers: [["content-type", "text/event-stream"], ["cache-control", "no-cache"], ["set-cookie", "a=1"], ["set-cookie", "b=2"]] });
    const r = await complet(route, "u1").reponse;
    expect([r.status, r.statusText, [...r.headers]]).toEqual([207, "Suivi", [...etat.rendue!.headers]]);
    await new Promise((ok) => setImmediate(ok));
    expect(f.demandes).toBe(0);
    const lecteur = r.body!.getReader();
    for (let i = 1; i <= 3; i++) {
      expect((await lecteur.read()).value).toHaveLength(10);
      await new Promise((ok) => setImmediate(ok));
      expect(f.demandes).toBe(i);
    }
    expect((await lecteur.read()).done).toBe(true);
  });

  it.each(TOURS)("$nom : un petit corps rend la réponse de la bibliothèque telle quelle", async (route) => {
    const r = await complet(route, "u1", 5000).reponse;
    expect(r).toBe(etat.rendue);
    await r.text();
  });
});

describe("l'historique que la bibliothèque garde des tours finis", () => {
  it("est borné pour les deux routes ensemble : le fil le plus ancien n'est plus gardé, les derniers le sont", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const faits: [string, string][] = [];
    const gardes = () => faits.map(([fil, qui]) => historique(fil, qui).length > 0);
    for (const [route, qui, attendus] of [[TOURS[0], "u1", [true]], [TOURS[1], "u2", [true, true]], [TOURS[0], "u3", [false, true, true]]] as const) {
      const corps = { ...tour(), messages: [{ id: "m1", role: "user", content: "a".repeat(4_900_000) }] };
      faits.push([corps.threadId, qui]);
      expect(await statut(complet({ ...route, corps: () => corps }, qui))).toBe(200);
      expect(gardes()).toEqual(attendus);
    }
  });

  it("ne garde que le dernier tour d'un fil", async () => {
    const [route] = TOURS;
    const { threadId } = tour();
    for (const n of [1, 2, 3]) {
      const corps = { ...tour(), threadId, runId: `tour-${n}`, messages: [{ id: `m${n}`, role: "user", content: "Bonjour" }] };
      expect(await statut(complet({ ...route, corps: () => corps }, "u1"))).toBe(200);
      const gardes = new InMemoryAgentRunner().getThreadEvents(threadId, { ownerId: "u1" });
      expect(gardes.map((e) => (e as { runId?: string }).runId)).toEqual([`tour-${n}`, `tour-${n}`]);
    }
  });
});

describe("les deux réserves", () => {
  it("sont indépendantes, pour le même compte", async () => {
    for (const [pleine, libre] of [[ECRITURES[0], TOURS[0]], [TOURS[0], ECRITURES[0]]]) {
      const { finir } = await remplirTout(pleine);
      expect(await statut(complet(libre, "u1"))).toBe(libre.ok);
      await finir();
    }
  });

  it("sont les mêmes pour tous les exemplaires du module", async () => {
    const pleines = [await remplirLaPart(ECRITURES[4], "u1"), await remplirLaPart(TOURS[0], "u1")];
    vi.resetModules();
    const groupes = await import("@/app/api/clone/groupes/route");
    const copilotkit = await import("@/app/api/copilotkit/[[...chemin]]/route");
    expect(groupes.POST).not.toBe(creerGroupe);
    expect(await issue(envoi({ ...ECRITURES[4], route: groupes.POST }, "u1"))).toEqual(refusee(ECRITURES[4]));
    expect(await issue(envoi({ ...TOURS[0], route: copilotkit.POST }, "u1"))).toEqual(refusee(TOURS[0]));
    for (const { finir } of pleines) await finir();
  });

  it("disent au journal laquelle refuse, et si c'est la part ou le total ; ni le compte ni le contenu", async () => {
    const journal = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const route of PAR_RESERVE) {
      const { finir } = await remplirTout(route);
      for (const qui of ["u1", "u9".replace("9", String(tous(route) / part(route) + 1))]) expect(await issue(envoi(route, qui))).toEqual(refusee(route));
      expect(journal.mock.calls).toEqual([["corps en vol :", route.reserve, "part du compte"], ["corps en vol :", route.reserve, "total"]]);
      journal.mockClear();
      await finir();
    }
  });
});

describe("un corps dont plus rien n'arrive", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));

  it.each(ROUTES)(`$nom : après ${SILENCE_MAX_MS / 1000} s, refusé comme un corps illisible, et sa place rendue`, async (route) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await coupe(route);
    const illisible = [r.status, await r.json()];
    expect(illisible[0]).toBe(route.illisible);
    const { envois } = await remplirLaPart(route, "u1");
    const rendus: unknown[] = [];
    for (const e of envois) void e.reponse.then(async (r) => rendus.push([r.status, await r.json()]));
    await vi.advanceTimersByTimeAsync(SILENCE_MAX_MS - 1);
    expect(rendus).toEqual([]);
    expect(await issue(envoi(route, "u1"))).toEqual(refusee(route));
    await vi.advanceTimersByTimeAsync(1);
    await attendre(() => rendus.length === envois.length, "les refus");
    expect(rendus).toEqual(envois.map(() => illisible));
    expect(porte.appels).toBe(0);
    expect(await statut(complet(route, "u1"))).toBe(route.ok);
  });

  it.each(ROUTES)("$nom : lent mais qui avance toujours, il est accepté", async (route) => {
    const { envois, finir } = await ouvrir(route, ["u1"]);
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(SILENCE_MAX_MS - 1);
      envois[0].envoyer(" ");
      await new Promise((r) => setImmediate(r));
    }
    await finir();
  });

  it.each(ROUTES)("$nom : un petit corps bloqué attend, comme avant", async (route) => {
    const { envois, finir } = await ouvrir(route, ["u1"], CORPS_MAX);
    let rendu = false;
    void envois[0].reponse.then(() => (rendu = true));
    await vi.advanceTimersByTimeAsync(20 * SILENCE_MAX_MS);
    await new Promise((r) => setImmediate(r));
    expect(rendu).toBe(false);
    await finir();
  });
});
