import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { AGE_MAX_MS, atelier, GARDE_MS, oublier, tailleGarde } from "@/lib/admin/atelier";
import { lecturesDe, prechauffer } from "@/lib/admin/prechauffage";
import { acces } from "./aides";

// Le préchauffage de l'atelier : à l'ouverture de l'admin, les lectures des sections du membre partent derrière (fetch simulé).

const reponse = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json" } });

let fetchSimule: Mock<(url: string, init: RequestInit) => Promise<Response>>;

beforeEach(() => {
  oublier();
  vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.ATELIER_URL = "http://atelier.test";
  process.env.ATELIER_JETON = "jeton-essai";
  fetchSimule = vi.fn(async () => reponse({ clients: [], porte: true }));
  vi.stubGlobal("fetch", fetchSimule);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.ATELIER_URL;
  delete process.env.ATELIER_JETON;
});

const chemins = () => fetchSimule.mock.calls.map(([url]) => url.replace("http://atelier.test/atelier", "")).sort();

describe("le préchauffage", () => {
  it("lit ce que les sections d'un superadmin demandent, une fois chacune", async () => {
    await prechauffer(acces({ superadmin: true }));
    expect(chemins()).toEqual(["/abonnements", "/alertes", "/catalogue", "/clients", "/releves?jours=1", "/releves?jours=30", "/releves?jours=31"]);
    expect(tailleGarde()).toBe(7);
  });

  it("s'en tient aux droits du membre", () => {
    expect(lecturesDe(acces({ droits: ["couts.voir"] })).sort()).toEqual(["abonnements", "clients", "releves31"]);
    expect(lecturesDe(acces({ droits: ["clients.voir"] })).sort()).toEqual(["alertes", "catalogue", "clients", "releves1", "releves30"]);
    // Les alertes se règlent pour tous les clients : un membre borné à une liste ne les lit pas.
    expect(lecturesDe(acces({ droits: ["clients.voir"], perimetre: ["garage-essai"] }))).not.toContain("alertes");
    expect(lecturesDe(acces({ droits: ["equipe.gerer", "journal.voir"] }))).toEqual([]);
  });

  it("le clic suivant trouve la lecture gardée", async () => {
    await prechauffer(acces({ droits: ["couts.voir"] }));
    const avant = fetchSimule.mock.calls.length;
    await atelier.payants();
    await atelier.clients();
    expect(fetchSimule.mock.calls.length).toBe(avant);
  });

  it("laisse une lecture déjà gardée : ni appel, ni relecture, même passé GARDE_MS", async () => {
    const debut = Date.now();
    const horloge = vi.spyOn(Date, "now").mockReturnValue(debut);
    await prechauffer(acces({ droits: ["couts.voir"] }));
    const avant = fetchSimule.mock.calls.length;
    horloge.mockReturnValue(debut + GARDE_MS + 1_000);
    await prechauffer(acces({ droits: ["couts.voir"] }));
    expect(fetchSimule.mock.calls.length).toBe(avant);
    horloge.mockReturnValue(debut + AGE_MAX_MS + 1_000);
    await prechauffer(acces({ droits: ["couts.voir"] }));
    expect(fetchSimule.mock.calls.length).toBe(avant * 2);
  });

  it("ne lève jamais : un atelier en panne ou qui refuse, ou pas d'atelier du tout", async () => {
    fetchSimule.mockRejectedValue(new Error("injoignable"));
    await expect(prechauffer(acces({ superadmin: true }))).resolves.toBeUndefined();
    expect(tailleGarde()).toBe(0);
    fetchSimule.mockResolvedValue(reponse({ erreur: "x" }, 500));
    await expect(prechauffer(acces({ superadmin: true }))).resolves.toBeUndefined();
    expect(tailleGarde()).toBe(0);
    delete process.env.ATELIER_URL;
    fetchSimule.mockClear();
    await expect(prechauffer(acces({ superadmin: true }))).resolves.toBeUndefined();
    expect(fetchSimule).not.toHaveBeenCalled();
  });
});
