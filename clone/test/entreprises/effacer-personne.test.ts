// L'effacement d'une personne, à la demande de l'entreprise (plan 26.E, E4) : tout ce qui la nomme part d'un bloc, son « stop » et les
// compteurs restent, et rien de ce qui courait pour elle ne la recrée.

import { describe, expect, it } from "vitest";
import { MARGE_RELIVRAISON } from "../../entreprises/src/entreprise/purges";
import { aRepondre, type Equipe, equipe, HEURE_MS, rang, servi } from "./equipe";
import { demande, M_PRIX, ouvrirPorteRelais, PRIX, rendu } from "./avec-gestes";
import { type Json, MINUTE } from "./outils";
import { ouvrirPorte } from "./tours";

const TABLES = ["personnes", "conversations", "messages", "passages", "tours", "appels_gestes", "signaux", "envois_programmes"];
const restes = async (q: Equipe) => {
  const n: Record<string, number> = {};
  for (const t of TABLES) {
    // Le signal d'un effacement ne nomme personne : il n'est pas un reste.
    const [l] = await q.sql(`SELECT COUNT(*) AS n FROM ${t}${t === "signaux" ? " WHERE genre <> 'personne_effacee'" : ""}`);
    if (l.n) n[t] = l.n;
  }
  return n;
};
const effacer = (q: Equipe, personne: string) => q.appeler("/v1/administration/effacer", {}, { personne });
/** Les signaux d'effacement, tels qu'ils attendent ou sont partis. */
const signales = async (q: Equipe): Promise<Json[]> => {
  const l = await q.sql("SELECT id, personne, conversation, message, etat, essais, prochain_le, cree_le, donnees_c FROM signaux WHERE genre = 'personne_effacee' ORDER BY id");
  return Promise.all(l.map(async ({ donnees_c, ...s }) => ({ ...s, details: JSON.parse(await q.i.essaiClair(donnees_c, `signaux:${s.id}:donnees`)) })));
};
const echeances = async (q: Equipe) => (await q.sql("SELECT genre FROM echeances")).map((x) => x.genre);

/** Une ligne dans chaque table pour la première personne. */
async function remplie(q: Equipe) {
  const r = await aRepondre(q);
  await q.ecrire("stop", r.personne);
  await q.sql("INSERT INTO appels_gestes (tour, geste, le, duree_ms, issue) VALUES (1, 'lire_prix', 1, 1, 'rendu')");
  await q.sql("INSERT INTO envois_programmes (cle, empreinte, personne, compte, modele, langue, variables_c, quand, jusqu_a, recu_le) VALUES ('rappel-1', ?, 1, '1001', 'rappel', 'fr', 'c', 1, 2, 1)", "a".repeat(64));
  return r;
}

describe("effacer une personne", () => {
  it("rien d'elle ne reste, sauf son « stop », sa trace et les compteurs ; les autres ne bougent pas", async () => {
    const q = await equipe();
    const { personne } = await remplie(q);
    const autre = await servi(q);
    const compteurs = await q.sql("SELECT issue, n FROM compteurs ORDER BY issue");
    const avec = [...compteurs, { issue: "effacement", n: 1 }].sort((a, b) => (a.issue < b.issue ? -1 : 1));
    expect(await effacer(q, personne)).toEqual({ statut: 200, corps: { effacee: true } });
    expect(await restes(q)).toEqual({ personnes: 1, conversations: 1, messages: 3, tours: 1 });
    expect([(await q.sql("SELECT leve_le FROM stops")), await q.sql("SELECT canal, le FROM effacements"), await q.sql("SELECT issue, n FROM compteurs ORDER BY issue")]).toEqual([[{ leve_le: null }], [{ canal: "essai", le: q.heure }], avec]);
    expect((await q.lus(autre.personne)).length).toBe(2);
    expect(await q.i.essaiEcrire({ texte: "Bonjour", personne })).toEqual({ refus: "personne_inconnue" });
    // Rejoué : déjà fait, et l'heure de la trace ne bouge pas. Une personne que rien ne connaît : 404.
    const { le } = (await q.sql("SELECT le FROM effacements"))[0];
    q.heure += MINUTE;
    expect([await effacer(q, personne), (await q.sql("SELECT le FROM effacements"))[0].le]).toEqual([{ statut: 200, corps: { effacee: true } }, le]);
    expect((await effacer(q, "inconnue")).statut).toBe(404);
  });

  it("compté et signalé, sans dire de qui ; rejoué, ni l'un ni l'autre", async () => {
    const q = await equipe();
    const { personne } = await remplie(q);
    await q.appeler("/v1/administration/effacer", {}, { personne, enveloppe: { id: "effacement-0000001" } });
    for (let n = 0; n < 2; n++) expect((await effacer(q, personne)).statut).toBe(200);
    expect((await effacer(q, "inconnue")).statut).toBe(404);
    expect([await q.compteur("effacement"), await q.sql("SELECT canal FROM compteurs WHERE issue = 'effacement'"), (await signales(q)).length]).toEqual([1, [{ canal: "" }], 1]);
    await q.passer(0);
    const partis = (await q.remis()).filter((s) => s.genre === "personne_effacee");
    expect(partis).toEqual([{ rang: rang(partis[0].rang.numero), genre: "personne_effacee", le: q.heure, canal: null, personne: null, conversation: null, message: null, details: { appel: "effacement-0000001", cle: 1, nombre: 1 } }]);
  });

  it("plusieurs avant la remise : un seul signal, qui les compte et garde ses essais et son heure", async () => {
    const q = await equipe();
    const personnes = [];
    for (let n = 0; n < 3; n++) personnes.push((await servi(q)).personne);
    await q.relais({ remises: [{ refus: "delai" }] });
    await effacer(q, personnes[0]);
    await q.passer(0);
    const [{ prochain_le }] = await signales(q);
    q.heure += 1000;
    await effacer(q, personnes[1]);
    await q.appeler("/v1/administration/effacer", {}, { personne: personnes[2], enveloppe: { id: "effacement-dernier" } });
    expect([await q.compteur("effacement"), await signales(q)]).toMatchObject([3, [{ id: 3, essais: 1, prochain_le, cree_le: q.heure - 1000, personne: null, details: { appel: "effacement-dernier", cle: 1, nombre: 3, le: q.heure } }]]);
  });

  it("coupée avant l'écriture : 409, rien ne part", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.i.essaiAuChiffrement("signaux:1:donnees", [["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'"]]);
    expect(await effacer(q, personne)).toEqual({ statut: 409, corps: { erreur: expect.any(String), motif: "coupee" } });
    expect([await restes(q), await q.compteur("effacement"), await signales(q)]).toEqual([{ personnes: 1, conversations: 1, messages: 3, tours: 1 }, 0, []]);
  });

  it("née, ou partie et revenue, pendant la préparation : celle qui est là au moment d'écrire est effacée", async () => {
    const NEE = "INSERT INTO personnes (id, canal, identifiant_e, identifiant_c, cree_le) VALUES (7, 'essai', ?, 'c', 1)";
    for (const connue of [false, true]) {
      const q = await equipe();
      const personne = connue ? (await servi(q)).personne : "personne-qui-nait";
      const avant: [string][] = connue ? [["DELETE FROM personnes"]] : [];
      await q.i.essaiApresPreparation([...avant, [NEE, await q.i.essaiEmpreinte("essai", personne)]]);
      expect(await effacer(q, personne), String(connue)).toEqual({ statut: 200, corps: { effacee: true } });
      expect([await q.sql("SELECT id FROM personnes"), await q.compteur("effacement"), (await signales(q)).map((s) => s.details.nombre)], String(connue)).toEqual([[], 1, [1]]);
    }
  });

  it("partie pendant la préparation : ni compte ni signal", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.i.essaiApresPreparation([["DELETE FROM personnes"]]);
    expect((await effacer(q, personne)).statut).toBe(404);
    expect([await q.compteur("effacement"), await signales(q)]).toEqual([0, []]);
  });

  it("sa trace part après la relivraison de son canal et sa marge, son « stop » reste", async () => {
    const q = await equipe();
    const { personne } = await remplie(q);
    await effacer(q, personne);
    await q.passer(MARGE_RELIVRAISON - MINUTE);
    expect(await q.sql("SELECT COUNT(*) AS n FROM effacements")).toEqual([{ n: 1 }]);
    await q.passer(25 * HEURE_MS);
    expect([await q.sql("SELECT COUNT(*) AS n FROM effacements"), await q.sql("SELECT COUNT(*) AS n FROM stops")]).toEqual([[{ n: 0 }], [{ n: 1 }]]);
  });

  it("pendant une composition : la réserve est rendue, sa dépense comptée, rien ne se recrée et l'alarme suit son cours", async () => {
    const q = await equipe();
    const { personne } = await q.ecrire("Bonjour");
    await q.prevoir({ texte: "Bonjour à vous.", porte: "efface-compose" });
    const passage = q.passer();
    await q.attendre(1);
    await effacer(q, personne);
    expect([await restes(q), await q.sql("SELECT valeur FROM reglages WHERE cle = 'reserves'")]).toEqual([{}, [{ valeur: "{}" }]]);
    expect(await q.compteur("argent")).toBeGreaterThan(0);
    await ouvrirPorte("efface-compose");
    await passage;
    await q.passer(MINUTE);
    expect([await restes(q), await echeances(q)]).toEqual([{}, ["nuit"]]);
    const suivante = await q.ecrire("Bonjour");
    await q.passer();
    expect((await q.lus(suivante.personne)).length).toBe(2);
  });

  it("pendant un geste : aucun appel ne se note pour un tour effacé", async () => {
    const q = await equipe({ roles: { visiteur: ["lire_prix"] } });
    await q.relais({ gestes: [PRIX], reponses: [{ ...rendu({ prix: 90, monnaie: "EUR" }), porte: "efface-geste" }] });
    const { corps } = await q.relever();
    expect((await q.accorder(corps.attente, ["lire_prix"])).statut).toBe(200);
    await q.prevoir(demande([M_PRIX, { prestation: "révision" }]));
    const { personne } = await q.ecrire("Combien coûte une révision ?");
    const passage = q.passer();
    await expect.poll(async () => (await q.parties("geste")).length).toBe(1);
    await effacer(q, personne);
    await ouvrirPorteRelais("efface-geste");
    await passage;
    await q.passer(MINUTE);
    expect([await restes(q), await echeances(q), (await q.recues()).length]).toEqual([{}, ["nuit"], 1]);
  });

  it("pendant la remise de son signal, et avec une réponse en panne d'envoi", async () => {
    const q = await equipe();
    await q.relais({ remises: [{ remis: true, porte: "efface-signal" }] });
    const { personne } = await q.ecrire("urgence");
    await q.panneEnvoi(true);
    const passage = q.passer();
    await expect.poll(async () => (await q.parties("signal")).length).toBe(1);
    await effacer(q, personne);
    await ouvrirPorteRelais("efface-signal");
    await passage;
    await q.panneEnvoi(false);
    await q.passer(MINUTE);
    expect([await restes(q), await echeances(q)]).toEqual([{}, ["nuit"]]);
  });

  it("une échéance lue juste avant l'effacement ne casse rien et ne revient pas", async () => {
    const q = await equipe();
    const { personne } = await q.ecrire("Bonjour");
    await effacer(q, personne);
    for (const genre of ["tour", "envoi", "reprise"]) await q.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (1, ?, 1, 1)", genre);
    await q.passer();
    expect([await restes(q), await echeances(q)]).toEqual([{}, ["nuit"]]);
  });

  it("une arrivée qui croise l'effacement ne recrée pas la personne", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const [{ identifiant_e: e }] = await q.sql("SELECT identifiant_e FROM personnes");
    await q.i.essaiAuChiffrement("messages:4:texte", [["INSERT INTO effacements (canal, identifiant_e, le) VALUES ('essai', ?, ?)", e, q.heure], ["DELETE FROM messages"], ["DELETE FROM tours"], ["DELETE FROM conversations"], ["DELETE FROM personnes"]]);
    expect(await q.i.essaiEcrire({ texte: "Encore moi", personne })).toEqual({ refus: "personne_inconnue" });
    expect(await restes(q)).toEqual({});
  });
});

describe("un événement d'un canal, après l'effacement", () => {
  it("daté d'avant l'effacement ou à son heure, il est refusé ; daté d'après, la personne revient sous un rang neuf", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await effacer(q, personne);
    const evenement = (canal_le: number) => q.i.essaiArriver({ texte: "Bonjour", personne, canal_le });
    for (const canal_le of [q.heure - MINUTE, q.heure]) expect(await evenement(canal_le)).toEqual({ refus: "effacee" });
    expect(await restes(q)).toEqual({});
    expect(await evenement(q.heure + 1)).toMatchObject({ personne });
    expect(await q.sql("SELECT id FROM personnes")).toEqual([{ id: 2 }]);
    // Revenue, un événement d'avant est toujours refusé.
    expect(await evenement(q.heure)).toEqual({ refus: "effacee" });
    expect(await q.sql("SELECT canal_le FROM messages")).toEqual([{ canal_le: q.heure + 1 }]);
  });

  it("qui croise l'effacement : refusé aussi", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const [{ identifiant_e: e }] = await q.sql("SELECT identifiant_e FROM personnes");
    await q.i.essaiAuChiffrement("messages:4:texte", [["INSERT INTO effacements (canal, identifiant_e, le) VALUES ('essai', ?, ?)", e, q.heure], ["DELETE FROM messages"], ["DELETE FROM tours"], ["DELETE FROM conversations"], ["DELETE FROM personnes"]]);
    expect(await q.i.essaiArriver({ texte: "Bonjour", personne, canal_le: q.heure })).toEqual({ refus: "effacee" });
    expect(await restes(q)).toEqual({});
  });
});
