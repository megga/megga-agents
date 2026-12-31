// L'alarme et son filet (plan 26.E, E2) : la reprise d'un tour interrompu, l'échéance en erreur à côté des autres, les tours ensemble,
// l'alarme perdue rattrapée par une requête puis par le passage planifié, la nuit.

import { env } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { EN_PARALLELE, ETAPES, PASSAGE_MS, REPLI_MS, SECOURS_MS } from "../../entreprises/src/entreprise/alarme";
import { BORNE_TOUR_MS } from "../../entreprises/src/entreprise/tour";
import { CRON_FILET, CRON_NUIT, passer, planifie } from "../../entreprises/src/porte/passage";
// @ts-ignore : le fichier tel qu'il est écrit.
import WRANGLER from "../../entreprises/wrangler.jsonc?raw";
import { baseCassee, creee, enRoutage, environnement, instance, instancesCassees, neuf } from "./outils";
import { CONFIG_TOUR, ouvrirPorte, RESERVE, SECONDE, type Servie, servie, TEXTES } from "./tours";

const REPONSE = "Nous sommes ouverts du mardi au samedi.";
const JOUR = 24 * 3600 * SECONDE;
const echeances = (s: Servie) => s.sql("SELECT conversation, genre, essais FROM echeances WHERE genre <> 'nuit' ORDER BY conversation, genre");

/** Un tour resté ouvert parce que l'instance est tombée pendant qu'il composait. */
async function interrompu(porte: string) {
  const s = await servie();
  const { personne } = await s.ecrire("Bonjour");
  await s.prevoir({ texte: "Trop tard.", porte });
  const passage = s.passer().catch(() => undefined);
  await s.attendre(1);
  await s.tomber();
  await passage;
  return { s, personne };
}

describe("un tour interrompu", () => {
  it("est repris une fois après sa borne, et finit ; l'appel perdu compte sa réserve", async () => {
    const { s, personne } = await interrompu("chute-1");
    expect([await s.tours(), await echeances(s)]).toEqual([[null], [{ conversation: 1, genre: "reprise", essais: 0 }]]);
    await s.passer(BORNE_TOUR_MS - 10 * SECONDE);
    expect(await s.tours()).toEqual([null]);
    await s.passer(20 * SECONDE);
    expect(await s.sql("SELECT issue, reprises, cout FROM tours")).toEqual([{ issue: "repondu", reprises: 1, cout: RESERVE + 500 }]);
    expect(await s.lus(personne)).toEqual([TEXTES.mention, REPONSE]);
    expect(await s.sql("SELECT n FROM compteurs WHERE issue = 'argent'")).toEqual([{ n: RESERVE + 500 }]);
    const [a, b] = await s.recues();
    expect(a.tache).toBe(b.tache);
  });

  it("interrompu deux fois, il est clos comme une panne du modèle, sans troisième appel", async () => {
    const { s, personne } = await interrompu("chute-2");
    await s.prevoir({ texte: "Trop tard.", porte: "chute-2" });
    const passage = s.passer(BORNE_TOUR_MS).catch(() => undefined);
    await s.attendre(2);
    await s.tomber();
    await passage;
    await s.passer(BORNE_TOUR_MS + SECONDE);
    expect(await s.sql("SELECT issue, reprises, cout FROM tours")).toEqual([{ issue: "interrompu", reprises: 1, cout: 2 * RESERVE }]);
    expect([await s.lus(personne), (await s.recues()).length]).toEqual([[TEXTES.mention, TEXTES.panne], 2]);
    expect(await s.sql("SELECT etat, main_raison FROM conversations")).toEqual([{ etat: "a_repondre", main_raison: "interrompu" }]);
  });

  it("un message arrivé entre-temps attend, puis reçoit un autre tour", async () => {
    const { s, personne } = await interrompu("chute-3");
    await s.ecrire("Vous êtes là ?", personne);
    await s.passer();
    expect(await s.tours()).toEqual([null]);
    expect(await echeances(s)).toEqual([{ conversation: 1, genre: "reprise", essais: 0 }, { conversation: 1, genre: "tour", essais: 0 }]);
    // La reprise voit le message arrivé depuis : sa réponse ne s'écrit pas, et le tour suivant répond à tout.
    await s.passer(BORNE_TOUR_MS);
    await s.passer(5 * SECONDE);
    expect([await s.tours(), await s.lus(personne)]).toEqual([["depasse", "repondu"], [TEXTES.mention, REPONSE]]);
  });

  it("coupée entre-temps, l'entreprise ne fait plus rien composer", async () => {
    const { s, personne } = await interrompu("chute-4");
    await s.i.couper();
    await s.passer(BORNE_TOUR_MS + SECONDE);
    expect([await s.tours(), await s.lus(personne), (await s.recues()).length]).toEqual([["coupure"], [], 1]);
  });

  it("repris sous une configuration devenue incomplète, il ne fait rien composer non plus", async () => {
    const { s, personne } = await interrompu("chute-5");
    await s.i.configurer({ config: { ...CONFIG_TOUR, textes: { ...TEXTES, identite: undefined } }, maintenant: s.heure });
    await s.passer(BORNE_TOUR_MS + SECONDE);
    expect([await s.tours(), await s.lus(personne), (await s.recues()).length]).toEqual([["config_incomplete"], [], 1]);
  });

  it("encore vivant dans l'instance, il n'est pas doublé, et l'essai d'avant une reprise n'écrit plus rien", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.prevoir({ texte: "D'avant la reprise.", porte: "vivant" });
    const passage = s.passer();
    await s.attendre(1);
    const second = s.passer(BORNE_TOUR_MS + SECONDE);
    // Une autre personne écrit : le passage en cours relit les échéances, et trouve la reprise due.
    await s.ecrire("Bonsoir");
    await new Promise((r) => setTimeout(r, 100));
    expect((await s.recues()).length).toBe(1);
    // Une reprise passée par ailleurs : le tour n'est plus celui de cet essai.
    await s.sql("UPDATE tours SET reprises = 1");
    await ouvrirPorte("vivant");
    await Promise.all([passage, second]);
    expect((await s.lus(personne)).includes("D'avant la reprise.")).toBe(false);
  });
});

describe("les échéances", () => {
  it("une échéance en erreur se repousse, de plus en plus loin, et les autres passent", async () => {
    const s = await servie();
    const malade = await s.ecrire("Bonjour");
    const saine = await s.ecrire("Bonjour");
    await s.sql("UPDATE messages SET texte_c = 'abîmé' WHERE id = 1");
    await s.passer();
    expect((await s.lus(saine.personne)).length).toBe(2);
    expect([await s.lus(malade.personne), await echeances(s)]).toEqual([[], [{ conversation: 1, genre: "tour", essais: 1 }]]);
    const quand = async () => (await s.sql("SELECT quand FROM echeances WHERE genre = 'tour'"))[0].quand - s.heure;
    expect([await quand(), (await s.i.essaiAlarme())! - s.heure]).toEqual([REPLI_MS, REPLI_MS]);
    await s.passer(REPLI_MS);
    expect(await quand()).toBe(2 * REPLI_MS);
    for (let n = 0; n < 12; n++) await s.passer(3600 * SECONDE);
    expect(await quand()).toBe(3600 * SECONDE);
  });

  it("une échéance d'un genre inconnu ne tourne pas à vide et n'arrête rien", async () => {
    const s = await servie();
    await s.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (7, 'plus_tard', 1, 1)");
    const { personne } = await s.ecrire("Bonjour");
    await s.passer();
    expect([(await s.lus(personne)).length, await echeances(s)]).toEqual([2, [{ conversation: 7, genre: "plus_tard", essais: 1 }]]);
  });

  it("les tours de plusieurs conversations tournent ensemble : l'une n'attend pas le modèle de l'autre", async () => {
    const s = await servie();
    const lente = await s.ecrire("Bonjour");
    await s.prevoir({ texte: "Enfin.", porte: "ensemble" });
    const passage = s.passer();
    await s.attendre(1);
    // Une autre écrit pendant que le premier tour compose : le même passage la sert.
    const vive = await s.ecrire("Bonjour");
    s.heure += 3 * SECONDE;
    await s.regler({ heure: s.heure });
    await vi.waitFor(async () => expect((await s.lus(vive.personne)).length).toBe(2), { timeout: 8000 });
    expect(await s.lus(lente.personne)).toEqual([]);
    await ouvrirPorte("ensemble");
    await passage;
    expect(await s.lus(lente.personne)).toEqual([TEXTES.mention, "Enfin."]);
  });

  it("plus de conversations que de places : toutes sont servies dans le même passage", async () => {
    const s = await servie();
    const personnes = [];
    for (let n = 0; n < 9; n++) personnes.push((await s.ecrire("Bonjour")).personne);
    await s.passer(4 * SECONDE);
    expect(await s.tours()).toEqual(Array(9).fill("repondu"));
  });

  /** L'heure avance sans que l'alarme soit livrée : le passage en cours voit ce qui vient d'échoir. */
  const avancer = async (s: Servie, ms = 3 * SECONDE) => s.regler({ heure: (s.heure += ms) });
  /** Quelqu'un d'autre écrit : le passage en cours relit tout de suite ce qui est dû, sans attendre son minuteur. */
  const rejuger = async (s: Servie) => {
    await s.ecrire("stop");
    await new Promise((r) => setTimeout(r, 200));
  };

  it("un mot d'alerte n'attend pas la place d'une composition ; un message ordinaire, si, sans tour ouvert ni réserve", async () => {
    const s = await servie();
    for (let n = 0; n < EN_PARALLELE; n++) await s.ecrire("Bonjour");
    await s.prevoir(...Array(EN_PARALLELE).fill({ texte: REPONSE, porte: "places" }));
    const passage = s.passer();
    await s.attendre(EN_PARALLELE);
    const ordinaire = await s.ecrire("Bonjour");
    const alertee = await s.ecrire("C'est une urgence");
    await avancer(s);
    try {
      await vi.waitFor(async () => expect(await s.lus(alertee.personne)).toEqual([TEXTES.mention, TEXTES.alerte]), { timeout: 4000 });
      expect([(await s.recues()).length, await s.tours()]).toEqual([EN_PARALLELE, [...Array(EN_PARALLELE).fill(null), "alerte"]]);
      expect(await s.sql("SELECT essais FROM echeances WHERE genre = 'tour'")).toEqual([{ essais: 0 }]);
    } finally {
      await ouvrirPorte("places");
      await passage;
    }
    // Une place libérée, le même passage le sert.
    expect(await s.lus(ordinaire.personne)).toEqual([TEXTES.mention, REPONSE]);
  });

  it("un mot d'alerte pendant la composition de sa propre conversation : le tour est clos avec sa réserve, sa réponse ne s'écrit pas", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.prevoir({ texte: "Trop tard.", porte: "la-sienne", cout: RESERVE + 300 });
    const passage = s.passer();
    await s.attendre(1);
    await s.ecrire("urgence", personne);
    await avancer(s);
    try {
      await vi.waitFor(async () => expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte]), { timeout: 4000 });
      expect(await s.sql("SELECT issue, cout FROM tours ORDER BY id")).toEqual([{ issue: "depasse", cout: RESERVE }, { issue: "alerte", cout: 0 }]);
      expect(await echeances(s)).toEqual([]);
    } finally {
      await ouvrirPorte("la-sienne");
      await passage;
    }
    // La réponse arrivée après n'écrit que ce qui dépasse la réserve.
    expect([await s.lus(personne), await s.tours(), (await s.sql("SELECT n FROM compteurs WHERE issue = 'argent'"))[0].n]).toEqual([[TEXTES.mention, TEXTES.alerte], ["depasse", "alerte"], RESERVE + 300]);
    expect(await s.sql("SELECT etat, main_raison FROM conversations")).toEqual([{ etat: "a_repondre", main_raison: "alerte" }]);
  });

  it("un message ordinaire pendant la composition de sa conversation attend sa fin, sans second tour, puis part aussitôt", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.prevoir({ texte: "Trop tard.", porte: "suite" });
    const passage = s.passer();
    await s.attendre(1);
    await s.ecrire("Et le lundi ?", personne);
    await avancer(s);
    await rejuger(s);
    expect([await s.tours(), (await s.recues()).length]).toEqual([[null], 1]);
    // Son échéance n'a pas bougé : rien ne la fera attendre une fois la composition finie.
    expect(await s.sql("SELECT quand FROM echeances WHERE genre = 'tour' AND conversation = 1")).toEqual([{ quand: s.heure - 500 }]);
    await ouvrirPorte("suite");
    await passage;
    expect([await s.tours(), await s.lus(personne)]).toEqual([["depasse", "repondu"], [TEXTES.mention, REPONSE]]);
  });

  it.each([["sa conversation compose", 1], ["toutes les places sont prises", EN_PARALLELE]])("un mot d'alerte arrivé après le plafond du regroupement se juge aussitôt ; %s", async (_, compositions) => {
    const s = await servie();
    const premiers = [];
    for (let n = 0; n < compositions; n++) premiers.push(await s.ecrire("Bonjour"));
    await s.prevoir(...Array(compositions).fill({ texte: REPONSE, porte: `plafond-${compositions}` }));
    const passage = s.passer();
    await s.attendre(compositions);
    const { personne } = await s.ecrire("allô ?", compositions === 1 ? premiers[0].personne : undefined);
    const conversation = compositions === 1 ? 1 : compositions + 1;
    const quand = async () => (await s.sql("SELECT quand - depuis AS d FROM echeances WHERE genre = 'tour' AND conversation = ?", conversation))[0].d;
    try {
      await avancer(s, 8 * SECONDE);
      await rejuger(s);
      await s.ecrire("vous êtes là ?", personne);
      await avancer(s, 3 * SECONDE);
      await rejuger(s);
      // Le plafond du regroupement est passé : le message suivant ne déplace plus l'échéance.
      expect(await quand()).toBe(10 * SECONDE);
      await s.ecrire("urgence", personne);
      await vi.waitFor(async () => expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte]), { timeout: 4000 });
      expect((await s.recues()).length).toBe(compositions);
    } finally {
      await ouvrirPorte(`plafond-${compositions}`);
      await passage;
    }
  });

  it("passé le temps des compositions, un mot d'alerte s'ouvre encore tant que l'une d'elles court", async () => {
    const s = await servie();
    await s.ecrire("Bonjour");
    await s.prevoir({ texte: REPONSE, porte: "longue" });
    const passage = s.passer();
    await s.attendre(1);
    await avancer(s, PASSAGE_MS);
    const { personne } = await s.ecrire("urgence");
    await avancer(s);
    try {
      await rejuger(s);
      await vi.waitFor(async () => expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte]), { timeout: 4000 });
    } finally {
      await ouvrirPorte("longue");
      await passage;
    }
  });

  it("une reprise attend sa place comme les autres", async () => {
    const { s, personne } = await interrompu("chute-6");
    for (let n = 0; n < EN_PARALLELE; n++) await s.ecrire("Bonjour");
    await s.prevoir(...Array(EN_PARALLELE).fill({ texte: REPONSE, porte: "reprise-place" }));
    const passage = s.passer(BORNE_TOUR_MS - 10 * SECONDE);
    await s.attendre(1 + EN_PARALLELE);
    await avancer(s, 20 * SECONDE);
    await rejuger(s);
    expect((await s.recues()).length).toBe(1 + EN_PARALLELE);
    await ouvrirPorte("reprise-place");
    await passage;
    expect(await s.lus(personne)).toEqual([TEXTES.mention, REPONSE]);
  });

  it("une ouverture qui échoue rend sa place : le passage finit, et l'échéance revient plus tard", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.sql("CREATE TRIGGER panne_tour BEFORE INSERT ON tours BEGIN SELECT RAISE(ABORT, 'panne'); END");
    await s.passer();
    expect([await s.tours(), await echeances(s)]).toEqual([[], [{ conversation: 1, genre: "tour", essais: 1 }]]);
    await s.sql("DROP TRIGGER panne_tour");
    await s.passer(REPLI_MS);
    expect(await s.lus(personne)).toEqual([TEXTES.mention, REPONSE]);
  }, 10_000);

  it("les ouvertures menées ensemble sont comptées, et toutes passent", async () => {
    const s = await servie();
    for (let n = 0; n < ETAPES + 5; n++) await s.ecrire("urgence");
    await s.i.essaiEnsemble();
    await s.passer(4 * SECONDE);
    expect(await s.i.essaiEnsemble()).toBe(ETAPES);
    expect(await s.tours()).toEqual(Array(ETAPES + 5).fill("alerte"));
  });

  it("jamais plus de compositions que de places, même quand beaucoup attendent", async () => {
    const s = await servie();
    for (let n = 0; n < 3 * EN_PARALLELE; n++) await s.ecrire("Bonjour");
    await s.prevoir(...Array(EN_PARALLELE).fill({ texte: REPONSE, porte: "beaucoup" }));
    const passage = s.passer(4 * SECONDE);
    await s.attendre(EN_PARALLELE);
    await new Promise((r) => setTimeout(r, 200));
    expect([(await s.recues()).length, (await s.tours()).length]).toEqual([EN_PARALLELE, EN_PARALLELE]);
    await ouvrirPorte("beaucoup");
    await passage;
    expect(await s.tours()).toEqual(Array(3 * EN_PARALLELE).fill("repondu"));
  });

  it("un seul tour ouvert par conversation, même si l'alarme est livrée deux fois", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.prevoir({ texte: REPONSE, porte: "double" });
    s.heure += 3 * SECONDE;
    const passages = [s.i.essaiReveil(s.heure), s.i.essaiReveil(s.heure)];
    await s.attendre(1);
    await ouvrirPorte("double");
    await Promise.all(passages);
    expect([await s.tours(), await s.lus(personne), (await s.recues()).length]).toEqual([["repondu"], [TEXTES.mention, REPONSE], 1]);
    // Et la base le tient seule : un second tour ouvert ne s'écrit pas.
    await s.sql("INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES ('0123456789abcdef', 1, 1, 1, 1)");
    expect(await s.sql("INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES ('0123456789abcdeg', 1, 1, 1, 1) ON CONFLICT DO NOTHING RETURNING id")).toEqual([]);
  });

  it("un tour déjà ouvert fait attendre celui qui vient : jamais deux réponses ensemble", async () => {
    const s = await servie();
    await s.ecrire("Bonjour");
    await s.sql("INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES ('0123456789abcdef', 1, 1, 0, ?)", s.heure);
    await s.passer();
    expect([(await s.recues()).length, await s.tours()]).toEqual([0, [null]]);
  });
});

describe("l'alarme", () => {
  it("se réarme d'abord, puis pour la prochaine échéance", async () => {
    const s = await servie();
    await s.ecrire("Bonjour");
    expect(await s.i.essaiAlarme()).toBe(s.heure + 2500);
    await s.prevoir({ texte: REPONSE, porte: "secours" });
    const passage = s.passer();
    await s.attendre(1);
    expect(await s.i.essaiAlarme()).toBe(s.heure + SECOURS_MS);
    await ouvrirPorte("secours");
    await passage;
    const [{ quand }] = await s.sql("SELECT quand FROM echeances WHERE genre = 'nuit'");
    expect(await s.i.essaiAlarme()).toBe(quand);
  });

  it("perdue, elle se rattrape à la première requête, quelle qu'elle soit", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    const attendue = await s.i.essaiAlarme();
    const requetes: ((s: Servie) => Promise<unknown>)[] = [
      (s) => s.i.etat(), (s) => s.i.reveiller(), (s) => s.i.relancer(), (s) => s.i.emise(1), (s) => s.i.essaiLire({ personne, rang: null }), (s) => s.i.essaiLire({ personne: "x", rang: null }),
      (s) => s.i.retirer({ sens: "recu", portee: "site", version: 1 }), (s) => s.i.couper(),
    ];
    for (const r of requetes) {
      await s.i.essaiPerdreAlarme();
      await r(s);
      expect(await s.i.essaiAlarme(), r.toString()).toBe(attendue);
    }
  });

  it("une alarme déjà posée plus tôt n'est pas repoussée par une requête", async () => {
    const s = await servie();
    await s.ecrire("Bonjour");
    s.heure += SECONDE;
    await s.regler({ heure: s.heure });
    await s.ecrire("Bonsoir");
    expect(await s.i.essaiAlarme()).toBe(s.heure + 1500);
  });

  it("aucune instance vide ni effacée n'en garde une", async () => {
    const vide = env.INSTANCES_ENTREPRISES_ESSAI.getByName(neuf("vide"));
    await vide.etat();
    await vide.reveiller();
    expect(await vide.essaiAlarme()).toBeNull();
    const s = await servie();
    await s.ecrire("Bonjour");
    await s.prevoir({ texte: REPONSE, porte: "efface" });
    const passage = s.passer();
    await s.attendre(1);
    await s.i.effacer();
    await ouvrirPorte("efface");
    await passage;
    await s.i.etat();
    expect(await s.i.essaiAlarme()).toBeNull();
    expect(await s.i.essaiSql("SELECT * FROM messages")).toMatchObject({ erreur: expect.stringMatching(/no such table/) });
  });

  it("le moteur la livre pour de bon", async () => {
    const s = await servie();
    // À l'heure du moteur : l'alarme part d'elle-même au bout de l'attente.
    await s.i.essaiRegler({ heure: undefined, reelle: true });
    const { personne } = await s.ecrire("Bonjour");
    await vi.waitFor(async () => expect((await s.lus(personne)).length).toBe(2), { timeout: 10_000, interval: 100 });
  });
});

describe("la nuit", () => {
  it("passe une fois par jour, après les tours, et purge sur la durée de l'entreprise", async () => {
    const s = await servie();
    await s.passer();
    const { personne } = await s.ecrire("Bonjour");
    await s.sql("INSERT INTO conversations (id, personne, etat, ouverte_le, dernier_le, close_le) VALUES (50, 9, 'close', 1, 1, ?), (51, 9, 'close', 1, 1, ?)", s.heure - 366 * JOUR, s.heure - 360 * JOUR);
    await s.passer();
    expect((await s.sql("SELECT id FROM conversations WHERE etat = 'close'")).length).toBe(2);
    await s.passer(JOUR);
    expect(await s.sql("SELECT id FROM conversations WHERE etat = 'close'")).toEqual([{ id: 51 }]);
    expect(await s.sql("SELECT quand, essais FROM echeances WHERE genre = 'nuit'")).toEqual([{ quand: s.heure + JOUR, essais: 0 }]);
    expect((await s.lus(personne)).length).toBe(2);
  });

  it("en erreur, elle se repousse et n'arrête pas les tours", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.passer();
    await s.sql("INSERT INTO config (version, contenu_c, posee_le) VALUES (9, 'abîmé', 1)");
    await s.passer(2 * JOUR);
    expect(await s.sql("SELECT quand, essais FROM echeances WHERE genre = 'nuit'")).toEqual([{ quand: s.heure + REPLI_MS, essais: 1 }]);
    expect((await s.lus(personne)).length).toBe(2);
  });
});

describe("le passage planifié", () => {
  it("rattrape l'alarme perdue de chaque entreprise en service, coupée comprise, malgré la panne d'une autre", async () => {
    const a = await servie();
    const b = await servie();
    await a.ecrire("Bonjour");
    await b.ecrire("Bonjour");
    await b.i.couper();
    for (const s of [a, b]) await s.i.essaiPerdreAlarme();
    // La première instance jointe se casse ; les autres sont réveillées.
    await passer({ ...a.e, ENTREPRISES: instancesCassees("reveiller") }, CRON_FILET, a.heure);
    const premier = [await a.i.essaiAlarme(), await b.i.essaiAlarme()];
    expect(premier.filter((x) => x !== null).length).toBeGreaterThanOrEqual(1);
    await passer(a.e, CRON_FILET, a.heure);
    expect([await a.i.essaiAlarme(), await b.i.essaiAlarme()]).toEqual([a.heure + 2500, b.heure + 2500]);
  });

  it("ne réveille pas une entreprise effacée", async () => {
    const e = await environnement();
    const id = await creee(e);
    await (await instance(e, id)).essaiPerdreAlarme();
    await enRoutage("UPDATE entreprises SET etat = 'efface', efface_le = 1 WHERE id = ? RETURNING id", id);
    await passer(e, CRON_FILET, 1);
    expect(await (await instance(e, id)).essaiAlarme()).toBeNull();
  });

  it("purge la base de routage une fois par jour, et sa panne ne sort pas", async () => {
    const e = await environnement();
    const maintenant = Date.parse("2028-06-01T03:23:00Z");
    const id = await creee(e);
    await planifie(e, CRON_FILET, maintenant);
    expect((await enRoutage("SELECT id FROM actes WHERE entreprise = ?", id)).length).toBe(1);
    await planifie(e, CRON_NUIT, maintenant);
    expect(await enRoutage("SELECT id FROM actes WHERE entreprise = ?", id)).toEqual([]);
    await planifie({ ...e, ROUTAGE: baseCassee("SELECT id, zone") }, CRON_FILET, maintenant);
  });

  it("ses heures sont celles de la configuration du Worker", () => {
    const crons = JSON.parse(WRANGLER.match(/"crons":\s*(\[[^\]]*\])/)![1]);
    expect(crons).toEqual([CRON_FILET, CRON_NUIT]);
  });
});
