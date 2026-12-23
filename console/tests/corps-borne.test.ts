import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as epingler } from "@/app/api/agents/[id]/route";
import { POST as creerAgent } from "@/app/api/clone/agents/route";
import { POIDS_MAX } from "@/app/api/clone/agents/reponses";
import { POST as codesSecours } from "@/app/api/clone/codes-secours/route";
import { POST as debrancher } from "@/app/api/clone/comptes/debrancher/route";
import { POST as message } from "@/app/api/clone/messages/route";
import { POST as payer } from "@/app/api/clone/paiement/[geste]/route";
import { CORPS_MAX, jsonBorne, lireJson, morceauxBornes, octetsBornes, requeteBornee } from "@/lib/corps-borne";
import { oublierSessions } from "@/lib/clone";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { flux, requeteEnFlux, suite } from "./flux-aides";

// La lecture bornée des corps reçus (lib/corps-borne.ts) : la limite en octets, l'arrêt de la lecture, les trois issues d'un
// JSON, la requête refaite pour une bibliothèque ; puis les routes où un corps vide a un effet, qu'un corps trop lourd n'a
// pas ; enfin les sources, où rien d'autre ne lit le corps d'une requête entrante. La porte du clone est simulée.

const etat = vi.hoisted(() => ({ epingles: [] as unknown[], codesLus: 0, activite: [] as unknown[], accords: 0 }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => ({}) }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async () => ({ user: { id: "u1" }, session: {} }),
  facteursDe: async () => ({ code: true, cle: false }),
  auth: () => ({
    api: {
      viewBackupCodes: async () => {
        etat.codesLus++;
        return { backupCodes: ["aaaaa-bbbbb"] };
      },
    },
  }),
}));
vi.mock("@/lib/clone", async (original) => ({
  ...(await original<typeof import("@/lib/clone")>()),
  estClone: async () => false,
  cloneDe: async () => ({ titulaire: "t_essai", zone: "europe" }),
}));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => ({ utilisateur: "u1", lien: { titulaire: "t_essai", zone: "europe" } }),
  sessionDuCompte: async () => ({ user: { id: "u1" }, session: { preuveLe: Date.now(), forteLe: Date.now() } }),
  facteursDuTitulaire: async () => ({ cle: false, code: true }),
  preuvePlancher: async () => undefined,
}));
vi.mock("@/lib/clone-activite", async (original) => ({
  ...(await original<typeof import("@/lib/clone-activite")>()),
  noterActivite: async (...a: unknown[]) => void etat.activite.push(a[2]),
}));
vi.mock("@/lib/accords", async (original) => ({ ...(await original<typeof import("@/lib/accords")>()), retirerAccord: async () => void etat.accords++ }));
vi.mock("@/lib/agents", async (original) => ({
  ...(await original<typeof import("@/lib/agents")>()),
  epingler: async (_b: unknown, _u: string, id: string, oui: boolean) => {
    etat.epingles.push([id, oui]);
    return { id, epingle: oui };
  },
}));

const URL_ESSAI = "https://app.megga.ai/api/essai";
const octets = (t: string) => new TextEncoder().encode(t);
const poste = (body: BodyInit | null, entetes: Record<string, string> = {}) => new Request(URL_ESSAI, { method: "POST", headers: entetes, body });
/** Un JSON d'exactement `n` octets, fait de « é » (deux octets) et d'un « a » s'il en faut un de plus. */
const jsonDe = (n: number) => JSON.stringify("é".repeat(Math.floor((n - 2) / 2)) + (n % 2 ? "a" : ""));

describe("la limite", () => {
  it("se compte en octets : un corps juste à la limite passe, un octet de plus est refusé", async () => {
    expect(octets(jsonDe(1000)).length).toBe(1000);
    expect(jsonDe(1000).length).toBeLessThan(510); // bien moins de signes que d'octets
    expect(await lireJson(poste(jsonDe(1000)), 1000)).toEqual({ corps: JSON.parse(jsonDe(1000)) });
    expect(await lireJson(poste(jsonDe(1001)), 1000)).toBe("trop");
    // Par défaut, celle de la porte du clone.
    expect(CORPS_MAX).toBe(65_536);
    expect(await lireJson(poste(jsonDe(CORPS_MAX)))).toEqual({ corps: JSON.parse(jsonDe(CORPS_MAX)) });
    expect(await lireJson(poste(jsonDe(CORPS_MAX + 1)))).toBe("trop");
  });

  it("vaut pour le total des morceaux, sans taille annoncée ou annoncée plus petite que le réel", async () => {
    for (const taille of [undefined, 10]) {
      const juste = flux(suite(10, 100));
      expect((await octetsBornes(requeteEnFlux(URL_ESSAI, juste, { taille }), 1000))?.length).toBe(1000);
      const trop = flux([...suite(10, 100), octets("a")]);
      expect(await octetsBornes(requeteEnFlux(URL_ESSAI, trop, { taille }), 1000)).toBe("trop");
    }
  });

  it("une taille annoncée au-delà : rien n'est lu", async () => {
    const f = flux(suite(1, 10));
    expect(await octetsBornes(requeteEnFlux(URL_ESSAI, f, { taille: 1001 }), 1000)).toBe("trop");
    expect(f.demandes).toBe(0);
    // Annoncée juste à la limite, le corps est lu ; illisible, l'annonce ne compte pas.
    expect(await octetsBornes(requeteEnFlux(URL_ESSAI, flux(suite(1, 10)), { taille: 1000 }), 1000)).toHaveLength(10);
    expect(await octetsBornes(requeteEnFlux(URL_ESSAI, flux(suite(1, 10)), { entetes: { "content-length": "dix" } }), 1000)).toHaveLength(10);
  });
});

describe("l'arrêt de la lecture", () => {
  it("au plus un morceau de trop est demandé, puis le flux est annulé", async () => {
    for (const taille of [undefined, 10]) {
      const f = flux(suite(10_000, 100));
      expect(await octetsBornes(requeteEnFlux(URL_ESSAI, f, { taille }), 1000)).toBe("trop");
      expect([f.demandes, f.annule]).toEqual([11, true]);
    }
  });

  it("n'attend pas la fin de l'annulation, et une annulation qui échoue ne lève rien", async () => {
    for (const cancel of [() => new Promise<void>(() => {}), () => Promise.reject(new Error("annulation"))]) {
      const corps = new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(new Uint8Array(600)), cancel }, { highWaterMark: 0 });
      expect(await octetsBornes(requeteEnFlux(URL_ESSAI, { corps, demandes: 0, annule: false }), 1000)).toBe("trop");
    }
  });

  it("suivre voit chaque morceau gardé, jamais celui qui dépasse, et arrête aussi la lecture", async () => {
    const vus: number[] = [];
    const f = flux(suite(10_000, 100));
    expect(await morceauxBornes(requeteEnFlux(URL_ESSAI, f), 1000, (m) => (vus.push(m.length) === 3 ? "assez" : null))).toBe("assez");
    expect([vus.length, f.demandes, f.annule]).toEqual([3, 3, true]);
    vus.length = 0;
    expect(await morceauxBornes(requeteEnFlux(URL_ESSAI, flux(suite(10_000, 400))), 1000, (m) => (vus.push(m.length), null))).toBe("trop");
    expect(vus).toEqual([400, 400]);
  });
});

describe("un corps en JSON", () => {
  it("lu, trop lourd ou illisible : trois issues ; jsonBorne rend null pour les deux dernières", async () => {
    expect(await lireJson(poste('{"a":1}'), 100)).toEqual({ corps: { a: 1 } });
    expect(await lireJson(poste("null"), 100)).toEqual({ corps: null });
    for (const illisible of ["", "{", "pas du JSON"]) expect(await lireJson(poste(illisible), 100)).toBeNull();
    expect(await lireJson(poste(null), 100)).toBeNull();
    expect(await jsonBorne(poste('{"a":1}'))).toEqual({ a: 1 });
    expect(await jsonBorne(poste("{"))).toBeNull();
    expect(await jsonBorne(poste('{"a":1}'), 6)).toBeNull();
  });

  it("une lecture qui échoue en route rend illisible, sans lever", async () => {
    const coupe = () => requeteEnFlux(URL_ESSAI, flux([octets('{"a":')], { echec: true }));
    expect(await lireJson(coupe())).toBeNull();
    expect(await jsonBorne(coupe())).toBeNull();
    expect(await octetsBornes(coupe(), 100)).toBeNull();
    // Un corps déjà lu ailleurs aussi.
    const lue = poste("{}");
    await lue.text();
    expect(await jsonBorne(lue)).toBeNull();
  });

  it("un caractère à cheval sur deux morceaux reste entier", async () => {
    const o = octets(JSON.stringify({ nom: "Zoé 🌿" }));
    for (let i = 1; i < o.length; i++) {
      expect(await jsonBorne(requeteEnFlux(URL_ESSAI, flux([o.slice(0, i), o.slice(i)])))).toEqual({ nom: "Zoé 🌿" });
    }
  });

  it("se décode comme Request.json() : la marque d'ordre des octets ôtée, un octet mal formé remplacé", async () => {
    const cas = [Uint8Array.of(0xef, 0xbb, 0xbf, ...octets('{"a":1}')), Uint8Array.of(0x22, 0xc3, 0x28, 0x22), Uint8Array.of(0x22, 0xff, 0x22)];
    for (const c of cas) expect(await jsonBorne(poste(c))).toEqual(await poste(c).json());
  });
});

describe("la requête refaite pour une bibliothèque", () => {
  it("même adresse, même méthode, mêmes en-têtes, même signal, et son corps entier", async () => {
    const arret = new AbortController();
    const entetes = { "content-type": "application/json", cookie: "a=1; b=2", origin: "https://app.megga.ai", host: "app.megga.ai", "x-forwarded-for": "203.0.113.9" };
    const recue = new Request(`${URL_ESSAI}?x=1&y=%C3%A9`, { method: "POST", headers: entetes, body: '{"nom":"Zoé"}', signal: arret.signal });
    const r = (await requeteBornee(recue, 100)) as Request;
    expect([r.url, r.method, Object.fromEntries(r.headers)]).toEqual([`${URL_ESSAI}?x=1&y=%C3%A9`, "POST", entetes]);
    expect(await r.clone().json()).toEqual({ nom: "Zoé" });
    expect(await r.text()).toBe('{"nom":"Zoé"}');
    arret.abort();
    expect(r.signal.aborted).toBe(true);
  });

  it("trop lourde : « trop » ; sans corps : la requête telle quelle ; interrompue : la bibliothèque échoue aussi à la lire", async () => {
    const f = flux(suite(10_000, 100));
    expect(await requeteBornee(requeteEnFlux(URL_ESSAI, f), 1000)).toBe("trop");
    expect([f.demandes, f.annule]).toEqual([11, true]);
    const lecture = new Request(URL_ESSAI);
    expect(await requeteBornee(lecture)).toBe(lecture);
    const coupee = (await requeteBornee(requeteEnFlux(URL_ESSAI, flux([octets("{")], { echec: true })))) as Request;
    await expect(coupee.json()).rejects.toThrow();
  });
});

describe("par les routes", () => {
  const porte: { chemin: string; methode: string; corps: unknown }[] = [];
  const ENTETES = { origin: "https://app.megga.ai" };
  beforeEach(() => {
    porte.length = 0;
    Object.assign(etat, { epingles: [], codesLus: 0, activite: [], accords: 0 });
    oublierSessions();
    vi.stubEnv("AGENTS_URL", "http://agents.test");
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
    vi.stubEnv("APP_URL", "https://app.megga.ai");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const chemin = new URL(url).pathname;
      if (chemin === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.push({ chemin, methode: String(init.method), corps: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json({ revoque: true, url: "https://billing.stripe.com/p/session/x", etat: "actif", reponse: "Bien reçu." });
    }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("POST /api/clone/agents : la lecture s'arrête à 600 000 octets, avec ou sans taille annoncée", async () => {
    for (const taille of [undefined, 100]) {
      const f = flux(suite(10_000, 50_000));
      const r = await creerAgent(requeteEnFlux(URL_ESSAI, f, { entetes: ENTETES, taille }));
      expect([r.status, await r.json(), r.headers.get("cache-control")]).toEqual([413, { erreur: TC.erreurChamps }, "no-store"]);
      expect([f.demandes, f.annule]).toEqual([POIDS_MAX / 50_000 + 1, true]);
    }
    const annonce = flux(suite(1, 10));
    expect((await creerAgent(requeteEnFlux(URL_ESSAI, annonce, { entetes: ENTETES, taille: POIDS_MAX + 1 }))).status).toBe(413);
    expect(annonce.demandes).toBe(0);
    // Un corps illisible garde son refus d'avant.
    expect((await creerAgent(new Request(URL_ESSAI, { method: "POST", headers: ENTETES, body: "{" }))).status).toBe(400);
    expect(porte).toEqual([]);
  });

  it("un message en JSON : 64 Kio au plus, comme un corps illisible au-delà", async () => {
    const f = flux(suite(10_000, 1024));
    const r = await message(requeteEnFlux(URL_ESSAI, f, { entetes: ENTETES }));
    expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurChamps }]);
    expect([f.demandes, f.annule, porte]).toEqual([65, true, []]);
  });

  // Là où un corps vide fait quelque chose : trop lourd, il est refusé et rien n'est fait ; vide ou illisible, il garde son effet.
  const geste = (nom: string) => (r: Request) => payer(r, { params: Promise.resolve({ geste: nom }) });
  const effets = () => [...etat.epingles, ...(etat.codesLus ? ["codes montrés"] : []), ...etat.activite, ...(etat.accords ? ["accord retiré"] : []), ...porte.map((p) => `${p.methode} ${p.chemin}`)];
  const CAS: { nom: string; route: (r: Request) => Promise<Response>; methode?: string; refus: string; effet: unknown[] }[] = [
    { nom: "désépingler un agent", route: (r) => epingler(r, { params: Promise.resolve({ id: "ag_1" }) }), methode: "PATCH", refus: T.erreurGenerale, effet: [["ag_1", false]] },
    { nom: "voir les codes de secours", route: codesSecours, refus: TC.erreurChamps, effet: ["codes montrés", "codes_secours_vus"] },
    { nom: "débrancher Google", route: debrancher, refus: TC.erreurGenerale, effet: ["accord retiré", "DELETE /comptes/google"] },
    { nom: "commencer maintenant", route: geste("maintenant"), refus: TC.erreurChamps, effet: ["POST /paiement/maintenant"] },
    { nom: "le portail", route: geste("portail"), refus: TC.erreurChamps, effet: ["POST /paiement/portail"] },
    { nom: "la facture", route: geste("facture"), refus: TC.erreurChamps, effet: ["POST /paiement/facture"] },
  ];
  it.each(CAS)("$nom : un corps trop lourd est refusé, rien n'est fait", async ({ route, methode, refus }) => {
    for (const taille of [undefined, 10, CORPS_MAX + 1]) {
      const f = flux(suite(10_000, 1024));
      const r = await route(requeteEnFlux(URL_ESSAI, f, { methode, entetes: ENTETES, taille }));
      expect([r.status, await r.json()]).toEqual([400, { erreur: refus }]);
      expect(f.demandes).toBe(taille === CORPS_MAX + 1 ? 0 : 65);
    }
    expect(effets()).toEqual([]);
  });
  it.each(CAS)("$nom : un corps vide ou illisible garde son effet", async ({ route, methode, effet }) => {
    for (const body of [null, "{"]) {
      Object.assign(etat, { epingles: [], codesLus: 0, activite: [], accords: 0 });
      porte.length = 0;
      const r = await route(new Request(URL_ESSAI, { method: methode ?? "POST", headers: ENTETES, body }));
      expect(r.status).toBe(200);
      expect(effets()).toEqual(effet);
    }
  });
});

describe("les sources", () => {
  const SRC = join(__dirname, "../src");
  const fichiers = (dossier: string): string[] =>
    readdirSync(dossier, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? fichiers(join(dossier, e.name)) : /\.tsx?$/.test(e.name) ? [join(dossier, e.name)] : []));
  /** Le code seul, sans ses commentaires (une adresse https:// n'en est pas un). */
  const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  const LECTURES = "json|text|formData|arrayBuffer|blob|bytes";
  /** Les noms sous lesquels un fichier reçoit une requête : les usuels, et tout paramètre ou constante typés Request. */
  const noms = (code: string) => new Set(["requete", "request", "req", ...[...code.matchAll(/\b(\w+)\??\s*:\s*(?:Next)?Request\b/g)].map((m) => m[1])]);
  function lecturesDirectes(code: string): string[] {
    const propre = sansCommentaires(code);
    return [...noms(propre)].flatMap((n) => {
      const debut = `(?<![\\w.])${n}\\s*[!?]?\\.\\s*(?:clone\\(\\)\\s*\\.\\s*)?`;
      return [...propre.matchAll(new RegExp(`${debut}(?:(?:${LECTURES})\\s*\\(|body\\b)`, "g"))].map((m) => m[0]);
    });
  }

  it("le relevé reconnaît une lecture directe, sous tous ces noms et après clone()", () => {
    for (const lecture of LECTURES.split("|")) {
      expect(lecturesDirectes(`const c = await requete.${lecture}();`)).toHaveLength(1);
      expect(lecturesDirectes(`const c = await requete.clone().${lecture}().catch(() => null);`)).toHaveLength(1);
      expect(lecturesDirectes(`export async function POST(recue: NextRequest) { return recue\n  .${lecture}(); }`)).toHaveLength(1);
    }
    expect(lecturesDirectes("const l = request.body!.getReader();")).toHaveLength(1);
    expect(lecturesDirectes("for await (const m of req.body) {}")).toHaveLength(1);
    // Ni une réponse, ni un commentaire, ni ce que le module partagé lit pour la route.
    expect(lecturesDirectes("const r = await fetch(u); await r.json(); // requete.json()\nawait jsonBorne(requete);")).toEqual([]);
  });

  it("le corps d'une requête entrante ne se lit que dans lib/corps-borne.ts", () => {
    const partage = join(SRC, "lib/corps-borne.ts");
    expect(lecturesDirectes(readFileSync(partage, "utf8")).length).toBeGreaterThan(0);
    const ailleurs = [join(SRC, "app"), join(SRC, "lib"), join(SRC, "components")]
      .flatMap(fichiers)
      .concat(join(SRC, "proxy.ts"))
      .filter((f) => f !== partage)
      .flatMap((f) => lecturesDirectes(readFileSync(f, "utf8")).map((l) => `${relative(SRC, f)} : ${l}`));
    expect(ailleurs).toEqual([]);
  });
});
