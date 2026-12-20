// La dictée de l'onboarding (src/porte/dictee.ts, migrations/0012_dictees.sql) : POST /dictee/jeton face à un faux service
// (test/faux-dictee.js). Le jeton donné et ce que la porte a demandé ; la durée bornée ; les deux plafonds sur 24 heures
// et leur reprise ; le plafond à vie et la fin de l'onboarding ; l'adresse signée par la console, et l'IPv6 par /56 ; sans
// clé, sans adresse, coupé ; le service en panne, lent ou muet, qui rend la réservation ; ouverte sans abonnement ; le relevé
// de l'instance ; l'effacement qui détache le titulaire ; la purge du jour.

import { createExecutionContext, env, runInDurableObject, waitOnExecutionContext } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import porte from "../src/index";
import * as dictee from "../src/porte/dictee";
import { adresseValide, cleAdresseDictee, ENTETE_ADRESSE, ENTETE_ADRESSE_LE, ENTETE_SIGNATURE, messageSigne, relayee } from "../src/porte/dictee";
import { CRON_VEILLE } from "../src/porte/veille";
import { instanceDe } from "../src/porte/instances";
import { hmac } from "../src/titulaire/chiffrement";

type Json = Record<string, any>;
const CLE = "cle-dictee-des-essais";
let ip = 0;
/** Une adresse neuve par essai : les plafonds de l'adresse ne se mêlent pas d'un essai à l'autre. */
const nouvelleAdresse = () => `198.51.100.${++ip}`;

async function appel(chemin: string, o: { jeton?: string; corps?: unknown; adresse?: string; env?: Json; methode?: string } = {}) {
  const r = await porte.fetch(
    new Request(`https://clone.megga.ai${chemin}`, {
      method: o.methode ?? (o.corps === undefined ? "GET" : "POST"),
      headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}), ...(o.adresse ? { "cf-connecting-ip": o.adresse } : {}) },
      body: o.corps === undefined ? undefined : JSON.stringify(o.corps),
    }),
    { ...env, DICTEE_CLE: CLE, ...o.env } as typeof env,
  );
  const texte = await r.text();
  return { statut: r.status, corps: (texte ? JSON.parse(texte) : {}) as Json, texte };
}

let n = 0;
async function inscrire(): Promise<{ titulaire: string; jeton: string }> {
  const x = await appel("/inscription", { corps: { courriel: `dictee${++n}-${Date.now()}@exemple.fr`, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } } });
  expect(x.statut).toBe(201);
  return x.corps as { titulaire: string; jeton: string };
}

const demander = (jeton: string, adresse: string, corps: unknown = {}, envPlus: Json = {}) => appel("/dictee/jeton", { jeton, adresse, corps, env: envPlus });
const journal = async () => (await (await env.DICTEE_API!.fetch("https://x/__journal")).json()) as Json[];
const mode = (m: string) => env.DICTEE_API!.fetch("https://x/__mode", { method: "POST", body: JSON.stringify({ mode: m }) });
const lignes = (titulaire: string) => env.ANNUAIRE.prepare("SELECT * FROM dictees WHERE titulaire = ? ORDER BY id").bind(titulaire).all<Json>().then((x) => x.results);
const empreinte = async (adresse: string) => hmac("cle-annuaire-essai", `adresse:${cleAdresseDictee(adresse)}`);
const CONSOLE = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
/** Les trois en-têtes que la console pose : l'adresse, l'instant, la signature. */
const signes = async (adresse: string, le = Date.now(), cle = CONSOLE, signee = adresse) => ({
  [ENTETE_ADRESSE]: adresse,
  [ENTETE_ADRESSE_LE]: String(le),
  [ENTETE_SIGNATURE]: await hmac(cle, messageSigne(signee, le)),
});
const LIBRE = async () => ({ termine: false, secondes: 0 });
/** L'instance du titulaire, le temps de `f` : ses réglages et ses compteurs. */
const dans = async (titulaire: string, f: (m: { poser(c: string, v: string): void; compter(n: string, v?: number): void }) => void) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: never }).m));
const parAdresse = async (adresse: string) =>
  Number(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM dictees WHERE adresse = ?").bind(await empreinte(adresse)).first("n"));

beforeEach(async () => {
  await env.DICTEE_API!.fetch("https://x/__journal", { method: "DELETE" });
});

describe("le jeton donné", () => {
  it("la forme de la réponse ; la porte demande la durée accordée avec la clé, et ne garde jamais le jeton", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    const x = await demander(t.jeton, adresse);
    expect(x.statut).toBe(200);
    expect(x.corps.jeton).toMatch(/^sutkn_essai_\d+$/);
    expect(x.corps).toEqual({
      jeton: x.corps.jeton,
      adresse: dictee.adresseSession(x.corps.jeton),
      secondes: 300,
      reste: { compte: 0 },
    });
    const j = await journal();
    expect(x.corps.adresse.startsWith(`${dictee.ADRESSE_SESSION}?`)).toBe(true);
    expect(new URL(x.corps.adresse).searchParams.get("token")).toBe(x.corps.jeton);
    const attendu = new URL(dictee.ADRESSE_JETON);
    expect(j).toEqual([{ methode: "POST", hote: attendu.host, chemin: attendu.pathname, requete: { max_session_duration_seconds: "300" }, entetes: expect.anything() }]);
    expect(j[0].entetes[dictee.ENTETE_CLE]).toBe(CLE);
    const l = await lignes(t.titulaire);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ titulaire: t.titulaire, adresse: await empreinte(adresse), secondes: 300 });
    // Rien du jeton dans l'annuaire.
    expect(JSON.stringify(l)).not.toContain(x.corps.jeton);
  });

  it("la durée demandée est bornée de 10 à 300 s ; autre chose qu'un nombre est refusé sans rien réserver", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    expect((await demander(t.jeton, adresse, { secondes: 3 })).corps.secondes).toBe(10);
    expect((await demander(t.jeton, adresse, { secondes: 42.9 })).corps.secondes).toBe(42);
    expect((await journal()).map((l) => l.requete.max_session_duration_seconds)).toEqual(["10", "42"]);
    const refus = await demander(t.jeton, adresse, { secondes: "300" });
    expect(refus.statut).toBe(400);
    expect((await lignes(t.titulaire)).map((l) => l.secondes)).toEqual([10, 42]);
    // Au-delà du maximum : 300 demandées, le reste du compte accordé (300 - 52).
    const grand = await demander(t.jeton, adresse, { secondes: 5000 });
    expect(grand.corps).toMatchObject({ secondes: 248, reste: { compte: 0 } });
  });

  it("le relevé de l'instance compte les secondes données et leur coût, sans un crédit", async () => {
    const t = await inscrire();
    const stub = await instanceDe(env, t.titulaire, "europe");
    const avant = (await stub.releve()) as Json;
    await demander(t.jeton, nouvelleAdresse(), { secondes: 120 });
    const r = (await stub.releve()) as Json;
    expect(r).toMatchObject({ dictee_jetons: 1, dictee_secondes: 120, dictee_cout_micro: Math.round((120 * 220_000) / 3600) });
    expect(r.credits_utilises ?? 0).toBe(avant.credits_utilises ?? 0);
  });
});

describe("les plafonds sur 24 heures", () => {
  it("300 s données au compte : la demande suivante est refusée (429 compte), avec ce qui reste et la reprise", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    expect((await demander(t.jeton, adresse, { secondes: 200 })).corps.secondes).toBe(200);
    // Le reste du compte seulement : 100.
    expect((await demander(t.jeton, adresse)).corps).toMatchObject({ secondes: 100, reste: { compte: 0 } });
    const premier = (await lignes(t.titulaire))[0].le as number;
    const refus = await demander(t.jeton, adresse);
    expect(refus.statut).toBe(429);
    // Jamais le reste de l'adresse : il dirait l'usage des autres.
    expect(refus.corps).toEqual({ erreur: "dictée épuisée", code: "quota", epuise: "compte", reste: { compte: 0 }, reprise: premier + dictee.FENETRE_MS });
    expect(await lignes(t.titulaire)).toHaveLength(2);
    expect(await journal()).toHaveLength(2);
  });

  it("trois comptes sur une adresse épuisent ses 900 s : le quatrième est refusé (429 adresse)", async () => {
    const adresse = nouvelleAdresse();
    for (let i = 0; i < 3; i++) expect((await demander((await inscrire()).jeton, adresse)).corps).toEqual(expect.objectContaining({ secondes: 300, reste: { compte: 0 } }));
    const quatrieme = await inscrire();
    const refus = await demander(quatrieme.jeton, adresse);
    expect(refus.statut).toBe(429);
    expect(refus.corps).toMatchObject({ code: "quota", epuise: "adresse", reste: { compte: 300 } });
    expect(refus.corps.reste.adresse).toBeUndefined();
    expect(refus.corps.reprise).toBeGreaterThan(Date.now());
    expect(await lignes(quatrieme.titulaire)).toHaveLength(0);
    // Le même compte, depuis une autre adresse : il a encore ses 300 s.
    expect((await demander(quatrieme.jeton, nouvelleAdresse())).corps.secondes).toBe(300);
  });

  it("des demandes simultanées ne dépassent jamais un plafond", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    const x = await Promise.all(Array.from({ length: 12 }, () => demander(t.jeton, adresse, { secondes: 40 })));
    expect(x.filter((r) => r.statut === 200).reduce((s, r) => s + r.corps.secondes, 0)).toBe(300);
    expect(x.filter((r) => r.statut === 429)).toHaveLength(4);
    expect((await lignes(t.titulaire)).reduce((s, l) => s + l.secondes, 0)).toBe(300);
  });

  it("compte et adresse épuisés ensemble : « compte-et-adresse »", async () => {
    const adresse = nouvelleAdresse();
    for (let i = 0; i < 2; i++) await demander((await inscrire()).jeton, adresse);
    const t = await inscrire();
    expect((await demander(t.jeton, adresse)).corps.secondes).toBe(300);
    expect((await demander(t.jeton, adresse)).corps).toMatchObject({ epuise: "compte-et-adresse", reste: { compte: 0 } });
  });

  it("la fenêtre glisse : une dictée de plus de 24 heures ne compte plus", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await env.ANNUAIRE.prepare("INSERT INTO dictees (titulaire, adresse, le, secondes) VALUES (?, ?, ?, 300)")
      .bind(t.titulaire, await empreinte(adresse), Date.now() - dictee.FENETRE_MS - 1000)
      .run();
    expect((await demander(t.jeton, adresse)).corps).toMatchObject({ secondes: 300, reste: { compte: 0 } });
    // La reprise : à l'instant où la dictée d'il y a 23 h sortira de la fenêtre, le compte retrouve ses secondes.
    const u = await inscrire();
    const il23h = Date.now() - 23 * 3600_000;
    await env.ANNUAIRE.prepare("INSERT INTO dictees (titulaire, adresse, le, secondes) VALUES (?, ?, ?, 295)").bind(u.titulaire, await empreinte(adresse), il23h).run();
    const refus = await demander(u.jeton, nouvelleAdresse());
    expect(refus.corps).toMatchObject({ epuise: "compte", reste: { compte: 5 }, reprise: il23h + dictee.FENETRE_MS });
  });
});

describe("le plafond à vie et la fin de l'onboarding", () => {
  it("900 s à vie par compte : au-delà, 429 compte sans reprise ; avant, la demande est ramenée au reste", async () => {
    const t = await inscrire();
    await dans(t.titulaire, (m) => m.compter("dictee_secondes", 800));
    expect((await demander(t.jeton, nouvelleAdresse())).corps).toMatchObject({ secondes: 100, reste: { compte: 0 } });
    const refus = await demander(t.jeton, nouvelleAdresse());
    expect(refus.statut).toBe(429);
    expect(refus.corps).toEqual({ erreur: "dictée épuisée", code: "quota", epuise: "compte", reste: { compte: 0 } });
    expect((await lignes(t.titulaire)).map((l) => l.secondes)).toEqual([100]);
  });

  it("l'onboarding fini : 403 accueil_termine, rien réservé", async () => {
    const t = await inscrire();
    await dans(t.titulaire, (m) => m.poser("accueil_termine", "1"));
    const x = await demander(t.jeton, nouvelleAdresse());
    expect(x.statut).toBe(403);
    expect(x.corps).toEqual({ erreur: "dictée fermée", code: "accueil_termine" });
    expect(await lignes(t.titulaire)).toHaveLength(0);
    expect(await journal()).toHaveLength(0);
  });
});

describe("l'adresse signée par la console", () => {
  const serveur = "203.0.113.200";
  /** Une demande venue du serveur de la console : son adresse vue et les en-têtes posés par la console. */
  const depuisLaConsole = (jeton: string, entetes: Record<string, string>, envPlus: Json = {}) =>
    porte.fetch(
      new Request("https://clone.megga.ai/dictee/jeton", { method: "POST", headers: { authorization: `Bearer ${jeton}`, "cf-connecting-ip": serveur, ...entetes } }),
      { ...env, DICTEE_CLE: CLE, ...envPlus } as typeof env,
    );
  const demande = (entetes: Record<string, string>) => new Request("https://x/", { headers: { "cf-connecting-ip": serveur, ...entetes } });

  it("signature juste : la dictée compte pour l'adresse du visiteur, pas pour le serveur", async () => {
    const t = await inscrire();
    const client = nouvelleAdresse();
    const n = await parAdresse(serveur);
    expect((await depuisLaConsole(t.jeton, await signes(client))).status).toBe(200);
    expect(await parAdresse(client)).toBe(1);
    expect(await parAdresse(serveur)).toBe(n);
  });

  it("refusée, sans erreur : fausse signature, instant trop vieux ou dans le futur, adresse changée après la signature, mal formée", async () => {
    const client = nouvelleAdresse();
    const maintenant = Date.now();
    const cas: Record<string, string>[] = [
      { [ENTETE_ADRESSE]: client },
      await signes(client, maintenant, "une-autre-cle-de-la-console-de-32-caracteres"),
      await signes(client, maintenant - dictee.ECART_SIGNATURE_MS - 1),
      await signes(client, maintenant + dictee.ECART_SIGNATURE_MS + 5_000),
      await signes(client, maintenant, CONSOLE, "198.51.100.254"),
      { ...(await signes(client)), [ENTETE_SIGNATURE]: "pas-une-signature" },
      { ...(await signes(client)), [ENTETE_ADRESSE_LE]: "hier" },
      await signes("999.1.1.1"),
      await signes("exemple.fr"),
      await signes(`${client}, 198.51.100.250`),
    ];
    for (const e of cas) expect(await relayee(env, demande(e), maintenant)).toBeNull();
    // Dans la fenêtre, d'un côté comme de l'autre : crue.
    expect(await relayee(env, demande(await signes(client, maintenant - 59_000)), maintenant)).toBe(client);
    expect(await relayee(env, demande(await signes(client, maintenant + 59_000)), maintenant)).toBe(client);
    // En essai, une adresse refusée laisse l'adresse vue ; la demande passe, sans erreur.
    const x = await depuisLaConsole((await inscrire()).jeton, cas[1]);
    expect(x.status).toBe(200);
    expect(await parAdresse(client)).toBe(0);
  });

  it("sans CLE_CONSOLE posée, rien n'est cru", async () => {
    const e = await signes("192.0.2.9");
    expect(await relayee({ ...env, CLE_CONSOLE: undefined } as typeof env, demande(e))).toBeNull();
    expect(await relayee(env, demande(e))).toBe("192.0.2.9");
  });

  it("deux adresses relayées différentes sont comptées à part", async () => {
    const a = nouvelleAdresse();
    for (let i = 0; i < 3; i++) expect((await depuisLaConsole((await inscrire()).jeton, await signes(a))).status).toBe(200);
    expect((await depuisLaConsole((await inscrire()).jeton, await signes(a))).status).toBe(429);
    expect((await depuisLaConsole((await inscrire()).jeton, await signes("2001:db8:aaaa:100::7"))).status).toBe(200);
  });

  it("en IPv6, l'adresse compte par /56 : deux /64 du même /56 ensemble, un autre /56 à part", async () => {
    expect(cleAdresseDictee("2001:db8:aaaa:bb01::1")).toBe(cleAdresseDictee("2001:db8:aaaa:bbff:1::2"));
    expect(cleAdresseDictee("2001:db8:aaaa:bb01::1")).not.toBe(cleAdresseDictee("2001:db8:aaaa:bc01::1"));
    expect(cleAdresseDictee("192.0.2.1")).toBe("192.0.2.1");
    const meme = ["2001:db8:cccc:dd01::1", "2001:db8:cccc:dd02::1", "2001:db8:cccc:ddff::9"];
    for (const a of meme) expect((await depuisLaConsole((await inscrire()).jeton, await signes(a))).status).toBe(200);
    expect((await depuisLaConsole((await inscrire()).jeton, await signes("2001:db8:cccc:dd80::1"))).status).toBe(429);
    expect((await depuisLaConsole((await inscrire()).jeton, await signes("2001:db8:cccc:de00::1"))).status).toBe(200);
  });

  it("la forme d'une adresse", () => {
    expect(adresseValide("192.0.2.1")).toBe("192.0.2.1");
    expect(adresseValide(" 2001:DB8::1 ")).toBe("2001:db8::1");
    expect(adresseValide("::ffff:192.0.2.1")).toBe("::ffff:192.0.2.1");
    for (const v of [null, "", "256.0.0.1", "1.2.3.4.5", "1.2.3.4 5", "01.2.3.4", "2001:db8:::1", "2001:db8::zz", "a".repeat(46), "[2001:db8::1]"]) expect(adresseValide(v)).toBeNull();
  });
});

describe("les refus avant toute réservation", () => {
  it("sans clé : 503, même avec un corps faux ; rien réservé, le service jamais appelé", async () => {
    const t = await inscrire();
    const x = await demander(t.jeton, nouvelleAdresse(), {}, { DICTEE_CLE: undefined });
    expect(x.statut).toBe(503);
    expect(x.corps).toEqual({ erreur: "dictée indisponible", code: "sans_cle" });
    expect((await demander(t.jeton, nouvelleAdresse(), { secondes: "tout" }, { DICTEE_CLE: undefined })).statut).toBe(503);
    expect(await lignes(t.titulaire)).toHaveLength(0);
    expect(await journal()).toHaveLength(0);
  });

  it("sans session : 401", async () => {
    expect((await appel("/dictee/jeton", { corps: {}, adresse: nouvelleAdresse() })).statut).toBe(401);
    expect((await appel("/dictee/jeton", { corps: {}, jeton: "faux.jeton", adresse: nouvelleAdresse() })).statut).toBe(401);
    expect(await journal()).toHaveLength(0);
  });

  it("en ligne, sans adresse signée : 400, même avec l'adresse vue par Cloudflare ; rien réservé", async () => {
    // La fonction de la porte directement : en mode production, le moteur local ne sait pas joindre l'instance (sa juridiction).
    const t = await inscrire();
    const enLigne = { ...env, DICTEE_CLE: CLE, MODE: "production" } as typeof env;
    const avec = (entetes: Record<string, string>) => new Request("https://clone.megga.ai/dictee/jeton", { method: "POST", headers: { "cf-connecting-ip": nouvelleAdresse(), ...entetes } });
    const refus = { statut: 400, corps: { erreur: "requête refusée", code: "sans_adresse" } };
    expect(await dictee.jeton(enLigne, avec({}), t.titulaire, false, 300, LIBRE, async () => undefined)).toEqual(refus);
    expect(await dictee.jeton(enLigne, avec(await signes(nouvelleAdresse(), Date.now(), "une-autre-cle-de-la-console-de-32-caracteres")), t.titulaire, false, 300, LIBRE, async () => undefined)).toEqual(refus);
    expect(await lignes(t.titulaire)).toHaveLength(0);
    expect(await journal()).toHaveLength(0);
    // Signée par la console : le jeton.
    expect((await dictee.jeton(enLigne, avec(await signes(nouvelleAdresse())), t.titulaire, false, 300, LIBRE, async () => undefined)).statut).toBe(200);
  });

  it("un clone coupé par MEGGA, ou la coupure générale : 403, rien réservé", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE id = ?").bind(t.titulaire).run();
    expect((await demander(t.jeton, nouvelleAdresse())).corps).toEqual({ erreur: "dictée coupée", code: "coupe" });
    await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 0 WHERE id = ?").bind(t.titulaire).run();
    const g = await demander(t.jeton, nouvelleAdresse(), {}, { COUPURE_GENERALE: "1" });
    expect(g.statut).toBe(403);
    expect(await lignes(t.titulaire)).toHaveLength(0);
  });
});

describe("le service qui ne donne pas de jeton rend la réservation", () => {
  for (const [m, quoi] of [
    ["panne", "un statut 500"],
    ["sans-jeton", "une réponse sans jeton"],
    ["mauvais-jeton", "un jeton d'une autre forme"],
  ])
    it(`${quoi} : 502, la réservation rendue, rien du service dans la réponse`, async () => {
      const t = await inscrire();
      const adresse = nouvelleAdresse();
      await mode(m);
      const x = await demander(t.jeton, adresse);
      expect(x.statut).toBe(502);
      expect(x.corps).toEqual({ erreur: "dictée indisponible", code: "service" });
      expect(x.texte).not.toContain("secret-du-service");
      expect(x.texte).not.toContain(CLE);
      expect(await lignes(t.titulaire)).toHaveLength(0);
      expect(await parAdresse(adresse)).toBe(0);
      // Le service revenu : le compte a toutes ses secondes.
      await mode("jeton");
      expect((await demander(t.jeton, adresse)).corps.secondes).toBe(300);
    });

  it("au-delà du délai : abandonné, la réservation rendue", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await mode("lent");
    const r = new Request("https://clone.megga.ai/dictee/jeton", { method: "POST", headers: { "cf-connecting-ip": adresse } });
    const notes: number[] = [];
    const debut = Date.now();
    const x = await dictee.jeton({ ...env, DICTEE_CLE: CLE } as typeof env, r, t.titulaire, false, 300, LIBRE, async (s) => void notes.push(s), { delaiMs: 300 });
    expect(Date.now() - debut).toBeLessThan(2500);
    expect(x).toEqual({ statut: 502, corps: { erreur: "dictée indisponible", code: "service" } });
    expect(notes).toEqual([]);
    expect(await lignes(t.titulaire)).toHaveLength(0);
  });
});

describe("les pannes de l'annuaire et du relevé", () => {
  it("la réservation qui ne se rend pas : un journal, et 502 quand même", async () => {
    const t = await inscrire();
    await mode("panne");
    const vraie = env.ANNUAIRE;
    const annuaire = {
      batch: (l: D1PreparedStatement[]) => vraie.batch(l),
      prepare: (q: string) => (q.startsWith("DELETE FROM dictees") ? { bind: () => ({ run: async () => Promise.reject(new Error("panne")) }) } : vraie.prepare(q)),
    } as unknown as D1Database;
    const journaux = vi.spyOn(console, "log");
    const r = new Request("https://x/", { method: "POST", headers: { "cf-connecting-ip": nouvelleAdresse() } });
    const x = await dictee.jeton({ ...env, DICTEE_CLE: CLE, ANNUAIRE: annuaire } as typeof env, r, t.titulaire, false, 300, LIBRE, async () => undefined);
    expect(x).toEqual({ statut: 502, corps: { erreur: "dictée indisponible", code: "service" } });
    expect(journaux.mock.calls.map((c) => String(c[0]))).toContain(JSON.stringify({ porte: "dictee-rendu-en-panne", genre: "Error" }));
    journaux.mockRestore();
    // Restée comptée jusqu'à sa purge.
    expect(await lignes(t.titulaire)).toHaveLength(1);
  });

  it("le relevé en panne : le jeton est donné quand même", async () => {
    const t = await inscrire();
    const r = new Request("https://x/", { method: "POST", headers: { "cf-connecting-ip": nouvelleAdresse() } });
    const x = await dictee.jeton({ ...env, DICTEE_CLE: CLE } as typeof env, r, t.titulaire, false, 120, LIBRE, async () => Promise.reject(new Error("instance")));
    expect(x.statut).toBe(200);
    expect(x.corps).toMatchObject({ secondes: 120 });
  });
});

describe("ouverte sans abonnement", () => {
  it("un titulaire sans abonnement ni essai obtient son jeton", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET offre = 'aucune', statut = 'sans' WHERE id = ?").bind(t.titulaire).run();
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (o) => (o as unknown as { m: { poser(c: string, v: string): void } }).m.poser("offre", "aucune"));
    const x = await demander(t.jeton, nouvelleAdresse());
    expect(x.statut).toBe(200);
    expect(x.corps.secondes).toBe(300);
  });
});

describe("l'effacement et la purge", () => {
  it("effacer le compte détache ses dictées, qui restent comptées pour l'adresse", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await demander(t.jeton, adresse);
    expect((await appel("/compte", { jeton: t.jeton, methode: "DELETE" })).statut).toBe(200);
    expect(await lignes(t.titulaire)).toHaveLength(0);
    expect(await parAdresse(adresse)).toBe(1);
    // Comptées : l'adresse n'a plus que 600 s, deux comptes de plus l'épuisent.
    for (let i = 0; i < 2; i++) expect((await demander((await inscrire()).jeton, adresse)).statut).toBe(200);
    expect((await demander((await inscrire()).jeton, adresse)).statut).toBe(429);
  });

  it("effacé par la console : de même", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await demander(t.jeton, adresse);
    const r = await porte.fetch(
      new Request("https://clone.megga.ai/interne/effacer", {
        method: "POST",
        headers: { authorization: "Bearer jeton-de-la-console-des-essais-32-caracteres-au-moins" },
        body: JSON.stringify({ titulaire: t.titulaire }),
      }),
      env,
    );
    expect(r.status).toBe(200);
    expect(await lignes(t.titulaire)).toHaveLength(0);
    expect(await parAdresse(adresse)).toBe(1);
  });

  it("le cron de 3 h 17 purge ce qui a passé 24 heures, et garde le reste", async () => {
    const t = await inscrire();
    const adresse = await empreinte(nouvelleAdresse());
    const vieux = Date.now() - dictee.FENETRE_MS - 60_000;
    await env.ANNUAIRE.batch([
      env.ANNUAIRE.prepare("INSERT INTO dictees (titulaire, adresse, le, secondes) VALUES (?, ?, ?, 30)").bind(t.titulaire, adresse, vieux),
      env.ANNUAIRE.prepare("INSERT INTO dictees (titulaire, adresse, le, secondes) VALUES (NULL, ?, ?, 40)").bind(adresse, vieux),
      env.ANNUAIRE.prepare("INSERT INTO dictees (titulaire, adresse, le, secondes) VALUES (?, ?, ?, 50)").bind(t.titulaire, adresse, Date.now() - 3600_000),
    ]);
    const ctx = createExecutionContext();
    await porte.scheduled({ cron: CRON_VEILLE, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, ctx);
    await waitOnExecutionContext(ctx);
    const restent = await env.ANNUAIRE.prepare("SELECT secondes FROM dictees WHERE adresse = ?").bind(adresse).all<{ secondes: number }>();
    expect(restent.results.map((x) => x.secondes)).toEqual([50]);
  });
});
