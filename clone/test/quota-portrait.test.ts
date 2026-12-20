// Le quota des livrables du Portrait (src/porte/quota-portrait.ts, migrations/0013_portrait.sql), dans le vrai moteur : 2 par
// compte à vie puis refus ; 6 par adresse sur 24 heures, tous comptes ensemble, le septième refusé ; des demandes simultanées
// qui ne passent jamais un plafond ; le rendu ; l'e-mail changé ; l'effacement qui défait le lien sans rien rendre ; la purge
// du jour ; l'empreinte d'adresse. Puis la colonne agent des missions, sur une instance qui existe déjà.

import { createExecutionContext, env, runInDurableObject, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import porte from "../src/index";
import { cleAdresseDictee } from "../src/porte/dictee";
import { cleAdresse } from "../src/porte/debit";
import { instanceDe } from "../src/porte/instances";
import * as quota from "../src/porte/quota-portrait";
import { CRON_VEILLE } from "../src/porte/veille";
import { hmac } from "../src/titulaire/chiffrement";
import { INDEX, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";

type Json = Record<string, any>;

async function appel(chemin: string, o: { jeton?: string; corps?: unknown; methode?: string } = {}) {
  const r = await porte.fetch(
    new Request(`https://clone.megga.ai${chemin}`, {
      method: o.methode ?? (o.corps === undefined ? "GET" : "POST"),
      headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}) },
      body: o.corps === undefined ? undefined : JSON.stringify(o.corps),
    }),
    env,
  );
  const texte = await r.text();
  return { statut: r.status, corps: (texte ? JSON.parse(texte) : {}) as Json };
}

let n = 0;
/** Un titulaire neuf, et l'empreinte de son e-mail lue dans l'annuaire. */
async function inscrire(courriel = `portrait${++n}-${Date.now()}@exemple.fr`): Promise<{ titulaire: string; jeton: string; compte: string }> {
  const x = await appel("/inscription", { corps: { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } } });
  expect(x.statut).toBe(201);
  const compte = await env.ANNUAIRE.prepare("SELECT empreinte_courriel FROM titulaires WHERE id = ?").bind(x.corps.titulaire).first<string>("empreinte_courriel");
  return { ...(x.corps as { titulaire: string; jeton: string }), compte: compte! };
}

let ip = 0;
/** L'empreinte d'une adresse neuve : les essais ne se mêlent pas. */
const nouvelleAdresse = () => quota.empreinteAdressePortrait(env, `203.0.113.${++ip}`);
const reserver = (compte: string, adresse: string, maintenant = Date.now()) => quota.reserverLivrable(env, { compte, adresse, maintenant });
const lignes = (sql: string, ...v: unknown[]) => env.ANNUAIRE.prepare(sql).bind(...v).all<Json>().then((x) => x.results);

describe("les deux plafonds", () => {
  it("2 livrables par compte, à vie : le troisième est refusé, d'une autre adresse comme un autre jour", async () => {
    const t = await inscrire();
    const adresse = await nouvelleAdresse();
    expect(await reserver(t.compte, adresse)).toEqual({ id: expect.any(Number) });
    expect(await reserver(t.compte, adresse)).toEqual({ id: expect.any(Number) });
    expect(await reserver(t.compte, adresse)).toEqual({ refuse: "compte" });
    expect(await reserver(t.compte, await nouvelleAdresse())).toEqual({ refuse: "compte" });
    expect(await reserver(t.compte, await nouvelleAdresse(), Date.now() + 30 * 24 * 3600_000)).toEqual({ refuse: "compte" });
    expect(await lignes("SELECT titulaire, compte FROM portraits WHERE compte = ?", t.compte)).toEqual([
      { titulaire: t.titulaire, compte: t.compte },
      { titulaire: t.titulaire, compte: t.compte },
    ]);
  });

  it("6 livrables par adresse sur 24 heures, tous comptes ensemble : le septième est refusé, puis la fenêtre glisse", async () => {
    const adresse = await nouvelleAdresse();
    const debut = Date.now();
    const comptes = await Promise.all(Array.from({ length: 8 }, () => inscrire()));
    for (let i = 0; i < 6; i++) expect(await reserver(comptes[Math.floor(i / 2)].compte, adresse, debut + i * 60_000)).toEqual({ id: expect.any(Number) });
    expect(await reserver(comptes[6].compte, adresse, debut + 10 * 60_000)).toEqual({ refuse: "adresse" });
    // Une autre adresse passe pour le même compte : le refus était celui de l'adresse.
    expect(await reserver(comptes[6].compte, await nouvelleAdresse(), debut + 10 * 60_000)).toEqual({ id: expect.any(Number) });
    // Le compte plein et l'adresse pleine : le refus dit le compte, celui qui dure.
    expect(await reserver(comptes[0].compte, adresse, debut + 10 * 60_000)).toEqual({ refuse: "compte" });
    // Le premier livrable sort de la fenêtre 24 heures après : une place se libère, une seule.
    const apres = debut + quota.FENETRE_MS + 1;
    expect(await reserver(comptes[7].compte, adresse, apres)).toEqual({ id: expect.any(Number) });
    expect(await reserver(comptes[7].compte, adresse, apres)).toEqual({ refuse: "adresse" });
  });

  it("des demandes simultanées n'en passent jamais sept par adresse, ni trois par compte", async () => {
    const adresse = await nouvelleAdresse();
    const comptes = await Promise.all(Array.from({ length: 12 }, () => inscrire()));
    const x = await Promise.all(comptes.map((c) => reserver(c.compte, adresse)));
    expect(x.filter((r) => "id" in r)).toHaveLength(6);
    expect(x.filter((r) => "refuse" in r && r.refuse === "adresse")).toHaveLength(6);
    expect(Number(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM portraits WHERE adresse = ?").bind(adresse).first("n"))).toBe(6);

    const t = await inscrire();
    const adresses = await Promise.all(Array.from({ length: 10 }, () => nouvelleAdresse()));
    const y = await Promise.all(adresses.map((a) => reserver(t.compte, a)));
    expect(y.filter((r) => "id" in r)).toHaveLength(2);
    expect(y.filter((r) => "refuse" in r && r.refuse === "compte")).toHaveLength(8);
  });

  it("refuse une empreinte mal formée, sans rien écrire", async () => {
    const t = await inscrire();
    await expect(reserver(t.compte, "198.51.100.7")).rejects.toThrow(/empreinte/);
    await expect(reserver(`efface:${t.titulaire}`, await nouvelleAdresse())).rejects.toThrow(/empreinte/);
    expect(await lignes("SELECT id FROM portraits WHERE titulaire = ?", t.titulaire)).toEqual([]);
  });
});

describe("le rendu et l'e-mail changé", () => {
  it("un livrable rendu libère sa place au compte et à l'adresse ; rendu deux fois, rien de plus", async () => {
    const t = await inscrire();
    const adresse = await nouvelleAdresse();
    const a = await reserver(t.compte, adresse);
    await reserver(t.compte, adresse);
    expect(await reserver(t.compte, adresse)).toEqual({ refuse: "compte" });
    if (!("id" in a)) throw new Error("réservation attendue");
    await quota.rendreLivrable(env, a.id);
    await quota.rendreLivrable(env, a.id);
    const b = await reserver(t.compte, adresse);
    expect(b).toEqual({ id: expect.any(Number) });
    // Jamais le même numéro : un rendu en retard ne retire pas la ligne d'un autre livrable.
    expect((b as { id: number }).id).toBeGreaterThan(a.id);
    expect(await lignes("SELECT COUNT(*) AS n FROM portraits WHERE compte = ?", t.compte)).toEqual([{ n: 2 }]);
  });

  it("un e-mail changé garde les livrables déjà pris sous l'ancien", async () => {
    const t = await inscrire();
    await reserver(t.compte, await nouvelleAdresse());
    await reserver(t.compte, await nouvelleAdresse());
    const nouveau = await hmac("cle-annuaire-essai", `courriel:change-${Date.now()}@exemple.fr`);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET empreinte_courriel = ? WHERE id = ?").bind(nouveau, t.titulaire).run();
    expect(await reserver(nouveau, await nouvelleAdresse())).toEqual({ refuse: "compte" });
  });
});

describe("l'effacement", () => {
  it("effacer le compte défait le lien sans rien rendre : l'adresse reste comptée, le même e-mail retrouve ses 2 livrables pris", async () => {
    const courriel = `portrait-efface-${Date.now()}@exemple.fr`;
    const t = await inscrire(courriel);
    const adresse = await nouvelleAdresse();
    await reserver(t.compte, adresse);
    await reserver(t.compte, adresse);
    expect((await appel("/compte", { jeton: t.jeton, methode: "DELETE" })).statut).toBe(200);

    expect(await lignes("SELECT id FROM portraits WHERE titulaire = ?", t.titulaire)).toEqual([]);
    // Aucune ligne ne porte à la fois le compte et l'adresse.
    expect(await lignes("SELECT titulaire, adresse FROM portraits WHERE compte = ?", t.compte)).toEqual([
      { titulaire: null, adresse: null },
      { titulaire: null, adresse: null },
    ]);
    expect(await lignes("SELECT titulaire, compte FROM portraits WHERE adresse = ?", adresse)).toEqual([
      { titulaire: null, compte: null },
      { titulaire: null, compte: null },
    ]);
    // L'adresse a toujours ses 2 livrables comptés : 4 de plus la remplissent.
    for (let i = 0; i < 4; i++) expect(await reserver((await inscrire()).compte, adresse)).toEqual({ id: expect.any(Number) });
    expect(await reserver((await inscrire()).compte, adresse)).toEqual({ refuse: "adresse" });
    // Le compte recréé avec le même e-mail : la même empreinte, ses 2 livrables déjà pris.
    const revenu = await inscrire(courriel);
    expect(revenu.compte).toBe(t.compte);
    expect(await reserver(revenu.compte, await nouvelleAdresse())).toEqual({ refuse: "compte" });
  });

  it("dans le lot de l'effacement à douze mois, après l'empreinte remplacée : de même", async () => {
    const t = await inscrire();
    const adresse = await nouvelleAdresse();
    await reserver(t.compte, adresse);
    await env.ANNUAIRE.batch([
      env.ANNUAIRE.prepare("UPDATE titulaires SET empreinte_courriel = 'efface:' || id WHERE id = ?").bind(t.titulaire),
      ...quota.aEffacer(env, t.titulaire),
    ]);
    expect(await lignes("SELECT titulaire, compte, adresse FROM portraits WHERE compte = ? OR adresse = ? ORDER BY id", t.compte, adresse)).toEqual([
      { titulaire: null, compte: t.compte, adresse: null },
      { titulaire: null, compte: null, adresse },
    ]);
  });
});

describe("la purge du jour", () => {
  it("le cron de 3 h 17 retire les adresses de plus de 48 heures, garde le compte, et retire les parts d'adresse sans compte", async () => {
    const t = await inscrire();
    const adresse = await nouvelleAdresse();
    const vieux = Date.now() - quota.GARDE_ADRESSE_MS - 60_000;
    const recent = Date.now() - 30 * 3600_000;
    await env.ANNUAIRE.batch([
      env.ANNUAIRE.prepare("INSERT INTO portraits (titulaire, compte, adresse, le) VALUES (?, ?, ?, ?)").bind(t.titulaire, t.compte, adresse, vieux),
      env.ANNUAIRE.prepare("INSERT INTO portraits (titulaire, compte, adresse, le) VALUES (NULL, NULL, ?, ?)").bind(adresse, vieux),
      env.ANNUAIRE.prepare("INSERT INTO portraits (titulaire, compte, adresse, le) VALUES (NULL, NULL, ?, ?)").bind(adresse, recent),
      env.ANNUAIRE.prepare("INSERT INTO portraits (titulaire, compte, adresse, le) VALUES (?, ?, ?, ?)").bind(t.titulaire, t.compte, adresse, recent),
    ]);
    const ctx = createExecutionContext();
    await porte.scheduled({ cron: CRON_VEILLE, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(await lignes("SELECT compte, adresse, le FROM portraits WHERE compte = ? OR adresse = ? ORDER BY le, id", t.compte, adresse)).toEqual([
      { compte: t.compte, adresse: null, le: vieux },
      { compte: null, adresse, le: recent },
      { compte: t.compte, adresse, le: recent },
    ]);
    // La part du compte reste comptée après la purge.
    expect(await reserver(t.compte, await nouvelleAdresse())).toEqual({ refuse: "compte" });
  });
});

describe("l'empreinte d'adresse", () => {
  it("un préfixe à part du débit et de la dictée ; l'IPv6 par /56, comme la dictée", async () => {
    const e = await quota.empreinteAdressePortrait(env, "2001:db8:1:2:aaaa::1");
    expect(e).toMatch(/^[0-9a-f]{64}$/);
    // Deux /64 du même /56 : une seule empreinte. Un autre /56 : une autre.
    expect(await quota.empreinteAdressePortrait(env, "2001:db8:1:2:bbbb::9")).toBe(e);
    expect(await quota.empreinteAdressePortrait(env, "2001:db8:1:3::1")).toBe(e);
    expect(await quota.empreinteAdressePortrait(env, "2001:db8:1:ff::1")).toBe(e);
    expect(await quota.empreinteAdressePortrait(env, "2001:db8:1:100::1")).not.toBe(e);
    expect(e).not.toBe(await hmac("cle-annuaire-essai", `adresse:${cleAdresse("2001:db8:1:2:aaaa::1")}`));
    expect(e).not.toBe(await hmac("cle-annuaire-essai", `adresse:${cleAdresseDictee("2001:db8:1:2:aaaa::1")}`));
  });

  it("deux /64 du même /56 partagent le plafond de l'adresse ; deux /56 différents ne le partagent pas", async () => {
    const debut = Date.now();
    const comptes = await Promise.all(Array.from({ length: 5 }, () => inscrire()));
    const a = await quota.empreinteAdressePortrait(env, "2001:db8:aa:1::1");
    const b = await quota.empreinteAdressePortrait(env, "2001:db8:aa:2::1");
    for (let i = 0; i < 6; i++) expect(await reserver(comptes[Math.floor(i / 2)].compte, i % 2 ? b : a, debut + i)).toEqual({ id: expect.any(Number) });
    expect(await reserver(comptes[3].compte, b, debut + 10)).toEqual({ refuse: "adresse" });
    expect(await reserver(comptes[3].compte, await quota.empreinteAdressePortrait(env, "2001:db8:aa:100::1"), debut + 10)).toEqual({ id: expect.any(Number) });
  });
});

describe("la colonne agent des missions", () => {
  /** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
  const reveiller = (o: unknown, etat: DurableObjectState) => {
    etat.storage.sql.exec(SCHEMA);
    (o as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  };
  const colonnes = (etat: DurableObjectState) =>
    etat.storage.sql
      .exec("SELECT name FROM pragma_table_info('missions')")
      .toArray()
      .map((c) => c.name);

  it("une instance née en version 30 gagne la colonne, garde ses missions (agent NULL), et passe à la dernière version", async () => {
    const t = await inscrire();
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (o, etat) => {
      // La table d'avant : missions sans agent, en version 30.
      etat.storage.sql.exec("ALTER TABLE missions DROP COLUMN agent");
      etat.storage.sql.exec("INSERT INTO missions (description_c, domaine, etat, cree_le) VALUES ('x', 'administratif', 'proposee', 1)");
      etat.storage.sql.exec("UPDATE reglages SET valeur = '30' WHERE cle = 'schema'");
      expect(colonnes(etat)).not.toContain("agent");
      reveiller(o, etat);
      expect(colonnes(etat)).toContain("agent");
      expect(etat.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'schema'").one().valeur).toBe(String(VERSION_SCHEMA));
      expect(etat.storage.sql.exec("SELECT description_c, agent FROM missions").toArray()).toEqual([{ description_c: "x", agent: null }]);
      etat.storage.sql.exec("UPDATE missions SET agent = 1");
      // Rejouée au réveil suivant, rien ne change.
      reveiller(o, etat);
      expect(etat.storage.sql.exec("SELECT agent FROM missions").toArray()).toEqual([{ agent: 1 }]);
    });
  });

  it("pas encore née mais construite en version 30 : la colonne manquante dit sa version, et elle reste sans version", async () => {
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName(`pas-encore-nee-v30-${Date.now()}`));
    await runInDurableObject(vierge, async (o, etat) => {
      etat.storage.sql.exec("ALTER TABLE missions DROP COLUMN agent");
      (o as unknown as { migrer(): void }).migrer();
      expect(colonnes(etat)).toContain("agent");
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});
