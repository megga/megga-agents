import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { AGE_MAX_MS, AGE_MAX_SANTE_MS, atelier, atelierBranche, ATTENTE_ACTIVER_MS, ATTENTE_ESSAI_MS, ATTENTE_MS, GARDE_MS, lireErreur, oublier, ouRefus, RefusChamps, tailleGarde }
  from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { refusAsync } from "./aides";

// Le client de l'atelier : sans réseau, fetch simulé. Le jeton de MEGGA ne quitte jamais le serveur.

const CONSOLE = join(__dirname, "../..");

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const c = join(dossier, n);
    return statSync(c).isDirectory() ? fichiers(c) : /\.(tsx?|mjs|js)$/.test(n) ? [c] : [];
  });
}

const reponse = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json" } });

let fetchSimule: Mock<(url: string, init: RequestInit) => Promise<Response>>;
let erreurs: ReturnType<typeof vi.spyOn>;

/** Les imports de valeurs (pas « import type ») du client de l'atelier, même écrits sur plusieurs lignes. */
const IMPORT_VALEUR = /^import\s+(?!type\b)[^;]*?\sfrom\s+["']@\/lib\/admin\/atelier["']/gm;

beforeEach(() => {
  oublier();
  erreurs = vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.ATELIER_URL = "http://atelier.test";
  process.env.ATELIER_JETON = "jeton-essai";
  fetchSimule = vi.fn(async () => reponse({ clients: [], porte: true }));
  vi.stubGlobal("fetch", fetchSimule);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.ATELIER_URL;
  delete process.env.ATELIER_JETON;
});

describe("les refus de l'atelier", () => {
  it("montrent sa phrase, et ses messages champ par champ quand details en est une liste", () => {
    expect(lireErreur(400, { erreur: "jours : un nombre de 1 à 365" })).toMatchObject({ statut: 400, message: "jours : un nombre de 1 à 365", champs: [] });
    const champs = [{ champ: "nom_agent", message: "Le prénom doit faire 40 caractères au plus." }];
    const e = lireErreur(422, { erreur: "configuration invalide", details: champs });
    expect(e).toBeInstanceOf(RefusChamps);
    expect([e.statut, e.message, e.champs]).toEqual([422, "configuration invalide", champs]);
    expect(lireErreur(500, { erreur: "mise en service interrompue", details: { annuaire_retabli: false } }).champs).toEqual([]);
    expect(lireErreur(409, { erreur: "version incomplète", details: ["le pack immobilier attend son catalogue"] }).champs).toEqual([]);
  });

  it("d'une autre forme donnent une phrase générale", () => {
    expect(lireErreur(422, { detail: [{ loc: ["body"], msg: "Field required" }] })).toMatchObject({ statut: 422, message: TA.atelierRefus, champs: [] });
    expect(lireErreur(502, "texte")).toMatchObject({ statut: 502, message: TA.atelierRefus });
    expect(lireErreur(500, null).message).toBe(TA.atelierRefus);
  });

  it("pour le jeton de la console sont une panne du branchement, pas un refus fait au membre", () => {
    expect(lireErreur(401, { erreur: "jeton refusé" })).toMatchObject({ statut: 502, message: "jeton refusé" });
    expect(lireErreur(403, { erreur: "réservé à MEGGA" }).statut).toBe(502);
  });
});

describe("les appels", () => {
  it("vont à l'atelier avec le jeton de MEGGA", async () => {
    expect(await atelier.clients()).toEqual({ clients: [], porte: true });
    const [url, init] = fetchSimule.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://atelier.test/atelier/clients");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer jeton-essai");
    expect(init.method).toBe("GET");
  });

  it("passent les segments par encodeURIComponent, la période et le corps", async () => {
    fetchSimule.mockImplementation(async () => reponse({}));
    await atelier.versions("garage-essai/x");
    await atelier.suivi("garage-essai", 30);
    await atelier.activer("garage-essai", 2, { forcer: true });
    const appels = fetchSimule.mock.calls as [string, RequestInit][];
    expect(appels.map(([u]) => u)).toEqual([
      "http://atelier.test/atelier/clients/garage-essai%2Fx/versions",
      "http://atelier.test/atelier/clients/garage-essai/suivi?jours=30",
      "http://atelier.test/atelier/clients/garage-essai/versions/2/activer",
    ]);
    expect([appels[2][1].method, appels[2][1].body]).toEqual(["POST", JSON.stringify({ forcer: true })]);
    expect(new Headers(appels[2][1].headers).get("content-type")).toBe("application/json");
  });

  it("sans ATELIER_URL, le moteur n'est pas branché, et rien ne part", async () => {
    delete process.env.ATELIER_URL;
    expect(atelierBranche()).toBe(false);
    expect(await refusAsync(() => atelier.clients())).toMatchObject({ statut: 503, message: TA.moteurNonBranche });
    expect(fetchSimule).not.toHaveBeenCalled();
    process.env.ATELIER_URL = "http://atelier.test";
    expect(atelierBranche()).toBe(true);
  });

  it("un atelier injoignable : 502, sans rien dire du jeton", async () => {
    fetchSimule.mockRejectedValue(new Error("jeton-essai injoignable"));
    const e = await refusAsync(() => atelier.clients());
    expect([e.statut, e.message]).toEqual([502, TA.atelierInjoignable]);
    expect(e.message).not.toContain("jeton-essai");
  });

  it("un atelier qui ne répond jamais : 504 au bout de ATTENTE_MS", async () => {
    vi.useFakeTimers();
    fetchSimule.mockImplementation(
      (_: string, init: RequestInit) => new Promise((_ok, non) => init.signal?.addEventListener("abort", () => non(init.signal?.reason))),
    );
    const attente = refusAsync(() => atelier.clients());
    await vi.advanceTimersByTimeAsync(ATTENTE_MS - 1);
    let fini = false;
    void attente.then(() => (fini = true));
    await Promise.resolve();
    expect(fini).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await attente).toMatchObject({ statut: 504, message: TA.atelierLent });
  });

  it("un essai attend ATTENTE_ESSAI_MS et une mise en service ATTENTE_ACTIVER_MS, puis 504 ; une autre écriture, ATTENTE_MS", async () => {
    expect([ATTENTE_MS, ATTENTE_ACTIVER_MS, ATTENTE_ESSAI_MS]).toEqual([10_000, 60_000, 120_000]);
    vi.useFakeTimers();
    fetchSimule.mockImplementation(
      (_: string, init: RequestInit) => new Promise((_ok, non) => init.signal?.addEventListener("abort", () => non(init.signal?.reason))),
    );
    const finis: string[] = [];
    const suivre = (nom: string, p: Promise<unknown>) => p.then((e) => (finis.push(nom), e));
    const valider = suivre("valider", refusAsync(() => atelier.valider("garage-essai", {})));
    const activer = suivre("activer", refusAsync(() => atelier.activer("garage-essai", 2, {})));
    const essai = suivre("essai", refusAsync(() => atelier.essai("garage-essai", 2, { message: "x" })));
    await vi.advanceTimersByTimeAsync(ATTENTE_MS);
    expect(await valider).toMatchObject({ statut: 504 });
    await vi.advanceTimersByTimeAsync(ATTENTE_ACTIVER_MS - ATTENTE_MS - 1);
    expect(finis).toEqual(["valider"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await activer).toMatchObject({ statut: 504, message: TA.atelierLent });
    await vi.advanceTimersByTimeAsync(ATTENTE_ESSAI_MS - ATTENTE_ACTIVER_MS - 1);
    expect(finis).toEqual(["valider", "activer"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await essai).toMatchObject({ statut: 504, message: TA.atelierLent });
  });

  it("pour un écran, un refus se rend au lieu de lever, même sans ATELIER_URL", async () => {
    delete process.env.ATELIER_URL;
    const r = await ouRefus(atelier.suivi("garage-essai", 7));
    expect(r).toBeInstanceOf(RefusChamps);
    expect(r).toMatchObject({ statut: 503, message: TA.moteurNonBranche });
    process.env.ATELIER_URL = "http://atelier.test";
    expect(await ouRefus(atelier.clients())).toEqual({ clients: [], porte: true });
  });

  it("une panne réseau laisse une trace côté serveur : le nom et la cause, jamais le jeton", async () => {
    const cause = Object.assign(new Error("connect ECONNREFUSED jeton-essai"), { code: "ECONNREFUSED" });
    fetchSimule.mockRejectedValue(new TypeError("fetch failed jeton-essai", { cause }));
    expect((await refusAsync(() => atelier.clients())).statut).toBe(502);
    const ecrit = erreurs.mock.calls.flat().map(String).join(" ");
    expect(ecrit).toContain("TypeError");
    expect(ecrit).toContain("ECONNREFUSED");
    expect(ecrit).not.toContain("jeton-essai");
  });

  it("une réponse 200 illisible (une page HTML, un corps vide de sens) : 502, et rien n'est gardé", async () => {
    fetchSimule.mockResolvedValueOnce(new Response("<html>bienvenue</html>", { status: 200, headers: { "content-type": "text/html" } }));
    expect(await refusAsync(() => atelier.clients())).toMatchObject({ statut: 502, message: TA.atelierRefus });
    expect(await atelier.clients()).toEqual({ clients: [], porte: true });
    expect(fetchSimule).toHaveBeenCalledTimes(2);
    oublier();
    fetchSimule.mockResolvedValueOnce(reponse(null));
    expect(await refusAsync(() => atelier.clients())).toMatchObject({ statut: 502, message: TA.atelierRefus });
  });

  it("un corps qui n'arrive jamais : 504 au bout de ATTENTE_MS", async () => {
    vi.useFakeTimers();
    fetchSimule.mockImplementation(async (_: string, init: RequestInit) => {
      const corps = new ReadableStream({ start: (c) => init.signal?.addEventListener("abort", () => c.error(init.signal?.reason)) });
      return new Response(corps, { status: 200 });
    });
    const attente = refusAsync(() => atelier.clients());
    await vi.advanceTimersByTimeAsync(ATTENTE_MS);
    expect(await attente).toMatchObject({ statut: 504, message: TA.atelierLent });
    expect(tailleGarde()).toBe(0);
  });

  it("un refus de l'atelier devient un RefusChamps", async () => {
    fetchSimule.mockResolvedValue(reponse({ erreur: "client inconnu" }, 404));
    expect(await refusAsync(() => atelier.client("garage-essai"))).toMatchObject({ statut: 404, message: "client inconnu", champs: [] });
  });
});

describe("la garde en mémoire", () => {
  /** Une liste de clients reconnaissable à son identifiant. */
  const liste = (id: string) => reponse({ clients: [{ id }], porte: true });
  const ids = async () => (await atelier.clients()).clients.map((c) => c.id);

  it("sous GARDE_MS, une lecture est servie telle quelle ; une écriture l'oublie", async () => {
    vi.useFakeTimers();
    await atelier.clients();
    await vi.advanceTimersByTimeAsync(GARDE_MS - 1);
    await atelier.clients();
    expect(fetchSimule).toHaveBeenCalledTimes(1);
    fetchSimule.mockResolvedValueOnce(reponse({ client: "garage-essai", jeton: "j" }, 201));
    await atelier.creerJeton("garage-essai");
    await atelier.clients();
    expect(fetchSimule).toHaveBeenCalledTimes(3);
  });

  it("passé GARDE_MS, l'ancienne valeur tout de suite et une seule relecture derrière, qui prend sa place", async () => {
    vi.useFakeTimers();
    fetchSimule.mockResolvedValueOnce(liste("ancienne"));
    expect(await ids()).toEqual(["ancienne"]);
    await vi.advanceTimersByTimeAsync(GARDE_MS);
    let rendre: (r: Response) => void = () => {};
    fetchSimule.mockImplementationOnce(() => new Promise((ok) => (rendre = ok)));
    // Trois rendus pendant que l'atelier relit : servis sans attendre, une seule relecture.
    expect(await Promise.all([ids(), ids(), ids()])).toEqual([["ancienne"], ["ancienne"], ["ancienne"]]);
    expect(fetchSimule).toHaveBeenCalledTimes(2);
    rendre(liste("nouvelle"));
    await vi.advanceTimersByTimeAsync(0);
    expect(await ids()).toEqual(["nouvelle"]);
    expect(fetchSimule).toHaveBeenCalledTimes(2);
  });

  it("une relecture en échec garde l'ancienne valeur jusqu'à son âge maximal ; au-delà, la lecture est attendue", async () => {
    vi.useFakeTimers();
    expect([GARDE_MS, AGE_MAX_SANTE_MS, AGE_MAX_MS]).toEqual([20_000, 60_000, 300_000]);
    fetchSimule.mockResolvedValueOnce(liste("bonne"));
    await ids();
    await vi.advanceTimersByTimeAsync(GARDE_MS);
    fetchSimule.mockImplementation(async () => reponse({ erreur: "x" }, 500)); // l'atelier ne répond plus que des refus
    expect(await ids()).toEqual(["bonne"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(await ids()).toEqual(["bonne"]); // l'échec n'a rien remplacé ; une nouvelle relecture part
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchSimule).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(AGE_MAX_SANTE_MS - GARDE_MS - 1); // la liste porte l'état : une minute au plus
    expect(await ids()).toEqual(["bonne"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await refusAsync(() => atelier.clients())).toMatchObject({ statut: 500 });
    fetchSimule.mockResolvedValueOnce(liste("fraiche"));
    expect(await ids()).toEqual(["fraiche"]);
  });

  it("une écriture pendant la relecture écarte ce qu'elle rapporte", async () => {
    vi.useFakeTimers();
    fetchSimule.mockResolvedValueOnce(liste("avant"));
    await ids();
    await vi.advanceTimersByTimeAsync(GARDE_MS);
    let rendre: (r: Response) => void = () => {};
    fetchSimule.mockImplementationOnce(() => new Promise((ok) => (rendre = ok)));
    expect(await ids()).toEqual(["avant"]);
    fetchSimule.mockResolvedValueOnce(reponse({ client: "garage-essai", jeton: "j" }, 201));
    await atelier.creerJeton("garage-essai");
    rendre(liste("relue-avant-l-ecriture"));
    await vi.advanceTimersByTimeAsync(0);
    expect(tailleGarde()).toBe(0);
    fetchSimule.mockResolvedValueOnce(liste("apres"));
    expect(await ids()).toEqual(["apres"]);
  });

  it("se vide de ses lectures périmées à chaque lecture : la santé après une minute, le catalogue après cinq", async () => {
    vi.useFakeTimers();
    await atelier.clients();
    await atelier.catalogue();
    expect(tailleGarde()).toBe(2);
    await vi.advanceTimersByTimeAsync(AGE_MAX_SANTE_MS);
    await atelier.tarifs();
    expect(tailleGarde()).toBe(2); // le catalogue et les tarifs ; la liste est partie
    await vi.advanceTimersByTimeAsync(AGE_MAX_MS - AGE_MAX_SANTE_MS);
    await atelier.tarifs();
    expect(tailleGarde()).toBe(1);
  });

  it("est partagée par les copies du module (une page, une route) : l'écriture de l'une oublie ce que l'autre a gardé", async () => {
    vi.resetModules();
    const route = await import("@/lib/admin/atelier");
    expect(route.atelier).not.toBe(atelier);
    await atelier.clients();
    expect(route.tailleGarde()).toBe(1);
    fetchSimule.mockResolvedValueOnce(reponse({ client: "garage-essai", jeton: "j" }, 201));
    await route.atelier.creerJeton("garage-essai");
    expect(tailleGarde()).toBe(0);
    await atelier.clients();
    expect(fetchSimule).toHaveBeenCalledTimes(3);
  });

  it("ne garde pas un refus", async () => {
    fetchSimule.mockResolvedValueOnce(reponse({ erreur: "x" }, 500));
    await refusAsync(() => atelier.clients());
    await atelier.clients();
    expect(fetchSimule).toHaveBeenCalledTimes(2);
  });
});

describe("le jeton de MEGGA reste sur le serveur", () => {
  const src = fichiers(join(CONSOLE, "src"));

  it("atelier.ts commence par server-only", () => {
    expect(readFileSync(join(CONSOLE, "src/lib/admin/atelier.ts"), "utf8").startsWith('import "server-only";')).toBe(true);
  });

  it("ATELIER_JETON n'est lu que dans atelier.ts", () => {
    const avec = src.filter((f) => readFileSync(f, "utf8").includes("ATELIER_JETON")).map((f) => relative(CONSOLE, f));
    expect(avec).toEqual(["src/lib/admin/atelier.ts"]);
  });

  it("aucun composant client n'importe le client de l'atelier, sauf ses types", () => {
    for (const f of src) {
      const texte = readFileSync(f, "utf8");
      if (!/^\s*["']use client["']/m.test(texte)) continue;
      expect(texte.match(IMPORT_VALEUR) ?? [], f).toEqual([]);
    }
  });

  it("repère un import de valeur, même sur plusieurs lignes, et laisse passer les types", () => {
    const trouve = (t: string) => (t.match(IMPORT_VALEUR) ?? []).length;
    expect(trouve('import {\n  atelier,\n  ouRefus,\n} from "@/lib/admin/atelier";')).toBe(1);
    expect(trouve('import { atelier } from "@/lib/admin/atelier";')).toBe(1);
    expect(trouve('import type {\n  Alerte,\n  Jours,\n} from "@/lib/admin/atelier";')).toBe(0);
    expect(trouve('import { Pastille } from "./pastille";\nimport type { Jours } from "@/lib/admin/atelier";')).toBe(0);
  });
});
