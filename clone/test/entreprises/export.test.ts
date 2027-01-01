// L'export d'une entreprise (plan 26.E, E4) : ses tables page par page, textes et identifiants en clair, jamais une empreinte ; son
// compte du jour et son signal, écrits avec la lecture qui commence.

import { describe, expect, it } from "vitest";
import { PAGE_LIGNES, PAGE_OCTETS, TABLES_EXPORT } from "../../entreprises/src/entreprise/export";
import { aRepondre, type Equipe, equipe, HEURE_MS, rang } from "./equipe";
import type { Json } from "./outils";
import { TEXTES } from "./tours";

const page = (q: Equipe, table: string, depuis?: Json) => q.appeler("/v1/export", { table, ...(depuis && { rang: depuis }) });
const commences = async (q: Equipe) => [await q.compteur("export"), (await q.sql("SELECT id FROM signaux WHERE genre = 'export_commence'")).length];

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
    const n = 2 * PAGE_LIGNES + 5;
    await q.sql(`WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${n}) INSERT INTO passages (conversation, de, vers, raison, le) SELECT 1, 'agent', 'humain', 'equipe', i FROM s`);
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
    await aRepondre(q);
    await page(q, "messages", rang(1));
    expect(await commences(q)).toEqual([1, 1]);
    // Trois messages rendus : la suite est au rang 3, et nulle part ailleurs.
    await page(q, "messages", rang(3));
    expect(await commences(q)).toEqual([1, 1]);
    await page(q, "messages", rang(1));
    await page(q, "passages", rang(3));
    expect(await commences(q)).toEqual([3, 3]);
    // La suite exacte vaut 24 heures depuis le départ, pas plus.
    q.heure += 24 * HEURE_MS;
    await page(q, "messages", rang(3));
    expect(await commences(q)).toEqual([3, 3]);
    q.heure += 1;
    await page(q, "messages", rang(3));
    expect(await commences(q)).toEqual([4, 4]);
  });

  it("son signal part avec l'identifiant de l'appel et la version de la clé", async () => {
    const q = await equipe();
    await q.appeler("/v1/export", { table: "messages" }, { enveloppe: { id: "export-du-jour-0001" } });
    await q.passer(0);
    expect(await q.remis()).toEqual([{ rang: rang(1), genre: "export_commence", le: q.heure, canal: null, personne: null, conversation: null, message: null, details: { appel: "export-du-jour-0001", cle: 1, table: "messages" } }]);
  });
});
