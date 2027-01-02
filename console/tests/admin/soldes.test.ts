import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { oublier } from "@/lib/admin/atelier";
import { assembler, CHEMIN_RECHARGES, CHEMIN_SOLDE_ESTIME, compterAlertes, etatSolde, lireSoldes, saisirRecharge, SEUIL_BAS_POUR_CENT } from "@/lib/admin/soldes";
import { vueSolde } from "@/lib/admin/soldes-vue";

// Les soldes des fournisseurs de Santé : l'état d'un solde, le décompte, l'assemblage des deux sources (l'atelier lit Telnyx et
// ElevenLabs, la porte du clone estime Google) et le cas d'une source muette. Rien ne part sur le réseau : fetch est simulé.

vi.mock("server-only", () => ({}));

const ATELIER = {
  fournisseurs: [
    { id: "telnyx", unite: "USD", restant: 84.2, reference: 100, remise_a_zero: null, releve_le: "2026-12-13T08:00:00Z" },
    { id: "elevenlabs", unite: "caracteres", restant: 21_840_000, reference: 33_000_000, remise_a_zero: "2027-01-04", releve_le: "2026-12-13T08:00:00Z" },
  ],
};
const GOOGLE = { id: "google", unite: "USD", restant: 37.1, reference: 50, estime: true, releve_le: "2026-12-13T08:00:00Z", recharges: 1 };

describe("l'état d'un solde", () => {
  it("indisponible sans rien de lu, vide à zéro ou moins, bas sous 10 % de la référence, bon sinon", () => {
    expect(SEUIL_BAS_POUR_CENT).toBe(10);
    expect(etatSolde(null, 100)).toBe("indisponible");
    expect(etatSolde(null, null)).toBe("indisponible");
    expect(etatSolde(0, 100)).toBe("vide");
    expect(etatSolde(-2, 100)).toBe("vide");
    expect(etatSolde(0, null)).toBe("vide");
    expect(etatSolde(6.4, 100)).toBe("bas");
    expect(etatSolde(84.2, 100)).toBe("bon");
  });

  it("le seuil est strict : 10 % pile reste bon, juste dessous est bas", () => {
    expect(etatSolde(10, 100)).toBe("bon");
    expect(etatSolde(9.99, 100)).toBe("bas");
    expect(etatSolde(3_300_000, 33_000_000)).toBe("bon");
    expect(etatSolde(3_299_999, 33_000_000)).toBe("bas");
    expect(etatSolde(0.1, 1)).toBe("bon");
  });

  it("sans référence (ou nulle), rien ne dit que c'est peu : bon ; un reste au-delà de la référence est bon", () => {
    expect(etatSolde(5, null)).toBe("bon");
    expect(etatSolde(5, 0)).toBe("bon");
    expect(etatSolde(5, -1)).toBe("bon");
    expect(etatSolde(150, 100)).toBe("bon");
  });
});

describe("l'assemblage des sources", () => {
  it("rend toujours Telnyx, ElevenLabs puis Google, avec leurs unités, leurs états et la remise à zéro d'ElevenLabs", () => {
    const s = assembler(ATELIER, GOOGLE);
    expect(s.map((x) => [x.id, x.nom, x.unite, x.restant, x.reference, x.estime, x.remiseAZero, x.etat])).toEqual([
      ["telnyx", "Telnyx", "USD", 84.2, 100, false, null, "bon"],
      ["elevenlabs", "ElevenLabs", "caracteres", 21_840_000, 33_000_000, false, "2027-01-04", "bon"],
      ["google", "Google", "USD", 37.1, 50, true, null, "bon"],
    ]);
    expect(compterAlertes(s)).toBe(0);
  });

  it("l'ordre de l'atelier ne compte pas ; un fournisseur qu'il ne nomme pas est indisponible", () => {
    const s = assembler({ fournisseurs: [...ATELIER.fournisseurs].reverse().slice(0, 1) }, GOOGLE);
    expect(s.map((x) => [x.id, x.etat])).toEqual([["telnyx", "indisponible"], ["elevenlabs", "bon"], ["google", "bon"]]);
  });

  it("les états bas et vide se calculent par fournisseur", () => {
    const s = assembler(
      { fournisseurs: [{ ...ATELIER.fournisseurs[0], restant: 6.4 }, { ...ATELIER.fournisseurs[1], restant: 0 }] },
      { ...GOOGLE, restant: 0 },
    );
    expect(s.map((x) => x.etat)).toEqual(["bas", "vide", "vide"]);
    expect(compterAlertes(s)).toBe(3);
  });

  it("l'atelier muet : Telnyx et ElevenLabs indisponibles, Google garde sa valeur", () => {
    const s = assembler(null, GOOGLE);
    expect(s.map((x) => [x.id, x.restant, x.etat])).toEqual([["telnyx", null, "indisponible"], ["elevenlabs", null, "indisponible"], ["google", 37.1, "bon"]]);
    expect(compterAlertes(s)).toBe(2);
  });

  it("la porte muette : Google indisponible, les deux autres gardent leur valeur", () => {
    const s = assembler(ATELIER, null);
    expect(s.map((x) => x.etat)).toEqual(["bon", "bon", "indisponible"]);
    expect(s[2]).toMatchObject({ unite: "USD", estime: true, restant: null });
    expect(compterAlertes(s)).toBe(1);
  });

  it("les deux muettes : trois indisponibles, jamais d'exception", () => {
    const s = assembler(null, null);
    expect(s.map((x) => x.etat)).toEqual(["indisponible", "indisponible", "indisponible"]);
    expect(compterAlertes(s)).toBe(3);
  });

  it("Google sans aucune recharge saisie : « pas estimé », ni bas ni vide ni indisponible, hors du décompte", () => {
    const s = assembler(ATELIER, { id: "google", unite: "USD", restant: null, reference: null, estime: true, releve_le: "2026-12-13T08:00:00Z", recharges: 0 });
    expect(s[2]).toMatchObject({ id: "google", restant: null, etat: "pas_estime", estime: true });
    expect(compterAlertes(s)).toBe(0);
    // Ce que l'écran en fait : l'anneau vide, le « + » seul.
    expect(vueSolde(s[2])).toMatchObject({ nombre: "-", etat: null, estime: false, recharge: true });
  });

  it("une recharge saisie mais un reste que la porte ne dit pas : indisponible, pas « pas estimé »", () => {
    const s = assembler(ATELIER, { ...GOOGLE, restant: null, reference: null, recharges: 2 });
    expect(s[2].etat).toBe("indisponible");
  });

  it("ne croit rien tel quel : un nombre illisible, un jour inexistant, une unité inconnue ou une réponse d'une autre forme", () => {
    const s = assembler(
      { fournisseurs: [{ id: "telnyx", unite: "EUR", restant: "84", reference: 100, remise_a_zero: "demain" }, { id: "elevenlabs", restant: Number.NaN }, "x", null] },
      { id: "google", restant: Number.POSITIVE_INFINITY },
    );
    expect(s.map((x) => [x.restant, x.unite, x.remiseAZero, x.etat])).toEqual([
      [null, "USD", null, "indisponible"],
      [null, "caracteres", null, "indisponible"],
      [null, "USD", null, "indisponible"],
    ]);
    expect(assembler("autre chose", [1, 2]).map((x) => x.etat)).toEqual(["indisponible", "indisponible", "indisponible"]);
    expect(assembler({ fournisseurs: "non" }, undefined).map((x) => x.etat)).toEqual(["indisponible", "indisponible", "indisponible"]);
  });

  it("une référence illisible n'efface pas le reste : le solde est bon, sans seuil", () => {
    const s = assembler({ fournisseurs: [{ id: "telnyx", unite: "USD", restant: 3, reference: "cent", remise_a_zero: null }] }, null);
    expect(s[0]).toMatchObject({ restant: 3, reference: null, etat: "bon" });
  });

  it("l'unité par défaut et le jour valide d'ElevenLabs", () => {
    const s = assembler({ fournisseurs: [{ id: "elevenlabs", restant: 10, reference: 100, remise_a_zero: "2027-02-30" }] }, null);
    expect(s[1]).toMatchObject({ unite: "caracteres", remiseAZero: null, etat: "bon" });
    const t = assembler({ fournisseurs: [{ id: "elevenlabs", restant: 10, reference: 100, remise_a_zero: "2027-01-04" }] }, null);
    expect(t[1].remiseAZero).toBe("2027-01-04");
  });
});

describe("lire les deux sources", () => {
  const reponse = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json" } });
  let appels: { url: string; methode: string; auth: string | null }[];
  let erreurs: ReturnType<typeof vi.spyOn>;
  let atelierRepond: () => Response;
  let porteRepond: () => Response;

  beforeEach(() => {
    oublier();
    appels = [];
    erreurs = vi.spyOn(console, "error").mockImplementation(() => {});
    atelierRepond = () => reponse(ATELIER);
    porteRepond = () => reponse(GOOGLE);
    vi.stubEnv("ATELIER_URL", "http://atelier.test");
    vi.stubEnv("ATELIER_JETON", "jeton-atelier");
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_ADMIN_JETON", "jeton-porte");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const h = (init.headers ?? {}) as Record<string, string>;
      appels.push({ url, methode: init.method ?? "GET", auth: h.authorization ?? null });
      if (url.startsWith("http://atelier.test/")) return atelierRepond();
      if (url.startsWith("http://porte.test/")) return porteRepond();
      return new Response(null, { status: 404 });
    }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    oublier();
  });

  it("lit l'atelier (GET /atelier/fournisseurs/soldes) et la porte (GET sous /interne/admin), chacune avec son jeton", async () => {
    const s = await lireSoldes();
    expect(s.map((x) => [x.id, x.etat])).toEqual([["telnyx", "bon"], ["elevenlabs", "bon"], ["google", "bon"]]);
    expect(appels).toContainEqual({ url: "http://atelier.test/atelier/fournisseurs/soldes", methode: "GET", auth: "Bearer jeton-atelier" });
    expect(appels).toContainEqual({ url: `http://porte.test${CHEMIN_SOLDE_ESTIME}`, methode: "GET", auth: "Bearer jeton-porte" });
    expect(CHEMIN_SOLDE_ESTIME).toBe("/interne/admin/soldes/google");
  });

  it("l'atelier qui répond 404 (un atelier d'avant), 500 ou une page illisible : ses deux fournisseurs sont indisponibles, la page ne tombe pas", async () => {
    for (const r of [() => reponse({ erreur: "introuvable" }, 404), () => reponse({ erreur: "x" }, 500), () => new Response("<html>", { status: 200 })]) {
      oublier();
      atelierRepond = r;
      const s = await lireSoldes();
      expect(s.map((x) => x.etat)).toEqual(["indisponible", "indisponible", "bon"]);
    }
  });

  it("la porte qui répond 404 (une porte d'avant), 503 ou qui ne répond pas : Google indisponible", async () => {
    for (const r of [() => new Response(null, { status: 404 }), () => reponse({ erreur: "indisponible" }, 503)]) {
      porteRepond = r;
      expect((await lireSoldes()).map((x) => x.etat)).toEqual(["bon", "bon", "indisponible"]);
    }
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("http://porte.test/")) throw new TypeError("fetch failed");
      return reponse(ATELIER);
    }));
    oublier();
    expect((await lireSoldes()).map((x) => x.etat)).toEqual(["bon", "bon", "indisponible"]);
  });

  it("une source non branchée n'est pas appelée : ses fournisseurs sont indisponibles", async () => {
    vi.stubEnv("ATELIER_URL", "");
    vi.stubEnv("CLONE_ADMIN_JETON", "");
    const s = await lireSoldes();
    expect(s.map((x) => x.etat)).toEqual(["indisponible", "indisponible", "indisponible"]);
    expect(appels).toEqual([]);
  });

  it("une panne laisse une trace sans jeton ni adresse", async () => {
    atelierRepond = () => reponse({ erreur: "x" }, 500);
    porteRepond = () => new Response(null, { status: 500 });
    await lireSoldes();
    const traces = erreurs.mock.calls.flat().map(String).join("\n");
    expect(traces).toContain("soldes");
    expect(traces).not.toContain("jeton-");
    expect(traces).not.toContain("porte.test");
  });
});

describe("saisir une recharge", () => {
  beforeEach(() => {
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_ADMIN_JETON", "jeton-porte");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("envoie { montant, date AAAA-MM-JJ } à la porte, en POST, avec son jeton", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ...GOOGLE, recharges: 2 }), { status: 201, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", f);
    await saisirRecharge({ montant: 50.25, date: "2026-12-05" });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://porte.test${CHEMIN_RECHARGES}`);
    expect(CHEMIN_RECHARGES).toBe("/interne/admin/soldes/google/recharges");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer jeton-porte");
    expect(JSON.parse(String(init.body))).toEqual({ montant: 50.25, date: "2026-12-05" });
  });

  it("la porte qui ne répond pas, ou ne connaît pas la route, refuse proprement (502)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    await expect(saisirRecharge({ montant: 5, date: "2026-12-05" })).rejects.toMatchObject({ statut: 502 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 500 })));
    await expect(saisirRecharge({ montant: 5, date: "2026-12-05" })).rejects.toMatchObject({ statut: 502 });
  });

  it("la porte non branchée refuse (503), sans rien envoyer", async () => {
    vi.stubEnv("CLONE_URL", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await expect(saisirRecharge({ montant: 5, date: "2026-12-05" })).rejects.toMatchObject({ statut: 503 });
    expect(f).not.toHaveBeenCalled();
  });
});
