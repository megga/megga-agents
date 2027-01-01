// La conversation du site (plan 26.E, E6), par la vraie porte : écrire et attendre la réponse, lire depuis un rang, rejouer, les signaux,
// les débits, et ce qu'une clé du site ne peut pas faire.

import { describe, expect, it, vi } from "vitest";
import { ATTENTES_ENTREPRISE, ATTENTES_PERSONNE, DEBITS } from "../../entreprises/src/canaux/site";
import { LECTURE_MAX } from "../../entreprises/src/entreprise/lectures";
import { CORPS_SITE_MAX } from "../../entreprises/src/porte/http";
import { empreintesDe } from "../../entreprises/src/porte/routage";
import { cle, type Equipe, equipe, HEURE_MS, rang } from "./equipe";
import { FauxDebit, type Json, MINUTE } from "./outils";
import { ouvrirPorte, PLAFONDS, SECONDE, TEXTES } from "./tours";

const REPONSE = "Nous sommes ouverts du mardi au samedi.";
const refus = (statut: number, motif: string) => ({ statut, corps: { erreur: expect.any(String), motif } });
let suivant = 0;
/** Un visiteur, tel que le serveur du site le nomme, et l'identifiant d'un message. */
const visiteur = () => `visiteur-${++suivant}-`.padEnd(40, "x");
const nommer = () => `message-${String(++suivant).padStart(12, "0")}`;
const ecrire = (q: Equipe, personne: string, texte: string, plus: Json = {}) => q.appeler("/v1/site/ecrire", { message: nommer(), texte, ...plus }, { personne });
const lire = (q: Equipe, personne: string, plus: Json = {}) => q.appeler("/v1/site/lire", plus, { personne });
const sansAttendre = { attendre: false };
const textes = (r: { corps: Json }) => r.corps.messages.map((m: Json) => m.texte);
const entrants = async (q: Equipe) => (await q.sql("SELECT COUNT(*) AS n FROM messages WHERE sens = 'entrant'"))[0].n as number;
const gardes = (q: Equipe, n: number) => vi.waitFor(async () => expect(await entrants(q)).toBe(n), { timeout: 4000, interval: 10 });
const aLire = (q: Equipe) => q.sql("SELECT message, etat, essais, prochain_le, cree_le FROM signaux WHERE genre = 'message_a_lire' ORDER BY id");
/** Attendre que l'instance ait accordé `n` attentes. */
const attentes = (q: Equipe, n: number) => vi.waitFor(async () => expect(await q.i.essaiAttentes()).toBe(n), { timeout: 6000, interval: 20 });
/** Les lignes du journal de cette entreprise, telles qu'elles sont écrites. */
const journal = async (q: Equipe) => q.i.essaiJournal((await empreintesDe(q.e, q.id)).passerelle);
const alertes = async (q: Equipe, quoi: string) => (await journal(q)).map((l) => JSON.parse(l) as Json).filter((l) => l.entreprises === quoi);
const ALERTE = (quoi: string) => ({ entreprises: quoi, entreprise: expect.any(String), alerte: 1 });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Ce que l'appel a rendu au bout de `ms`, ou « attend ». */
const auBoutDe = <T>(p: Promise<T>, ms = 200): Promise<T | "attend"> => Promise.race([p, pause(ms).then(() => "attend" as const)]);

/** Un visiteur à qui l'agent a répondu, rien accusé. */
async function servi(q: Equipe, texte = "Bonjour") {
  const personne = visiteur();
  const r = await ecrire(q, personne, texte, sansAttendre);
  if (r.statut !== 200) throw new Error(JSON.stringify(r));
  await q.passer(0);
  const [{ id }] = await q.sql("SELECT id FROM conversations ORDER BY id DESC LIMIT 1");
  return { personne, conversation: rang(id) };
}
/** La même, passée à l'équipe par un mot d'alerte. */
const aRepondre = (q: Equipe) => servi(q, "urgence");
const repondre = (q: Equipe, conversation: Json, texte: string) => q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte, cle: cle() });

describe("écrire et recevoir la réponse", () => {
  it("la réponse de l'agent revient dans la requête, la mention devant ; la personne est neuve, visiteur", async () => {
    const q = await equipe();
    const personne = visiteur();
    const p = ecrire(q, personne, "Bonjour");
    await gardes(q, 1);
    expect(await auBoutDe(p)).toBe("attend");
    await q.passer(0);
    expect(await p).toEqual({
      statut: 200,
      corps: {
        message: rang(1),
        messages: [
          { rang: rang(2), auteur: "regle", genre: "texte", texte: TEXTES.mention, le: q.heure },
          { rang: rang(3), auteur: "agent", genre: "texte", texte: REPONSE, le: q.heure },
        ],
        rang: rang(3),
        en_cours: false,
      },
    });
    expect(await q.sql("SELECT canal, role FROM personnes")).toEqual([{ canal: "site", role: "visiteur" }]);
    expect(await q.sql("SELECT canal, sens, canal_le FROM messages WHERE sens = 'entrant'")).toEqual([{ canal: "site", sens: "entrant", canal_le: q.heure }]);
  });

  it("l'alarme est posée avant l'attente : le tour part pendant que la requête attend", async () => {
    const q = await equipe();
    await q.i.essaiPerdreAlarme();
    const p = ecrire(q, visiteur(), "Bonjour");
    await gardes(q, 1);
    await vi.waitFor(async () => expect(await q.i.essaiAlarme()).toBe(q.heure), { timeout: 2000, interval: 10 });
    expect(await auBoutDe(p, 50)).toBe("attend");
    await q.passer(0);
    await p;
  });

  it("à la borne, l'appel rend ce qu'il y a et dit que l'agent travaille ; la réponse se lit ensuite depuis le rang", async () => {
    const q = await equipe();
    await q.regler({ attente: 300 });
    const personne = visiteur();
    await q.prevoir({ texte: REPONSE, porte: "site-borne" });
    const p = ecrire(q, personne, "Bonjour");
    await gardes(q, 1);
    const passage = q.passer(0);
    const r = await p;
    expect(r.corps).toEqual({ message: rang(1), messages: [], rang: rang(0), en_cours: true });
    await ouvrirPorte("site-borne");
    await passage;
    expect(textes(await lire(q, personne, { depuis: r.corps.rang }))).toEqual([TEXTES.mention, REPONSE]);
  });

  it("« attendre : false » répond tout de suite, en écriture comme en lecture", async () => {
    const q = await equipe();
    const personne = visiteur();
    expect((await ecrire(q, personne, "Bonjour", sansAttendre)).corps).toEqual({ message: rang(1), messages: [], rang: rang(0), en_cours: true });
    expect((await lire(q, personne, sansAttendre)).corps).toEqual({ messages: [], rang: rang(0), en_cours: true });
  });

  it("sous la main de l'équipe, l'agent ne travaille pas : l'écriture n'attend rien", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    const r = await ecrire(q, personne, "Vous êtes là ?", { depuis: rang(99) });
    expect(r.corps).toEqual({ message: rang(4), messages: [], rang: rang(3), en_cours: false });
  });

  it("sans rang, l'écriture rend ce qui n'a pas encore été accusé, et la lecture repart du début", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await lire(q, personne, { depuis: rang(2), ...sansAttendre });
    expect(textes(await ecrire(q, personne, "Et demain ?", sansAttendre))).toEqual([REPONSE]);
    expect(textes(await ecrire(q, personne, "Et après ?", { depuis: rang(2, 7), ...sansAttendre }))).toEqual([REPONSE]);
    expect(textes(await lire(q, personne, { depuis: rang(2, 7) }))).toEqual([TEXTES.mention, REPONSE]);
    expect(textes(await lire(q, personne))).toEqual([TEXTES.mention, REPONSE]);
  });

  it("un texte qui ne se déchiffre pas vaut null, et n'arrête pas la page", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.sql("UPDATE messages SET texte_c = 'abîmé' WHERE id = 2");
    const r = await lire(q, personne);
    expect([r.statut, textes(r)]).toEqual([200, [null, REPONSE]]);
  });

  it("une longue conversation se lit page par page", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const [{ texte_c }] = await q.sql("SELECT texte_c FROM messages WHERE id = 3");
    await q.sql(`WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${LECTURE_MAX}) INSERT INTO messages (conversation, personne, canal, sens, auteur, texte_c, etat, le) SELECT 1, 1, 'site', 'sortant', 'agent', ?, 'envoye', 1 FROM s`, texte_c);
    const a = await lire(q, personne);
    const b = await lire(q, personne, { depuis: a.corps.rang });
    expect([a.corps.messages.length, b.corps.messages.length]).toEqual([LECTURE_MAX, 2]);
  });
});

describe("lire", () => {
  it("la réponse écrite à la main revient pendant que la lecture attend, sans dire qui l'a écrite ; puis se relit plus tard", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const depuis = (await lire(q, personne)).corps.rang;
    const p = lire(q, personne, { depuis });
    expect(await auBoutDe(p)).toBe("attend");
    await repondre(q, conversation, "Je vous appelle.");
    await q.passer(0);
    const attendu = { messages: [{ rang: rang(4), auteur: "humain", genre: "texte", texte: "Je vous appelle.", le: q.heure }], rang: rang(4), en_cours: false };
    expect((await auBoutDe(p, 2000)) as Json).toEqual({ statut: 200, corps: attendu });
    q.heure += HEURE_MS;
    expect((await lire(q, personne, { depuis })).corps).toEqual(attendu);
  });

  it("le texte fixe d'un passage de main revient comme une réponse", async () => {
    const q = await equipe();
    const personne = visiteur();
    const p = ecrire(q, personne, "C'est une urgence");
    await gardes(q, 1);
    await q.passer(0);
    expect([(await p).corps.messages.map((m: Json) => [m.auteur, m.texte]), (await p).corps.en_cours]).toEqual([[["regle", TEXTES.mention], ["regle", TEXTES.alerte]], false]);
  });

  it("sans rien de neuf, la lecture attend jusqu'à la borne, même quand rien n'est en cours", async () => {
    const q = await equipe();
    await q.regler({ attente: 400 });
    const { personne } = await servi(q);
    const p = lire(q, personne, { depuis: rang(3) });
    expect(await auBoutDe(p, 150)).toBe("attend");
    expect(await p).toEqual({ statut: 200, corps: { messages: [], rang: rang(3), en_cours: false } });
  });

  it("une personne inconnue : 404 sans attendre, et elle ne naît pas", async () => {
    const q = await equipe();
    expect(await auBoutDe(lire(q, visiteur()), 2000)).toEqual(refus(404, "personne_inconnue"));
    expect(await q.sql("SELECT id FROM personnes")).toEqual([]);
  });

  it("un message d'un autre visiteur ne réveille ni ne remplit la lecture", async () => {
    const q = await equipe();
    await q.regler({ attente: 600 });
    const a = await servi(q);
    const p = lire(q, a.personne, { depuis: rang(3) });
    await servi(q, "Et moi ?");
    expect((await p).corps).toEqual({ messages: [], rang: rang(3), en_cours: false });
  });
});

describe("l'accusé", () => {
  const etats = async (q: Equipe) => [(await q.sql("SELECT etat FROM messages WHERE sens = 'sortant' ORDER BY id")).map((m) => m.etat), (await q.sql("SELECT lu_rang FROM personnes"))[0].lu_rang];

  it("présenter un rang accuse ce qui le précède, en écriture comme en lecture ; un rang plus ancien ne défait rien", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    expect(await etats(q)).toEqual([["envoye", "envoye"], 0]);
    await lire(q, personne, { depuis: rang(2) });
    expect(await etats(q)).toEqual([["remis", "envoye"], 2]);
    await ecrire(q, personne, "Merci", { depuis: rang(3), ...sansAttendre });
    expect(await etats(q)).toEqual([["remis", "remis"], 3]);
    await lire(q, personne, { depuis: rang(1) });
    expect(await etats(q)).toEqual([["remis", "remis"], 3]);
  });

  it("un rang trop grand n'accuse que ce qui était parti, et ne cache pas la réponse qui suit", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const p = lire(q, personne, { depuis: rang(9_999) });
    expect(await auBoutDe(p)).toBe("attend");
    await repondre(q, conversation, "Je vous appelle.");
    await q.passer(0);
    expect((await p).corps).toMatchObject({ messages: [{ rang: rang(4), texte: "Je vous appelle." }], rang: rang(4) });
    expect(await etats(q)).toEqual([["remis", "remis", "envoye"], 3]);
    const e = ecrire(q, personne, "D'accord", { depuis: rang(9_999) });
    expect((await e).corps).toMatchObject({ message: rang(5), messages: [], rang: rang(4) });
  });

  it("un message écrit mais pas encore parti n'est ni accusé ni caché, et le rang rendu reste avant lui", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.panneEnvoi(true);
    await repondre(q, conversation, "Je vous appelle.");
    await q.passer(0);
    expect((await lire(q, personne, { depuis: rang(4), ...sansAttendre })).corps).toEqual({ messages: [], rang: rang(3), en_cours: true });
    await q.panneEnvoi(false);
    await q.passer(MINUTE);
    expect(textes(await lire(q, personne, { depuis: rang(3) }))).toEqual(["Je vous appelle."]);
  });

  it("le rang d'un autre visiteur n'accuse rien chez lui", async () => {
    const q = await equipe();
    const a = await servi(q);
    const b = await servi(q);
    expect((await lire(q, a.personne, { depuis: rang(6), ...sansAttendre })).corps).toEqual({ messages: [], rang: rang(3), en_cours: false });
    expect(textes(await lire(q, b.personne))).toEqual([TEXTES.mention, REPONSE]);
    expect((await q.sql("SELECT lu_rang FROM personnes ORDER BY id")).map((p) => p.lu_rang)).toEqual([3, 0]);
  });
});

describe("un message rejoué", () => {
  it("avant la réponse, à la borne et après : le même rang, rien d'écrit en double, et la réponse revient", async () => {
    const q = await equipe();
    await q.regler({ attente: 300 });
    const [personne, message] = [visiteur(), nommer()];
    await q.prevoir({ texte: REPONSE, porte: "site-rejeu" });
    const premier = ecrire(q, personne, "Bonjour", { message });
    await gardes(q, 1);
    const passage = q.passer(0);
    expect((await premier).corps).toMatchObject({ message: rang(1), messages: [], en_cours: true });
    await q.regler({ attente: 5_000 });
    const rejoue = ecrire(q, personne, "Bonjour", { message });
    expect(await auBoutDe(rejoue)).toBe("attend");
    await ouvrirPorte("site-rejeu");
    await passage;
    const r = await rejoue;
    expect([r.corps.message, textes(r), r.corps.en_cours]).toEqual([rang(1), [TEXTES.mention, REPONSE], false]);
    expect(await ecrire(q, personne, "Bonjour", { message })).toEqual(r);
    expect([await entrants(q), (await q.recues()).length, await q.compteur("recu")]).toEqual([1, 1, 1]);
  });

  it("cinq fois ensemble, d'une personne neuve : un message, une personne", async () => {
    const q = await equipe();
    const [personne, message] = [visiteur(), nommer()];
    const r = await Promise.all(Array.from({ length: 5 }, () => ecrire(q, personne, "Bonjour", { message, ...sansAttendre })));
    expect(r.map((x) => [x.statut, x.corps.message])).toEqual(Array(5).fill([200, rang(1)]));
    expect([await entrants(q), await q.sql("SELECT COUNT(*) AS n FROM personnes")]).toEqual([1, [{ n: 1 }]]);
  });

  it("avec un autre texte : 409 ; le même identifiant d'un autre visiteur est un autre message", async () => {
    const q = await equipe();
    const [a, b, message] = [visiteur(), visiteur(), nommer()];
    await ecrire(q, a, "Bonjour", { message, ...sansAttendre });
    expect(await ecrire(q, a, "Bonsoir", { message, ...sansAttendre })).toEqual(refus(409, "rejeu_different"));
    expect((await ecrire(q, b, "Bonsoir", { message, ...sansAttendre })).corps.message).toEqual(rang(2));
    expect(await entrants(q)).toBe(2);
  });

  it("se reconnaît quand la conversation a trop de messages en attente, et dans une conversation fermée depuis", async () => {
    const q = await equipe();
    const [personne, message] = [visiteur(), nommer()];
    await ecrire(q, personne, "Bonjour", { message, ...sansAttendre });
    await q.sql("WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 19) INSERT INTO messages (conversation, personne, canal, sens, auteur, externe, texte_c, etat, le, canal_le) SELECT 1, 1, 'site', 'entrant', 'personne', 'plein-' || i, texte_c, 'recu', le, le FROM messages, s WHERE id = 1");
    for (let n = 0; n < 19; n++) await q.sql("UPDATE messages SET texte_c = ? WHERE id = ?", await q.i.essaiSceller("x", `messages:${n + 2}:texte`), n + 2);
    expect(await ecrire(q, personne, "Encore", sansAttendre)).toEqual(refus(429, "trop_de_messages"));
    expect((await ecrire(q, personne, "Bonjour", { message, ...sansAttendre })).corps.message).toEqual(rang(1));
    await q.sql("UPDATE messages SET marque = 'main' WHERE sens = 'entrant'");
    await q.sql("UPDATE conversations SET etat = 'close', close_le = 1");
    expect((await ecrire(q, personne, "Bonjour", { message, ...sansAttendre })).corps).toEqual({ message: rang(1), messages: [], rang: rang(0), en_cours: false });
    expect(await q.sql("SELECT COUNT(*) AS n FROM conversations")).toEqual([{ n: 1 }]);
  });

  it("dont le texte gardé ne se relit plus : rien ne s'écrit en double", async () => {
    const q = await equipe();
    const [personne, message] = [visiteur(), nommer()];
    await ecrire(q, personne, "Bonjour", { message, ...sansAttendre });
    await q.sql("UPDATE messages SET texte_c = 'abîmé'");
    expect((await ecrire(q, personne, "Bonjour", { message, ...sansAttendre })).corps.message).toEqual(rang(1));
    expect(await entrants(q)).toBe(1);
  });
});

describe("le signal d'un message à lire", () => {
  it("part dix secondes après l'envoi quand personne ne lit, sans texte, une seule fois", async () => {
    const q = await equipe();
    const { personne, conversation } = await servi(q);
    const le = q.heure;
    expect(await aLire(q)).toEqual([{ message: 3, etat: "a_remettre", essais: 0, prochain_le: le + 10 * SECONDE, cree_le: le }]);
    await q.passer(9 * SECONDE);
    expect(await q.remis()).toEqual([]);
    expect(await q.i.essaiAlarme()).toBe(le + 10 * SECONDE);
    await q.passer(SECONDE);
    await q.passer(MINUTE);
    expect(await q.remis()).toEqual([{ rang: rang(1), genre: "message_a_lire", le, canal: "site", personne, conversation, message: rang(3), details: {} }]);
    expect((await aLire(q))[0].etat).toBe("remis");
  });

  it("une lecture qui accuse le message le clôt avant qu'il parte ; une lecture plus courte, non", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await lire(q, personne, { depuis: rang(2) });
    expect((await aLire(q))[0].etat).toBe("a_remettre");
    await lire(q, personne, { depuis: rang(3), ...sansAttendre });
    expect((await aLire(q))[0]).toMatchObject({ etat: "lu", prochain_le: null });
    await q.passer(MINUTE);
    expect(await q.remis()).toEqual([]);
  });

  it("un seul attend par conversation : il désigne le dernier message, et garde son âge, ses essais et son heure", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "statut" } });
    const { personne, conversation } = await servi(q);
    const le = q.heure;
    await q.passer(10 * SECONDE);
    await repondre(q, conversation, "Je vous appelle.");
    await q.passer(0);
    expect(await q.sql("SELECT id, message, essais, prochain_le, cree_le FROM signaux WHERE genre = 'message_a_lire'")).toEqual([{ id: 2, message: 4, essais: 1, prochain_le: le + 40 * SECONDE, cree_le: le }]);
    await lire(q, personne, { depuis: rang(4), ...sansAttendre });
    expect((await aLire(q)).map((s) => s.etat)).toEqual(["lu"]);
    // Le suivant est un autre fait : il repart de neuf.
    await repondre(q, conversation, "J'arrive.");
    await q.passer(0);
    expect((await aLire(q)).at(-1)).toEqual({ message: 5, etat: "a_remettre", essais: 0, prochain_le: q.heure + 10 * SECONDE, cree_le: q.heure });
  });

  it("aucun pour un message retenu, ni sur le canal d'essai", async () => {
    const q = await equipe();
    const personne = visiteur();
    await ecrire(q, personne, "Bonjour", sansAttendre);
    await q.panneEnvoi(true);
    await q.passer(0);
    await q.appeler("/v1/equipe/prendre", { conversation: rang(1), auteur: "camille" });
    await q.panneEnvoi(false);
    await q.passer(MINUTE);
    expect([await q.sql("SELECT etat FROM messages WHERE sens = 'sortant'"), await aLire(q)]).toEqual([[{ etat: "retenu" }, { etat: "retenu" }], []]);
    await q.ecrire("Bonjour");
    await q.passer();
    expect(await aLire(q)).toEqual([]);
  });

  it("l'équipe qui lit ses signaux et présente leur rang ne le clôt pas : il part à son heure", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const { rang: lu, signaux } = (await q.appeler("/v1/equipe/signaux")).corps;
    expect(signaux.map((s: Json) => s.genre)).toEqual(["message_a_lire"]);
    expect((await q.appeler("/v1/equipe/signaux", { depuis: lu })).corps.signaux).toEqual([]);
    expect((await aLire(q))[0]).toMatchObject({ etat: "a_remettre", essais: 0, prochain_le: q.heure + 10 * SECONDE });
    await q.passer(10 * SECONDE);
    expect(await q.remis()).toMatchObject([{ genre: "message_a_lire", personne, message: rang(3) }]);
  });

  it("la route des signaux le rend, et l'effacement de la personne l'emporte", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    expect((await q.appeler("/v1/equipe/signaux")).corps.signaux).toMatchObject([{ genre: "message_a_lire", canal: "site", personne, message: rang(3), details: {} }]);
    expect((await q.appeler("/v1/administration/effacer", {}, { personne, canal: "site" })).statut).toBe(200);
    expect([await aLire(q), await q.sql("SELECT id FROM messages")]).toEqual([[], []]);
  });

  it("la nuit ferme la conversation sans emporter son signal ; la purge de la conversation emporte la personne et lui", async () => {
    const q = await equipe({ durees: { conversations_jours: 30, fermeture_jours: 7, reprise_heures: 24, repli_heures: 2 } });
    await q.relais({ remises: { refus: "injoignable" } });
    const { personne } = await servi(q);
    await q.passer(8 * 24 * HEURE_MS);
    expect([(await q.sql("SELECT etat FROM conversations"))[0].etat, (await aLire(q)).length]).toEqual(["close", 1]);
    expect(textes(await lire(q, personne))).toEqual([TEXTES.mention, REPONSE]);
    await q.passer(31 * 24 * HEURE_MS);
    expect([await aLire(q), await q.sql("SELECT id FROM personnes")]).toEqual([[], []]);
  });
});

describe("les débits", () => {
  it("dix messages par minute et par visiteur : au-delà, 429 et rien ne se garde ; un rejeu n'y compte pas ; la minute passée, il écrit de nouveau", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    const message = nommer();
    for (let n = 2; n <= DEBITS.messagesPersonne; n++) expect((await ecrire(q, personne, "Bonjour", { ...sansAttendre, ...(n === 2 && { message }) })).statut, String(n)).toBe(200);
    const avant = await entrants(q);
    expect(avant).toBe(10);
    expect(await ecrire(q, personne, "Bonjour", sansAttendre)).toEqual(refus(429, "debit_personne"));
    expect((await ecrire(q, personne, "Bonjour", { message, ...sansAttendre })).statut).toBe(200);
    expect([await entrants(q), await q.compteur("appel_debit_personne")]).toEqual([avant, 1]);
    expect((await ecrire(q, visiteur(), "Bonjour", sansAttendre)).statut).toBe(200);
    q.heure += MINUTE;
    expect((await ecrire(q, personne, "Bonjour", sansAttendre)).statut).toBe(200);
  });

  it("soixante lectures par minute et par visiteur, et la réponse dit quand revenir", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    for (let n = 1; n <= DEBITS.appelsPersonne; n++) expect((await lire(q, personne, sansAttendre)).statut, String(n)).toBe(200);
    expect(await lire(q, personne, sansAttendre)).toEqual(refus(429, "debit_personne"));
    expect((await q.brut(await q.signer("/v1/site/lire", sansAttendre, { personne }))).headers.get("retry-after")).toBe("60");
  });

  it("les lectures et les écritures se comptent à part : les unes épuisées, les autres passent", async () => {
    const q = await equipe();
    const [a, b] = [await servi(q), await servi(q)];
    for (let n = 1; n <= DEBITS.appelsPersonne; n++) await lire(q, a.personne, sansAttendre);
    expect(await lire(q, a.personne, sansAttendre)).toEqual(refus(429, "debit_personne"));
    expect((await ecrire(q, a.personne, "Encore", sansAttendre)).statut).toBe(200);
    // Un appel refusé compte comme un autre.
    for (let n = 2; n <= DEBITS.appelsPersonne; n++) expect((await ecrire(q, b.personne, "", sansAttendre)).statut, String(n)).toBe(400);
    expect(await ecrire(q, b.personne, "Encore", sansAttendre)).toEqual(refus(429, "debit_personne"));
    expect((await lire(q, b.personne, sansAttendre)).statut).toBe(200);
  });

  it("l'entreprise en dépassement : une ligne de journal par heure, sans personne", async () => {
    const q = await equipe();
    const deborder = async () => {
      for (let n = 1; n <= DEBITS.personnesNeuves; n++) await ecrire(q, visiteur(), "Bonjour", sansAttendre);
      for (let n = 0; n < 2; n++) expect(await ecrire(q, visiteur(), "Bonjour", sansAttendre)).toEqual(refus(429, "debit_entreprise"));
    };
    await deborder();
    expect(await alertes(q, "debit-site")).toEqual([ALERTE("debit-site")]);
    q.heure += MINUTE;
    await deborder();
    expect((await alertes(q, "debit-site")).length).toBe(1);
    q.heure += HEURE_MS;
    await deborder();
    expect(await alertes(q, "debit-site")).toEqual([ALERTE("debit-site"), ALERTE("debit-site")]);
  });

  it("une personne en dépassement n'écrit rien au journal", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    for (let n = 1; n <= DEBITS.appelsPersonne + 1; n++) await lire(q, personne, sansAttendre);
    expect([await q.compteur("appel_debit_personne"), await alertes(q, "debit-site")]).toEqual([1, []]);
  });

  it("trente visiteurs neufs par minute : le suivant ne naît pas, les connus écrivent encore", async () => {
    const q = await equipe();
    const connu = visiteur();
    await ecrire(q, connu, "Bonjour", sansAttendre);
    for (let n = 2; n <= DEBITS.personnesNeuves; n++) expect((await ecrire(q, visiteur(), "Bonjour", sansAttendre)).statut, String(n)).toBe(200);
    const refusee = visiteur();
    expect(await ecrire(q, refusee, "Bonjour", sansAttendre)).toEqual(refus(429, "debit_entreprise"));
    expect([(await q.sql("SELECT COUNT(*) AS n FROM personnes"))[0].n, await entrants(q)]).toEqual([30, 30]);
    expect((await ecrire(q, connu, "Encore", sansAttendre)).statut).toBe(200);
    q.heure += MINUTE;
    expect((await ecrire(q, refusee, "Bonjour", sansAttendre)).statut).toBe(200);
  });

  it("cent vingt messages par minute pour l'entreprise", async () => {
    const q = await equipe();
    const connus = Array.from({ length: 15 }, visiteur);
    for (const personne of connus) await ecrire(q, personne, "Bonjour", sansAttendre);
    q.heure += MINUTE;
    for (let n = 0; n < DEBITS.messagesEntreprise; n++) expect((await ecrire(q, connus[n % 15], "Encore", sansAttendre)).statut, String(n)).toBe(200);
    expect(await ecrire(q, connus[0], "Encore", sansAttendre)).toEqual(refus(429, "debit_entreprise"));
    expect(await entrants(q)).toBe(135);
  });

  it("une clé du site en flot s'arrête à la porte, sous sa portée, sans toucher celle de l'équipe", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const debit = new FauxDebit(2);
    q.e.DEBIT_ENTREPRISE = debit;
    expect([(await lire(q, personne, sansAttendre)).statut, (await lire(q, personne, sansAttendre)).statut, await lire(q, personne, sansAttendre)]).toEqual([200, 200, { statut: 429, corps: { erreur: "trop de requêtes" } }]);
    expect((await q.appeler("/v1/equipe/file", { etat: "a_repondre" })).statut).toBe(200);
    expect(new Set(debit.cles).size).toBe(2);
  });
});

describe("ce que le site garde par jour", () => {
  const PLAFOND = { plafonds: { ...PLAFONDS, messages_site_jour: 2 } };

  it("au plafond : 429, rien ne se garde et personne ne naît ; un rejeu passe ; une seule ligne de journal par jour, même après une chute", async () => {
    const q = await equipe(PLAFOND);
    const [personne, message] = [visiteur(), nommer()];
    expect((await ecrire(q, personne, "Bonjour", { message, ...sansAttendre })).statut).toBe(200);
    expect((await ecrire(q, personne, "Encore", sansAttendre)).statut).toBe(200);
    for (const p of [personne, visiteur()]) expect(await ecrire(q, p, "Bonjour", sansAttendre)).toEqual(refus(429, "plafond_messages"));
    expect([await entrants(q), (await q.sql("SELECT COUNT(*) AS n FROM personnes"))[0].n, await q.compteur("appel_plafond_messages")]).toEqual([2, 1, 2]);
    expect((await ecrire(q, personne, "Bonjour", { message, ...sansAttendre })).corps.message).toEqual(rang(1));
    expect(await alertes(q, "plafond-messages")).toEqual([ALERTE("plafond-messages")]);
    await q.tomber();
    expect((await ecrire(q, personne, "Bonjour", sansAttendre)).statut).toBe(429);
    expect((await alertes(q, "plafond-messages")).length).toBe(1);
    q.heure += 24 * HEURE_MS;
    for (const statut of [200, 200, 429, 429]) expect((await ecrire(q, personne, "Bonjour", sansAttendre)).statut).toBe(statut);
    expect((await alertes(q, "plafond-messages")).length).toBe(2);
  });

  it("au plafond, un mot d'alerte passe encore, d'un visiteur neuf ou connu : le texte d'alerte part sans modèle, une fois par passage de main", async () => {
    const q = await equipe(PLAFOND);
    const connu = visiteur();
    for (const t of ["Bonjour", "Encore"]) await ecrire(q, connu, t, sansAttendre);
    await q.passer(0);
    const tours = async () => (await q.sql("SELECT issue FROM tours ORDER BY id")).map((t) => t.issue);
    const avant = await tours();
    const neuf = visiteur();
    const message = nommer();
    expect((await ecrire(q, neuf, "C'est une urgence", { message, ...sansAttendre })).statut).toBe(200);
    // Le premier attend son tour : le second ne dirait rien de plus.
    expect(await ecrire(q, neuf, "urgence", sansAttendre)).toEqual(refus(429, "plafond_messages"));
    expect((await ecrire(q, connu, "urgence", sansAttendre)).statut).toBe(200);
    await q.passer(0);
    expect(textes(await lire(q, neuf, sansAttendre))).toEqual([TEXTES.mention, TEXTES.alerte]);
    expect(textes(await lire(q, connu, sansAttendre)).at(-1)).toBe(TEXTES.alerte);
    expect((await tours()).slice(avant.length)).toEqual(["alerte", "alerte"]);
    for (const p of [neuf, connu]) for (const t of ["urgence", "Bonjour"]) expect(await ecrire(q, p, t, sansAttendre), t).toEqual(refus(429, "plafond_messages"));
    expect((await ecrire(q, neuf, "C'est une urgence", { message, ...sansAttendre })).statut).toBe(200);
    expect(await entrants(q)).toBe(4);
    const [{ id }] = await q.sql("SELECT id FROM conversations ORDER BY id DESC LIMIT 1");
    q.heure += SECONDE;
    await q.appeler("/v1/equipe/prendre", { conversation: rang(id), auteur: "camille" });
    expect((await ecrire(q, neuf, "urgence", sansAttendre)).statut).toBe(200);
    expect(await ecrire(q, neuf, "urgence", sansAttendre)).toEqual(refus(429, "plafond_messages"));
  });

  it("au plafond, le mot d'alerte se juge comme le tour le jugera : coupé en deux, ou épelé derrière une lettre seule", async () => {
    for (const [mot, avant, apres] of [["mal à la poitrine", "J'ai très mal", "à la poitrine"], ["sos", "Plan b", "s o s"]]) {
      const q = await equipe({ plafonds: { ...PLAFONDS, messages_site_jour: 1 }, mots: { alerte: [mot], interdits: [] } });
      const personne = visiteur();
      await ecrire(q, personne, avant, sansAttendre);
      await q.sql("INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES ('tour-deja-ouvert', 1, 1, 1, ?)", q.heure);
      await q.sql("UPDATE messages SET tour = 1");
      await q.sql("DELETE FROM echeances");
      expect((await ecrire(q, personne, apres, sansAttendre)).statut, apres).toBe(200);
      await q.passer(0);
      expect((await q.sql("SELECT issue FROM tours ORDER BY id")).map((t) => t.issue), apres).toEqual(["depasse", "alerte"]);
      expect(await ecrire(q, personne, apres, sansAttendre)).toEqual(refus(429, "plafond_messages"));
    }
  });

  it("au-delà du plafond, les mots d'alerte ont le leur : atteint, ils sont refusés jusqu'au lendemain, et MEGGA l'apprend une fois", async () => {
    const q = await equipe({ plafonds: { ...PLAFONDS, messages_site_jour: 1, alertes_site_jour: 2 } });
    const urgence = async () => (await ecrire(q, visiteur(), "urgence", sansAttendre)).statut;
    // Le premier tient dans le plafond des messages : il ne compte pas dans l'autre.
    expect([await urgence(), await urgence()]).toEqual([200, 200]);
    expect(await alertes(q, "plafond-alertes")).toEqual([]);
    expect(await urgence()).toBe(200);
    expect(await alertes(q, "plafond-alertes")).toEqual([ALERTE("plafond-alertes")]);
    for (let n = 0; n < 2; n++) expect(await ecrire(q, visiteur(), "urgence", sansAttendre)).toEqual(refus(429, "plafond_messages"));
    await q.tomber();
    expect(await urgence()).toBe(429);
    expect([await entrants(q), (await alertes(q, "plafond-alertes")).length]).toEqual([3, 1]);
    q.heure += 24 * HEURE_MS;
    expect(await urgence()).toBe(200);
  });

  it("sans réglage, cinq cents mots d'alerte au-delà des cinq mille messages ; envoyés ensemble, ils ne le dépassent pas", async () => {
    const q = await equipe();
    await q.sql("INSERT INTO compteurs (jour, issue, canal, n) VALUES (?, 'recu', 'site', 5498)", q.heure - (q.heure % (24 * HEURE_MS)));
    const r = await Promise.all(Array.from({ length: 5 }, () => ecrire(q, visiteur(), "urgence", sansAttendre)));
    expect(r.map((x) => x.statut).sort()).toEqual([200, 200, 429, 429, 429]);
  });

  it("au plafond, MEGGA l'apprend au premier mot d'alerte qui passe, une fois par jour", async () => {
    const q = await equipe({ plafonds: { ...PLAFONDS, messages_site_jour: 1 } });
    await ecrire(q, visiteur(), "Bonjour", sansAttendre);
    expect(await alertes(q, "plafond-messages")).toEqual([]);
    for (let n = 0; n < 2; n++) expect((await ecrire(q, visiteur(), "urgence", sansAttendre)).statut).toBe(200);
    expect(await alertes(q, "plafond-messages")).toEqual([ALERTE("plafond-messages")]);
    await ecrire(q, visiteur(), "Bonjour", sansAttendre);
    expect((await alertes(q, "plafond-messages")).length).toBe(1);
  });

  it("un mot d'alerte ne passe ni les messages et les signes en attente de l'agent, ni une coupure", async () => {
    const q = await equipe();
    const [court, long] = [visiteur(), visiteur()];
    for (let n = 0; n < 20; n++) {
      if (n === 10) q.heure += MINUTE;
      expect((await ecrire(q, court, "Bonjour", sansAttendre)).statut).toBe(200);
    }
    q.heure += MINUTE;
    for (let n = 0; n < 3; n++) expect((await ecrire(q, long, "a".repeat(3_900), sansAttendre)).statut).toBe(200);
    for (const [p, t] of [[court, "urgence"], [long, `urgence ${"a".repeat(3_000)}`]]) expect(await ecrire(q, p, t, sansAttendre)).toEqual(refus(429, "trop_de_messages"));
    await q.i.couper();
    expect(await ecrire(q, visiteur(), "urgence", sansAttendre)).toEqual(refus(409, "coupee"));
  });

  it("un mot d'alerte ne passe pas le débit d'une minute", async () => {
    const q = await equipe(PLAFOND);
    for (let n = 0; n < DEBITS.personnesNeuves; n++) await ecrire(q, visiteur(), "urgence", sansAttendre);
    expect(await ecrire(q, visiteur(), "urgence", sansAttendre)).toEqual(refus(429, "debit_entreprise"));
  });

  it("seuls les messages du site y comptent, et lui seul s'arrête", async () => {
    const q = await equipe(PLAFOND);
    const { personne } = await q.ecrire("Bonjour");
    await q.ecrire("Encore", personne);
    const v = visiteur();
    for (const statut of [200, 200, 429]) expect((await ecrire(q, v, "Bonjour", sansAttendre)).statut).toBe(statut);
    await q.ecrire("Toujours", personne);
    expect(await entrants(q)).toBe(5);
  });

  it("sans réglage, cinq mille ; envoyés ensemble, ils ne le dépassent pas", async () => {
    const q = await equipe();
    await q.sql("INSERT INTO compteurs (jour, issue, canal, n) VALUES (?, 'recu', 'site', 4998)", q.heure - (q.heure % (24 * HEURE_MS)));
    const r = await Promise.all(Array.from({ length: 5 }, () => ecrire(q, visiteur(), "Bonjour", sansAttendre)));
    expect([r.map((x) => x.statut).sort(), (await alertes(q, "plafond-messages")).length]).toEqual([[200, 200, 429, 429, 429], 1]);
  });
});

describe("les messages sans réponse quand l'agent n'a pas la main", () => {
  /** La conversation jusqu'à `n` messages de la personne depuis la dernière réponse reçue. */
  const remplir = (q: Equipe, n: number, nom = "plein") => q.sql(`WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${n}) INSERT INTO messages (conversation, personne, canal, sens, auteur, genre, externe, etat, marque, le, canal_le) SELECT 1, 1, 'site', 'entrant', 'personne', 'image', '${nom}-' || i, 'recu', 'main', ?1, ?1 FROM s`, q.heure);

  it.each(["a_repondre", "humain"])("%s : cent au plus, puis 429 et rien ne se garde ; une réponse de l'équipe partie rouvre la place", async (etat) => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    if (etat === "humain") await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await remplir(q, 99);
    const message = nommer();
    expect((await ecrire(q, personne, "Le centième", { message, ...sansAttendre })).statut).toBe(200);
    expect(await ecrire(q, personne, "Un de trop", sansAttendre)).toEqual(refus(429, "trop_de_messages"));
    expect((await ecrire(q, personne, "Le centième", { message, ...sansAttendre })).statut).toBe(200);
    expect(await entrants(q)).toBe(101);
    await repondre(q, conversation, "Je vous appelle.");
    expect(await ecrire(q, personne, "Pas encore partie", sansAttendre)).toEqual(refus(429, "trop_de_messages"));
    await q.passer(0);
    expect((await ecrire(q, personne, "D'accord", sansAttendre)).statut).toBe(200);
  });

  it("au-delà de cent, un mot d'alerte passe une fois par prise, et son texte part", async () => {
    const q = await equipe();
    const { personne, conversation } = await servi(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await remplir(q, 100);
    expect(await ecrire(q, personne, "Un de trop", sansAttendre)).toEqual(refus(429, "trop_de_messages"));
    expect((await ecrire(q, personne, "urgence", sansAttendre)).statut).toBe(200);
    expect(await ecrire(q, personne, "urgence", sansAttendre)).toEqual(refus(429, "trop_de_messages"));
    await q.passer(0);
    expect(textes(await lire(q, personne, sansAttendre)).at(-1)).toBe(TEXTES.alerte);
    await remplir(q, 100, "encore");
    expect(await ecrire(q, personne, "urgence", sansAttendre)).toEqual(refus(429, "trop_de_messages"));
  });

  it("vaut pour tous les canaux, et pas quand l'agent a la main", async () => {
    const q = await equipe();
    const { personne } = await q.ecrire("urgence");
    await q.passer();
    await q.ecrire("Bonjour", personne);
    await remplir(q, 99);
    expect(await q.i.essaiEcrire({ texte: "Un de trop", personne })).toMatchObject({ refus: "trop_de_messages" });
    await q.appeler("/v1/equipe/rendre", { conversation: rang(1), auteur: "camille" });
    await q.ecrire("Bonjour", personne);
  });
});

describe("les attentes", () => {
  it("cinq par visiteur : la sixième fait rendre la plus ancienne, les autres attendent toujours", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const attendre = async () => {
      const r = lire(q, personne, { depuis: rang(3) });
      expect(await auBoutDe(r, 100)).toBe("attend");
      return { r };
    };
    const premiere = await attendre();
    const autres = [];
    for (let n = 1; n < ATTENTES_PERSONNE; n++) autres.push(await attendre());
    expect(await auBoutDe(premiere.r, 50)).toBe("attend");
    autres.push(await attendre());
    expect(await auBoutDe(premiere.r, 1000)).toEqual({ statut: 200, corps: { messages: [], rang: rang(3), en_cours: false } });
    for (const { r } of autres) expect(await auBoutDe(r, 20)).toBe("attend");
    await repondre(q, conversation, "Je vous appelle.");
    await q.passer(0);
    for (const { r } of autres) expect(textes(await r)).toEqual(["Je vous appelle."]);
    expect(ATTENTES_PERSONNE).toBe(5);
  });

  it("trois pages ouvertes qui présentent leur rang en boucle attendent toutes, chacune jusqu'à sa borne", async () => {
    const q = await equipe();
    await q.regler({ attente: 400 });
    const { personne } = await servi(q);
    for (let tour = 1; tour <= 3; tour++) {
      const pages = Array.from({ length: 3 }, () => lire(q, personne, { depuis: rang(3) }));
      await attentes(q, 3 * tour);
      for (const p of pages) expect(await auBoutDe(p, 50)).toBe("attend");
      for (const p of pages) expect((await p).corps).toEqual({ messages: [], rang: rang(3), en_cours: false });
    }
  });

  it("au-delà de deux cents dans l'entreprise, l'appel répond sans attendre ; finies, leurs places sont rendues", async () => {
    const q = await equipe();
    await q.regler({ attente: 7_000 });
    const personnes = Array.from({ length: ATTENTES_ENTREPRISE / ATTENTES_PERSONNE + 1 }, visiteur);
    for (const p of personnes) await q.sql("INSERT INTO personnes (canal, identifiant_e, identifiant_c, cree_le) VALUES ('site', ?, 'c', 1)", await q.i.essaiEmpreinte("site", p));
    const derniere = personnes.pop()!;
    const pleines = Array.from({ length: ATTENTES_PERSONNE }, () => personnes).flat().map((p) => lire(q, p));
    await attentes(q, ATTENTES_ENTREPRISE);
    expect(await auBoutDe(lire(q, derniere), 1_000)).toEqual({ statut: 200, corps: { messages: [], rang: rang(0), en_cours: false } });
    expect(new Set((await Promise.all(pleines)).map((r) => r.statut))).toEqual(new Set([200]));
    void lire(q, derniere);
    await attentes(q, ATTENTES_ENTREPRISE + 1);
  });

  it("une coupure pendant l'attente : 409, rien n'est rendu ; le message reste, et le rejeu le retrouve", async () => {
    const q = await equipe();
    await q.regler({ attente: 500 });
    const [personne, message] = [visiteur(), nommer()];
    const p = ecrire(q, personne, "Bonjour", { message });
    await gardes(q, 1);
    await q.i.couper();
    expect(await p).toEqual(refus(409, "coupee"));
    await q.i.relancer();
    expect((await ecrire(q, personne, "Bonjour", { message, ...sansAttendre })).corps.message).toEqual(rang(1));
    expect(await entrants(q)).toBe(1);
  });

  it("l'instance tombe pendant l'attente : 503, puis le rejeu rend le même message et la réponse", async () => {
    const q = await equipe();
    const [personne, message] = [visiteur(), nommer()];
    const p = ecrire(q, personne, "Bonjour", { message });
    await gardes(q, 1);
    await q.tomber();
    expect((await p).statut).toBe(503);
    const rejoue = ecrire(q, personne, "Bonjour", { message });
    expect(await auBoutDe(rejoue)).toBe("attend");
    await q.passer(0);
    const r = await rejoue;
    expect([r.corps.message, textes(r), await entrants(q)]).toEqual([rang(1), [TEXTES.mention, REPONSE], 1]);
  });

  it("la personne effacée pendant l'attente n'est plus connue", async () => {
    const q = await equipe();
    await q.regler({ attente: 500 });
    const { personne } = await servi(q);
    const p = lire(q, personne, { depuis: rang(3) });
    await attentes(q, 1);
    await q.appeler("/v1/administration/effacer", {}, { personne, canal: "site" });
    expect(await p).toEqual(refus(404, "personne_inconnue"));
  });
});

describe("les attaques", () => {
  it("un identifiant court, trop long, hors alphabet, ou un numéro de téléphone : refusé, rien ne naît", async () => {
    const q = await equipe();
    for (const personne of ["33600000000", "+33600000000", "x".repeat(31), "x".repeat(129), `${"x".repeat(40)}é`, `${"x".repeat(40)} `, `${"x".repeat(40)}.`])
      for (const r of [await ecrire(q, personne, "Bonjour", sansAttendre), await lire(q, personne, sansAttendre)]) expect(r, personne).toEqual(refus(400, "identifiant"));
    expect(await q.sql("SELECT id FROM personnes")).toEqual([]);
    for (const personne of ["x".repeat(32), "x".repeat(128)]) expect((await ecrire(q, personne, "Bonjour", sansAttendre)).statut).toBe(200);
  });

  it("l'identifiant d'une personne de l'équipe sur un autre canal ne donne jamais son rôle", async () => {
    const q = await equipe();
    const numero = "33600000000".padStart(32, "0");
    await q.sql("INSERT INTO personnes (canal, identifiant_e, identifiant_c, role, cree_le) VALUES ('whatsapp', ?, 'c', 'direction', 1)", await q.i.essaiEmpreinte("whatsapp", numero));
    expect((await ecrire(q, numero, "Bonjour", sansAttendre)).statut).toBe(200);
    expect(await q.sql("SELECT canal, role FROM personnes ORDER BY id")).toEqual([{ canal: "whatsapp", role: "direction" }, { canal: "site", role: "visiteur" }]);
  });

  it("la clé du site sous un autre canal : 403, et la personne de cet autre canal reste à part", async () => {
    const q = await equipe();
    const { personne: autre } = await q.ecrire("Bonjour");
    for (const canal of ["essai", "whatsapp", "instagram"])
      for (const personne of [autre, visiteur()])
        for (const chemin of ["ecrire", "lire"]) expect(await q.appeler(`/v1/site/${chemin}`, chemin === "ecrire" ? { message: nommer(), texte: "Bonjour" } : {}, { personne, canal }), `${canal} ${chemin}`).toEqual(refus(403, "hors_portee"));
    expect(await q.sql("SELECT canal FROM personnes")).toEqual([{ canal: "essai" }]);
    expect(await entrants(q)).toBe(1);
  });

  it("la clé du site ne lit, n'agit ni n'exporte ; les autres clés n'écrivent ni ne lisent au nom d'un visiteur", async () => {
    const q = await equipe();
    const { personne, conversation } = await servi(q);
    for (const [chemin, corps, plus] of [
      ["/v1/equipe/file", { etat: "a_repondre" }, {}], ["/v1/equipe/messages", { conversation }, {}], ["/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Bonjour", cle: cle() }, {}],
      ["/v1/equipe/personne", {}, { personne, canal: "site" }], ["/v1/administration/effacer", {}, { personne, canal: "site" }], ["/v1/export", { table: "messages" }, {}],
    ] as const) expect((await q.appeler(chemin, corps, { portee: "site", ...plus })).statut, chemin).toBe(403);
    for (const portee of ["equipe", "administration", "export"] as const)
      for (const [chemin, corps] of [["/v1/site/ecrire", { message: nommer(), texte: "Bonjour" }], ["/v1/site/lire", {}]] as const) expect((await q.appeler(chemin, corps, { portee, personne })).statut, `${portee} ${chemin}`).toBe(403);
    expect([await entrants(q), await q.sql("SELECT id FROM messages WHERE auteur = 'humain'")]).toEqual([1, []]);
  });

  it("un visiteur ne lit que sa conversation : la personne du corps est refusée, celle de l'enveloppe seule compte", async () => {
    const q = await equipe();
    const a = await servi(q);
    const b = visiteur();
    await ecrire(q, b, "Bonjour", sansAttendre);
    expect((await lire(q, b, sansAttendre)).corps).toEqual({ messages: [], rang: rang(0), en_cours: true });
    expect(await lire(q, b, { personne: a.personne })).toEqual(refus(400, "champs"));
    expect(await lire(q, b, { conversation: a.conversation })).toEqual(refus(400, "champs"));
    expect(await q.appeler("/v1/site/lire", {})).toEqual(refus(400, "personne"));
  });

  it("un corps mal formé : 400, et rien ne s'écrit", async () => {
    const q = await equipe();
    const personne = visiteur();
    const bon = { message: nommer(), texte: "Bonjour" };
    const cas: [string, Json, string][] = [
      ...[undefined, 1, "court", "x".repeat(65), "un message-avec-des espaces"].map((message): [string, Json, string] => ["ecrire", { ...bon, message }, "message"]),
      ...[undefined, 1, "", " \n", "x".repeat(4001), "\ud800", "\u0001".repeat(3_000)].map((texte): [string, Json, string] => ["ecrire", { ...bon, texte }, "texte"]),
      ...["non", 0, null].flatMap((attendre): [string, Json, string][] => [["ecrire", { ...bon, attendre }, "attendre"], ["lire", { attendre }, "attendre"]]),
      ["ecrire", { ...bon, depuis: 3 }, "rang"], ["lire", { depuis: { epoque: 0, numero: 1 } }, "rang"], ["ecrire", { ...bon, role: "direction" }, "champs"],
    ];
    for (const [route, corps, motif] of cas) expect(await q.appeler(`/v1/site/${route}`, corps, { personne }), JSON.stringify(corps).slice(0, 80)).toEqual(refus(400, motif));
    expect([await entrants(q), await q.sql("SELECT id FROM personnes")]).toEqual([0, []]);
  });

  it("un corps de plus de 32 Kio s'arrête à la porte ; une route de l'équipe garde ses 64 Kio", async () => {
    const q = await equipe();
    const personne = visiteur();
    const long = (n: number) => JSON.stringify({ message: nommer(), texte: "Bonjour" }).padEnd(n, " ");
    expect((await q.appeler("/v1/site/ecrire", long(CORPS_SITE_MAX + 1), { personne })).statut).toBe(413);
    expect((await q.appeler("/v1/site/ecrire", JSON.stringify({ message: nommer(), texte: "Bonjour", ...sansAttendre }).padEnd(CORPS_SITE_MAX, " "), { personne })).statut).toBe(200);
    expect((await q.appeler("/v1/equipe/file", JSON.stringify({ etat: "a_repondre" }).padEnd(CORPS_SITE_MAX + 1, " "))).statut).toBe(200);
  });

  it("une personne bloquée : 409, et rien ne se garde", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    expect((await q.appeler("/v1/equipe/bloquer", {}, { personne, canal: "site" })).statut).toBe(200);
    expect(await ecrire(q, personne, "Encore", sansAttendre)).toEqual(refus(409, "personne_bloquee"));
    expect(await entrants(q)).toBe(1);
  });

  it("ce qui avait été signé avant l'effacement de la personne ne la fait pas renaître", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const avant = await q.signer("/v1/site/ecrire", { message: nommer(), texte: "Bonjour", ...sansAttendre }, { personne });
    q.heure += SECONDE;
    await q.appeler("/v1/administration/effacer", {}, { personne, canal: "site" });
    q.heure += SECONDE;
    expect(await q.envoyer(avant)).toEqual(refus(409, "effacee"));
    expect(await q.sql("SELECT id FROM personnes")).toEqual([]);
    q.heure += SECONDE;
    expect((await ecrire(q, personne, "Me revoilà", sansAttendre)).statut).toBe(200);
  });

  it("une entreprise coupée n'écrit ni n'accuse", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.i.couper();
    expect([await ecrire(q, personne, "Encore", { depuis: rang(3) }), await lire(q, personne, { depuis: rang(3) })]).toEqual([refus(409, "coupee"), refus(409, "coupee")]);
    expect([await entrants(q), await q.sql("SELECT lu_rang FROM personnes")]).toEqual([1, [{ lu_rang: 0 }]]);
  });

  it("aucune ligne du journal ne porte un identifiant ni un texte", async () => {
    const q = await equipe();
    const { personne } = await servi(q, "une phrase à taire");
    await q.sql("UPDATE messages SET texte_c = 'abîmé' WHERE id = 2");
    await lire(q, personne);
    await ecrire(q, personne, "x".repeat(4001));
    const lignes = await journal(q);
    expect(lignes.map((l) => (JSON.parse(l) as Json).entreprises)).toContain("lecture-illisible");
    // Celles des autres instances comprises : une ligne mal écrite ne nommerait pas la sienne.
    expect((await q.i.essaiJournal("")).filter((l) => [personne, "une phrase"].some((x) => l.includes(x)))).toEqual([]);
  });
});

it("chaque lecture réussie se compte dans le jour, comme celles de l'équipe ; une écriture et un refus, non", async () => {
  const q = await equipe();
  const { personne } = await servi(q);
  for (let n = 0; n < 2; n++) await lire(q, personne, sansAttendre);
  await lire(q, visiteur(), sansAttendre);
  expect(await q.sql("SELECT issue, canal, n FROM compteurs WHERE issue LIKE 'lu%'")).toEqual([{ issue: "lu_site", canal: "", n: 2 }]);
});

it("les plafonds d'un tour valent pour le site : au plafond, le texte de l'entreprise revient", async () => {
  const q = await equipe({ plafonds: { ...PLAFONDS, tours_personne_jour: 1 } });
  const { personne } = await servi(q);
  const p = ecrire(q, personne, "Et demain ?", { depuis: rang(3) });
  await gardes(q, 2);
  await q.passer(0);
  expect(textes(await p)).toEqual([TEXTES.panne]);
});
