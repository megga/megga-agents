// L'export d'une entreprise (plan 26.E, E4) : ses tables page par page, textes et identifiants en clair, jamais une empreinte ; son
// compte du jour et son signal, écrits avec la lecture qui commence.

import { describe, expect, it } from "vitest";
import { PAGE_LIGNES, PAGE_OCTETS, TABLES_EXPORT } from "../../entreprises/src/entreprise/export";
import { aRepondre, type Equipe, equipe, HEURE_MS, rang, servi } from "./equipe";
import { admin, type Json } from "./outils";
import { TEXTES } from "./tours";

const page = (q: Equipe, table: string, depuis?: Json) => q.appeler("/v1/export", { table, ...(depuis && { rang: depuis }) });
/** Les signaux d'export, leurs détails en clair. */
const signales = async (q: Equipe): Promise<Json[]> =>
  Promise.all((await q.sql("SELECT id, etat, essais, prochain_le, cree_le, donnees_c FROM signaux WHERE genre = 'export_commence' ORDER BY id")).map(async ({ donnees_c, ...s }) => ({ ...s, ...JSON.parse(await q.i.essaiClair(donnees_c, `signaux:${s.id}:donnees`)) })));
/** Les départs comptés dans le jour, et ceux que disent les signaux. */
const commences = async (q: Equipe) => [await q.compteur("export"), (await signales(q)).reduce((n, s) => n + s.nombre, 0)];
/** Trois pages de passages. */
const TROIS_PAGES = 2 * PAGE_LIGNES + 5;
const remplir = (q: Equipe, n = TROIS_PAGES) => q.sql(`WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${n}) INSERT INTO passages (conversation, de, vers, raison, le) SELECT 1, 'agent', 'humain', 'equipe', i FROM s`);

describe("l'export", () => {
  it("rend chaque table en clair, sans empreinte ni colonne chiffrée", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Je vous appelle." });
    await q.ecrire("stop", personne);
    await q.sql("UPDATE personnes SET nom_c = ?", await q.i.essaiSceller("Dominique", `personnes:essai:${(await q.sql("SELECT identifiant_e FROM personnes"))[0].identifiant_e}:nom`));
    await q.sql("UPDATE conversations SET detectes_c = 'c'");
    await q.sql("INSERT INTO appels_gestes (tour, geste, le, duree_ms, issue) VALUES (1, 'lire_prix', 1, 5, 'rendu')");
    await q.sql("INSERT INTO envois_programmes (cle, empreinte, personne, compte, modele, langue, variables_c, quand, jusqu_a, recu_le) VALUES ('rappel-1', ?, 1, '1001', 'rappel', 'fr', ?, 1, 2, 1)", "a".repeat(64), await q.i.essaiSceller('["demain"]', "envois_programmes:rappel-1:variables"));
    const pages: Record<string, Json> = {};
    for (const table of TABLES_EXPORT) {
      const r = await page(q, table);
      expect([r.statut, r.corps.table, r.corps.fin], table).toEqual([200, table, true]);
      pages[table] = r.corps;
    }
    expect(Object.keys(pages).sort()).toEqual(["appels_gestes", "conversations", "envois_programmes", "messages", "passages", "personnes", "signaux", "stops", "tours"]);
    expect(pages.personnes.lignes).toEqual([{ id: 1, canal: "essai", identifiant: personne, nom: "Dominique", role: "visiteur", langue: null, cree_le: expect.any(Number), vu_le: null }]);
    expect(pages.messages.lignes.map((l: Json) => l.texte)).toEqual(["urgence", TEXTES.mention, TEXTES.alerte, "Je vous appelle.", "stop"]);
    expect(pages.messages.lignes[3]).toMatchObject({ id: 4, conversation: 1, sens: "sortant", auteur: "humain", auteur_ref: "camille", le: q.heure });
    expect([pages.conversations.lignes[0], pages.passages.lignes.length, pages.tours.lignes[0], pages.appels_gestes.lignes[0]]).toMatchObject([{ id: 1, personne: 1, etat: "humain", main_par: "camille" }, 2, { id: 1, issue: "alerte" }, { tour: 1, geste: "lire_prix" }]);
    expect([pages.stops.lignes[0], pages.envois_programmes.lignes[0]]).toMatchObject([{ canal: "essai", personne: 1, source: "personne", leve_le: null }, { cle: "rappel-1", variables: '["demain"]' }]);
    expect(pages.signaux.lignes.map((l: Json) => l.genre).slice(0, 3)).toEqual(["main_a_prendre", "stop_pose", "message_recu"]);
    expect(pages.signaux.lignes[0]).toMatchObject({ etat: "remis", donnees: { canal: "essai", personne, raison: "alerte" } });
    for (const [table, p] of Object.entries(pages)) {
      const champs = p.lignes.flatMap((l: Json) => Object.keys(l)) as string[];
      expect(champs.filter((c) => /_[ce]$|empreinte|detectes/.test(c)), table).toEqual([]);
      expect(JSON.stringify(p), table).not.toMatch(/[0-9a-f]{64}/);
    }
  });

  it("une table hors de la liste, ou un champ de plus : 400 ; ni les effacements ni les clés ne sortent", async () => {
    const q = await equipe();
    for (const table of ["effacements", "cles_echange", "reglages", "config", "toString", 7]) expect(await q.appeler("/v1/export", { table })).toMatchObject({ statut: 400, corps: { motif: "table" } });
    expect(await q.appeler("/v1/export", { table: "messages", tout: true })).toMatchObject({ statut: 400, corps: { motif: "champs" } });
    expect(await commences(q)).toEqual([0, 0]);
  });

  it("page par page, bornée en lignes ; le premier rang seul compte et signale", async () => {
    const q = await equipe();
    await aRepondre(q);
    const n = TROIS_PAGES;
    await remplir(q);
    const vues: number[] = [];
    let depuis: Json | undefined;
    for (let fin = false; !fin; ) {
      const { corps } = await page(q, "passages", depuis);
      vues.push(...corps.lignes.map((l: Json) => l.id));
      ({ rang: depuis, fin } = corps as { rang: Json; fin: boolean });
      expect(corps.lignes.length).toBeLessThanOrEqual(PAGE_LIGNES);
    }
    expect([vues.length, new Set(vues).size, await commences(q)]).toEqual([n + 1, n + 1, [1, 1]]);
    // Une autre table, ou la même reprise du début, est un départ de plus ; un rang d'une autre époque aussi.
    await page(q, "messages");
    await page(q, "messages", rang(0));
    expect((await page(q, "messages", rang(3, 2))).corps.lignes.length).toBe(3);
    expect(await commences(q)).toEqual([4, 4]);
  });

  it("bornée en octets : une page ne grossit pas avec ses textes, et rien ne se perd", async () => {
    const q = await equipe();
    await q.ecrire("Bonjour");
    const grand = "é".repeat(20_000);
    for (let n = 0; n < 30; n++) await q.sql("INSERT INTO messages (conversation, personne, canal, sens, auteur, texte_c, etat, le) VALUES (1, 1, 'essai', 'sortant', 'agent', ?, 'envoye', 1)", await q.i.essaiSceller(grand, `messages:${n + 2}:texte`));
    const vues: number[] = [];
    let depuis: Json | undefined;
    let pages = 0;
    for (let fin = false; !fin; pages++) {
      const { corps } = await page(q, "messages", depuis);
      expect(new TextEncoder().encode(JSON.stringify(corps.lignes)).length).toBeLessThanOrEqual(PAGE_OCTETS);
      vues.push(...corps.lignes.map((l: Json) => l.id));
      ({ rang: depuis, fin } = corps as { rang: Json; fin: boolean });
    }
    expect([pages > 1, vues]).toEqual([true, Array.from({ length: 31 }, (_, n) => n + 1)]);
  });

  it("une page qui ne suit pas la dernière rendue de sa table compte et signale aussi", async () => {
    const q = await equipe();
    await remplir(q);
    const combien = async (depuis?: Json, table = "passages") => {
      const { corps } = await page(q, table, depuis);
      const [compte, dit] = await commences(q);
      expect(dit).toBe(compte);
      return [compte, corps.rang.numero, corps.fin];
    };
    // Un rang que rien n'a rendu.
    expect(await combien(rang(1))).toEqual([1, PAGE_LIGNES + 1, false]);
    expect(await combien(rang(PAGE_LIGNES + 1))).toEqual([1, 2 * PAGE_LIGNES + 1, false]);
    // Une page redemandée, un rang voisin de la suite, la suite d'une autre table.
    expect(await combien(rang(PAGE_LIGNES + 1))).toEqual([2, 2 * PAGE_LIGNES + 1, false]);
    expect(await combien(rang(2 * PAGE_LIGNES))).toEqual([3, TROIS_PAGES, true]);
    expect((await combien(rang(PAGE_LIGNES), "messages"))[0]).toBe(4);
    // La suite exacte vaut 24 heures depuis le départ, pas plus.
    expect(await combien()).toEqual([5, PAGE_LIGNES, false]);
    q.heure += 24 * HEURE_MS;
    expect(await combien(rang(PAGE_LIGNES))).toEqual([5, 2 * PAGE_LIGNES, false]);
    q.heure += 1;
    expect(await combien(rang(2 * PAGE_LIGNES))).toEqual([6, TROIS_PAGES, true]);
  });

  it("finie, une table recommence un export à l'appel suivant, même au rang de sa dernière page", async () => {
    const q = await equipe();
    await aRepondre(q);
    expect((await page(q, "messages")).corps).toMatchObject({ rang: rang(3), fin: true });
    expect(await commences(q)).toEqual([1, 1]);
    for (let n = 2; n < 4; n++) {
      expect((await page(q, "messages", rang(3))).corps).toMatchObject({ lignes: [], fin: true });
      expect(await commences(q)).toEqual([n, n]);
    }
    expect(await q.sql("SELECT valeur FROM reglages WHERE cle = 'exports'")).toEqual([{ valeur: "{}" }]);
  });

  it("sous une autre version de la clé, la suite d'un export est un départ", async () => {
    const q = await equipe();
    await aRepondre(q);
    await remplir(q);
    const neuve = (await admin(q.e, "emettre", { entreprise: q.id, sens: "recu", portee: "export" })).corps;
    const { corps } = await page(q, "passages");
    const r = await q.appeler("/v1/export", { table: "passages", rang: corps.rang }, { cles: neuve });
    expect([r.statut, await commences(q), (await signales(q)).map((s) => s.cle)]).toEqual([200, [2, 2], [2]]);
    // Et la sienne se suit.
    await q.appeler("/v1/export", { table: "passages", rang: r.corps.rang }, { cles: neuve });
    expect(await commences(q)).toEqual([2, 2]);
  });

  it("un seul signal attend par table : le neuf remplace l'ancien sous un rang neuf, compte les départs, garde ses essais et son heure", async () => {
    const q = await equipe();
    await servi(q);
    await q.relais({ remises: [{ refus: "delai" }] });
    await page(q, "messages");
    await q.passer(0);
    const [avant] = await signales(q);
    expect(avant).toMatchObject({ id: 1, essais: 1, nombre: 1 });
    q.heure += 1000;
    await page(q, "passages");
    await q.appeler("/v1/export", { table: "messages" }, { enveloppe: { id: "export-du-jour-0002" } });
    expect(await signales(q)).toMatchObject([{ table: "passages", nombre: 1 }, { id: 3, table: "messages", nombre: 2, appel: "export-du-jour-0002", essais: 1, prochain_le: avant.prochain_le, cree_le: q.heure }]);
    // Remis, il ne se remplace plus : le départ suivant repart de un.
    await q.passer(HEURE_MS);
    await page(q, "messages");
    expect((await signales(q)).map((s) => [s.table, s.etat, s.nombre])).toEqual([["passages", "remis", 1], ["messages", "remis", 2], ["messages", "a_remettre", 1]]);
  });

  it("cent vingt départs laissent un signal par table, et une main à prendre part devant eux", async () => {
    const q = await equipe();
    for (let n = 0; n < 60; n++) for (const table of ["messages", "stops"]) await page(q, table);
    expect([await commences(q), (await signales(q)).map((s) => s.nombre)]).toEqual([[120, 120], [60, 60]]);
    await aRepondre(q);
    expect((await q.remis()).map((s) => [s.genre, s.details.nombre])).toEqual([["main_a_prendre", undefined], ["export_commence", 60], ["export_commence", 60]]);
  });

  it("remis pendant que son remplaçant se chiffre, il compte à part", async () => {
    const q = await equipe();
    await page(q, "messages");
    await q.i.essaiAuChiffrement("signaux:2:donnees", [["UPDATE signaux SET etat = 'remis', prochain_le = NULL, clos_le = 1"]]);
    await page(q, "messages");
    expect((await signales(q)).map((s) => [s.etat, s.nombre])).toEqual([["remis", 1], ["a_remettre", 1]]);
  });

  it("coupée pendant qu'une page se déchiffre : 409, rien n'est rendu, et la suite ne bouge pas", async () => {
    const q = await equipe();
    await aRepondre(q);
    await q.i.essaiAuDechiffrement("messages:2:texte", [["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'"]]);
    expect(await page(q, "messages")).toEqual({ statut: 409, corps: { erreur: expect.any(String), motif: "coupee" } });
    expect(JSON.parse((await q.sql("SELECT valeur FROM reglages WHERE cle = 'exports'"))[0].valeur)).toMatchObject({ messages: { suite: null } });
    await q.i.relancer();
    expect((await page(q, "messages")).statut).toBe(200);
  });

  it("son signal part avec l'identifiant de l'appel et la version de la clé", async () => {
    const q = await equipe();
    await q.appeler("/v1/export", { table: "messages" }, { enveloppe: { id: "export-du-jour-0001" } });
    await q.passer(0);
    expect(await q.remis()).toEqual([{ rang: rang(1), genre: "export_commence", le: q.heure, canal: null, personne: null, conversation: null, message: null, details: { appel: "export-du-jour-0001", cle: 1, table: "messages", nombre: 1 } }]);
  });
});
