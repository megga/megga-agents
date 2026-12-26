import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT as reglesAlertes } from "@/app/api/admin/alertes/regles/route";
import { POST as creerClient } from "@/app/api/admin/clients/route";
import { PUT as logo } from "@/app/api/admin/clients/[id]/logo/route";
import { POST as valider } from "@/app/api/admin/clients/[id]/valider/route";
import { POST as preparer } from "@/app/api/admin/clients/[id]/versions/route";
import { PUT as photo } from "@/app/api/admin/compte/photo/route";
import { PUT as forfaits } from "@/app/api/admin/forfaits/route";
import { PUT as tarifs } from "@/app/api/admin/tarifs/route";
import { garde } from "@/lib/admin/garde";
import { lireJournal } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import { Refus } from "@/lib/agents";
import { CORPS_MAX } from "@/lib/corps-borne";
import { avecPlace, RESERVES, SILENCE_MAX_MS } from "@/lib/corps-en-vol";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre } from "./aides";

// Les places des gros corps (lib/corps-en-vol.ts) pour les écritures de l'admin, par les vraies routes : une part par compte,
// un total pour tous, à part des autres réserves. La place se prend avant la lecture, pour un membre seulement, et se rend à la
// fin, quelle qu'elle soit. L'atelier (derrière fetch) et la session sont simulés.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui }, session: { preuveLe: new Date() } } : null;
  },
  auth: () => ({ api: { updateUser: async () => ({}) } }),
}));

type EnVol = Record<string, { parCompte: Map<string, number>; total: number }>;
const enVol = () => (globalThis as unknown as { corpsEnVol: EnVol }).corpsEnVol;
const tenu = () => ({ total: enVol().admin.total, comptes: Object.fromEntries(enVol().admin.parCompte) });
const RIEN = { total: 0, comptes: {} };

/** L'atelier : `retenue` le fait attendre, `statut` est celui de sa réponse. */
const atelier = { statut: 200, retenue: null as Promise<void> | null, appels: 0 };
let erreurs: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  // Une place restée d'un essai en échec ne gêne pas les suivants.
  for (const r of Object.values(enVol())) {
    r.parCompte.clear();
    r.total = 0;
  }
  Object.assign(atelier, { statut: 200, retenue: null, appels: 0 });
  erreurs = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async () => {
    atelier.appels++;
    await atelier.retenue;
    return Response.json(atelier.statut < 400 ? { version: 2, client: "garage-essai" } : { erreur: "refusé par l'atelier simulé" }, { status: atelier.statut });
  }));
  etat.db = await baseEssai();
  for (const utilisateur of ["u1", "u2", "u3"]) await membre(etat.db, { utilisateur, role: "superadmin" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await compte(etat.db, { id: "dehors", courriel: "dehors@megga.test" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Route = { nom: string; route: (r: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>; max: number; corps: unknown; ok: number; lourd: string };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]).toString("base64");
const image = { type: "image/png", donnees: PNG };
const ROUTES: Route[] = [
  { nom: "une version validée", route: valider as Route["route"], max: 1_000_000, corps: { base: 1, changements: { ton: "chaleureux" } }, ok: 200, lourd: TA.corpsObjet },
  { nom: "une version préparée", route: preparer as Route["route"], max: 1_000_000, corps: { base: 1, changements: { ton: "chaleureux" } }, ok: 201, lourd: TA.corpsObjet },
  { nom: "un client créé", route: creerClient as Route["route"], max: 1_000_000, corps: { config: { id: "garage-essai" } }, ok: 201, lourd: TA.corpsObjet },
  { nom: "le logo", route: logo as Route["route"], max: 750_000, corps: image, ok: 200, lourd: TA.logoTropLourd },
  { nom: "la photo", route: photo as Route["route"], max: 300_000, corps: image, ok: 200, lourd: TA.photoTropLourde },
  { nom: "les alertes", route: reglesAlertes as Route["route"], max: 262_144, corps: [], ok: 200, lourd: TA.reglesInvalides },
  { nom: "les tarifs", route: tarifs as Route["route"], max: 262_144, corps: {}, ok: 200, lourd: TA.tarifsInvalides },
  { nom: "les forfaits", route: forfaits as Route["route"], max: 262_144, corps: {}, ok: 200, lourd: TA.forfaitsInvalides },
];
const [VALIDER, PREPARER, , LOGO] = ROUTES;
const PLEIN = RESERVES.admin.corps;
const PART = RESERVES.admin.compte / PLEIN;
const TOUS = RESERVES.admin.total / PLEIN;

const octets = (t: string) => new TextEncoder().encode(t);
type Envoi = { q: Request; reponse: Promise<Response>; envoyer: (t: string) => void; finir: () => void; couper: () => void };
/** Un envoi de `qui`, sa taille annoncée (la limite de la route ; null : aucune) ; son corps reste ouvert jusqu'à finir(). */
function envoi(r: Route, qui: string, annonce: number | null = r.max, entetes: Record<string, string> = {}): Envoi {
  let c!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) });
  const headers = { origin: "http://localhost", "x-essai-qui": qui, ...(annonce === null ? {} : { "content-length": String(annonce) }), ...entetes };
  const q = new Request("http://localhost/api/admin/essai", { method: "PUT", headers, body, duplex: "half" } as RequestInit);
  const envoyer = (t: string) => c.enqueue(octets(t));
  return {
    q, envoyer, reponse: r.route(q, { params: Promise.resolve({ id: "garage-essai" }) }),
    finir: () => (envoyer(JSON.stringify(r.corps)), c.close()),
    couper: () => c.error(new Error("envoi coupé")),
  };
}
/** Le même, son corps déjà là en entier. */
function complet(r: Route, qui: string, annonce?: number | null, entetes?: Record<string, string>): Envoi {
  const e = envoi(r, qui, annonce, entetes);
  e.finir();
  return e;
}

/** Attend sans minuterie : un essai simule l'horloge. */
async function attendre(vrai: () => boolean, quoi: string) {
  for (const fin = Date.now() + 3000; !vrai(); ) {
    if (Date.now() > fin) throw new Error(`attendu en vain : ${quoi}`);
    await new Promise((r) => setImmediate(r));
  }
}
/** Ce que devient un envoi : « lu » dès que son corps l'est ; sinon son refus. */
async function issue({ q, reponse }: Envoi): Promise<unknown> {
  let r: Response | undefined;
  void reponse.then((x) => (r = x));
  await attendre(() => r !== undefined || q.bodyUsed, "une réponse, ou la lecture du corps");
  return r && !q.bodyUsed ? [r.status, await r.json(), "pas lu"] : "lu";
}
const SANS_PLACE = [503, { erreur: TA.erreurInterne }, "pas lu"];
const statut = async (e: Envoi) => (await e.reponse).status;

/** Des envois ouverts, un par compte cité, tous acceptés ; et de quoi les finir. */
async function ouvrir(r: Route, comptes: string[], annonce?: number | null) {
  const envois: Envoi[] = [];
  for (const qui of comptes) {
    const e = envoi(r, qui, annonce);
    expect(await issue(e), `${r.nom}, envoi ${envois.length + 1}`).toBe("lu");
    envois.push(e);
  }
  const finir = async () => {
    for (const e of envois) e.finir();
    for (const e of envois) expect(await statut(e)).toBe(r.ok);
  };
  return { envois, finir };
}
const remplirLaPart = (qui: string) => ouvrir(VALIDER, Array<string>(PART).fill(qui));
const remplirTout = () => ouvrir(VALIDER, Array.from({ length: TOUS }, (_, i) => `u${Math.floor(i / PART) + 1}`));
const lignes = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;

describe("une part par compte, un total pour tous", () => {
  it.each(ROUTES)("$nom : la part pleine, le corps suivant est refusé sans être lu ; un autre membre passe ; elle revient à la fin", async (r) => {
    const { finir } = await remplirLaPart("u1");
    expect(await issue(envoi(r, "u1"))).toEqual(SANS_PLACE);
    expect(await statut(complet(r, "u2"))).toBe(r.ok);
    await finir();
    expect(await statut(complet(r, "u1"))).toBe(r.ok);
    expect(tenu()).toEqual(RIEN);
  });

  it.each(ROUTES)("$nom : prend elle-même sa place dans la part, et la garde pendant l'appel à l'atelier", async (r) => {
    let lacher = () => {};
    atelier.retenue = new Promise<void>((ok) => (lacher = ok));
    const e = envoi(r, "u1");
    expect(await issue(e)).toBe("lu");
    expect(tenu()).toEqual({ total: r.max, comptes: { u1: r.max } });
    e.finir();
    if (r.nom !== "la photo") {
      await attendre(() => atelier.appels === 1, "l'appel à l'atelier"); // la photo reste dans la console
      expect(tenu().total).toBe(r.max);
    }
    lacher();
    expect(await statut(e)).toBe(r.ok);
    expect(tenu()).toEqual(RIEN);
  });

  it("le total plein, un membre qui n'a rien en cours est refusé aussi ; il passe quand une place se libère", async () => {
    const { envois } = await remplirTout();
    expect(await issue(envoi(VALIDER, "u3"))).toEqual(SANS_PLACE);
    const premier = envois.shift()!;
    premier.finir();
    expect(await statut(premier)).toBe(VALIDER.ok);
    expect(await statut(complet(VALIDER, "u3"))).toBe(VALIDER.ok);
    for (const e of envois) e.finir();
    for (const e of envois) expect(await statut(e)).toBe(VALIDER.ok);
    expect(tenu()).toEqual(RIEN);
  });

  it("les écritures du clone et les tours, pleins, ne prennent rien à l'admin", async () => {
    const lachers: (() => void)[] = [];
    const tenir = () => new Promise<Response>((ok) => lachers.push(() => ok(new Response())));
    const autres = (["ecritures", "tours"] as const).flatMap((reserve) => {
      const { corps, compte: part, total } = RESERVES[reserve];
      return Array.from({ length: total / corps }, (_, i) =>
        avecPlace(reserve, `c${Math.floor((i * corps) / part)}`, new Request("http://localhost/", { method: "POST", body: "x", headers: { "content-length": String(corps) } }), tenir));
    });
    expect([enVol().ecritures.total, enVol().tours.total]).toEqual([RESERVES.ecritures.total, RESERVES.tours.total]);
    expect(await statut(complet(VALIDER, "u1"))).toBe(VALIDER.ok);
    for (const lacher of lachers) lacher();
    await Promise.all(autres);
  });
});

describe("ce qui n'est jamais refusé", () => {
  it.each(ROUTES)("$nom : un corps annoncé à 64 Kio ou moins, la réserve pleine ; un octet de plus l'est", async (r) => {
    const { finir } = await remplirTout();
    expect(await statut(complet(r, "u1", CORPS_MAX))).toBe(r.ok);
    expect(await issue(envoi(r, "u1", CORPS_MAX + 1))).toEqual(SANS_PLACE);
    await finir();
  });

  it("une route sans limite à elle, la réserve pleine : elle lit 64 Kio au plus et ne prend pas de place", async () => {
    const { finir } = await remplirTout();
    const avant = tenu();
    const simple = { ...VALIDER, route: garde({ droit: "equipe.gerer" }, async () => ({ tenu: tenu() })) as Route["route"], corps: {} };
    const r = await complet(simple, "u1", null).reponse;
    expect([r.status, await r.json()]).toEqual([200, { tenu: avant }]);
    await finir();
  });

  it("plusieurs onglets d'un même membre : cinq logos au plus lourd, ou toutes les écritures ordinaires ensemble", async () => {
    await (await ouvrir(LOGO, Array<string>(5).fill("u1"), 700_000)).finir();
    const envois = ROUTES.map((r) => envoi(r, "u1", Math.min(r.max, 280_000)));
    for (const e of envois) expect(await issue(e)).toBe("lu");
    for (const e of envois) e.finir();
    expect(await Promise.all(envois.map(statut))).toEqual(ROUTES.map((r) => r.ok));
  });
});

describe("la place est rendue une seule fois, à la fin", () => {
  const LEVE: Route = { ...VALIDER, route: garde({ droit: "clients.voir", corpsMax: { octets: PLEIN } }, async () => Promise.reject(new Error("panne"))) as Route["route"] };
  const REFUSE: Route = { ...VALIDER, route: garde({ droit: "clients.voir", corpsMax: { octets: PLEIN } }, async () => Promise.reject(new Refus(409, TA.nomPris))) as Route["route"] };
  const CAS: { nom: string; mener: () => Promise<Envoi>; statut: number }[] = [
    { nom: "un succès", mener: async () => complet(PREPARER, "u1"), statut: 201 },
    { nom: "un refus de l'atelier", mener: async () => ((atelier.statut = 422), complet(PREPARER, "u1")), statut: 422 },
    { nom: "un refus du geste", mener: async () => complet(REFUSE, "u1"), statut: 409 },
    { nom: "une erreur", mener: async () => complet(LEVE, "u1"), statut: 500 },
    { nom: "un droit qui manque", mener: async () => complet(PREPARER, "lecteur"), statut: 403 },
    { nom: "une autre origine", mener: async () => complet(PREPARER, "u1", PLEIN, { origin: "https://ailleurs.example" }), statut: 403 },
    { nom: "un JSON illisible", mener: async () => complet({ ...PREPARER, corps: undefined }, "u1"), statut: 400 },
    {
      nom: "un corps plus long que son annonce", statut: 413,
      mener: async () => {
        const e = envoi(PREPARER, "u1", 100_000);
        e.envoyer("x".repeat(100_001));
        return e;
      },
    },
    {
      nom: "un envoi coupé", statut: 400,
      mener: async () => {
        const e = envoi(PREPARER, "u1");
        e.envoyer("{");
        await attendre(() => e.q.bodyUsed, "la lecture du corps");
        e.couper();
        return e;
      },
    },
  ];
  it.each(CAS)("$nom", async ({ mener, statut: attendu }) => {
    // Une place d'un autre membre reste tenue : rendue deux fois, la première manquerait au total.
    const autre = envoi(LOGO, "u2");
    expect(await issue(autre)).toBe("lu");
    expect(await statut(await mener())).toBe(attendu);
    expect(tenu()).toEqual({ total: LOGO.max, comptes: { u2: LOGO.max } });
    atelier.statut = 200;
    autre.finir();
    expect(await statut(autre)).toBe(LOGO.ok);
    expect(tenu()).toEqual(RIEN);
  });

  it("un corps dont rien n'arrive : passé le délai, elle est rendue", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const e = envoi(PREPARER, "u1");
    expect(await issue(e)).toBe("lu");
    await vi.advanceTimersByTimeAsync(SILENCE_MAX_MS - 1);
    expect(tenu().total).toBe(PLEIN);
    await vi.advanceTimersByTimeAsync(1);
    expect(await statut(e)).toBe(400);
    expect(tenu()).toEqual(RIEN);
  });
});

describe("l'ordre des contrôles et le journal", () => {
  it("sans session ou sans être membre : refusé sans être lu, sans place et sans ligne au journal", async () => {
    for (const r of ROUTES) {
      expect(await issue(envoi(r, ""))).toEqual([401, { erreur: TA.connectezVous }, "pas lu"]);
      expect(await issue(envoi(r, "dehors"))).toEqual([404, { erreur: TA.introuvable }, "pas lu"]);
    }
    expect(tenu()).toEqual(RIEN);
    expect(await lignes()).toEqual([]);
  });

  it("un accès retiré pendant que le corps arrive : le geste ne se fait pas", async () => {
    const e = envoi(PREPARER, "u1");
    expect(await issue(e)).toBe("lu");
    await etat.db.ecrire("DELETE FROM admin_membre WHERE utilisateur = ?", "u1");
    e.finir();
    expect(await statut(e)).toBe(404);
    expect(atelier.appels).toBe(0);
  });

  it("un membre sans le droit : 403, et le journal garde du corps ce que la règle en dit, comme avant", async () => {
    expect(await statut(complet(PREPARER, "lecteur"))).toBe(403);
    expect((await lignes()).map((l) => [l.qui, l.action, l.cible, l.resultat, l.detail])).toEqual([
      ["lecteur", "versions.preparer", "client:garage-essai", "refuse 403", { base: 1, changements: ["ton"] }],
    ]);
  });

  it("sans place : 403 avant 503 ; le geste ne se fait pas et le journal le note, sans rien du corps", async () => {
    const { finir } = await remplirTout();
    erreurs.mockClear();
    expect(await issue(envoi(PREPARER, "lecteur"))).toEqual([403, { erreur: TA.sansDroit }, "pas lu"]);
    expect(await issue(envoi(PREPARER, "u1", PLEIN, { origin: "https://ailleurs.example" }))).toEqual([403, { erreur: TA.origineRefusee }, "pas lu"]);
    expect(await issue(envoi(PREPARER, "u1"))).toEqual(SANS_PLACE);
    expect(atelier.appels).toBe(0);
    expect(erreurs.mock.calls.map((c: unknown[]) => c.join(" "))).toEqual(["corps en vol : admin total", "corps en vol : admin part du compte", "corps en vol : admin part du compte"]);
    expect((await lignes()).map((l) => [l.qui, l.action, l.resultat, l.detail]).reverse()).toEqual([
      ["lecteur", "versions.preparer", "refuse 403", null],
      ["u1", "versions.preparer", "refuse 403", null],
      ["u1", "versions.preparer", "refuse 503", null],
    ]);
    await finir();
  });

  it.each(ROUTES)("$nom : trop lourd, son refus et son texte, sans être lu", async (r) => {
    expect(await issue(envoi(r, "u1", r.max + 1))).toEqual([413, { erreur: r.lourd }, "pas lu"]);
    expect(tenu()).toEqual(RIEN);
  });
});
