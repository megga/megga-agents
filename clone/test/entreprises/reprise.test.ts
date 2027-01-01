// Ce que l'alarme fait sans qu'on le demande (plan 26.E, E4) : la main prise qui revient à l'agent, la conversation muette qui se
// ferme, et les compteurs d'un jour clos poussés dans la base de routage.

import { describe, expect, it } from "vitest";
import { aRepondre, type Equipe, equipe, HEURE_MS, servi } from "./equipe";
import { enRoutage } from "./outils";
import { DEBUT, ouvrirPorte, TEXTES } from "./tours";

const JOUR = 24 * HEURE_MS;
const etats = (q: Equipe) => q.sql("SELECT id, etat FROM conversations ORDER BY id");
const passages = (q: Equipe) => q.sql("SELECT de, vers, raison, par FROM passages WHERE raison NOT IN ('equipe', 'alerte') ORDER BY id");

describe("la reprise", () => {
  it("une main prise revient à l'agent à son heure, la mention due, sans tour sur ce qui a été reçu entre-temps", async () => {
    const q = await equipe({ durees: { conversations_jours: 365, fermeture_jours: 30, reprise_heures: 1, repli_heures: 2 } });
    const { personne, conversation } = await servi(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await q.ecrire("Vous êtes là ?", personne);
    await q.passer(0);
    const prise = q.heure;
    expect(await q.i.essaiAlarme()).toBe(prise + HEURE_MS);
    await q.passer(HEURE_MS - 1);
    expect(await etats(q)).toEqual([{ id: 1, etat: "humain" }]);
    await q.passer(1);
    expect([await q.sql("SELECT etat, mention_due, reprise_le FROM conversations"), await passages(q)]).toEqual([[{ etat: "agent", mention_due: 1, reprise_le: null }], [{ de: "humain", vers: "agent", raison: "reprise", par: null }]]);
    await q.passer();
    expect(await q.tours()).toEqual(["repondu"]);
    await q.ecrire("Bonsoir", personne);
    await q.passer();
    expect([await q.tours(), (await q.lus(personne)).filter((t) => t === TEXTES.mention).length]).toEqual([["repondu", "repondu"], 2]);
  });

  it("une réponse de l'humain la repousse", async () => {
    const q = await equipe({ durees: { conversations_jours: 365, fermeture_jours: 30, reprise_heures: 1, repli_heures: 2 } });
    const { conversation } = await servi(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await q.passer(HEURE_MS / 2);
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Bonjour" });
    await q.passer(HEURE_MS / 2);
    expect(await etats(q)).toEqual([{ id: 1, etat: "humain" }]);
    await q.passer(HEURE_MS / 2);
    expect(await etats(q)).toEqual([{ id: 1, etat: "agent" }]);
  });

  it("jamais pour une conversation à répondre, ni pendant une coupure, dont la relance la rattrape", async () => {
    const q = await equipe({ durees: { conversations_jours: 365, fermeture_jours: 30, reprise_heures: 1, repli_heures: 2 } });
    await aRepondre(q);
    const { conversation } = await servi(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await q.i.couper();
    await q.passer(2 * HEURE_MS);
    const [{ quand }] = await q.sql("SELECT MIN(quand) AS quand FROM echeances");
    expect([await etats(q), await q.i.essaiAlarme()]).toEqual([[{ id: 1, etat: "a_repondre" }, { id: 2, etat: "humain" }], quand]);
    await q.i.relancer();
    await q.passer(0);
    expect(await etats(q)).toEqual([{ id: 1, etat: "a_repondre" }, { id: 2, etat: "agent" }]);
  });

  it("pendant qu'un autre tour compose", async () => {
    const q = await equipe({ durees: { conversations_jours: 365, fermeture_jours: 30, reprise_heures: 1, repli_heures: 2 } });
    const { conversation } = await servi(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    q.heure += HEURE_MS - 3000;
    await q.regler({ heure: q.heure });
    await q.ecrire("Bonjour");
    await q.prevoir({ texte: "Oui.", porte: "reprise" });
    const passage = q.passer();
    await q.attendre(2);
    expect((await etats(q))[0].etat).toBe("agent");
    await ouvrirPorte("reprise");
    await passage;
  });
});

describe("la fermeture", () => {
  const apres = async (q: Equipe, ms: number) => {
    for (let n = 0; n < 31 && q.heure < DEBUT + ms; n++) await q.passer(JOUR);
  };

  it("une conversation muette se ferme la nuit, ses valeurs détectées vidées ; à répondre, elle reste", async () => {
    const q = await equipe({ durees: { conversations_jours: 365, fermeture_jours: 7, reprise_heures: 72, repli_heures: 2 } });
    await aRepondre(q);
    const { personne } = await servi(q);
    await q.sql("UPDATE conversations SET detectes_c = 'c'");
    await apres(q, 7 * JOUR);
    expect((await etats(q)).map((x) => x.etat)).toEqual(["a_repondre", "agent"]);
    await q.passer(JOUR);
    expect(await q.sql("SELECT etat, close_le, detectes_c FROM conversations ORDER BY id")).toEqual([{ etat: "a_repondre", close_le: null, detectes_c: "c" }, { etat: "close", close_le: q.heure, detectes_c: null }]);
    expect(await passages(q)).toEqual([{ de: "agent", vers: "close", raison: "fermeture", par: null }]);
    // Un message de plus ouvre une conversation neuve.
    await q.ecrire("Me revoilà", personne);
    expect((await etats(q)).map((x) => x.etat)).toEqual(["a_repondre", "close", "agent"]);
  });

  it("tenue par un humain aussi ; jamais avec un tour ouvert ou un envoi en attente ; toutes, au-delà d'un lot", async () => {
    const q = await equipe({ durees: { conversations_jours: 365, fermeture_jours: 7, reprise_heures: 72, repli_heures: 2 } });
    await q.sql("WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 1203) INSERT INTO conversations (id, personne, compte, etat, ouverte_le, dernier_le) SELECT i, i, '', 'agent', 1, 1 FROM s");
    await q.sql("UPDATE conversations SET etat = 'humain', main_raison = 'equipe', main_le = 1 WHERE id = 1");
    await q.sql("INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES ('0123456789abcdef', 2, 2, 0, 1)");
    await q.sql("INSERT INTO messages (conversation, personne, canal, sens, auteur, texte_c, etat, le) VALUES (3, 3, 'essai', 'sortant', 'humain', 'c', 'a_envoyer', 1)");
    await q.passer(JOUR);
    expect(await q.sql("SELECT id FROM conversations WHERE etat <> 'close' ORDER BY id")).toEqual([{ id: 2 }, { id: 3 }]);
    expect((await q.sql("SELECT COUNT(*) AS n FROM passages WHERE vers = 'close'"))[0].n).toBe(1201);
  });
});

describe("les mesures", () => {
  const mesures = (q: Equipe) => enRoutage("SELECT issue, n FROM mesures WHERE entreprise = ? ORDER BY jour, issue", q.id);

  it("la nuit pousse le total de chaque jour clos, une fois ; le jour en cours attend", async () => {
    const q = await equipe();
    await servi(q);
    await q.passer(20 * HEURE_MS);
    await servi(q);
    await q.passer(4 * HEURE_MS);
    const hier = await mesures(q);
    expect(hier).toEqual(await q.sql("SELECT issue, n FROM compteurs WHERE jour = ? ORDER BY issue", DEBUT - (DEBUT % JOUR)));
    expect(hier.find((x) => x.issue === "repondu")).toEqual({ issue: "repondu", n: 1 });
    await enRoutage("DELETE FROM mesures WHERE entreprise = ? RETURNING n", q.id);
    await q.passer(JOUR);
    // Le premier jour ne se repousse pas.
    expect((await mesures(q)).find((x) => x.issue === "repondu")).toEqual({ issue: "repondu", n: 1 });
  });

  it("une panne de la base de routage n'arrête ni la purge ni la nuit suivante, et le jour se repousse", async () => {
    const q = await equipe();
    await servi(q);
    await q.sql("INSERT INTO conversations (id, personne, etat, ouverte_le, dernier_le, close_le) VALUES (50, 9, 'close', 1, 1, 1)");
    await enRoutage("CREATE TRIGGER panne_mesures BEFORE INSERT ON mesures BEGIN SELECT RAISE(ABORT, 'panne'); END");
    await q.passer(JOUR);
    await enRoutage("DROP TRIGGER panne_mesures");
    expect([await mesures(q), await q.sql("SELECT id FROM conversations WHERE id = 50"), await q.sql("SELECT quand, essais FROM echeances WHERE genre = 'nuit'")]).toEqual([[], [], [{ quand: q.heure + JOUR, essais: 0 }]]);
    await q.passer(JOUR);
    expect((await mesures(q)).find((x) => x.issue === "repondu")).toEqual({ issue: "repondu", n: 1 });
  });
});
