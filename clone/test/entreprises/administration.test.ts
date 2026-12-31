// L'administration des entreprises (plan 26.E, E1) : ses fermetures d'abord, puis chaque geste, cassé au milieu et rejoué.

import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTES, instanceDe } from "../../entreprises/src/porte/routage";
import { administrer, OUVERTURE_EN_PRODUCTION } from "../../entreprises/src/porte/administration";
import { hmac } from "../../src/titulaire/chiffrement";
import DEPLOIEMENT from "../../../docs/clone-agent/15-deploiement.md?raw";
import { CORPS_ADMIN_DELAI_MS } from "../../entreprises/src/porte/http";
import { actesDe, admin, baseAutour, baseCassee, CONFIG, creee, dansInstance, enRoutage, environnement, etatDe, FauxDebit, HEURE, instance, instancesAutour, instancesCassees, MINUTE, neuf, requeteAdmin } from "./outils";
import { CLES_OPERATEURS, ENTREPRISES_ESSAI } from "./reglages";

afterEach(() => vi.restoreAllMocks());

describe("fermée, l'administration n'existe pas", () => {
  const ouverte = async (ADMINISTRATION: string | undefined, heure = HEURE) => {
    const debit = new FauxDebit();
    const e = await environnement({ ADMINISTRATION, DEBIT_ADMIN: debit });
    const r = await administrer(e, requeteAdmin("effacements"), () => heure);
    return { statut: r.status, debit: debit.cles.length };
  };

  it("fermée, absente, illisible, passée ou trop lointaine : 404, avant le débit et la clé", async () => {
    for (const reglage of [
      "fermee", undefined, "", "ouverte", "1", "2026-12-31", "2026-12-31T11:00Z", "2026-12-31T11:00:00", "2026-12-31T11:00:00+00:00", "2026-12-31T11:00:00.000Z", " 2026-12-31T11:00:00Z",
      "2026-12-31t11:00:00z", "2026-11-31T11:00:00Z", "2026-12-31T25:00:00Z", "2026-12-31T10:00:00Z", "2026-12-31T09:59:59Z", "2026-12-31T12:00:01Z", "2027-12-31T11:00:00Z",
    ])
      expect(await ouverte(reglage), String(reglage)).toEqual({ statut: 404, debit: 0 });
    expect(await ouverte("2026-12-31T12:00:00Z")).toEqual({ statut: 200, debit: 1 });
    expect(await ouverte("2026-12-31T10:00:01Z")).toEqual({ statut: 200, debit: 1 });
  });

  it("une date que JavaScript arrondirait ne s'ouvre pas au lendemain", async () => {
    expect(await ouverte("2027-02-30T00:30:00Z", Date.parse("2027-03-02T00:00:00Z"))).toEqual({ statut: 404, debit: 0 });
    expect(await ouverte("2026-12-31T24:00:00Z", Date.parse("2026-12-31T23:30:00Z"))).toEqual({ statut: 404, debit: 0 });
  });

  it("par le vrai Worker : la réponse d'une route inconnue, au signe près", async () => {
    const lire = async (chemin: string) => {
      const r = await env.ENTREPRISES_ESSAI.fetch(`https://entreprises.exemple${chemin}`, { method: "POST", headers: { authorization: `Bearer ${CLES_OPERATEURS["op-1"]}` }, body: "{}" });
      return { statut: r.status, entetes: [...r.headers].filter(([k]) => k !== "date"), corps: await r.text() };
    };
    const inconnue = await lire("/rien");
    expect(inconnue.statut).toBe(404);
    expect(await lire("/interne/admin/creer")).toEqual(inconnue);
    expect(await lire("/interne/admin/rien")).toEqual(inconnue);
  });
});

describe("ouverte, elle demande la clé d'un opérateur", () => {
  it("sans clé, avec une clé fausse, avec celles des titulaires : 401, rien d'écrit", async () => {
    const e = await environnement();
    const id = neuf();
    const corps = { entreprise: id, zone: "europe", config: CONFIG };
    const titulaire = await SELF.fetch("https://clone.megga.ai/inscription", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courriel: "ent-admin@exemple.fr", prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } }) });
    const { jeton } = (await titulaire.json()) as { jeton: string };
    expect(jeton).toBeTruthy();
    for (const cle of [null, "fausse", "op-1", env.CLE_ADMIN as string, env.CLE_CONSOLE as string, jeton]) expect((await admin(e, "creer", corps, { cle })).statut).toBe(401);
    for (const authorization of [CLES_OPERATEURS["op-1"], `Basic ${CLES_OPERATEURS["op-1"]}`, "Bearer ", `Bearer ${CLES_OPERATEURS["op-1"]} x`])
      expect((await administrer(e, requeteAdmin("creer", corps, null, { authorization }), () => HEURE)).status, authorization).toBe(401);
    expect(await etatDe(id)).toBeUndefined();
  });

  it("aucune clé posée, ou des lignes mal formées : personne n'entre", async () => {
    const bonne = (await environnement()).CLES_ADMIN_ENTREPRISES!.split(",")[0].split(":")[1];
    for (const CLES_ADMIN_ENTREPRISES of [undefined, "", ",", bonne, `:${bonne}`, `op 1:${bonne}`, `julien@exemple.fr:${bonne}`, `op-1:${bonne.toUpperCase()}`, `op-1:${bonne.slice(1)}`, `op-1:${bonne}0`, `op-1:${CLES_OPERATEURS["op-1"]}`])
      expect((await admin(await environnement({ CLES_ADMIN_ENTREPRISES }), "effacements")).statut, String(CLES_ADMIN_ENTREPRISES)).toBe(401);
    expect((await admin(await environnement({ CLES_ADMIN_ENTREPRISES: `mal formée, op-1:${bonne}` }), "effacements")).statut).toBe(200);
  });

  it("un opérateur retiré n'entre plus ; l'autre garde sa clé, et son nom sur ses actes", async () => {
    const e = await environnement();
    const id = await creee(e);
    const sansUn = { ...e, CLES_ADMIN_ENTREPRISES: e.CLES_ADMIN_ENTREPRISES!.split(",")[1] };
    expect((await admin(sansUn, "couper", { entreprise: id })).statut).toBe(401);
    expect((await admin(sansUn, "couper", { entreprise: id }, { cle: CLES_OPERATEURS["op-2"] })).statut).toBe(200);
    expect(await actesDe(id)).toEqual(["creer op-1", "couper op-2"]);
  });

  it("le débit par adresse passe avant la clé ; hors essai, sans adresse, rien ne passe", async () => {
    const e = await environnement({ DEBIT_ADMIN: new FauxDebit(1) });
    expect((await admin(e, "effacements", undefined, { cle: "fausse" })).statut).toBe(401);
    expect((await admin(e, "effacements")).statut).toBe(429);
    const debit = new FauxDebit();
    const sans = requeteAdmin("effacements");
    sans.headers.delete("cf-connecting-ip");
    expect((await administrer(await environnement({ MODE: "production", DEBIT_ADMIN: debit }), sans, () => HEURE)).status).toBe(400);
    expect(debit.cles).toEqual([]);
  });

  it("un corps trop grand, mal formé ou avec un champ de plus : refusé, et rien n'est écrit", async () => {
    const e = await environnement();
    const id = neuf();
    const lire = async (corps: string, entetes: Record<string, string> = {}) => (await administrer(e, requeteAdmin("creer", corps, undefined, entetes), () => HEURE)).status;
    expect(await lire(JSON.stringify({ entreprise: id, zone: "europe", config: CONFIG, bourre: "x".repeat(512 * 1024) }))).toBe(413);
    for (const corps of ["", "{", "[]", "null", '"a"', JSON.stringify({ entreprise: id, zone: "europe", config: CONFIG, garde_fous: [] })]) expect(await lire(corps), corps).toBe(400);
    for (const entreprise of [undefined, 3, "", "a", "-ab", "Acme", "acme sa", "ab\u0000cd", "a".repeat(64), { id }]) expect((await admin(e, "creer", { entreprise, zone: "europe", config: CONFIG })).statut).toBe(400);
    expect(await etatDe(id)).toBeUndefined();
    // Sans content-length, la lecture s'arrête d'elle-même à la borne.
    let lus = 0;
    const flux = new ReadableStream({ pull: (c) => (lus++ < 1000 ? c.enqueue(new Uint8Array(16 * 1024)) : c.close()) });
    const r = new Request("https://entreprises.exemple/interne/admin/creer", { method: "POST", headers: { authorization: `Bearer ${CLES_OPERATEURS["op-1"]}` }, body: flux });
    expect((await administrer(e, r, () => HEURE)).status).toBe(413);
    expect(lus).toBeLessThan(50);
  });

  it("un corps retenu : refusé après dix secondes, ou jugé à l'heure où il finit", async () => {
    const envoyer = (flux: ReadableStream) => new Request("https://entreprises.exemple/interne/admin/creer", { method: "POST", headers: { authorization: `Bearer ${CLES_OPERATEURS["op-1"]}` }, body: flux });
    const e = await environnement();
    const id = neuf();
    const corps = new TextEncoder().encode(JSON.stringify({ entreprise: id, zone: "europe", config: CONFIG }));
    // Le dernier octet arrive après l'heure de fermeture.
    let maintenant = HEURE;
    const tardif = new ReadableStream({ pull: (c) => { maintenant = Date.parse(e.ADMINISTRATION as string); c.enqueue(corps); c.close(); } }, { highWaterMark: 0 });
    expect((await administrer(e, envoyer(tardif), () => maintenant)).status).toBe(404);
    expect(await etatDe(id)).toBeUndefined();
    // Le dernier octet n'arrive jamais.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let lire = () => {};
      const lu = new Promise<void>((r) => (lire = r));
      const r = administrer(e, envoyer(new ReadableStream({ pull: () => (lire(), new Promise<void>(() => {})) }, { highWaterMark: 0 })), () => HEURE);
      await lu;
      await vi.advanceTimersByTimeAsync(CORPS_ADMIN_DELAI_MS);
      expect((await r).status).toBe(408);
    } finally {
      vi.useRealTimers();
    }
  });

  it("une route inconnue, ou la mauvaise méthode : 404", async () => {
    const e = await environnement();
    for (const [route, corps] of [["rien", {}], ["constructor", {}], ["creer", undefined], ["effacements", {}], ["canal", {}]] as const) expect((await admin(e, route, corps)).statut, route).toBe(404);
  });
});

describe("créer", () => {
  it("l'entreprise naît à l'essai ; rejouée, rien ne change, sauf un acte de plus", async () => {
    const e = await environnement();
    const id = neuf();
    const corps = { entreprise: id, zone: "europe", config: CONFIG };
    expect(await admin(e, "creer", corps)).toEqual({ statut: 200, corps: { entreprise: id, zone: "europe", etat: "essai" } });
    const avant = await dansInstance(e, id, "SELECT * FROM reglages ORDER BY cle");
    expect((await admin(e, "creer", corps)).statut).toBe(200);
    expect(await dansInstance(e, id, "SELECT * FROM reglages ORDER BY cle")).toEqual(avant);
    expect(await dansInstance(e, id, "SELECT version FROM config")).toEqual([{ version: 1 }]);
    expect(await actesDe(id)).toEqual(["creer op-1", "creer op-1"]);
  });

  it("cassée entre la base de routage et l'instance : l'instance refuse tout, puis la route rejouée termine", async () => {
    const id = neuf();
    const corps = { entreprise: id, zone: "europe", config: CONFIG };
    expect((await admin(await environnement({ ENTREPRISES: instancesCassees("creer") }), "creer", corps)).statut).toBe(503);
    const e = await environnement();
    expect((await etatDe(id)).etat).toBe("essai");
    for (const [route, plus] of [["ouvrir", {}], ["relancer", {}], ["emettre", { sens: "recu", portee: "site" }], ["emettre", { sens: "emis" }], ["retirer", { sens: "emis", version: 1 }]] as const)
      expect((await admin(e, route, { entreprise: id, ...plus })).statut, route).toBe(409);
    expect((await etatDe(id)).etat).toBe("essai");
    expect(await actesDe(id)).toEqual(["creer op-1"]);
    expect(await dansInstance(e, id, "SELECT cle FROM reglages")).toEqual([{ cle: "schema" }]);
    expect((await admin(e, "creer", corps)).statut).toBe(200);
    expect(await (await instance(e, id)).etat()).toEqual({ prete: true, coupee: false });
  });

  it("cassée avant la base de routage : rien n'est né ; réponse perdue après : rejouée sans effet", async () => {
    const id = neuf();
    const corps = { entreprise: id, zone: "europe", config: CONFIG };
    expect((await admin(await environnement({ ROUTAGE: baseCassee("INSERT INTO entreprises") }), "creer", corps)).statut).toBe(503);
    expect(await etatDe(id)).toBeUndefined();
    expect((await admin(await environnement({ ENTREPRISES: instancesCassees("creer", "apres") }), "creer", corps)).statut).toBe(503);
    expect((await admin(await environnement(), "creer", corps)).statut).toBe(200);
  });

  it("une autre zone, une autre configuration : refusées sans acte", async () => {
    const e = await environnement();
    const id = await creee(e);
    expect((await admin(e, "creer", { entreprise: id, zone: "etats-unis", config: CONFIG })).statut).toBe(409);
    expect((await admin(e, "creer", { entreprise: id, zone: "europe", config: { ...CONFIG, consignes: "Autre chose." } })).statut).toBe(409);
    expect(await actesDe(id)).toEqual(["creer op-1"]);
    expect((await enRoutage("SELECT zone FROM entreprises WHERE id = ?", id))[0].zone).toBe("europe");
  });

  it("une zone inconnue ou sans clé, une configuration fausse, la santé aux États-Unis : refusées avant toute écriture", async () => {
    const e = await environnement();
    const id = neuf();
    const creer = (env_: typeof e, zone: unknown, config: unknown) => admin(env_, "creer", { entreprise: id, zone, config });
    for (const zone of ["asie", "", undefined, "constructor"]) expect((await creer(e, zone, CONFIG)).statut).toBe(400);
    expect((await creer({ ...e, CLE_ZONE_ENTREPRISES_ETATS_UNIS: undefined }, "etats-unis", CONFIG)).statut).toBe(400);
    expect((await creer(e, "europe", { ...CONFIG, garde_fous: ["sante"] })).corps).toEqual({ erreur: "config.garde_fous : champ inconnu" });
    const sante = { ...CONFIG, metier: "healthcare-customer-service" };
    expect((await creer(e, "etats-unis", sante)).statut).toBe(400);
    expect(await etatDe(id)).toBeUndefined();
    expect((await creer(e, "europe", sante)).statut).toBe(200);
  });

  it("une création passée entre la lecture et l'écriture, dans une autre zone, l'emporte : une seule instance naît", async () => {
    const e = await environnement();
    const id = neuf();
    const creer = (env_: typeof e, zone: string) => admin(env_, "creer", { entreprise: id, zone, config: CONFIG });
    const croisee = baseAutour("INSERT INTO entreprises", async (f) => (await creer(e, "etats-unis"), f()));
    // Refusée sur la ligne relue, avant de joindre l'instance de la mauvaise juridiction (le moteur local n'en a qu'une).
    expect(await creer({ ...e, ROUTAGE: croisee }, "europe")).toEqual({ statut: 409, corps: { erreur: "entreprise déjà créée dans une autre zone" } });
    expect((await enRoutage("SELECT zone FROM entreprises WHERE id = ?", id))[0].zone).toBe("etats-unis");
    expect((await dansInstance(e, id, "SELECT valeur FROM reglages WHERE cle = 'zone'"))[0].valeur).toBe("etats-unis");
  });
});

describe("configurer", () => {
  const AUTRE = { ...CONFIG, consignes: "Répondre aux clients, en anglais aussi.", noms: { ...CONFIG.noms, equipe: ["Dominique"] } };
  const versions = (e: Awaited<ReturnType<typeof environnement>>, id: string) => dansInstance(e, id, "SELECT version, contenu_c FROM config ORDER BY version");

  it("remplace la configuration entière, une version de plus, chiffrée ; rejouée, elle n'en pose pas", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const configurer = (config: unknown) => admin(e, "configurer", { entreprise: id, config });
    expect(await configurer(AUTRE)).toEqual({ statut: 200, corps: { entreprise: id, version: 2, changee: true } });
    expect((await configurer(AUTRE)).corps).toEqual({ entreprise: id, version: 2, changee: false });
    const lignes = await versions(e, id);
    expect(lignes.map((l) => l.version)).toEqual([1, 2]);
    expect(JSON.stringify(lignes)).not.toMatch(/Dominique|anglais/);
    // C'est bien elle qui sert : « creer » compare à la configuration en service.
    const creer = (config: unknown) => admin(e, "creer", { entreprise: id, zone: "europe", config });
    expect((await creer(AUTRE)).statut).toBe(200);
    expect((await creer(CONFIG)).corps.erreur).toMatch(/configurer/);
    // Le retour à celle d'avant est une version de plus.
    expect((await configurer(CONFIG)).corps).toMatchObject({ version: 3, changee: true });
    expect((await creer(CONFIG)).statut).toBe(200);
    expect((await etatDe(id)).etat).toBe("ouvert");
    expect(await actesDe(id)).toEqual(["creer op-1", "ouvrir op-1", "configurer op-1", "configurer op-1", "creer op-1", "configurer op-1", "creer op-1"]);
  });

  it("coupée, l'entreprise se configure et reste coupée ; inconnue, effacée ou jamais finie, elle est refusée", async () => {
    const e = await environnement();
    const id = await creee(e);
    const configurer = (entreprise: string) => admin(e, "configurer", { entreprise, config: AUTRE });
    await admin(e, "couper", { entreprise: id });
    expect((await configurer(id)).corps.version).toBe(2);
    expect(await (await instance(e, id)).etat()).toEqual({ prete: true, coupee: true });
    await admin(e, "effacer", { entreprise: id });
    expect((await configurer(id)).statut).toBe(409);
    expect(await versions(e, id)).toHaveLength(2);
    expect((await configurer(neuf())).statut).toBe(404);
    const moitie = neuf();
    await admin({ ...e, ENTREPRISES: instancesCassees("creer") }, "creer", { entreprise: moitie, zone: "europe", config: CONFIG });
    expect((await configurer(moitie)).corps.erreur).toMatch(/création à finir/);
  });

  it("jugée comme à la création, pour la zone de l'entreprise ; refusée, elle ne change rien", async () => {
    const e = await environnement();
    const [europe, etats] = [await creee(e), neuf()];
    await admin(e, "creer", { entreprise: etats, zone: "etats-unis", config: CONFIG });
    const sante = { ...CONFIG, metier: "healthcare-customer-service" };
    expect((await admin(e, "configurer", { entreprise: etats, config: sante })).statut).toBe(400);
    expect((await admin(e, "configurer", { entreprise: europe, config: sante })).statut).toBe(200);
    expect((await admin(e, "configurer", { entreprise: etats, config: { ...CONFIG, garde_fous: [] } })).corps).toEqual({ erreur: "config.garde_fous : champ inconnu" });
    expect((await admin(e, "configurer", { entreprise: etats })).statut).toBe(400);
    expect((await admin(e, "configurer", { entreprise: etats, zone: "europe", config: CONFIG })).statut).toBe(400);
    expect(await versions(e, etats)).toHaveLength(1);
    expect(await actesDe(etats)).toEqual(["creer op-1"]);
  });

  it("cassée à chaque étape puis rejouée, elle finit avec une seule version de plus ; deux en parallèle se suivent", async () => {
    const e = await environnement();
    const id = await creee(e);
    const configurer = (env_: typeof e, config: unknown = AUTRE) => admin(env_, "configurer", { entreprise: id, config });
    expect((await configurer({ ...e, ENTREPRISES: instancesCassees("configurer") })).statut).toBe(503);
    expect(await versions(e, id)).toHaveLength(1);
    expect((await configurer({ ...e, ENTREPRISES: instancesCassees("configurer", "apres") })).statut).toBe(503);
    expect((await configurer({ ...e, ROUTAGE: baseCassee("INSERT INTO actes") })).statut).toBe(503);
    expect((await configurer(e)).corps).toMatchObject({ version: 2, changee: false });
    expect(await actesDe(id)).toEqual(["creer op-1", "configurer op-1"]);
    const deux = await Promise.all(["Un.", "Deux."].map((consignes) => configurer(e, { ...CONFIG, consignes })));
    expect(deux.map((r) => r.corps.version).sort()).toEqual([3, 4]);
  });

  it("un effacement passé pendant ce temps l'emporte : ni acte, ni configuration qui reste", async () => {
    const e = await environnement();
    const id = await creee(e);
    const croisee = instancesAutour("configurer", async (f) => {
      await admin(e, "couper", { entreprise: id });
      for (const heure of [HEURE, HEURE + MINUTE]) await admin(e, "effacer", { entreprise: id }, { heure });
      return f();
    });
    expect(await admin({ ...e, ENTREPRISES: croisee }, "configurer", { entreprise: id, config: AUTRE })).toEqual({ statut: 409, corps: { erreur: "entreprise effacée" } });
    expect((await (await instance(e, id)).etat()).prete).toBe(false);
    expect(await actesDe(id)).not.toContain("configurer op-1");
  });
});

describe("ouvrir, couper, relancer", () => {
  it("ouvrir est refusé en production, sans écriture, et la constante reste fausse jusqu'à E2b", async () => {
    expect(OUVERTURE_EN_PRODUCTION).toBe(false);
    const e = await environnement();
    const id = await creee(e);
    for (const MODE of ["production", "", "Essai", undefined as unknown as string]) expect((await admin({ ...e, MODE }, "ouvrir", { entreprise: id })).statut).toBe(403);
    expect((await etatDe(id)).etat).toBe("essai");
    expect(await actesDe(id)).toEqual(["creer op-1"]);
  });

  it("ouvrir se rejoue ; coupée ou effacée, l'entreprise ne s'ouvre pas", async () => {
    const e = await environnement();
    const id = await creee(e);
    for (let n = 0; n < 2; n++) expect(await admin(e, "ouvrir", { entreprise: id })).toEqual({ statut: 200, corps: { entreprise: id, etat: "ouvert" } });
    await admin(e, "couper", { entreprise: id });
    expect((await admin(e, "ouvrir", { entreprise: id })).statut).toBe(409);
    await admin(e, "effacer", { entreprise: id });
    for (const route of ["ouvrir", "couper", "relancer", "creer"]) expect((await admin(e, route, { entreprise: id, ...(route === "creer" ? { zone: "europe", config: CONFIG } : {}) })).statut, route).toBe(409);
    expect((await admin(e, "ouvrir", { entreprise: neuf() })).statut).toBe(404);
  });

  it("couper puis relancer rend l'état d'avant, et chacun se rejoue", async () => {
    const e = await environnement();
    for (const ouverte of [false, true]) {
      const id = await creee(e, { ouverte });
      const avant = ouverte ? "ouvert" : "essai";
      for (let n = 0; n < 2; n++) expect((await admin(e, "couper", { entreprise: id })).corps.etat).toBe("coupe");
      expect(await etatDe(id)).toMatchObject({ etat: "coupe", avant });
      expect((await (await instance(e, id)).etat()).coupee).toBe(true);
      expect((await admin(e, "creer", { entreprise: id, zone: "europe", config: CONFIG })).statut).toBe(409);
      for (let n = 0; n < 2; n++) expect((await admin(e, "relancer", { entreprise: id })).corps.etat).toBe(avant);
      expect((await (await instance(e, id)).etat()).coupee).toBe(false);
    }
  });

  it("couper cassé avant la base de routage : l'instance tient déjà la coupure, et la route rejouée finit", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    expect((await admin({ ...e, ROUTAGE: baseCassee("SET avant = etat") }, "couper", { entreprise: id })).statut).toBe(503);
    expect((await etatDe(id)).etat).toBe("ouvert");
    expect((await (await instance(e, id)).etat()).coupee).toBe(true);
    expect((await admin(e, "couper", { entreprise: id })).statut).toBe(200);
    expect((await etatDe(id)).etat).toBe("coupe");
  });

  it("couper cassé dès l'instance : la base de routage n'a pas bougé", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    expect((await admin({ ...e, ENTREPRISES: instancesCassees("couper") }, "couper", { entreprise: id })).statut).toBe(503);
    expect((await etatDe(id)).etat).toBe("ouvert");
  });

  it("relancer cassé avant l'instance : elle reste coupée, ne s'ouvre pas, et la route rejouée la relance", async () => {
    const e = await environnement();
    const id = await creee(e);
    await admin(e, "couper", { entreprise: id });
    expect((await admin({ ...e, ENTREPRISES: instancesCassees("relancer") }, "relancer", { entreprise: id })).statut).toBe(503);
    expect((await etatDe(id)).etat).toBe("essai");
    expect((await (await instance(e, id)).etat()).coupee).toBe(true);
    expect((await admin(e, "ouvrir", { entreprise: id })).statut).toBe(409);
    expect((await admin(e, "relancer", { entreprise: id })).statut).toBe(200);
    expect((await (await instance(e, id)).etat()).coupee).toBe(false);
  });

  it("une entreprise coupée avant la fin de sa création naît coupée, et la relance l'ouvre", async () => {
    const id = neuf();
    const corps = { entreprise: id, zone: "europe", config: CONFIG };
    await admin(await environnement({ ENTREPRISES: instancesCassees("creer") }), "creer", corps);
    const e = await environnement();
    expect((await admin(e, "couper", { entreprise: id })).statut).toBe(200);
    expect((await admin(e, "relancer", { entreprise: id })).statut).toBe(409);
    expect((await admin(e, "creer", corps)).corps.etat).toBe("coupe");
    expect(await (await instance(e, id)).etat()).toEqual({ prete: true, coupee: true });
    expect((await admin(e, "relancer", { entreprise: id })).corps.etat).toBe("essai");
  });

  it("une coupure tombée au milieu d'une relance, d'une création ou d'une autre coupure l'emporte", async () => {
    const e = await environnement();
    const coupee = async (id: string) => {
      expect((await etatDe(id)).etat).toBe("coupe");
      expect(await (await instance(e, id)).etat()).toEqual({ prete: true, coupee: true });
    };
    // La relance a rouvert la base de routage, la coupure passe en entier, puis la relance lève la marque de l'instance.
    const a = await creee(e, { ouverte: true });
    await admin(e, "couper", { entreprise: a });
    await admin({ ...e, ENTREPRISES: instancesAutour("relancer", async (f) => (await admin(e, "couper", { entreprise: a }), f())) }, "relancer", { entreprise: a });
    await coupee(a);
    // La coupure a marqué l'instance, une relance passe en entier, puis la coupure écrit la base de routage.
    const b = await creee(e, { ouverte: true });
    await admin({ ...e, ENTREPRISES: instancesAutour("couper", async (f) => { const r = await f(); await admin(e, "relancer", { entreprise: b }); return r; }) }, "couper", { entreprise: b });
    await coupee(b);
    // La ligne est écrite, la coupure passe sur une instance pas encore prête, puis l'instance naît.
    const c = neuf();
    await admin({ ...e, ENTREPRISES: instancesAutour("creer", async (f) => (await admin(e, "couper", { entreprise: c }), f())) }, "creer", { entreprise: c, zone: "europe", config: CONFIG });
    await coupee(c);
  });

  it("une création ou une relance croisée par une coupure, puis cassée, laisse l'instance coupée", async () => {
    const e = await environnement();
    // La coupure passe sur une instance pas encore née ; elle naît, et la réponse se perd.
    const a = neuf();
    const corps = { entreprise: a, zone: "europe", config: CONFIG };
    const naissance = instancesAutour("creer", async (f) => { await admin(e, "couper", { entreprise: a }); await f(); throw new Error("perdue"); });
    expect((await admin({ ...e, ENTREPRISES: naissance }, "creer", corps)).statut).toBe(503);
    expect(await (await instance(e, a)).etat()).toEqual({ prete: true, coupee: true });
    expect((await admin(e, "creer", corps)).corps).toEqual({ erreur: "entreprise coupée" });
    expect((await admin(e, "relancer", { entreprise: a })).corps.etat).toBe("essai");
    expect((await (await instance(e, a)).etat()).coupee).toBe(false);
    // La coupure passe en entier, la relance lève la marque, et sa réponse se perd.
    const b = await creee(e, { ouverte: true });
    await admin(e, "couper", { entreprise: b });
    const relance = instancesAutour("relancer", async (f) => { await admin(e, "couper", { entreprise: b }); await f(); throw new Error("perdue"); });
    expect((await admin({ ...e, ENTREPRISES: relance }, "relancer", { entreprise: b })).statut).toBe(503);
    expect((await etatDe(b)).etat).toBe("coupe");
    expect((await (await instance(e, b)).etat()).coupee).toBe(true);
  });

  it("une création cassée après la naissance se finit en la rejouant", async () => {
    const e = await environnement();
    const id = neuf();
    const corps = { entreprise: id, zone: "europe", config: CONFIG };
    expect((await admin({ ...e, ENTREPRISES: instancesCassees("creer", "apres") }, "creer", corps)).statut).toBe(503);
    expect((await (await instance(e, id)).etat()).coupee).toBe(true);
    expect((await admin(e, "creer", corps)).corps.etat).toBe("essai");
    expect((await (await instance(e, id)).etat()).coupee).toBe(false);
  });

  it("une relance passée pendant la fin d'une coupure l'emporte : la réponse, la base de routage et l'instance disent la même chose", async () => {
    const e = await environnement();
    const id = await creee(e, { ouverte: true });
    const relance = baseAutour("SET avant = etat", async (f) => { const r = await f(); await admin(e, "relancer", { entreprise: id }); return r; });
    expect((await admin({ ...e, ROUTAGE: relance }, "couper", { entreprise: id })).corps.etat).toBe("ouvert");
    expect((await etatDe(id)).etat).toBe("ouvert");
    expect(await (await instance(e, id)).etat()).toEqual({ prete: true, coupee: false });
  });
});

describe("émettre et retirer", () => {
  const recu = { sens: "recu", portee: "site" } as const;

  it("le sens reçu rend une fois sa clé et son secret ; aucun des deux ne se retrouve dans une base", async () => {
    const e = await environnement();
    const id = await creee(e);
    const { statut, corps } = await admin(e, "emettre", { entreprise: id, ...recu });
    expect(statut).toBe(200);
    expect(Object.keys(corps).sort()).toEqual(["cle", "secret", "version"]);
    expect(corps.version).toBe(1);
    expect(corps.cle).toMatch(/^mge_[A-Za-z0-9_-]{43}$/);
    expect(corps.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const bases = JSON.stringify([await enRoutage("SELECT * FROM cles WHERE entreprise = ?", id), await dansInstance(e, id, "SELECT * FROM cles_echange"), await dansInstance(e, id, "SELECT * FROM reglages")]);
    expect(bases).not.toContain(corps.cle);
    expect(bases).not.toContain(corps.cle.slice(4));
    expect(bases).not.toContain(corps.secret);
    expect(await dansInstance(e, id, "SELECT sens, portee, version, cle_c FROM cles_echange")).toEqual([{ sens: "recu", portee: "site", version: 1, cle_c: null }]);
    expect(await actesDe(id)).toEqual(["creer op-1", "emettre op-1 site"]);
  });

  it("deux versions par portée, la troisième refusée avec les actives ; une autre portée a les siennes", async () => {
    const e = await environnement();
    const id = await creee(e);
    const emettre = (portee = "site") => admin(e, "emettre", { entreprise: id, sens: "recu", portee });
    expect([(await emettre()).corps.version, (await emettre()).corps.version]).toEqual([1, 2]);
    expect(await emettre()).toMatchObject({ statut: 409, corps: { actives: [1, 2] } });
    expect((await emettre("export")).corps.version).toBe(1);
    const actes = await actesDe(id);
    expect((await admin(e, "retirer", { entreprise: id, ...recu, version: 1 })).statut).toBe(200);
    expect((await emettre()).corps.version).toBe(3);
    // Un numéro retiré ne ressert pas, même le plus haut.
    await admin(e, "retirer", { entreprise: id, ...recu, version: 3 });
    expect((await emettre()).corps.version).toBe(4);
    expect(await actesDe(id)).toEqual([...actes, "retirer op-1 site", "emettre op-1 site", "retirer op-1 site", "emettre op-1 site"]);
  });

  it("le sens émis garde ses deux valeurs chiffrées, sans portée, deux versions au plus, un numéro jamais resservi", async () => {
    const e = await environnement();
    const id = await creee(e);
    const emettre = () => admin(e, "emettre", { entreprise: id, sens: "emis" });
    const premiere = (await emettre()).corps;
    expect(premiere).toEqual({ version: 1, cle: expect.stringMatching(/^mge_/), secret: expect.any(String) });
    const lignes = await dansInstance(e, id, "SELECT * FROM cles_echange");
    expect(lignes).toEqual([expect.objectContaining({ sens: "emis", portee: "", version: 1, secret_c: expect.stringMatching(/^c1\./), cle_c: expect.stringMatching(/^c1\./) })]);
    expect(await enRoutage("SELECT * FROM cles WHERE entreprise = ?", id)).toEqual([]);
    expect((await emettre()).corps.version).toBe(2);
    expect(await emettre()).toMatchObject({ statut: 409, corps: { actives: [2, 1] } });
    for (let n = 0; n < 2; n++) expect((await admin(e, "retirer", { entreprise: id, sens: "emis", version: 2 })).statut).toBe(200);
    expect((await emettre()).corps.version).toBe(3);
    expect((await admin(e, "retirer", { entreprise: id, sens: "emis", version: 4 })).statut).toBe(404);
    expect(await actesDe(id)).toEqual(["creer op-1", "emettre op-1", "emettre op-1", "retirer op-1", "retirer op-1", "emettre op-1"]);
  });

  it("une émission cassée entre l'instance et la base de routage : sa version compte une minute, puis la suivante la retire", async () => {
    const e = await environnement();
    const id = await creee(e);
    const emettre = (env_ = e, heure = HEURE) => admin(env_, "emettre", { entreprise: id, ...recu }, { heure });
    expect((await emettre()).corps.version).toBe(1);
    expect((await emettre({ ...e, ROUTAGE: baseCassee("INSERT INTO cles") })).statut).toBe(503);
    expect((await enRoutage("SELECT version FROM cles WHERE entreprise = ?", id)).map((x) => x.version)).toEqual([1]);
    const trop = await emettre(e, HEURE + MINUTE);
    expect(trop).toMatchObject({ statut: 409, corps: { actives: [1] } });
    expect(trop.corps.erreur).toMatch(/minute/);
    expect((await dansInstance(e, id, "SELECT version FROM cles_echange ORDER BY version")).map((x) => x.version)).toEqual([1, 2]);
    expect((await emettre(e, HEURE + MINUTE + 1)).corps.version).toBe(3);
    expect((await dansInstance(e, id, "SELECT version FROM cles_echange ORDER BY version")).map((x) => x.version)).toEqual([1, 3]);
    expect((await admin(e, "retirer", { entreprise: id, ...recu, version: 2 })).statut).toBe(404);
  });

  it("une émission trop lente : sa clé n'est ni rendue ni gardée, qu'une autre ait déjà pris son secret pour orphelin ou non", async () => {
    const e = await environnement();
    for (const croisee of [true, false]) {
      const id = await creee(e);
      let maintenant = HEURE;
      const lente = baseAutour("INSERT INTO cles", async (f) => {
        if (croisee) expect((await admin(e, "emettre", { entreprise: id, ...recu }, { heure: HEURE + MINUTE + 1 })).corps.version).toBe(2);
        maintenant += croisee ? MINUTE + 1 : MINUTE / 2 + 1;
        return f();
      });
      const r = await admin({ ...e, ROUTAGE: lente }, "emettre", { entreprise: id, ...recu }, { heure: () => maintenant });
      expect(r).toEqual({ statut: 409, corps: { erreur: "émission trop lente, version retirée : recommencer" } });
      const gardees = croisee ? [2] : [];
      expect((await enRoutage("SELECT version FROM cles WHERE entreprise = ? AND retiree_le IS NULL", id)).map((x) => x.version)).toEqual(gardees);
      expect((await dansInstance(e, id, "SELECT version FROM cles_echange")).map((x) => x.version)).toEqual(gardees);
      expect((await actesDe(id)).slice(-2)).toEqual(["emettre op-1 site", "retirer op-1 site"]);
    }
  });

  it("les clés émises par un opérateur retiré se retrouvent par les requêtes de la documentation", async () => {
    const e = await environnement();
    const id = await creee(e);
    for (const cle of [CLES_OPERATEURS["op-1"], CLES_OPERATEURS["op-2"]]) await admin(e, "emettre", { entreprise: id, ...recu }, { cle, heure: cle === CLES_OPERATEURS["op-1"] ? HEURE : HEURE + 1 });
    await admin(e, "emettre", { entreprise: id, sens: "emis" });
    const requetes = [...DEPLOIEMENT.matchAll(/--command "(SELECT [^"]*operateur = 'op-1'[^"]*)"/g)].map((m) => m[1]);
    expect(requetes).toHaveLength(2);
    expect((await enRoutage(requetes[0])).filter((l) => l.entreprise === id)).toEqual([{ entreprise: id, portee: "site", version: 1 }]);
    expect((await enRoutage(requetes[1])).filter((l) => l.entreprise === id)).toEqual([{ entreprise: id }]);
  });

  it("un effacement passé pendant une émission : ni clé, ni acte, dans les deux sens", async () => {
    const e = await environnement();
    const effacer = async (id: string) => { await admin(e, "couper", { entreprise: id }); await admin(e, "effacer", { entreprise: id }); };
    const [a, b] = [await creee(e), await creee(e)];
    expect((await admin({ ...e, ROUTAGE: baseAutour("INSERT INTO cles", async (f) => (await effacer(a), f())) }, "emettre", { entreprise: a, ...recu })).statut).toBe(409);
    expect((await admin({ ...e, ENTREPRISES: instancesAutour("emettreEmis", async (f) => (await effacer(b), f())) }, "emettre", { entreprise: b, sens: "emis" })).statut).toBe(409);
    expect(await enRoutage("SELECT 1 FROM cles WHERE entreprise = ?", a)).toEqual([]);
    for (const id of [a, b]) expect(await actesDe(id)).toEqual(["creer op-1", "couper op-1", "effacer op-1"]);
  });

  it("deux émissions en parallèle, une place : une seule aboutit, et les deux bases disent la même chose", async () => {
    const e = await environnement();
    const id = await creee(e);
    await admin(e, "emettre", { entreprise: id, ...recu });
    const r = await Promise.all([1, 2, 3].map(() => admin(e, "emettre", { entreprise: id, ...recu })));
    expect(r.map((x) => x.statut).sort()).toEqual([200, 409, 409]);
    const versions = (l: Record<string, unknown>[]) => l.map((x) => x.version);
    expect(versions(await dansInstance(e, id, "SELECT version FROM cles_echange ORDER BY version"))).toEqual(versions(await enRoutage("SELECT version FROM cles WHERE entreprise = ? ORDER BY version", id)));
  });

  it("un retrait cassé avant l'instance : la porte refuse déjà la clé, et la route rejouée efface le secret", async () => {
    const e = await environnement();
    const id = await creee(e);
    await admin(e, "emettre", { entreprise: id, ...recu });
    const corps = { entreprise: id, ...recu, version: 1 };
    expect((await admin({ ...e, ENTREPRISES: instancesCassees("retirer") }, "retirer", corps)).statut).toBe(503);
    expect((await enRoutage("SELECT retiree_le FROM cles WHERE entreprise = ?", id))[0].retiree_le).toBe(HEURE);
    expect(await dansInstance(e, id, "SELECT version FROM cles_echange")).toHaveLength(1);
    expect((await admin(e, "retirer", corps, { heure: HEURE + 5 })).statut).toBe(200);
    expect(await dansInstance(e, id, "SELECT version FROM cles_echange")).toHaveLength(0);
    // L'heure du retrait reste celle du premier passage.
    expect((await enRoutage("SELECT retiree_le FROM cles WHERE entreprise = ?", id))[0].retiree_le).toBe(HEURE);
  });

  it("un sens, une portée ou une version hors de la liste : refusés ; une entreprise à l'essai ou coupée en émet, une effacée non", async () => {
    const e = await environnement();
    const id = await creee(e);
    for (const plus of [{}, { sens: "les_deux" }, { sens: "recu" }, { sens: "recu", portee: "tout" }, { sens: "recu", portee: "" }, { sens: "emis", portee: "site" }, { sens: "emis", portee: "" }])
      expect((await admin(e, "emettre", { entreprise: id, ...plus })).statut, JSON.stringify(plus)).toBe(400);
    for (const version of [undefined, 0, -1, 1.5, "1"]) expect((await admin(e, "retirer", { entreprise: id, ...recu, version })).statut).toBe(400);
    expect((await admin(e, "retirer", { entreprise: id, ...recu, version: 1 })).statut).toBe(404);
    await admin(e, "couper", { entreprise: id });
    expect((await admin(e, "emettre", { entreprise: id, ...recu })).statut).toBe(200);
    await admin(e, "effacer", { entreprise: id });
    expect((await admin(e, "emettre", { entreprise: id, ...recu })).statut).toBe(409);
    expect((await admin(e, "retirer", { entreprise: id, ...recu, version: 1 })).statut).toBe(409);
  });
});

describe("les empreintes et les actes", () => {
  it("trois empreintes différentes, dont la route ne rend que deux ; celle de l'instance vient d'une autre clé", async () => {
    const e = await environnement();
    const id = await creee(e);
    const { corps } = await admin(e, "empreintes", { entreprise: id });
    const nom = await hmac(ENTREPRISES_ESSAI.CLE_ANNUAIRE_ENTREPRISES, `instance:${id}`);
    expect(Object.keys(corps).sort()).toEqual(["passerelle", "relais"]);
    expect(new Set([corps.passerelle, corps.relais, nom]).size).toBe(3);
    // L'instance porte bien ce nom ; la clé des empreintes peut tourner sans la perdre.
    expect((await instanceDe({ ...e, CLE_EMPREINTES_ENTREPRISES: "une-autre-cle" }, id, "europe")).id.equals(env.INSTANCES_ENTREPRISES_ESSAI.idFromName(nom))).toBe(true);
    const tournee = (await admin({ ...e, CLE_EMPREINTES_ENTREPRISES: "une-autre-cle" }, "empreintes", { entreprise: id })).corps;
    expect(tournee.passerelle).not.toBe(corps.passerelle);
    expect((await admin(e, "empreintes", { entreprise: neuf() })).statut).toBe(404);
    expect(await actesDe(id)).toEqual(["creer op-1", "empreintes op-1", "empreintes op-1"]);
  });

  it("chaque acte a la forme que la base admet", () => {
    for (const a of ACTES) expect(a).toMatch(/^[a-z_]{1,40}$/);
  });

  it("le journal de la console ne dit ni clé, ni secret, ni identifiant, ni texte", async () => {
    const lignes: string[] = [];
    vi.spyOn(console, "log").mockImplementation((x: unknown) => void lignes.push(String(x)));
    const e = await environnement();
    const id = await creee(e);
    const { corps } = await admin(e, "emettre", { entreprise: id, ...{ sens: "recu", portee: "equipe" } });
    await admin({ ...e, ROUTAGE: baseCassee("INSERT INTO cles") }, "emettre", { entreprise: id, sens: "recu", portee: "site" });
    expect(lignes).toEqual([JSON.stringify({ porte: "administration-en-panne", route: "emettre", erreur: "Error" })]);
    expect(lignes.join()).not.toContain(corps.cle);
  });
});
