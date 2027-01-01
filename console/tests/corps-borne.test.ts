import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as retirerJetons } from "@/app/api/admin/clients/[id]/jetons/route";
import { POST as repondreCarte } from "@/app/api/clone/a-valider/route";
import { POST as creerAgent } from "@/app/api/clone/agents/route";
import { POST as garderBrouillon } from "@/app/api/clone/brouillons/route";
import { POST as codesSecours } from "@/app/api/clone/codes-secours/route";
import { POST as debrancher } from "@/app/api/clone/comptes/debrancher/route";
import { POST as message } from "@/app/api/clone/messages/route";
import { POST as payer } from "@/app/api/clone/paiement/[geste]/route";
import { POST as envoyerReponses } from "@/app/api/clone/premiers-pas/route";
import { BLOC, CORPS_MAX, jsonBorne, lireJson, type Morceaux, morceauxBornes, octetsBornes, requeteBornee, tourBorne, TOUR_MAX } from "@/lib/corps-borne";
import { ECRITURE_MAX } from "@/lib/corps-en-vol";
import { oublierSessions } from "@/lib/clone";
import { AVATAR, VERSION, vides } from "@/lib/clone-premiers-pas";
import { TA } from "@/lib/admin/textes";
import { TC } from "@/lib/textes-clone";
import { flux, requeteEnFlux, suite } from "./flux-aides";

// La lecture bornée des corps reçus (lib/corps-borne.ts) : la limite en octets, l'arrêt de la lecture, les blocs gardés, les
// trois issues d'un JSON, la requête refaite pour une bibliothèque ; puis les routes où un corps vide a un effet, qu'un corps
// trop lourd n'a pas, et celles dont un corps légitime approche la limite ; enfin les sources, où rien d'autre ne lit le corps
// d'une requête entrante. La porte du clone est simulée.

const etat = vi.hoisted(() => ({ codesLus: 0, activite: [] as unknown[], accords: 0 }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => ({ ecrire: async () => ({ changements: 1 }), transaction: (f: (tx: unknown) => unknown) => f({ un: async () => undefined }) }) }));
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
  cloneDe: async () => ({ titulaire: "t_essai", zone: "europe" }),
  facteurExige: async () => false,
}));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => ({ utilisateur: "u1", lien: { titulaire: "t_essai", zone: "europe" } }),
  titulaireDuCompte: async () => ({ utilisateur: "u1", lien: { titulaire: "t_essai", zone: "europe" } }),
  sessionDuCompte: async () => ({ user: { id: "u1" }, session: { preuveLe: Date.now(), forteLe: Date.now() } }),
  facteursDuTitulaire: async () => ({ cle: false, code: true }),
  preuvePlancher: async () => undefined,
}));
vi.mock("@/lib/clone-activite", async (original) => ({
  ...(await original<typeof import("@/lib/clone-activite")>()),
  noterActivite: async (...a: unknown[]) => void etat.activite.push(a[2]),
}));
vi.mock("@/lib/accords", async (original) => ({ ...(await original<typeof import("@/lib/accords")>()), retirerAccord: async () => void etat.accords++ }));
// Pour la route de l'admin : un superadmin, dont chaque geste s'écrit au journal.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/admin/membres", async (original) => ({
  ...(await original<typeof import("@/lib/admin/membres")>()),
  accesDe: async () => (await import("./admin/aides")).acces({ utilisateur: "u1", superadmin: true }),
  // Le membre a déjà prouvé son adresse : la garde lit cette marque avant le corps.
  adresseAProuver: async () => false,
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

  it("silence arrête la lecture quand rien n'arrive pendant ce délai, compté depuis le dernier morceau ; sans lui, elle attend", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const ouvert = () => {
        const f = { annule: false, demandes: 0, envoyer: () => {}, corps: null as unknown as ReadableStream<Uint8Array> };
        f.corps = new ReadableStream<Uint8Array>({ start: (c) => void (f.envoyer = () => c.enqueue(new Uint8Array(10))), cancel: () => void (f.annule = true) });
        return f;
      };
      const [f, g] = [ouvert(), ouvert()];
      const rendus: unknown[] = [];
      void morceauxBornes(requeteEnFlux(URL_ESSAI, f), 1000, undefined, { ms: 1000, rend: "silence" }).then((x) => rendus.push(x));
      void morceauxBornes(requeteEnFlux(URL_ESSAI, g), 1000).then((x) => rendus.push(["sans délai", x]));
      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(900);
        f.envoyer();
      }
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1); // celle du morceau attendu, et elle seule
      await vi.advanceTimersByTimeAsync(999);
      expect([rendus, f.annule]).toEqual([[], false]);
      await vi.advanceTimersByTimeAsync(1);
      expect([rendus, f.annule]).toEqual([["silence"], true]);
      await vi.advanceTimersByTimeAsync(600_000);
      expect([rendus.length, vi.getTimerCount()]).toEqual([1, 0]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("les blocs gardés", () => {
  /** `n` octets tous reconnaissables à leur place, et les mêmes par morceaux de `pas`. */
  const suivis = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8)) % 251);
  function* coupe(o: Uint8Array, pas: number) {
    for (let i = 0; i < o.length; i += pas) yield o.slice(i, i + pas);
  }
  const enFlux = (o: Uint8Array, pas: number) => requeteEnFlux(URL_ESSAI, flux(coupe(o, pas)));

  it("envoyé octet par octet ou d'un trait, un corps tient dans les mêmes blocs, pleins sauf le dernier ; suivre voit les morceaux reçus", async () => {
    for (const taille of [BLOC - 1, BLOC, BLOC + 1, 2 * BLOC + 5]) {
      const corps = suivis(taille);
      for (const pas of [1, 1000, BLOC - 1, BLOC + 1, taille]) {
        const vus: Uint8Array[] = [];
        const blocs = (await morceauxBornes(enFlux(corps, pas), taille, (m) => (vus.push(m), null))) as Morceaux;
        expect([vus.length, Buffer.concat(vus).equals(corps)]).toEqual([Math.ceil(taille / pas), true]);
        expect(blocs.length).toBe(Math.ceil(taille / BLOC));
        expect(blocs.slice(0, -1).every((b) => b.length === BLOC)).toBe(true);
        expect(Buffer.concat(blocs).equals(corps), `${taille} par ${pas}`).toBe(true);
      }
    }
  });

  it("un bloc ne dépasse pas la limite du corps", async () => {
    const [bloc] = (await morceauxBornes(enFlux(suivis(40), 1), 100)) as Morceaux;
    expect([bloc.length, bloc.buffer.byteLength]).toEqual([40, 100]);
  });

  it("le corps entier et la requête refaite rendent les mêmes octets, dernier bloc entamé ou non", async () => {
    for (const taille of [0, 40, BLOC, BLOC + 40]) {
      const corps = suivis(taille);
      expect(Buffer.from((await octetsBornes(enFlux(corps, 7), 2 * BLOC)) as Uint8Array).equals(corps), String(taille)).toBe(true);
      expect(Buffer.from(await ((await requeteBornee(enFlux(corps, 7), 2 * BLOC)) as Request).arrayBuffer()).equals(corps), String(taille)).toBe(true);
    }
  });
});

describe("les délais d'un corps", () => {
  it("son rythme suit la taille qu'il annonce, ou le maximum sans annonce ; sans délais, il attend", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const delais = { silence: 1000, arrivee: 10_000 };
    // 2 octets toutes les 0,9 s.
    const lu = async (taille?: number, avec?: typeof delais) => {
      const textes = ["12", "34", "56"];
      const corps = new ReadableStream<Uint8Array>({
        async pull(c) {
          const texte = textes.shift();
          if (!texte) return c.close();
          await new Promise((r) => setTimeout(r, 900));
          c.enqueue(new TextEncoder().encode(texte));
        },
      });
      const resultat = lireJson(requeteEnFlux(URL_ESSAI, { corps, demandes: 0, annule: false }, { taille }), 1000, avec);
      await vi.advanceTimersByTimeAsync(5000);
      return resultat;
    };
    try {
      expect([await lu(6, delais), await lu(undefined, delais), await lu()]).toEqual([{ corps: 123456 }, null, { corps: 123456 }]);
    } finally {
      vi.useRealTimers();
    }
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
    const refaites: Request[] = [];
    for (const method of ["POST", "PATCH"]) {
      const recue = new Request(`${URL_ESSAI}?x=1&y=%C3%A9`, { method, headers: entetes, body: '{"nom":"Zoé"}', signal: arret.signal });
      const r = (await requeteBornee(recue, 100)) as Request;
      expect([r.url, r.method, Object.fromEntries(r.headers)]).toEqual([`${URL_ESSAI}?x=1&y=%C3%A9`, method, entetes]);
      expect(await r.clone().json()).toEqual({ nom: "Zoé" });
      expect(await r.text()).toBe('{"nom":"Zoé"}');
      refaites.push(r);
    }
    arret.abort();
    expect(refaites.map((r) => r.signal.aborted)).toEqual([true, true]);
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

describe("les éléments d'un tour : les { [ et virgules hors des chaînes", () => {
  const lire = (morceaux: Iterable<Uint8Array>) => tourBorne(requeteEnFlux(URL_ESSAI, flux(morceaux)), TOUR_MAX);
  const passe = async (morceaux: Iterable<Uint8Array>) => (await lire(morceaux)) !== "trop";
  /** Une liste de `n` éléments comptés, dont la première chaîne prend `texte` octets. */
  const liste = (n: number, texte: number) => octets(`["${"a".repeat(texte)}"${",0".repeat(n - 1)}]`);
  const parMorceaux = (o: Uint8Array, pas: number) => Array.from({ length: Math.ceil(o.length / pas) }, (_, i) => o.slice(i * pas, (i + 1) * pas));

  it("1 000, et un de plus tous les dix octets reçus, à l'octet près, quel que soit le découpage", async () => {
    // Le 2 001e élément est au 10 010e octet, puis au 10 009e.
    for (const pas of [1, 7, 4096, 20_000]) {
      expect([await passe(parMorceaux(liste(2001, 6008), pas)), await passe(parMorceaux(liste(2001, 6007), pas))], `par ${pas}`).toEqual([true, false]);
    }
  });

  it("100 000 au plus, si long que soit le corps", async () => {
    expect([await passe([liste(100_000, 2_000_000)]), await passe([liste(100_001, 2_000_000)])]).toEqual([true, false]);
  });

  it("une chaîne n'en a aucun, ses guillemets échappés compris, même coupée n'importe où", async () => {
    const signes = "{[,".repeat(1000);
    // Une barre échappée finit la chaîne, et le reste est dehors ; un guillemet échappé, et le reste est encore dedans.
    const dehors = octets(String.raw`["a\\"` + signes);
    const dedans = octets(String.raw`["a\\","é\"` + signes + '"]');
    for (let i = 1; i < 16; i++) {
      expect([await passe([dedans.slice(0, i), dedans.slice(i)]), await passe([dehors.slice(0, i), dehors.slice(i)])], `coupé à ${i}`).toEqual([true, false]);
    }
    expect([await passe(parMorceaux(dedans, 1)), await passe(parMorceaux(dehors, 1))]).toEqual([true, false]);
  });

  it("au-delà, la lecture s'arrête là", async () => {
    const f = flux(Array.from({ length: 100 }, () => octets("[".repeat(1000))));
    expect(await tourBorne(requeteEnFlux(URL_ESSAI, f), TOUR_MAX)).toBe("trop");
    expect([f.demandes, f.annule]).toEqual([2, true]);
  });
});

describe("par les routes", () => {
  const porte: { chemin: string; methode: string; corps: unknown }[] = [];
  const ENTETES = { origin: "https://app.megga.ai" };
  beforeEach(() => {
    porte.length = 0;
    Object.assign(etat, { codesLus: 0, activite: [], accords: 0 });
    oublierSessions();
    vi.stubEnv("ATELIER_URL", "http://atelier.test");
    vi.stubEnv("ATELIER_JETON", "jeton-de-l-atelier");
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

  it("POST /api/clone/agents : la lecture s'arrête à 600 000 octets, ou à la taille annoncée", async () => {
    for (const [taille, demandes] of [[undefined, ECRITURE_MAX / 50_000 + 1], [ECRITURE_MAX, ECRITURE_MAX / 50_000 + 1], [100, 1]]) {
      const f = flux(suite(10_000, 50_000));
      const r = await creerAgent(requeteEnFlux(URL_ESSAI, f, { entetes: ENTETES, taille }));
      expect([r.status, await r.json(), r.headers.get("cache-control")]).toEqual([413, { erreur: TC.erreurChamps }, "no-store"]);
      expect([f.demandes, f.annule]).toEqual([demandes, true]);
    }
    const annonce = flux(suite(1, 10));
    expect((await creerAgent(requeteEnFlux(URL_ESSAI, annonce, { entetes: ENTETES, taille: ECRITURE_MAX + 1 }))).status).toBe(413);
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

  // Le plus gros corps légitime passe, entier ; au-delà de la limite, la lecture s'arrête et rien ne part.
  const image = "A".repeat(AVATAR.poids - "data:image/webp;base64,".length);
  const PLEINS: { nom: string; route: (r: Request) => Promise<Response>; max: number; statut: number; corps: unknown; recu: unknown }[] = [
    {
      nom: "les réponses de l'accueil et leur avatar",
      route: envoyerReponses,
      max: 600_000,
      statut: 413,
      corps: { reponses: { ...vides(), version: VERSION, clone: { avatar: true }, nom: "Lou" }, avatar: `data:image/webp;base64,${image}` },
      recu: { chemin: "/profil/avatar", methode: "PUT", corps: { image, type: "image/webp" } },
    },
    {
      nom: "une proposition modifiée",
      route: repondreCarte,
      max: CORPS_MAX,
      statut: 400,
      corps: { geste: "modifier", id: 7, corps: "€".repeat(20_000) },
      recu: { chemin: "/a-valider/7", methode: "POST", corps: { decision: "modifier", corps: "€".repeat(20_000) } },
    },
    {
      nom: "un brouillon gardé",
      route: garderBrouillon,
      max: CORPS_MAX,
      statut: 400,
      corps: { geste: "garde", id: 7, texte: "€".repeat(8000) },
      recu: { chemin: "/brouillons/7", methode: "POST", corps: { etat: "garde", texte: "€".repeat(8000) } },
    },
  ];
  it.each(PLEINS)("$nom : le plus gros corps légitime passe, au-delà la lecture s'arrête à la limite", async ({ route, max, statut, corps, recu }) => {
    const plein = octets(JSON.stringify(corps));
    for (const taille of [undefined, plein.length]) {
      porte.length = 0;
      expect((await route(requeteEnFlux(URL_ESSAI, flux([plein]), { entetes: ENTETES, taille }))).status).toBe(200);
      expect(porte.some((p) => isDeepStrictEqual(p, recu))).toBe(true);
    }
    porte.length = 0;
    const f = flux(suite(10_000, 1024));
    const r = await route(requeteEnFlux(URL_ESSAI, f, { entetes: ENTETES }));
    expect([r.status, await r.json()]).toEqual([statut, { erreur: TC.erreurChamps }]);
    expect([f.demandes, f.annule, porte]).toEqual([Math.floor(max / 1024) + 1, true, []]);
  });

  // Là où un corps vide fait quelque chose : trop lourd, il est refusé et rien n'est fait ; vide ou illisible, il garde son effet.
  const geste = (nom: string) => (r: Request) => payer(r, { params: Promise.resolve({ geste: nom }) });
  const effets = () => [...(etat.codesLus ? ["codes montrés"] : []), ...etat.activite, ...(etat.accords ? ["accord retiré"] : []), ...porte.map((p) => `${p.methode} ${p.chemin}`)];
  const CAS: { nom: string; route: (r: Request) => Promise<Response>; methode?: string; statut?: number; refus: string; effet: unknown[] }[] = [
    { nom: "retirer les jetons d'une entreprise", route: (r) => retirerJetons(r, { params: Promise.resolve({ id: "garage-essai" }) }), methode: "DELETE", statut: 413, refus: TA.corpsObjet, effet: ["DELETE /atelier/clients/garage-essai/jetons"] },
    { nom: "voir les codes de secours", route: codesSecours, refus: TC.erreurChamps, effet: ["codes montrés", "codes_secours_vus"] },
    { nom: "débrancher Google", route: debrancher, refus: TC.erreurGenerale, effet: ["accord retiré", "DELETE /comptes/google"] },
    { nom: "commencer maintenant", route: geste("maintenant"), refus: TC.erreurChamps, effet: ["POST /paiement/maintenant"] },
    { nom: "le portail", route: geste("portail"), refus: TC.erreurChamps, effet: ["POST /paiement/portail"] },
    { nom: "la facture", route: geste("facture"), refus: TC.erreurChamps, effet: ["POST /paiement/facture"] },
  ];
  it.each(CAS)("$nom : un corps trop lourd est refusé, rien n'est fait", async ({ route, methode, statut = 400, refus }) => {
    for (const taille of [undefined, 10, CORPS_MAX + 1]) {
      const f = flux(suite(10_000, 1024));
      const r = await route(requeteEnFlux(URL_ESSAI, f, { methode, entetes: ENTETES, taille }));
      expect([r.status, await r.json()]).toEqual([statut, { erreur: refus }]);
      expect(f.demandes).toBe(taille === CORPS_MAX + 1 ? 0 : 65);
    }
    expect(effets()).toEqual([]);
  });
  it.each(CAS)("$nom : un corps vide ou illisible garde son effet", async ({ route, methode, effet }) => {
    for (const body of [null, "{"]) {
      Object.assign(etat, { codesLus: 0, activite: [], accords: 0 });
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
  /** La requête elle-même ou sa copie, sous l'un de ces noms ou au bout d'un chemin (c.requete), jamais une de ses propriétés. */
  const laRequete = (noms: Set<string>) => String.raw`(?:\w+\s*[!?]?\.\s*)*(?:${[...noms].join("|")})\b\s*!?(?:\s*\.\s*clone\(\))?(?!\s*[!?]?[.([])`;
  /** Les noms sous lesquels un fichier tient une requête : les usuels, tout paramètre ou constante typés Request, et leurs alias. */
  function nomsDe(code: string): Set<string> {
    const noms = new Set(["requete", "request", "req", ...[...code.matchAll(/\b(\w+)\??\s*:\s*(?:Next)?Request\b/g)].map((m) => m[1])]);
    for (let avant = 0; avant < noms.size; ) {
      avant = noms.size;
      for (const m of code.matchAll(new RegExp(String.raw`\b(\w+)\s*=\s*${laRequete(noms)}`, "g"))) noms.add(m[1]);
    }
    return noms;
  }
  function lecturesDirectes(code: string): string[] {
    const propre = sansCommentaires(code);
    const noms = nomsDe(propre);
    const args = String.raw`(?:[^()]|\((?:[^()]|\([^()]*\))*\))*`;
    const formes = [
      String.raw`(?<!\w)(?:${[...noms].join("|")})\s*[!?]?\.\s*(?:clone\(\)\s*\.\s*)?(?:(?:${LECTURES})\s*\(|body\b)`,
      String.raw`\{(?:[^{}]*,)?\s*(?:body|${LECTURES})\b[^{}]*\}\s*=\s*${laRequete(noms)}`,
      String.raw`\bnew\s+(?:Next)?Request\s*\((?:${args},)?\s*${laRequete(noms)}\s*(?=[,)])`,
    ];
    return formes.flatMap((f) => [...propre.matchAll(new RegExp(f, "g"))].map((m) => m[0]));
  }

  it("le relevé reconnaît une lecture directe, sous tous ces noms et après clone()", () => {
    for (const lecture of LECTURES.split("|")) {
      expect(lecturesDirectes(`const c = await requete.${lecture}();`)).toHaveLength(1);
      expect(lecturesDirectes(`const c = await requete.clone().${lecture}().catch(() => null);`)).toHaveLength(1);
      expect(lecturesDirectes(`export async function POST(recue: NextRequest) { return recue\n  .${lecture}(); }`)).toHaveLength(1);
    }
    expect(lecturesDirectes("const l = request.body!.getReader();")).toHaveLength(1);
    expect(lecturesDirectes("for await (const m of req.body) {}")).toHaveLength(1);
    // Au bout d'un chemin, par une affectation décomposée, sous un alias ou une copie, dans une requête refaite.
    for (const code of [
      "await c.requete.json()",
      "await this.o.requete!.clone().text()",
      "const { body } = requete;",
      "const { headers, body: corps } = c.requete;",
      "const r = requete; await r.json();",
      "const r = c.requete;\nconst s = r;\nawait s.text();",
      "const copie = requete.clone(); await copie.json();",
      "await traiter(new Request(url, requete));",
      'new Request(new URL("/x", requete.url), requete)',
      "new NextRequest(requete.clone(), { headers })",
    ])
      expect(lecturesDirectes(code), code).toHaveLength(1);
    // Ni ses autres propriétés, ni une requête faite d'elles, ni un nom qui commence pareil.
    for (const code of [
      "const { headers, url: body } = requete;",
      "const { body } = requete.nextUrl;",
      "const h = requete.headers; h.text();",
      "const lu = await jsonBorne(requete); lu.text();",
      "new Request(requete.url, { method: requete.method })",
      "requetes.json(); marequete.json();",
    ])
      expect(lecturesDirectes(code), code).toEqual([]);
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
