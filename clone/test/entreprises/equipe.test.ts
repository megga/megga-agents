// Les appels signés de l'équipe d'une entreprise (plan 26.E, E4), par la vraie porte : ce qui est refusé, la main, le blocage et les
// lectures. L'effacement d'une personne, l'export et les signaux ont leur fichier.

import { describe, expect, it } from "vitest";
import { FENETRE_MS } from "../../commun/enveloppe";
import { LECTURE_MAX } from "../../entreprises/src/entreprise/lectures";
import { LOT_MS } from "../../entreprises/src/porte/debit";
import { ROUTES } from "../../entreprises/src/porte/entree";
import { empreintesDe } from "../../entreprises/src/porte/routage";
import { aRepondre, cle, type Equipe, equipe, HEURE_MS, rang, servi } from "./equipe";
import { admin, enRoutage, type Json, MINUTE } from "./outils";
import { ouvrirPorte, PLAFONDS, TEXTES } from "./tours";

const REPONSE = "Nous sommes ouverts du mardi au samedi.";
const FILE = { etat: "a_repondre" };
const refus = (statut: number, motif: string) => ({ statut, corps: { erreur: expect.any(String), motif } });
const etat = async (q: Equipe) => (await q.sql("SELECT etat, main_par, reprise_le, mention_due FROM conversations ORDER BY id DESC LIMIT 1"))[0];
const passages = (q: Equipe) => q.sql("SELECT de, vers, raison, par FROM passages ORDER BY id");
const sortants = (q: Equipe) => q.sql("SELECT auteur, auteur_ref, regle, etat, motif FROM messages WHERE sens = 'sortant' ORDER BY id");

describe("un appel refusé", () => {
  it("les routes de la production : chacune sous sa portée", () => {
    expect(ROUTES.map((r) => `${r.methode} ${r.chemin} ${r.portee}`).sort()).toEqual([
      "POST /v1/administration/effacer administration",
      ...["bloquer", "debloquer", "file", "messages", "personne", "prendre", "rendre", "repondre", "signaux"].map((r) => `POST /v1/equipe/${r} equipe`),
      "POST /v1/export export",
      "POST /v1/site/ecrire site",
      "POST /v1/site/lire site",
    ]);
  });

  it("sans enveloppe, sous un autre secret, sous la signature d'un autre corps : 401, son motif compté, rien de fait", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    const corps = { conversation, auteur: "camille" };
    expect(await q.appeler("/v1/equipe/prendre", corps, { sansEnveloppe: true })).toEqual(refus(401, "forme"));
    expect(await q.appeler("/v1/equipe/prendre", corps, { cles: { secret: q.cles.site.secret } })).toEqual(refus(401, "signature"));
    expect(await q.appeler("/v1/equipe/prendre", corps, { recu: JSON.stringify({ ...corps, auteur: "dominique" }) })).toEqual(refus(401, "signature"));
    expect(await q.appeler("/v1/equipe/prendre", corps, { enveloppe: { cle: 2 } })).toEqual(refus(401, "cle"));
    expect(await q.appeler("/v1/equipe/prendre", corps, { enveloppe: { portee: "export" } })).toEqual(refus(401, "portee"));
    expect([await q.compteur("appel_forme"), await q.compteur("appel_signature"), await q.compteur("appel_cle"), await q.compteur("appel_portee")]).toEqual([1, 2, 1, 1]);
    expect((await etat(q)).etat).toBe("a_repondre");
  });

  it("avec la clé ou le secret d'une autre entreprise", async () => {
    const [a, b] = [await equipe(), await equipe()];
    await aRepondre(b);
    // La clé d'une autre mène chez elle, où ni la signature ni le destinataire ne tiennent.
    expect(await b.appeler("/v1/equipe/file", FILE, { cles: { cle: a.cles.equipe.cle } })).toEqual(refus(401, "signature"));
    expect(await b.appeler("/v1/equipe/file", FILE, { cles: { secret: a.cles.equipe.secret } })).toEqual(refus(401, "signature"));
    expect(await b.appeler("/v1/equipe/file", FILE, { cles: a.cles.equipe })).toEqual(refus(401, "destinataire"));
    expect([await a.compteur("appel_signature"), await a.compteur("appel_destinataire"), await b.compteur("appel_signature")]).toEqual([1, 1, 1]);
  });

  it("rejoué, daté hors de la fenêtre, ou daté en avance puis rejoué après la purge des appels vus", async () => {
    const q = await equipe();
    const a = await q.signer("/v1/equipe/file", FILE);
    expect([(await q.envoyer(a)).statut, await q.envoyer(a)]).toEqual([200, refus(401, "deja_vu")]);
    expect(await q.appeler("/v1/equipe/file", FILE, { enveloppe: { heure: q.heure - FENETRE_MS - 1 } })).toEqual(refus(401, "heure"));
    const enAvance = await q.signer("/v1/equipe/file", FILE, { enveloppe: { heure: q.heure + FENETRE_MS } });
    expect((await q.envoyer(enAvance)).statut).toBe(200);
    await q.passer(2 * FENETRE_MS);
    expect(await q.envoyer(enAvance)).toEqual(refus(401, "deja_vu"));
    await q.passer(MINUTE + 1);
    expect([await q.sql("SELECT id FROM appels_vus"), await q.envoyer(enAvance)]).toEqual([[], refus(401, "heure")]);
  });

  it("la signature d'une lecture ne vaut pas pour une action, même dans sa portée", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const lecture = await q.signer("/v1/equipe/personne", {}, { personne });
    expect(await q.envoyer({ ...lecture, chemin: "/v1/equipe/bloquer" })).toEqual(refus(401, "route"));
    // Vers l'effacement, la porte refuse la clé ; avec la bonne clé, l'instance refuse la signature.
    expect((await q.envoyer({ ...lecture, chemin: "/v1/administration/effacer" })).statut).toBe(403);
    expect(await q.envoyer({ ...lecture, chemin: "/v1/administration/effacer", cle: q.cles.administration.cle })).toEqual(refus(401, "signature"));
    expect((await q.sql("SELECT role FROM personnes"))).toEqual([{ role: "visiteur" }]);
  });

  it("l'export et l'effacement sous « site » ou « equipe » : refusés à la porte, et comptés", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const combien = async () => ((await enRoutage("SELECT SUM(n) AS n FROM refus_porte WHERE motif = 'cle_hors_portee'"))[0].n as number | null) ?? 0;
    const avant = await combien();
    for (const portee of ["site", "equipe"] as const)
      for (const [chemin, corps, plus] of [["/v1/export", { table: "messages" }, {}], ["/v1/administration/effacer", {}, { personne }]] as const) {
        // Passé ce temps, la porte écrit ses refus sans attendre le lot suivant.
        q.heure += LOT_MS;
        expect((await q.appeler(chemin, corps, { portee, ...plus })).statut).toBe(403);
      }
    await expect.poll(combien).toBe(avant + 4);
    expect(await q.sql("SELECT COUNT(*) AS n FROM personnes")).toEqual([{ n: 1 }]);
  });

  it("l'instance vérifie elle-même la portée de la route", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const a = await q.signer("/v1/administration/effacer", {}, { portee: "equipe", personne });
    const r = await q.i.appeler({ portee: "equipe", enveloppe: a.entetes["megga-enveloppe"], signature: a.entetes["megga-signature"], corps: new TextEncoder().encode(a.corps), methode: "POST", chemin: a.chemin });
    expect(r).toEqual({ refus: "portee", motif: "hors_portee" });
    expect(await q.compteur("appel_hors_portee")).toBe(1);
  });

  it("l'entreprise coupée n'obéit plus, même avant que la porte le sache", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    await q.i.couper();
    for (const [route, corps] of [["file", FILE], ["prendre", { conversation, auteur: "camille" }], ["repondre", { conversation, auteur: "camille", texte: "Bonjour" }]] as const) expect(await q.appeler(`/v1/equipe/${route}`, corps)).toEqual(refus(409, "coupee"));
    expect([(await etat(q)).etat, await q.compteur("appel_coupee")]).toEqual(["a_repondre", 3]);
    await q.i.relancer();
    expect((await q.appeler("/v1/equipe/file", FILE)).statut).toBe(200);
  });

  it("un corps mal formé : 400, et l'appel ne se rejoue pas", async () => {
    const q = await equipe();
    const { conversation, personne } = await aRepondre(q);
    const cas: [string, Json | string, string, Json?][] = [
      ["file", "{", "corps"], ["file", "[]", "corps"], ["file", {}, "etat"], ["file", { etat: "close" }, "etat"], ["file", { ...FILE, tri: 1 }, "champs"],
      ["file", { ...FILE, suite: { epoque: 1, numero: 1 } }, "rang"],
      ["messages", {}, "rang"], ["messages", { conversation: 1 }, "rang"], ["messages", { conversation: { ...conversation, plus: 1 } }, "rang"],
      ["messages", { conversation, depuis: { epoque: 1, numero: -1 } }, "rang"], ["messages", { conversation, depuis: { epoque: 1, numero: 1.5 } }, "rang"],
      ["prendre", { conversation }, "auteur"], ["prendre", { conversation, auteur: "camille@atelier.exemple" }, "auteur"], ["prendre", { conversation, auteur: "Camille Martin" }, "auteur"],
      ["rendre", { conversation, auteur: "x".repeat(65) }, "auteur"], ["repondre", { conversation, auteur: "camille@atelier.exemple", texte: "Bonjour" }, "auteur"],
      ["repondre", { conversation, auteur: "camille", texte: " " }, "texte"], ["repondre", { conversation, auteur: "camille", texte: "x".repeat(4001), cle: cle() }, "texte"], ["repondre", { conversation, auteur: "camille" }, "texte"],
      ...[undefined, 1, "court", "x".repeat(65), "une clé avec des espaces"].map((c): [string, Json, string] => ["repondre", { conversation, auteur: "camille", texte: "Bonjour", cle: c }, "cle_rejeu"]),
      // La personne vient de l'enveloppe, et seulement là où la route en vise une.
      ["bloquer", {}, "personne"], ["personne", {}, "personne"], ["bloquer", { personne }, "champs", { personne }], ["file", FILE, "personne", { personne }], ["prendre", { conversation, auteur: "camille" }, "personne", { personne }],
    ];
    for (const [route, corps, motif, o] of cas) expect(await q.appeler(`/v1/equipe/${route}`, corps, o), JSON.stringify([route, corps])).toEqual(refus(400, motif));
    const a = await q.signer("/v1/equipe/file", {});
    expect([await q.envoyer(a), await q.envoyer(a)]).toEqual([refus(400, "etat"), refus(401, "deja_vu")]);
    expect([(await etat(q)).etat, await q.sql("SELECT role FROM personnes")]).toEqual(["a_repondre", [{ role: "visiteur" }]]);
  });

  it("une conversation inconnue, d'une autre entreprise ou d'une autre époque : 404, en lecture comme en action", async () => {
    const [a, b] = [await equipe(), await equipe()];
    await aRepondre(a);
    const chezA = await aRepondre(a);
    const chezB = await aRepondre(b, "urgence chez nous");
    for (const [route, plus] of [["messages", {}], ["prendre", { auteur: "camille" }], ["rendre", { auteur: "camille" }], ["repondre", { auteur: "camille", texte: "Bonjour", cle: cle() }]] as const) {
      expect(await b.appeler(`/v1/equipe/${route}`, { conversation: chezA.conversation, ...plus })).toEqual(refus(404, "conversation_inconnue"));
      expect(await b.appeler(`/v1/equipe/${route}`, { conversation: rang(1, 2), ...plus })).toEqual(refus(404, "autre_epoque"));
    }
    // Le même rang existe dans les deux : chacune lit le sien.
    const { corps } = await b.appeler("/v1/equipe/messages", { conversation: chezB.conversation });
    expect(corps.messages[0].texte).toBe("urgence chez nous");
    expect(await b.appeler("/v1/equipe/personne", {}, { personne: chezA.personne })).toEqual(refus(404, "personne_inconnue"));
    expect((await etat(b)).etat).toBe("a_repondre");
  });

  it("aucun refus n'écrit un texte ni un identifiant au journal", async () => {
    const q = await equipe();
    // Une remise manquée laisse au moins une ligne dans le journal de l'instance.
    await q.relais({ remises: { refus: "injoignable" } });
    const { conversation, personne } = await aRepondre(q);
    const lignes: string[] = [];
    const avant = console.log;
    console.log = (...l: unknown[]) => void lignes.push(l.join(" "));
    try {
      await q.appeler("/v1/equipe/repondre", { conversation, auteur: "martine@atelier.exemple", texte: "une phrase à taire", cle: cle() });
      await q.appeler("/v1/equipe/bloquer", {}, { personne });
      await q.appeler("/v1/equipe/repondre", { conversation, auteur: "martine", texte: "une phrase à taire", cle: cle() });
    } finally {
      console.log = avant;
    }
    // Le journal de la porte, puis celui des instances : toutes ses lignes, celles qui ne nomment pas d'entreprise comprises.
    const instances = await q.i.essaiJournal("");
    expect(instances.length).toBeGreaterThan(0);
    expect([...lignes, ...instances].filter((l) => [personne, "une phrase", "martine"].some((x) => l.includes(x)))).toEqual([]);
  });
});

describe("prendre, répondre, rendre", () => {
  it("prend la main d'une conversation à répondre, puis la rend ; la reprise est posée", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    expect(await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" })).toEqual({ statut: 200, corps: { etat: "humain", reprise_le: q.heure + 24 * HEURE_MS } });
    expect(await etat(q)).toEqual({ etat: "humain", main_par: "camille", reprise_le: q.heure + 24 * HEURE_MS, mention_due: 0 });
    expect(await q.appeler("/v1/equipe/rendre", { conversation, auteur: "dominique" })).toEqual({ statut: 200, corps: { etat: "agent" } });
    expect(await etat(q)).toEqual({ etat: "agent", main_par: null, reprise_le: null, mention_due: 1 });
    expect(await passages(q)).toEqual([
      { de: "agent", vers: "a_repondre", raison: "alerte", par: null },
      { de: "a_repondre", vers: "humain", raison: "equipe", par: "camille" },
      { de: "humain", vers: "agent", raison: "remise", par: "dominique" },
    ]);
  });

  it("prend aussi la main de l'agent ; déjà prise, déjà rendue ou close : 409, et rien ne change", async () => {
    const q = await equipe();
    const { conversation } = await servi(q);
    const geste = (route: string, auteur: string) => q.appeler(`/v1/equipe/${route}`, { conversation, auteur, ...(route === "repondre" && { texte: "Bonjour", cle: cle() }) });
    expect(await geste("rendre", "camille")).toEqual(refus(409, "pas_prise"));
    expect((await geste("prendre", "camille")).statut).toBe(200);
    expect(await geste("prendre", "dominique")).toEqual(refus(409, "deja_prise"));
    expect((await etat(q)).main_par).toBe("camille");
    await q.sql("UPDATE conversations SET etat = 'close', close_le = 1, main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL");
    for (const route of ["prendre", "rendre", "repondre"]) expect(await geste(route, "camille")).toEqual(refus(409, "close"));
    expect((await passages(q)).length).toBe(1);
  });

  it("deux prises en même temps : une seule passe", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    const r = await Promise.all(["camille", "dominique"].map((auteur) => q.appeler("/v1/equipe/prendre", { conversation, auteur })));
    expect(r.map((x) => x.statut).sort()).toEqual([200, 409]);
    expect([(await etat(q)).main_par, (await passages(q)).length]).toEqual([["camille", "dominique"][r.findIndex((x) => x.statut === 200)], 2]);
  });

  it("répondre prend la main dans la même écriture ; la réponse part sans mention, sous son auteur", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    q.heure += MINUTE;
    const { statut, corps } = await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Je vous appelle.", cle: cle() });
    expect([statut, corps]).toEqual([200, { message: rang(4), reprise_le: q.heure + 24 * HEURE_MS }]);
    await q.passer(0);
    expect(await q.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte, "Je vous appelle."]);
    expect((await sortants(q)).at(-1)).toEqual({ auteur: "humain", auteur_ref: "camille", regle: null, etat: "envoye", motif: null });
    expect([await etat(q), (await passages(q)).at(-1)]).toEqual([{ etat: "humain", main_par: "camille", reprise_le: q.heure + 24 * HEURE_MS, mention_due: 0 }, { de: "a_repondre", vers: "humain", raison: "equipe", par: "camille" }]);
    // Une seconde réponse, d'une autre personne de l'équipe : la main reste à qui l'a prise, la reprise se repousse.
    q.heure += MINUTE;
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "dominique", texte: "À tout de suite.", cle: cle() });
    await q.passer(0);
    expect([(await q.lus(personne)).at(-1), await etat(q), (await passages(q)).length]).toEqual(["À tout de suite.", { etat: "humain", main_par: "camille", reprise_le: q.heure + 24 * HEURE_MS, mention_due: 0 }, 2]);
    expect(await q.sql("SELECT dernier_le FROM conversations")).toEqual([{ dernier_le: q.heure }]);
  });

  it("répondre pendant que l'agent compose : sa réponse ne part pas, son tour se clôt, sa réserve est rendue", async () => {
    const q = await equipe();
    const { personne } = await q.ecrire("Bonjour");
    await q.prevoir({ texte: REPONSE, porte: "compose" });
    const passage = q.passer();
    await q.attendre(1);
    expect((await q.appeler("/v1/equipe/repondre", { conversation: rang(1), auteur: "camille", texte: "Bonjour, c'est Camille.", cle: cle() })).statut).toBe(200);
    await ouvrirPorte("compose");
    await passage;
    await q.passer(0);
    expect([await q.lus(personne), await q.tours()]).toEqual([["Bonjour, c'est Camille."], ["main_prise"]]);
    expect(await q.sql("SELECT valeur FROM reglages WHERE cle = 'reserves'")).toEqual([{ valeur: "{}" }]);
  });

  it("une réponse à la main n'est jamais retenue : la main rendue avant son envoi, elle part quand même", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.panneEnvoi(true);
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Je vous appelle.", cle: cle() });
    await q.passer(0);
    await q.appeler("/v1/equipe/rendre", { conversation, auteur: "camille" });
    await q.panneEnvoi(false);
    await q.passer(MINUTE);
    expect((await q.lus(personne)).at(-1)).toBe("Je vous appelle.");
  });

  it("à une personne qui n'a jamais écrit : refusé, rien ne s'écrit", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    await q.sql("UPDATE conversations SET entrant_le = NULL");
    const avant = (await sortants(q)).length;
    expect(await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Bonjour", cle: cle() })).toEqual(refus(409, "jamais_ecrit"));
    expect([(await sortants(q)).length, (await etat(q)).etat]).toEqual([avant, "a_repondre"]);
  });

  it("une main prise pendant que la réponse se chiffre : la réponse part sous la main de l'autre", async () => {
    const q = await equipe();
    const { conversation } = await servi(q);
    await q.i.essaiAuChiffrement("messages:4:texte", [["UPDATE conversations SET etat = 'humain', main_raison = 'equipe', main_par = 'dominique', main_le = 1"]]);
    expect((await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Bonjour", cle: cle() })).statut).toBe(200);
    expect([(await etat(q)).main_par, (await sortants(q)).at(-1)!.auteur_ref]).toEqual(["dominique", "camille"]);
  });

  it("une coupure pendant que la réponse se chiffre : rien ne s'écrit", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    await q.i.essaiAuChiffrement("messages:4:texte", [["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'"]]);
    expect(await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Bonjour", cle: cle() })).toEqual(refus(409, "coupee"));
    expect([(await sortants(q)).length, (await etat(q)).etat]).toEqual([2, "a_repondre"]);
  });
});

describe("une réponse rejouée", () => {
  const repondre = (q: Equipe, conversation: Json, c: string, plus: Json = {}) => q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Je vous appelle.", cle: c, ...plus });

  it("la même clé rend le même message, et la reprise d'aujourd'hui ; rien ne s'écrit, la reprise ne bouge pas", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const c = cle();
    const premiere = await repondre(q, conversation, c);
    await q.passer(0);
    await repondre(q, conversation, cle(), { texte: "Dans dix minutes." });
    await q.passer(MINUTE);
    const avant = [await sortants(q), await etat(q), await passages(q), await q.compteur("reponse_equipe")];
    const reprise_le = (await etat(q)).reprise_le;
    q.heure += MINUTE;
    for (let n = 0; n < 2; n++) expect(await repondre(q, conversation, c)).toEqual({ statut: 200, corps: { message: premiere.corps.message, reprise_le } });
    await q.passer();
    expect([await sortants(q), await etat(q), await passages(q), await q.compteur("reponse_equipe")]).toEqual(avant);
    expect((await q.lus(personne)).slice(2)).toEqual(["Je vous appelle.", "Dans dix minutes."]);
  });

  it("rejouée six fois ensemble, une seule réponse part", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const c = cle();
    const r = await Promise.all(Array.from({ length: 6 }, () => repondre(q, conversation, c)));
    expect(new Set(r.map((x) => JSON.stringify(x)))).toEqual(new Set([JSON.stringify({ statut: 200, corps: { message: rang(4), reprise_le: q.heure + 24 * HEURE_MS } })]));
    await q.passer(0);
    expect((await q.lus(personne)).slice(2)).toEqual(["Je vous appelle."]);
  });

  it("la conversation rendue, la personne bloquée ou la conversation fermée depuis : le même message, et la main ne se reprend pas", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const c = cle();
    const { corps } = await repondre(q, conversation, c);
    await q.passer(0);
    const attendu = { statut: 200, corps: { message: corps.message, reprise_le: null } };
    await q.appeler("/v1/equipe/rendre", { conversation, auteur: "camille" });
    expect([await repondre(q, conversation, c), (await etat(q)).etat]).toEqual([attendu, "agent"]);
    await q.appeler("/v1/equipe/bloquer", {}, { personne });
    expect(await repondre(q, conversation, c)).toEqual(attendu);
    await q.sql("UPDATE conversations SET etat = 'close', close_le = 1");
    expect([await repondre(q, conversation, c), (await q.lus(personne)).length]).toEqual([attendu, 3]);
    await q.i.couper();
    expect(await repondre(q, conversation, c)).toEqual(refus(409, "coupee"));
  });

  it("la même clé sous un autre texte ou un autre auteur : 409 ; dans une autre conversation, elle est neuve", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    const autre = await aRepondre(q);
    const c = cle();
    await repondre(q, conversation, c);
    expect(await repondre(q, conversation, c, { texte: "Autre chose." })).toEqual(refus(409, "rejeu_different"));
    expect(await repondre(q, conversation, c, { auteur: "dominique" })).toEqual(refus(409, "rejeu_different"));
    expect((await repondre(q, autre.conversation, c)).statut).toBe(200);
    expect((await q.sql("SELECT conversation FROM messages WHERE auteur = 'humain' ORDER BY id")).map((x) => x.conversation)).toEqual([conversation.numero, autre.conversation.numero]);
  });

  it("une coupure pendant que la réponse gardée se relit : 409", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    const c = cle();
    await repondre(q, conversation, c);
    await q.passer(0);
    await q.i.essaiAuDechiffrement("messages:4:texte", [["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'"]]);
    expect(await repondre(q, conversation, c)).toEqual(refus(409, "coupee"));
  });

  it("retenue par une coupure, elle n'est pas partie : son rejeu est refusé sans rien écrire ; sous une clé neuve, elle part", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const c = cle();
    await repondre(q, conversation, c);
    await q.i.couper();
    await q.passer(0);
    expect(await repondre(q, conversation, c)).toEqual(refus(409, "coupee"));
    await q.i.relancer();
    const humain = () => q.sql("SELECT id, etat, motif FROM messages WHERE auteur = 'humain' ORDER BY id");
    expect(await humain()).toEqual([{ id: 4, etat: "retenu", motif: "coupure" }]);
    const avant = await etat(q);
    q.heure += MINUTE;
    expect(await repondre(q, conversation, c)).toEqual(refus(409, "non_partie"));
    expect(await repondre(q, conversation, c, { texte: "Autre chose." })).toEqual(refus(409, "rejeu_different"));
    await q.passer(0);
    expect([await humain(), await etat(q), (await q.lus(personne)).length, await q.compteur("reponse_equipe")]).toEqual([[{ id: 4, etat: "retenu", motif: "coupure" }], avant, 2, 1]);
    expect((await repondre(q, conversation, cle())).statut).toBe(200);
    await q.passer(0);
    expect((await q.lus(personne)).slice(2)).toEqual(["Je vous appelle."]);
  });

  it("retenue pendant que son rejeu la relit : elle n'est pas dite partie", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    const c = cle();
    await repondre(q, conversation, c);
    await q.i.essaiAuDechiffrement("messages:4:texte", [["UPDATE messages SET etat = 'retenu', motif = 'coupure' WHERE id = 4"]]);
    expect(await repondre(q, conversation, c)).toEqual(refus(409, "non_partie"));
  });

  it("un texte gardé qui ne se relit plus ne fait pas partir de second message", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    const c = cle();
    const { corps } = await repondre(q, conversation, c);
    await q.passer(0);
    await q.sql("UPDATE messages SET texte_c = 'abîmé' WHERE auteur = 'humain'");
    expect(await repondre(q, conversation, c)).toEqual({ statut: 200, corps });
    expect(await repondre(q, conversation, c, { auteur: "dominique" })).toEqual(refus(409, "rejeu_different"));
    expect((await q.sql("SELECT COUNT(*) AS n FROM messages WHERE auteur = 'humain'"))[0].n).toBe(1);
  });
});

describe("le plafond des réponses de l'équipe", () => {
  const PLAFOND = { plafonds: { ...PLAFONDS, reponses_heure: 2 } };
  const repondre = (q: Equipe, conversation: Json, c = cle()) => q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Bonjour", cle: c });
  const alertes = async (q: Equipe, quoi: string) => (await q.i.essaiJournal((await empreintesDe(q.e, q.id)).passerelle)).map((l) => JSON.parse(l) as Json).filter((l) => l.entreprises === quoi);

  it("par entreprise et par heure pleine ; au-delà rien ne s'écrit, et une seule ligne de journal par heure ; un rejeu ne compte pas", async () => {
    const q = await equipe(PLAFOND);
    const [a, b] = [await aRepondre(q), await aRepondre(q)];
    const c = cle();
    for (const r of [await repondre(q, a.conversation, c), await repondre(q, a.conversation, c), await repondre(q, b.conversation)]) expect(r.statut).toBe(200);
    for (let n = 0; n < 3; n++) expect(await repondre(q, b.conversation)).toEqual(refus(429, "plafond_reponses"));
    // Au plafond, la réponse déjà gardée se rejoue encore.
    expect((await repondre(q, a.conversation, c)).statut).toBe(200);
    expect([(await q.sql("SELECT COUNT(*) AS n FROM messages WHERE auteur = 'humain'"))[0].n, await q.compteur("reponse_equipe"), await q.compteur("appel_plafond_reponses")]).toEqual([2, 2, 3]);
    expect(await alertes(q, "plafond-reponses")).toEqual([{ entreprises: "plafond-reponses", entreprise: expect.any(String), alerte: 1, cle: 1 }]);
    q.heure += HEURE_MS;
    for (const statut of [200, 200, 429, 429]) expect((await repondre(q, b.conversation)).statut).toBe(statut);
    expect((await alertes(q, "plafond-reponses")).length).toBe(2);
    await q.tomber();
    expect((await repondre(q, b.conversation)).statut).toBe(429);
  });

  it("refusée au plafond, la réponse ne prend pas la main", async () => {
    const q = await equipe({ plafonds: { ...PLAFONDS, reponses_heure: 0 } });
    const { conversation } = await aRepondre(q);
    expect([await repondre(q, conversation), (await etat(q)).etat]).toEqual([refus(429, "plafond_reponses"), "a_repondre"]);
  });

  it("envoyées ensemble, elles ne le dépassent pas ; sans réglage, 120", async () => {
    const q = await equipe();
    const { conversation } = await aRepondre(q);
    await q.sql("INSERT INTO reglages (cle, valeur) VALUES ('reponses_heure', ?)", JSON.stringify({ heure: Math.floor(q.heure / HEURE_MS), n: 118, alerte: false }));
    const r = await Promise.all(Array.from({ length: 5 }, () => repondre(q, conversation)));
    expect(r.map((x) => x.statut).sort()).toEqual([200, 200, 429, 429, 429]);
  });

  it("les lectures en masse : une ligne de journal à chaque multiple franchi, et la lecture continue", async () => {
    const q = await equipe({ plafonds: { ...PLAFONDS, alerte_lectures_jour: 5 } });
    const { conversation } = await aRepondre(q);
    const lire = (depuis?: Json) => q.appeler("/v1/equipe/messages", { conversation, ...(depuis && { depuis }) });
    // Trois messages par page ; une page vide ne compte rien.
    for (const [total, lignes] of [[3, 0], [6, 1], [9, 1], [12, 2]]) {
      expect((await lire()).corps.messages.length).toBe(3);
      expect((await lire(rang(3))).corps.messages.length).toBe(0);
      expect([await q.compteur("messages_lus"), (await alertes(q, "lectures-en-masse")).length]).toEqual([total, lignes]);
    }
    expect(await alertes(q, "lectures-en-masse")).toEqual([6, 12].map((total) => ({ entreprises: "lectures-en-masse", entreprise: expect.any(String), alerte: 1, cle: 1, total })));
    q.heure += 24 * HEURE_MS;
    await lire();
    expect((await alertes(q, "lectures-en-masse")).length).toBe(2);
  });
});

describe("sous la main d'un humain", () => {
  it("un mot d'alerte reçu avant la remise n'est plus à lire quand l'agent reprend", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.passer(MINUTE);
    await q.ecrire("urgence encore", personne);
    await q.passer(MINUTE);
    await q.appeler("/v1/equipe/rendre", { conversation, auteur: "camille" });
    await q.passer(MINUTE);
    await q.ecrire("Bonjour", personne);
    await q.passer();
    expect([(await etat(q)).etat, (await sortants(q)).at(-1)?.auteur]).toEqual(["agent", "agent"]);
  });

  it("un message se garde, son signal part une fois, et la main rendue n'ouvre aucun tour sur lui", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await q.ecrire("Vous êtes là ?", personne);
    await q.ecrire("Allô ?", personne);
    expect(await q.sql("SELECT genre, message, etat FROM signaux WHERE genre = 'message_recu'")).toEqual([{ genre: "message_recu", message: 4, etat: "a_remettre" }]);
    await q.appeler("/v1/equipe/rendre", { conversation, auteur: "camille" });
    await q.passer();
    expect([await q.tours(), await q.sql("SELECT marque FROM messages WHERE sens = 'entrant' AND id > 1"), (await q.recues()).length]).toEqual([["alerte"], [{ marque: "main" }, { marque: "main" }], 0]);
    await q.ecrire("Et demain ?", personne);
    await q.passer();
    expect((await q.lus(personne)).slice(-2)).toEqual([TEXTES.mention, REPONSE]);
  });

  it("un mot d'alerte y fait partir le texte d'alerte, une fois par prise ; la main reste à l'humain, sa reprise ne bouge pas, aucun tour ne s'ouvre", async () => {
    const q = await equipe();
    const { personne, conversation } = await servi(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    const [avant, main, tours] = [await q.lus(personne), await etat(q), await q.tours()];
    q.heure += MINUTE;
    await q.ecrire("C'est une urgence", personne);
    await q.passer();
    expect([await q.lus(personne), await etat(q), await q.tours()]).toEqual([[...avant, TEXTES.alerte], main, tours]);
    expect([await q.sql("SELECT genre, message FROM signaux"), await q.sql("SELECT marque FROM messages WHERE sens = 'entrant' ORDER BY id DESC LIMIT 1")]).toEqual([[{ genre: "message_recu", message: 4 }], [{ marque: "main" }]]);
    await q.ecrire("urgence !", personne);
    await q.passer();
    expect(await q.lus(personne)).toEqual([...avant, TEXTES.alerte]);
    // Rendue puis reprise : c'est une autre prise.
    q.heure += MINUTE;
    await q.appeler("/v1/equipe/rendre", { conversation, auteur: "camille" });
    await q.passer();
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    q.heure += MINUTE;
    await q.ecrire("urgence", personne);
    await q.passer();
    // La remise a rendu la mention due : elle passe devant.
    expect([await q.lus(personne), (await etat(q)).etat]).toEqual([[...avant, TEXTES.alerte, TEXTES.mention, TEXTES.alerte], "humain"]);
  });

  it("le texte d'alerte part aussi après une réponse de l'humain, et dans une conversation qu'un mot d'alerte lui avait déjà passée", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    q.heure += MINUTE;
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Je vous appelle.", cle: cle() });
    await q.passer();
    await q.ecrire("C'est une urgence", personne);
    await q.passer();
    expect(await q.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte, "Je vous appelle.", TEXTES.alerte]);
    // L'humain répond encore : la même prise, le texte ne se redit pas.
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "J'arrive.", cle: cle() });
    await q.ecrire("urgence", personne);
    await q.passer();
    expect((await q.lus(personne)).slice(4)).toEqual(["J'arrive."]);
  });
});

describe("bloquer une personne", () => {
  it("ce qui attendait est marqué, ses messages suivants ne se gardent pas ; débloquée, l'agent répond de nouveau ; les deux se rejouent", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.ecrire("Encore moi", personne);
    for (let n = 0; n < 2; n++) expect(await q.appeler("/v1/equipe/bloquer", {}, { personne })).toEqual({ statut: 200, corps: { bloquee: true } });
    expect(await q.sql("SELECT marque FROM messages WHERE sens = 'entrant'")).toEqual([{ marque: null }, { marque: "bloquee" }]);
    expect(await q.i.essaiEcrire({ texte: "stop", personne })).toEqual({ refus: "personne_bloquee" });
    await q.passer();
    expect([await q.sql("SELECT COUNT(*) AS n FROM messages WHERE sens = 'entrant'"), await q.sql("SELECT id FROM stops"), await q.compteur("bloque"), await q.tours()]).toEqual([[{ n: 2 }], [], 1, ["repondu"]]);
    for (let n = 0; n < 2; n++) expect(await q.appeler("/v1/equipe/debloquer", {}, { personne })).toEqual({ statut: 200, corps: { bloquee: false } });
    await q.ecrire("Merci", personne);
    await q.passer();
    expect(await q.tours()).toEqual(["repondu", "repondu"]);
  });

  it("pendant que l'agent compose : le tour se clôt, rien ne part, la réserve est rendue", async () => {
    const q = await equipe();
    const { personne } = await q.ecrire("Bonjour");
    await q.prevoir({ texte: REPONSE, porte: "bloque" });
    const passage = q.passer();
    await q.attendre(1);
    await q.appeler("/v1/equipe/bloquer", {}, { personne });
    await ouvrirPorte("bloque");
    await passage;
    await q.passer();
    expect([await q.lus(personne), await q.tours(), await q.sql("SELECT valeur FROM reglages WHERE cle = 'reserves'")]).toEqual([[], ["bloquee"], [{ valeur: "{}" }]]);
  });

  it("ce que l'agent avait à envoyer est retenu, la mention redevient due ; aucune réponse à la main ne part vers elle", async () => {
    const q = await equipe();
    const { personne } = await q.ecrire("Bonjour");
    await q.panneEnvoi(true);
    await q.passer();
    await q.panneEnvoi(false);
    await q.appeler("/v1/equipe/bloquer", {}, { personne });
    await q.passer(MINUTE);
    expect([await q.lus(personne), await q.sql("SELECT etat, motif FROM messages WHERE sens = 'sortant'"), (await etat(q)).mention_due]).toEqual([[], [{ etat: "retenu", motif: "bloquee" }, { etat: "retenu", motif: "bloquee" }], 1]);
    expect(await q.appeler("/v1/equipe/repondre", { conversation: rang(1), auteur: "camille", texte: "Bonjour", cle: cle() })).toEqual(refus(409, "personne_bloquee"));
  });

  it("débloquée sans conversation ni envoi programmé, elle part avec ses signaux ; sinon elle reste", async () => {
    const q = await equipe();
    const bloquee = async () => {
      const { personne } = await servi(q);
      await q.appeler("/v1/equipe/bloquer", {}, { personne });
      return personne;
    };
    const [partie, prevue, suivie] = [await bloquee(), await bloquee(), await bloquee()];
    await q.sql("DELETE FROM messages WHERE personne < 3");
    await q.sql("DELETE FROM conversations WHERE personne < 3");
    await q.sql("INSERT INTO signaux (genre, personne, etat, cree_le, clos_le) VALUES ('stop_pose', 1, 'remis', 1, 1), ('stop_pose', 2, 'remis', 1, 1), ('stop_pose', 3, 'remis', 1, 1)");
    await q.sql("INSERT INTO envois_programmes (cle, empreinte, personne, compte, modele, langue, variables_c, quand, jusqu_a, recu_le) VALUES ('rappel-1', ?, 2, '1001', 'rappel', 'fr', 'c', 1, 2, 1)", "a".repeat(64));
    // Rejoué sur la personne partie, le déblocage rend la même réponse.
    for (const personne of [partie, prevue, suivie, partie]) expect(await q.appeler("/v1/equipe/debloquer", {}, { personne })).toEqual({ statut: 200, corps: { bloquee: false } });
    expect([await q.sql("SELECT id, role FROM personnes"), await q.sql("SELECT personne FROM signaux")]).toEqual([[{ id: 2, role: "visiteur" }, { id: 3, role: "visiteur" }], [{ personne: 2 }, { personne: 3 }]]);
  });

  it("une personne de l'équipe ne se bloque pas ; une inconnue non plus", async () => {
    const q = await equipe();
    await servi(q);
    const e = await q.i.essaiEmpreinte("whatsapp", "+33600000000");
    await q.sql("INSERT INTO personnes (canal, identifiant_e, identifiant_c, role, cree_le) VALUES ('whatsapp', ?, 'c', 'direction', 1)", e);
    const vers = { enveloppe: { canal: "whatsapp", personne: "+33600000000" } };
    expect(await q.appeler("/v1/equipe/bloquer", {}, vers)).toEqual(refus(409, "role_equipe"));
    expect(await q.appeler("/v1/equipe/debloquer", {}, vers)).toEqual({ statut: 200, corps: { bloquee: false } });
    expect(await q.sql("SELECT role FROM personnes WHERE canal = 'whatsapp'")).toEqual([{ role: "direction" }]);
    expect(await q.appeler("/v1/equipe/bloquer", {}, { personne: "inconnue" })).toEqual(refus(404, "personne_inconnue"));
  });

  it("bloquée pendant que son message se chiffre : il ne se garde pas", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.i.essaiAuChiffrement("messages:4:texte", [["UPDATE personnes SET role = 'bloque'"]]);
    expect(await q.i.essaiEcrire({ texte: "Bonsoir", personne })).toEqual({ refus: "personne_bloquee" });
    expect(await q.sql("SELECT COUNT(*) AS n FROM messages WHERE sens = 'entrant'")).toEqual([{ n: 1 }]);
  });
});

describe("une coupure décidée pendant l'appel", () => {
  const COUPE: [string][] = [["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'"]];

  it("avant l'écriture d'un geste : 409, rien ne change", async () => {
    const q = await equipe();
    const { personne, conversation } = await servi(q);
    const geste = (route: string) => (route.endsWith("prendre") ? q.appeler(route, { conversation, auteur: "camille" }) : q.appeler(route, {}, { personne }));
    // L'instance tombée relit ses réglages et ses clés au premier besoin : la coupure passe entre l'enveloppe et l'écriture.
    for (const [route, lien] of [["prendre", "config:1"], ["bloquer", "reglages:cle_empreintes"], ["debloquer", "reglages:cle_empreintes"]]) {
      if (route === "debloquer") await q.sql("UPDATE personnes SET role = 'bloque'");
      const avant = [await etat(q), await q.sql("SELECT role FROM personnes")];
      await q.tomber();
      await q.i.essaiAuDechiffrement(lien, COUPE);
      expect(await geste(`/v1/equipe/${route}`), route).toEqual(refus(409, "coupee"));
      expect([await etat(q), await q.sql("SELECT role FROM personnes")], route).toEqual(avant);
      await q.i.relancer();
    }
    expect(await q.compteur("appel_coupee")).toBe(3);
  });

  it("pendant une lecture : 409, rien n'est rendu, et la lecture ne se compte pas", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "injoignable" } });
    const { personne, conversation } = await aRepondre(q);
    const [{ identifiant_e: e }] = await q.sql("SELECT identifiant_e FROM personnes");
    for (const [route, corps, lien, o] of [
      ["file", FILE, `personnes:essai:${e}:identifiant`, {}], ["messages", { conversation }, "messages:2:texte", {}],
      ["signaux", {}, "signaux:1:donnees", {}], ["personne", {}, "reglages:cle_empreintes", { personne }],
    ] as const) {
      await q.tomber();
      await q.i.essaiAuDechiffrement(lien, COUPE);
      expect(await q.appeler(`/v1/equipe/${route}`, corps, o), route).toEqual(refus(409, "coupee"));
      expect(await q.compteur(`lu_${route}`), route).toBe(0);
      await q.i.relancer();
    }
    // Ce qui n'a pas été rendu ne s'accuse pas.
    await q.appeler("/v1/equipe/signaux", { depuis: rang(1) });
    expect(await q.sql("SELECT etat FROM signaux")).toEqual([{ etat: "a_remettre" }]);
  });
});

describe("les lectures de l'équipe", () => {
  it("chaque lecture réussie se compte dans le jour sous sa route, sans canal ni signal ; un refus et un geste, non", async () => {
    const q = await equipe();
    const { personne, conversation } = await servi(q);
    for (let n = 0; n < 2; n++) await q.appeler("/v1/equipe/file", FILE);
    await q.appeler("/v1/equipe/file", {});
    await q.appeler("/v1/equipe/personne", {}, { personne });
    await q.appeler("/v1/equipe/personne", {}, { personne: "inconnue" });
    await q.appeler("/v1/equipe/messages", { conversation });
    await q.appeler("/v1/equipe/signaux");
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await q.appeler("/v1/export", { table: "stops" });
    expect(await q.sql("SELECT issue, canal, n FROM compteurs WHERE issue LIKE 'lu%' ORDER BY issue")).toEqual([
      { issue: "lu_file", canal: "", n: 2 }, { issue: "lu_messages", canal: "", n: 1 }, { issue: "lu_personne", canal: "", n: 1 }, { issue: "lu_signaux", canal: "", n: 1 },
    ]);
    expect(await q.sql("SELECT genre FROM signaux")).toEqual([{ genre: "export_commence" }]);
  });

  it("une valeur illisible se rend vide et se note : ni la file ni les messages ne s'arrêtent", async () => {
    const q = await equipe();
    const { personne } = await aRepondre(q);
    await aRepondre(q);
    await q.sql("UPDATE personnes SET identifiant_c = 'abîmé' WHERE id = 1");
    await q.sql("UPDATE messages SET texte_c = 'abîmé' WHERE id IN (2, 3)");
    const file = await q.appeler("/v1/equipe/file", FILE);
    expect([file.statut, file.corps.conversations.map((c: Json) => [c.conversation.numero, c.personne === null])]).toEqual([200, [[2, false], [1, true]]]);
    const { statut, corps } = await q.appeler("/v1/equipe/messages", { conversation: rang(1) });
    expect([statut, corps.messages.map((m: Json) => m.texte), corps.rang]).toEqual([200, ["urgence", null, null], rang(3)]);
    const { passerelle } = await empreintesDe(q.e, q.id);
    const lignes = (await q.i.essaiJournal(passerelle)).filter((l) => l.includes("illisible"));
    expect(lignes.map((l) => JSON.parse(l))).toEqual([{ entreprises: "lecture-illisible", entreprise: passerelle, valeurs: 1 }, { entreprises: "lecture-illisible", entreprise: passerelle, valeurs: 2 }]);
    expect(lignes.some((l) => l.includes(personne))).toBe(false);
  });

  it("la file : la plus récente d'abord, page par page jusqu'à la plus ancienne", async () => {
    const q = await equipe();
    const { personne } = await aRepondre(q);
    const [p] = await q.sql("SELECT identifiant_e, identifiant_c FROM personnes");
    // Trois pages, dont des conversations au même instant.
    const n = 2 * LECTURE_MAX + 10;
    await q.sql(`WITH RECURSIVE s(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM s WHERE i <= ${n}) INSERT INTO conversations (id, personne, compte, etat, main_raison, main_le, ouverte_le, dernier_le) SELECT i, 1, 'c' || i, 'a_repondre', 'panne', 1, 1, 1000 + i / 7 FROM s`);
    expect(p.identifiant_c).toBeTruthy();
    const vues: number[] = [];
    let suite: Json | null = null;
    let pages = 0;
    do {
      const { corps } = await q.appeler("/v1/equipe/file", { ...FILE, ...(suite && { suite }) });
      if (!pages) expect(corps.conversations[0]).toEqual({ conversation: rang(1), canal: "essai", personne, bloquee: false, raison: "alerte", par: null, depuis: q.heure, dernier_le: q.heure });
      vues.push(...corps.conversations.map((c: Json) => c.conversation.numero));
      suite = corps.suite;
      pages++;
    } while (suite && pages < 10);
    expect([pages, vues.length, new Set(vues).size, vues.at(-1)]).toEqual([3, n + 1, n + 1, 2]);
    // Un curseur d'une autre époque : la file se relit du début.
    expect((await q.appeler("/v1/equipe/file", { ...FILE, suite: { epoque: 2, numero: 2, le: 1000 } })).corps.conversations[0].conversation).toEqual(rang(1));
    expect((await q.appeler("/v1/equipe/file", { etat: "humain" })).corps).toEqual({ conversations: [], suite: null });
    await q.appeler("/v1/equipe/prendre", { conversation: rang(1), auteur: "camille" });
    expect((await q.appeler("/v1/equipe/file", { etat: "humain" })).corps.conversations).toMatchObject([{ conversation: rang(1), raison: "equipe", par: "camille" }]);
  });

  it("une personne : ses conversations, son rôle, son « stop », son blocage", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.sql("UPDATE conversations SET etat = 'close', close_le = 7");
    await q.ecrire("stop", personne);
    await q.appeler("/v1/equipe/bloquer", {}, { personne });
    const { corps } = await q.appeler("/v1/equipe/personne", {}, { personne });
    expect(corps).toEqual({
      role: "visiteur", bloquee: true, stop: true,
      conversations: [
        { conversation: rang(2), etat: "agent", raison: null, par: null, ouverte_le: q.heure, dernier_le: q.heure, close_le: null },
        { conversation: rang(1), etat: "close", raison: null, par: null, ouverte_le: q.heure - 3000, dernier_le: q.heure, close_le: 7 },
      ],
    });
  });

  it("les messages depuis un rang, close comprise ; un rang d'une autre époque relit du début", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Je vous appelle.", cle: cle() });
    await q.passer(0);
    const lire = async (depuis?: Json) => (await q.appeler("/v1/equipe/messages", { conversation, ...(depuis && { depuis }) })).corps;
    const tout = await lire();
    expect(tout).toMatchObject({
      etat: "humain", rang: rang(4),
      messages: [
        { rang: rang(1), sens: "entrant", auteur: "personne", par: null, regle: null, genre: "texte", texte: "urgence", etat: "recu", motif: null },
        { rang: rang(2), sens: "sortant", auteur: "regle", regle: "mention", texte: TEXTES.mention },
        { rang: rang(3), auteur: "regle", regle: "alerte", texte: TEXTES.alerte },
        { rang: rang(4), auteur: "humain", par: "camille", texte: "Je vous appelle.", etat: "envoye" },
      ],
    });
    expect([(await lire(rang(3))).messages.length, await lire(rang(4)), (await lire(rang(3, 2))).messages.length, (await lire(rang(99))).rang]).toEqual([1, { etat: "humain", messages: [], rang: rang(4) }, 4, rang(4)]);
    for (let n = 0; n < LECTURE_MAX; n++) await q.ecrire(`suite ${n}`, personne);
    const page = await lire();
    expect([page.messages.length, (await lire(page.rang)).messages.length]).toEqual([LECTURE_MAX, 4]);
    await q.sql("UPDATE conversations SET etat = 'close', close_le = 1, main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL");
    expect((await lire()).etat).toBe("close");
  });
});

it("une clé retirée ne signe plus, même avant que la porte le sache", async () => {
  const q = await equipe();
  expect((await q.appeler("/v1/equipe/file", FILE)).statut).toBe(200);
  await admin(q.e, "emettre", { entreprise: q.id, sens: "recu", portee: "equipe" });
  await q.i.retirer({ sens: "recu", portee: "equipe", version: 1 });
  expect(await q.appeler("/v1/equipe/file", FILE)).toEqual(refus(401, "cle"));
});
