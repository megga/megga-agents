// La porte publique des entreprises (plan 26.E, section 5) : ce qu'elle refuse, dans quel ordre, et ce que chaque refus coûte.

import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MARQUE_ENTREPRISES } from "../../commun/relais";
import type { Env } from "../../entreprises/src/env";
import { DEPASSEMENTS_MAX, Depassements, MOTIFS } from "../../entreprises/src/porte/debit";
import { type Appel, Memoire, type Route, ROUTES } from "../../entreprises/src/porte/entree";
import { DUREE_GARDE_MS, PORTEES, tirerCle } from "../../entreprises/src/porte/routage";
import WRANGLER from "../../entreprises/wrangler.jsonc?raw";
import TITULAIRES from "../../wrangler.jsonc?raw";
import { admin, appeler, baseCassee, contexte, creee, enRoutage, environnement, FauxDebit, HEURE, instance, requeteAdmin } from "./outils";
import { CLES_OPERATEURS } from "./reglages";

afterEach(() => vi.restoreAllMocks());

const recus: Appel[] = [];
const routes: Route[] = PORTEES.map((portee) => ({
  methode: "POST",
  chemin: portee === "site" ? "/essai" : `/essai/${portee}`,
  portee,
  async traiter(a) {
    recus.push(a);
    return Response.json({ entreprise: a.entreprise.id, portee: a.portee });
  },
}));

const emettre = async (e: Env, entreprise: string, portee = "site") => (await admin(e, "emettre", { entreprise, sens: "recu", portee })).corps as { cle: string; version: number };
const lire = async (r: Response | Promise<Response>) => ({ statut: (await r).status, corps: await (await r).json() });
const INCONNUE = { statut: 401, corps: { erreur: "clé refusée" } };

/** Une base de routage qui compte ses lectures. */
function baseComptee() {
  const lectures: string[] = [];
  const vrai = env.ROUTAGE_ESSAI;
  const base = { prepare: (q: string) => (lectures.push(q.slice(0, 6)), vrai.prepare(q)), batch: (l: D1PreparedStatement[]) => vrai.batch(l) } as unknown as D1Database;
  return { base, combien: () => lectures.filter((q) => q === "SELECT").length };
}

describe("la clé d'une entreprise", () => {
  it("mène à son entreprise et à sa portée, quoi que dise le corps", async () => {
    const e = await environnement();
    const [a, b] = [await creee(e, { ouverte: true }), await creee(e, { ouverte: true })];
    const { cle } = await emettre(e, a);
    recus.length = 0;
    const r = await lire(appeler(e, routes, new Memoire(), { cle, corps: JSON.stringify({ entreprise: b }), entetes: { "x-entreprise": b } }));
    expect(r).toEqual({ statut: 200, corps: { entreprise: a, portee: "site" } });
    expect(recus[0].entreprise).toMatchObject({ id: a, zone: "europe" });
    expect(new TextDecoder().decode(recus[0].corps)).toBe(JSON.stringify({ entreprise: b }));
    const autre = await emettre(e, b);
    expect((await lire(appeler(e, routes, new Memoire(), { cle: autre.cle }))).corps).toMatchObject({ entreprise: b });
  });

  it("n'ouvre que les routes de sa portée", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const memoire = new Memoire();
    const cles = Object.fromEntries(await Promise.all(PORTEES.map(async (p) => [p, (await emettre(e, id, p)).cle] as const)));
    for (const sienne of PORTEES)
      for (const route of routes) expect((await appeler(e, routes, memoire, { cle: cles[sienne], chemin: route.chemin })).status, `${sienne} sur ${route.portee}`).toBe(sienne === route.portee ? 200 : 403);
    // Une clé juste, présentée au mauvais endroit, ne consomme pas la limite des refus.
    expect((e.DEBIT_REFUS as unknown as FauxDebit).cles).toEqual([]);
  });

  it("à l'essai ou coupée, l'entreprise est refusée comme une inconnue : même réponse ; son canal aussi", async () => {
    const e = await environnement();
    const essai = await creee(e);
    const { cle } = await emettre(e, essai);
    await env.ROUTAGE_ESSAI.prepare("INSERT INTO canaux (canal, identifiant, entreprise, cree_le) VALUES ('messenger', ?, ?, 0)").bind(essai, essai).run();
    const inconnue = await appeler(e, routes, new Memoire(), { cle: tirerCle() });
    const entetes = [...inconnue.headers];
    expect(await lire(inconnue)).toEqual(INCONNUE);
    const refusee = async () => {
      const m = new Memoire();
      const r = await appeler(e, routes, m, { cle });
      expect([...r.headers]).toEqual(entetes);
      expect(await lire(r)).toEqual(INCONNUE);
      expect(await m.routage.trouverCanal(e, "messenger", essai, () => HEURE)).toBeNull();
    };
    await refusee();
    await admin(e, "ouvrir", { entreprise: essai });
    const ouverte = new Memoire();
    expect((await appeler(e, routes, ouverte, { cle })).status).toBe(200);
    expect(await ouverte.routage.trouverCanal(e, "messenger", essai, () => HEURE)).toMatchObject({ id: essai });
    expect(await ouverte.routage.trouverCanal(e, "messenger", "inconnu", () => HEURE)).toBeNull();
    expect(await ouverte.routage.trouverCanal(e, "instagram", essai, () => HEURE)).toBeNull();
    await admin(e, "couper", { entreprise: essai });
    await refusee();
    // Sa clé est reconnue : le refus compte sous elle, pas sous l'appelant. Une route d'une autre portée n'en dit pas plus.
    expect((e.DEBIT_REFUS as unknown as FauxDebit).cles).toHaveLength(1);
    expect(await lire(appeler(e, routes, new Memoire(), { cle, chemin: "/essai/export" }))).toEqual(INCONNUE);
  });

  it("les refus d'une entreprise coupée ne ferment pas la porte à sa voisine de zone, et passent par sa propre limite", async () => {
    const e = await environnement({ DEBIT_REFUS: new FauxDebit(1), DEBIT_ENTREPRISE: new FauxDebit(3) });
    const [coupee, voisine] = [await creee(e, { ouverte: true }), await creee(e, { ouverte: true })];
    const [une, deux] = [await emettre(e, coupee), await emettre(e, voisine)];
    await admin(e, "couper", { entreprise: coupee });
    const memoire = new Memoire();
    const statut = async (cle: string, chemin = "/essai") => (await appeler(e, routes, memoire, { cle, chemin })).status;
    expect([await statut(une.cle), await statut(une.cle), await statut(une.cle), await statut(une.cle)]).toEqual([401, 401, 401, 429]);
    // Hors de sa portée aussi, une clé reconnue compte.
    expect([await statut(deux.cle), await statut(deux.cle, "/essai/export"), await statut(deux.cle), await statut(deux.cle, "/essai/export")]).toEqual([200, 403, 200, 429]);
  });

  it("quand la base de routage dit encore « ouvert », l'instance tient la coupure d'elle-même", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const { cle } = await emettre(e, id);
    await admin({ ...e, ROUTAGE: baseCassee("SET avant = etat") }, "couper", { entreprise: id });
    const lireInstance: Route = { methode: "POST", chemin: "/essai", portee: "site", traiter: async (a) => Response.json(await (await instance(a.env, a.entreprise.id)).etat()) };
    expect(await lire(appeler(e, [lireInstance], new Memoire(), { cle }))).toEqual({ statut: 200, corps: { prete: true, coupee: true } });
  });

  it("retirée, elle n'ouvre plus rien, au plus tard à la fin de la durée de garde ; la version suivante ouvre", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const [une, deux] = [await emettre(e, id), await emettre(e, id)];
    const memoire = new Memoire();
    let maintenant = HEURE;
    const statut = async (cle: string) => (await appeler(e, routes, memoire, { cle, heure: () => maintenant })).status;
    expect([await statut(une.cle), await statut(deux.cle)]).toEqual([200, 200]);
    await admin(e, "retirer", { entreprise: id, sens: "recu", portee: "site", version: une.version });
    maintenant = HEURE + DUREE_GARDE_MS - 1;
    expect(await statut(une.cle)).toBe(200);
    maintenant = HEURE + DUREE_GARDE_MS;
    expect([await statut(une.cle), await statut(deux.cle)]).toEqual([401, 200]);
  });
});

describe("le routage en mémoire", () => {
  it("un flot de clés au hasard : deux lectures en tout, aucune entrée en mémoire", async () => {
    const e = await environnement();
    const { base, combien } = baseComptee();
    const memoire = new Memoire();
    for (let n = 0; n < 200; n++) expect((await appeler({ ...e, ROUTAGE: base }, routes, memoire, { cle: tirerCle() })).status).toBe(401);
    expect(combien()).toBe(2);
    expect(await memoire.routage.trouverCanal({ ...e, ROUTAGE: base }, "instagram", "17841400000000000", () => HEURE)).toBeNull();
    expect(combien()).toBe(2);
    expect(memoire.depassements.taille).toBe(0);
  });

  it("une recharge qui échoue ne laisse jamais servir une table plus vieille que la durée de garde", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const { cle } = await emettre(e, id);
    const memoire = new Memoire();
    expect((await appeler(e, routes, memoire, { cle })).status).toBe(200);
    const plusTard = () => HEURE + DUREE_GARDE_MS;
    expect((await appeler({ ...e, ROUTAGE: baseCassee("FROM cles k") }, routes, memoire, { cle, heure: plusTard })).status).toBe(503);
    expect((await appeler(e, routes, memoire, { cle, heure: plusTard })).status).toBe(200);
  });

  it("l'âge de la table se compte d'avant sa lecture, et celui d'un appel d'après la lecture de son corps", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const { cle, version } = await emettre(e, id);
    let maintenant = HEURE;
    const heure = () => maintenant;
    // Une lecture lente : quarante secondes passent pendant qu'elle court.
    const lente = { prepare: (q: string) => env.ROUTAGE_ESSAI.prepare(q), batch: async (l: D1PreparedStatement[]) => { const r = await env.ROUTAGE_ESSAI.batch(l); maintenant += 40_000; return r; } } as unknown as D1Database;
    const memoire = new Memoire();
    expect((await appeler({ ...e, ROUTAGE: lente }, routes, memoire, { cle, heure })).status).toBe(200);
    await admin(e, "retirer", { entreprise: id, sens: "recu", portee: "site", version });
    maintenant = HEURE + DUREE_GARDE_MS;
    expect((await appeler(e, routes, memoire, { cle, heure })).status).toBe(401);
    // Un corps envoyé au compte-gouttes ne rajeunit pas la table.
    const suivante = await emettre(e, id);
    const m2 = new Memoire();
    maintenant = HEURE;
    expect((await appeler(e, routes, m2, { cle: suivante.cle, heure })).status).toBe(200);
    await admin(e, "retirer", { entreprise: id, sens: "recu", portee: "site", version: suivante.version });
    const goutte = new ReadableStream({ pull: (c) => { maintenant = HEURE + DUREE_GARDE_MS; c.enqueue(new Uint8Array(1)); c.close(); } }, { highWaterMark: 0 });
    expect((await appeler(e, routes, m2, { cle: suivante.cle, corps: goutte, heure })).status).toBe(401);
  });
});

describe("les refus d'avant le routage", () => {
  it("une clé de forme fausse : aucune empreinte calculée, aucune lecture", async () => {
    const e = await environnement();
    const { base, combien } = baseComptee();
    const empreintes = vi.spyOn(crypto.subtle, "digest");
    const vraie = tirerCle();
    for (const cle of [undefined, "", "x", vraie.slice(4), vraie.slice(0, -1), `${vraie}a`, `mgx_${vraie.slice(4)}`, vraie.replace(/.$/, "!"), CLES_OPERATEURS["op-1"]])
      expect(await lire(appeler({ ...e, ROUTAGE: base }, routes, new Memoire(), { cle })), String(cle)).toEqual(INCONNUE);
    expect(await lire(appeler({ ...e, ROUTAGE: base }, routes, new Memoire(), { entetes: { authorization: vraie } }))).toEqual(INCONNUE);
    expect(empreintes).not.toHaveBeenCalled();
    expect(combien()).toBe(0);
    await appeler({ ...e, ROUTAGE: base }, routes, new Memoire(), { cle: vraie });
    expect(empreintes).toHaveBeenCalledTimes(1);
  });

  it("la session d'un titulaire, la clé de la console et celle d'un opérateur n'ouvrent rien", async () => {
    const r = await SELF.fetch("https://clone.megga.ai/inscription", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courriel: "ent-porte@exemple.fr", prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } }) });
    const { jeton } = (await r.json()) as { jeton: string };
    expect(jeton).toBeTruthy();
    const e = await environnement();
    for (const cle of [jeton, env.CLE_CONSOLE as string, env.CLE_ADMIN as string, CLES_OPERATEURS["op-1"]]) expect(await lire(appeler(e, routes, new Memoire(), { cle }))).toEqual(INCONNUE);
  });

  const LONG = "x".repeat(64 * 1024 + 1);
  it("un corps au-delà de la borne n'est jamais lu plus loin, quelle que soit la clé ; de forme fausse, elle ne fait lire aucune ligne de la base", async () => {
    const e = await environnement();
    const { cle: vraie } = await emettre(e, await creee(e, { ouverte: true }));
    for (const cle of [undefined, "fausse", tirerCle(), vraie]) {
      const { base, combien } = baseComptee();
      const envoyer = (corps: BodyInit) => appeler({ ...e, ROUTAGE: base }, routes, new Memoire(), { cle, corps });
      expect((await envoyer(LONG)).status).toBe(413);
      let lus = 0;
      const flux = new ReadableStream({ pull: (c) => (lus++ < 1000 ? c.enqueue(new Uint8Array(16 * 1024)) : c.close()) });
      expect((await envoyer(flux)).status).toBe(413);
      expect(lus).toBeLessThan(20);
      if (cle === undefined || cle === "fausse") expect(combien()).toBe(0);
    }
    expect((await appeler(e, routes, new Memoire(), { cle: tirerCle(), corps: LONG.slice(1) })).status).toBe(401);
    expect((await appeler(e, routes, new Memoire(), { cle: vraie, corps: LONG.slice(1) })).status).toBe(200);
  });

  it("trente corps trop grands sous une clé reconnue comptent sous son entreprise : l'appelant écrit encore, pour elle et pour une autre", async () => {
    const [refus, debit] = [new FauxDebit(20), new FauxDebit()];
    const e = await environnement({ DEBIT_REFUS: refus, DEBIT_ENTREPRISE: debit });
    const memoire = new Memoire();
    const [a, b] = [(await emettre(e, await creee(e, { ouverte: true }))).cle, (await emettre(e, await creee(e, { ouverte: true }))).cle];
    const statut = async (cle: string, corps = "{}") => (await appeler(e, routes, memoire, { cle, corps })).status;
    for (let n = 0; n < 30; n++) expect(await statut(a, LONG)).toBe(413);
    expect([refus.cles.length, debit.cles.length]).toEqual([0, 30]);
    expect([await statut(a), await statut(b)]).toEqual([200, 200]);
  });

  it("en dépassement, l'entreprise reçoit 429 pour un corps trop grand aussi ; coupée à la porte, elle n'en apprend rien", async () => {
    const e = await environnement({ DEBIT_ENTREPRISE: new FauxDebit(2) });
    const memoire = new Memoire();
    const { cle } = await emettre(e, await creee(e, { ouverte: true }));
    const statuts = [];
    for (let n = 0; n < 3; n++) statuts.push((await appeler(e, routes, memoire, { cle, corps: LONG })).status);
    expect(statuts).toEqual([413, 413, 429]);
    const fermee = await emettre(e, await creee(e));
    expect((await appeler(e, routes, new Memoire(), { cle: fermee.cle, corps: LONG })).status).toBe(413);
    expect((e.DEBIT_REFUS as unknown as FauxDebit).cles).toEqual([]);
  });

  it("sans clé reconnue, un corps trop grand compte contre l'appelant", async () => {
    for (const cle of [() => undefined, () => "fausse", tirerCle]) {
      const debit = new FauxDebit(1);
      const e = await environnement({ DEBIT_REFUS: debit });
      const memoire = new Memoire();
      const statuts = [];
      for (let n = 0; n < 3; n++) statuts.push((await appeler(e, routes, memoire, { cle: cle(), corps: LONG })).status);
      expect([statuts, debit.cles.length]).toEqual([[413, 413, 429], 2]);
    }
  });

  it("un chemin ou une méthode hors de la table : 404, dans la table de la production aussi", async () => {
    const e = await environnement();
    for (const o of [{ chemin: "/" }, { chemin: "/essai/" }, { chemin: "/essai", methode: "PUT" }, { chemin: "/essai", methode: "GET" }]) expect((await appeler(e, routes, new Memoire(), o)).status).toBe(404);
    expect((await appeler(e, ROUTES, new Memoire(), { cle: tirerCle() })).status).toBe(404);
    expect((e.DEBIT_REFUS as unknown as FauxDebit).cles).toEqual([]);
  });

  it("un secret du Worker manque : la porte ne répond à rien", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const e = await environnement();
    for (const nom of ["CLE_ANNUAIRE_ENTREPRISES", "CLE_EMPREINTES_ENTREPRISES", "CLE_ZONE_ENTREPRISES_EUROPE"]) expect((await appeler({ ...e, [nom]: undefined }, routes, new Memoire())).status).toBe(503);
  });
});

describe("la limite des refus", () => {
  const WORKERS = "2a06:98c0:3600::103";

  it("un appel juste n'y consomme rien ; en dépassement, l'appelant est refusé sans la rappeler, le temps d'une période", async () => {
    const debit = new FauxDebit(2);
    const e = await environnement({ DEBIT_REFUS: debit });
    const id = await creee(e, { ouverte: true });
    const { cle } = await emettre(e, id);
    const memoire = new Memoire();
    let maintenant = HEURE;
    const statut = async (c: string) => (await appeler(e, routes, memoire, { cle: c, heure: () => maintenant })).status;
    for (let n = 0; n < 5; n++) expect(await statut(cle)).toBe(200);
    expect(debit.cles).toEqual([]);
    for (let n = 0; n < 3; n++) expect(await statut(tirerCle())).toBe(401);
    expect(debit.cles).toHaveLength(3);
    for (let n = 0; n < 3; n++) expect(await statut(tirerCle())).toBe(429);
    expect(debit.cles).toHaveLength(3);
    maintenant += 60_000;
    expect(await statut(cle)).toBe(200);
  });

  it("des clés fausses envoyées sous une zone appelante ne ferment pas la porte à une autre", async () => {
    const e = await environnement({ DEBIT_REFUS: new FauxDebit(1) });
    const id = await creee(e, { ouverte: true });
    const { cle } = await emettre(e, id);
    const memoire = new Memoire();
    const statut = async (c: string, zone: string) => (await appeler(e, routes, memoire, { cle: c, entetes: { "cf-connecting-ip": WORKERS, "cf-worker": zone } })).status;
    for (let n = 0; n < 4; n++) await statut(tirerCle(), "attaque.exemple");
    expect(await statut(cle, "attaque.exemple")).toBe(429);
    expect(await statut(cle, "entreprise.exemple")).toBe(200);
  });

  it("un en-tête cf-worker posé depuis une adresse ordinaire ne donne pas un compte neuf ; ni une autre IPv6 du même /64", async () => {
    const debit = new FauxDebit(1);
    const e = await environnement({ DEBIT_REFUS: debit });
    for (const adresses of [["198.51.100.9"], ["2001:db8:1:2::1", "2001:db8:1:2:ffff::9"], ["2a06:98c0:3600::104"]]) {
      const memoire = new Memoire();
      debit.cles.length = 0;
      const statuts = [];
      for (let n = 0; n < 4; n++) statuts.push((await appeler(e, routes, memoire, { cle: tirerCle(), entetes: { "cf-connecting-ip": adresses[n % adresses.length], "cf-worker": `zone-${n}.exemple` } })).status);
      expect(statuts, adresses[0]).toEqual([401, 401, 429, 429]);
      expect(new Set(debit.cles).size).toBe(1);
      // La clé du compte ne dit pas l'adresse.
      expect(debit.cles[0]).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("la table des dépassements est bornée, et sort le plus ancien", async () => {
    const d = new Depassements();
    const e = await environnement({ DEBIT_REFUS: new FauxDebit(0) });
    for (let n = 0; n <= DEPASSEMENTS_MAX; n++) await d.compter(e, `a${n}`, () => HEURE);
    expect(d.taille).toBe(DEPASSEMENTS_MAX);
    expect([d.tient("a0", HEURE), d.tient("a1", HEURE), d.tient(`a${DEPASSEMENTS_MAX}`, HEURE)]).toEqual([false, true, true]);
  });

  it("après le routage, une limite par entreprise : l'une en dépassement n'arrête pas l'autre", async () => {
    const debit = new FauxDebit(1);
    const e = await environnement({ DEBIT_ENTREPRISE: debit });
    const memoire = new Memoire();
    const cles = [];
    for (let n = 0; n < 2; n++) cles.push((await emettre(e, await creee(e, { ouverte: true }))).cle);
    const statut = async (cle: string) => (await appeler(e, routes, memoire, { cle })).status;
    expect([await statut(cles[0]), await statut(cles[0]), await statut(cles[1])]).toEqual([200, 429, 200]);
    expect((e.DEBIT_REFUS as unknown as FauxDebit).cles).toEqual([]);
  });

  it("et par portée : une portée en dépassement n'épuise pas les autres de la même entreprise", async () => {
    const e = await environnement({ DEBIT_ENTREPRISE: new FauxDebit(1) });
    const memoire = new Memoire();
    const id = await creee(e, { ouverte: true });
    const [site, autre] = [await emettre(e, id), await emettre(e, id, "export")];
    const statut = async (cle: string, chemin: string) => (await appeler(e, routes, memoire, { cle, chemin })).status;
    expect([await statut(site.cle, "/essai"), await statut(site.cle, "/essai"), await statut(autre.cle, "/essai/export"), await statut(autre.cle, "/essai/export")]).toEqual([200, 429, 200, 429]);
  });

  it("hors essai, un appel sans adresse est refusé", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = new Request("https://entreprises.exemple/essai", { method: "POST", body: "{}" });
    const { recevoir } = await import("../../entreprises/src/porte/entree");
    expect((await recevoir(await environnement({ MODE: "production" }), contexte().ctx, r, routes, new Memoire(), () => HEURE)).status).toBe(400);
  });
});

describe("le compte des refus", () => {
  const JOUR = Date.parse("2027-01-10T00:00:00Z");
  const comptes = async () => Object.fromEntries((await enRoutage("SELECT motif, n FROM refus_porte WHERE jour = ?", JOUR)).map((l) => [l.motif, l.n]));

  it("s'écrit par lots, par jour et par motif, sans nommer d'entreprise ; un échec remet le lot", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const { cle } = await emettre(e, id, "export");
    const memoire = new Memoire();
    const { ctx, finir } = contexte();
    let maintenant = JOUR + 3_600_000;
    const refuser = (c: string | undefined, env_ = e) => appeler(env_, routes, memoire, { cle: c, heure: () => maintenant, ctx });
    // Le premier part tout de suite, et sa base est coupée ; les suivants attendent le lot.
    await refuser("fausse", { ...e, ROUTAGE: baseCassee("INSERT INTO refus_porte") });
    await finir();
    await refuser(tirerCle());
    await refuser(cle);
    await finir();
    expect(await comptes()).toEqual({});
    maintenant += 10_000;
    await refuser("fausse");
    await finir();
    expect(await comptes()).toEqual({ cle_forme: 2, cle_inconnue: 1, cle_hors_portee: 1 });
    maintenant += 10_000;
    await refuser("fausse");
    await finir();
    expect(await comptes()).toEqual({ cle_forme: 3, cle_inconnue: 1, cle_hors_portee: 1 });
  });

  it("une clé refusée par l'administration s'y compte, et son débit dépassé aussi", async () => {
    const e = await environnement({ DEBIT_ADMIN: new FauxDebit(1) });
    const { ctx, finir } = contexte();
    const memoire = new Memoire();
    const le = Date.parse("2026-12-31T00:00:00Z");
    const lus = async () => Object.fromEntries((await enRoutage("SELECT motif, n FROM refus_porte WHERE jour = ? AND motif LIKE 'admin_%'", le)).map((l) => [l.motif, l.n]));
    let maintenant = HEURE;
    const { recevoir } = await import("../../entreprises/src/porte/entree");
    const statuts = [];
    for (let n = 0; n < 2; n++, maintenant += 10_000) statuts.push((await recevoir(e, ctx, requeteAdmin("effacements", undefined, "une-cle-retiree"), routes, memoire, () => maintenant)).status);
    await finir();
    expect(statuts).toEqual([401, 429]);
    expect(await lus()).toEqual({ admin_cle: 1, admin_debit: 1 });
  });

  it("chaque motif a la forme que la base admet", () => {
    for (const m of MOTIFS) expect(m).toMatch(/^[a-z_]{1,40}$/);
  });
});

describe("le vrai Worker", () => {
  it("n'a aucune route ouverte : 404 en JSON partout", async () => {
    for (const chemin of ["/", "/essai", "/interne/admin/creer", "/webhooks/meta"])
      for (const method of ["GET", "POST"]) {
        const r = await env.ENTREPRISES_ESSAI.fetch(`https://entreprises.exemple${chemin}`, { method });
        expect([r.status, r.headers.get("content-type"), await r.json()]).toEqual([404, "application/json; charset=utf-8", { erreur: "introuvable" }]);
      }
  });

  it("sa configuration ne relie aucun secret des titulaires, naît fermée, et n'a ni workers.dev ni aperçu", () => {
    const lireJsonc = (t: string) => JSON.parse(t.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")) as Record<string, any>;
    const c = lireJsonc(WRANGLER);
    expect(c.workers_dev).toBe(false);
    expect(c.preview_urls).toBe(false);
    expect(c.vars).toEqual({ MODE: "production", ADMINISTRATION: "fermee" });
    expect(c.observability.logs.invocation_logs).toBe(false);
    expect(c.durable_objects.bindings).toEqual([{ name: "ENTREPRISES", class_name: "Entreprise" }]);
    expect(c.d1_databases.map((d: { binding: string }) => d.binding)).toEqual(["ROUTAGE"]);
    // Deux autres Workers : celui qui tient les clés des modèles, et l'entrée des entreprises du relais, avec sa marque ; ni l'entrée des
    // titulaires, ni leurs instances.
    expect(c.services).toEqual([{ binding: "PASSERELLE", service: "megga-clone-passerelle", entrypoint: "Passerelle" }, { binding: "RELAIS", service: "megga-clone-relais", entrypoint: "RelaisEntreprises", props: { appelant: MARQUE_ENTREPRISES } }]);
    expect([c.kv_namespaces, c.r2_buckets, c.queues, c.secrets_store_secrets, c.env]).toEqual(Array(5).fill(undefined));
    // Les noms des titulaires, cherchés dans tout le fichier, commentaires compris.
    for (const nom of ["CLE_SESSION", "CLE_ANNUAIRE", "CLE_ZONE_EUROPE", "CLE_ZONE_ETATS_UNIS", "CLE_ADMIN", "CLE_CONSOLE", "CLE_PONT", "STRIPE_CLE", "STRIPE_SIGNATURE", "TITULAIRES", "megga-clone-annuaire"]) expect(WRANGLER, nom).not.toMatch(new RegExp(`\\b${nom}\\b`));
    // Ses espaces de compte ne sont pas ceux des titulaires.
    const espaces = (t: string) => [...t.matchAll(/"namespace_id":\s*"(\d+)"/g)].map((m) => m[1]);
    expect(espaces(WRANGLER)).toHaveLength(3);
    expect(espaces(TITULAIRES).filter((x) => espaces(WRANGLER).includes(x))).toEqual([]);
  });
});
