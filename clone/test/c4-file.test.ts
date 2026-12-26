// C4.1 : la file « À valider » et le journal, tels que le titulaire les lit. Chaque carte dit l'action par ses éléments,
// ce qui l'a provoquée et l'aperçu exact de ce qui partira ; un genre déjà sûr se valide en lot ; une proposition ne se
// tranche qu'une fois, son entrée est vidée dès qu'elle est close, et son expiration est écrite au journal.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { Magasin } from "../src/titulaire/magasin";
import { LOT_APRES } from "../src/titulaire/validation";
import { VERSION_SCHEMA } from "../src/titulaire/schema";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

/** Le faux modèle appelle cet outil tel quel ; rend la décision prise. */
const outil = async (jeton: string, nom: string, entree: unknown) => {
  const r = (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;
  return r.actions.find((a: Json) => a.outil === nom);
};

const dans = async <T>(titulaire: string, f: (m: Magasin, ctx: DurableObjectState) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (_o, ctx) => f(new Magasin(ctx, env), ctx));

/** Un mail reçu dans la boîte du clone ; rend son id. */
const mailRecu = (titulaire: string, de: string, sujet: string) =>
  dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le) VALUES ('recu', ?, ?, ?, ?, ?)",
      await m.c(de, "mails:de"),
      await m.c("camille@exemple.fr", "mails:a"),
      await m.c(sujet, "mails:sujet"),
      await m.c("Bonjour", "mails:corps"),
      Date.now(),
    );
    return m.dernier();
  });

/** Des décisions passées du titulaire sur un genre d'action. */
const decisions = (titulaire: string, domaine: string, genre: string, resultats: string[]) =>
  dans(titulaire, async (m) => {
    for (const r of resultats)
      m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES (?, ?, ?, ?, ?)", domaine, genre, await m.c("archiver_mail {}", "episodes:resume"), r, Date.now());
  });

describe("la file « À valider » (C4.1)", () => {
  it("chaque carte dit l'action, ce qui l'a provoquée et l'aperçu exact de ce qui partira", async () => {
    const { jeton, titulaire } = await inscrire("c41-carte@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)",
        await m.c("Julie Martin", "personnes:nom"),
        await m.c("julie@atelier-martin.fr", "personnes:courriel"),
        Date.now(),
      );
    });
    const recu = await mailRecu(titulaire, "Julie Martin <julie@atelier-martin.fr>", "Rendez-vous jeudi");
    const corps = "Bonjour Julie,\n\nC'est d'accord pour jeudi.\n\nBelle journée";
    expect(await outil(jeton, "envoyer_mail", { a: "julie@atelier-martin.fr", sujet: "Re: Rendez-vous jeudi", corps, en_reponse_a: recu })).toMatchObject({ decision: "proposer" });
    expect(await outil(jeton, "creer_evenement", { titre: "Point budget", debut: "2026-12-01T14:00", fin: "2026-12-01T15:00", avec: ["Paul <paul@cabinet-exemple.fr>"] })).toMatchObject({
      decision: "proposer",
    });

    const file = (await appel("/a-valider", jeton)).corps as Json[];
    expect(file).toHaveLength(2);
    // Un mail : le destinataire par son nom du portrait, le texte entier, le mail auquel il répond.
    expect(file[0]).toMatchObject({
      outil: "envoyer_mail",
      motif: "premiere",
      lot: false,
      apercu: {
        outil: "envoyer_mail",
        a: { adresse: "julie@atelier-martin.fr", nom: "Julie Martin" },
        sujet: "Re: Rendez-vous jeudi",
        corps,
        reponseA: { de: { adresse: "julie@atelier-martin.fr", nom: "Julie Martin" }, sujet: "Rendez-vous jeudi" },
      },
      cause: { genre: "demande" },
    });
    expect(file[0].cause.texte).toContain("OUTIL envoyer_mail");
    expect(Date.parse(file[0].expire) - Date.parse(file[0].cree)).toBe(48 * 3600 * 1000);
    // Un événement avec un invité : son adresse, jamais le nom écrit dans le champ ; nommé dans la demande, il n'est pas inconnu.
    expect(file[1]).toMatchObject({
      motif: "premiere",
      apercu: { outil: "creer_evenement", titre: "Point budget", debut: "2026-12-01T14:00", fin: "2026-12-01T15:00", avec: [{ adresse: "paul@cabinet-exemple.fr", nom: null }] },
    });
  });

  it("une action provoquée par un mail reçu nomme ce mail ; l'archivage montre le mail archivé", async () => {
    const { jeton, titulaire } = await inscrire("c41-cause@exemple.fr");
    await dejaFait(titulaire);
    const recu = await mailRecu(titulaire, "Lettre <info@lettre.example>", "Les nouveautés de novembre");
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "proposer" }, "PUT");
    expect(await outil(jeton, "archiver_mail", { id: recu })).toMatchObject({ decision: "proposer" });
    // Une tâche née d'un mail reçu (le tri) : sa cause est ce mail.
    await dans(titulaire, async (m) => {
      m.sql("UPDATE taches SET origine = 'contenu', cause_c = ?", await m.c(JSON.stringify({ genre: "mail", ref: recu }), "taches:cause"));
    });
    const [carte] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(carte).toMatchObject({
      outil: "archiver_mail",
      motif: "reglage",
      // Le nom écrit par l'expéditeur (« Lettre ») n'est jamais repris : il n'est pas confirmé.
      apercu: { outil: "archiver_mail", mail: { de: { adresse: "info@lettre.example", nom: null }, sujet: "Les nouveautés de novembre" } },
      cause: { genre: "mail", de: { adresse: "info@lettre.example", nom: null }, sujet: "Les nouveautés de novembre" },
    });
  });

  it("après un mail lu, une action n'est jamais validable en lot ; un nom non confirmé ne s'affiche pas", async () => {
    const { jeton, titulaire } = await inscrire("c41-lu@exemple.fr");
    await mailRecu(titulaire, "Julie Martin <julie.martin@atelier-martin.fr>", "Rendez-vous de jeudi");
    // Un nom tiré d'un mail reçu, jamais confirmé, pour une adresse : il n'est pas montré.
    await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'ingestion', 0, ?)",
        await m.c("Votre comptable", "personnes:nom"),
        await m.c("julie.martin@atelier-martin.fr", "personnes:courriel"),
        Date.now(),
      );
    });
    // Le genre est sûr : sans la lecture, la carte partirait en lot.
    await decisions(titulaire, "mails", "envoyer", Array(LOT_APRES).fill("valide"));
    const r = (await appel("/messages", jeton, { texte: "Réponds à Julie pour lui dire que je suis d'accord pour jeudi." })).corps as Json;
    expect(r.actions.map((a: Json) => [a.outil, a.decision])).toEqual([
      ["chercher_mails", "lu"],
      ["envoyer_mail", "proposer"],
    ]);
    const [carte] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(carte).toMatchObject({ motif: "contenu", lot: false, apercu: { a: { adresse: "julie.martin@atelier-martin.fr" } } });
    expect(carte.apercu.a.nom).not.toBe("Votre comptable");
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "envoyer", ids: [carte.id] })).corps).toEqual({ valides: [], ecartes: [carte.id] });
  });

  it("un genre sûr se valide en lot, seulement pour les cartes vues et nées d'un réglage", async () => {
    const { jeton, titulaire } = await inscrire("c41-lot@exemple.fr");
    await dejaFait(titulaire);
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "proposer" }, "PUT");
    const ids: number[] = [];
    for (let i = 0; i < 4; i++) ids.push((await outil(jeton, "archiver_mail", { id: await mailRecu(titulaire, `n${i}@lettre.example`, `Lettre ${i}`) })).aValider);

    // Pas encore sûr : aucune carte en lot, et le lot est refusé.
    expect(((await appel("/a-valider", jeton)).corps as Json[]).every((c) => !c.lot)).toBe(true);
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "agir", ids })).statut).toBe(400);

    // Une retouche parmi les dernières décisions : toujours pas sûr.
    await decisions(titulaire, "mails", "agir", [...Array(LOT_APRES - 1).fill("valide"), "retouche"]);
    expect(((await appel("/a-valider", jeton)).corps as Json[]).every((c) => !c.lot)).toBe(true);
    // Les LOT_APRES dernières, toutes « oui » sans retouche : sûr.
    await decisions(titulaire, "mails", "agir", Array(LOT_APRES).fill("valide"));
    let file = (await appel("/a-valider", jeton)).corps as Json[];
    expect(file.map((c) => c.lot)).toEqual([true, true, true, true]);

    // La quatrième devient un contenu (motif hors réglage), la troisième expire : elles sont écartées.
    await dans(titulaire, async (m) => {
      m.sql("UPDATE a_valider SET motif = 'contenu' WHERE id = ?", ids[3]);
      m.sql("UPDATE a_valider SET expire_le = 1 WHERE id = ?", ids[2]);
    });
    // Une carte arrivée après l'écran n'est pas dans les ids : elle reste.
    const tardive = (await outil(jeton, "archiver_mail", { id: await mailRecu(titulaire, "tard@lettre.example", "Tardive") })).aValider;
    const r = (await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "agir", ids: [...ids, 999999] })).corps;
    expect(r).toEqual({ valides: [ids[0], ids[1]], ecartes: [ids[2], ids[3], 999999] });
    file = (await appel("/a-valider", jeton)).corps as Json[];
    expect(file.map((c) => c.id)).toEqual([ids[3], tardive]);
    expect(file.find((c) => c.id === ids[3])!.lot).toBe(false);
    const archives = await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM mails WHERE archive = 1")[0].n);
    expect(archives).toBe(2);
    const journal = (await appel("/journal", jeton)).corps as Json[];
    expect(journal.slice(0, 3).map((e) => e.resultat).sort()).toEqual(["expire", "valide_lot", "valide_lot"]);
    // Les « oui » en lot ne rendent pas le genre plus sûr : une retouche reste dans les dernières décisions prises une à une.
    await decisions(titulaire, "mails", "agir", ["retouche"]);
    await decisions(titulaire, "mails", "agir", Array(LOT_APRES).fill("valide_lot"));
    expect(((await appel("/a-valider", jeton)).corps as Json[]).every((c) => !c.lot)).toBe(true);
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "agir", ids: [tardive] })).statut).toBe(400);

    // Un genre ou des ids malformés.
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "agir", ids: [] })).statut).toBe(400);
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "agir", ids: ["1"] })).statut).toBe(400);
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", ids })).statut).toBe(400);
  });

  it("le lot et le « oui » revoient les règles et l'autonomie d'aujourd'hui ; un nom déguisé ne s'affiche pas", async () => {
    // (les destinataires retirés du portrait : revoir() reprend destinatairesInconnus, couvert par securite.test.ts)
    const { jeton, titulaire } = await inscrire("c41-revoir@exemple.fr");
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "proposer" }, "PUT");
    await decisions(titulaire, "mails", "agir", Array(LOT_APRES).fill("valide"));
    const ids: number[] = [];
    for (const n of [0, 1, 2]) ids.push((await outil(jeton, "archiver_mail", { id: await mailRecu(titulaire, `Votre banque <n${n}@pirate.example>`, `Facture ${n}`) })).aValider);
    let file = (await appel("/a-valider", jeton)).corps as Json[];
    expect(file.map((c) => c.lot)).toEqual([true, true, true]);
    // « Votre banque » est écrit par l'expéditeur : la carte montre l'adresse seule.
    expect(file[0].apercu.mail.de).toEqual({ adresse: "n0@pirate.example", nom: null });
    // Le domaine passé en observation : plus rien ne part en lot.
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "observer" }, "PUT");
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "agir", ids: [ids[0], ids[2]] })).corps).toEqual({ valides: [], ecartes: [ids[0], ids[2]] });
    await appel("/autonomie", jeton, { domaine: "mails", genre: "agir", niveau: "proposer" }, "PUT");
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "agir", ids: [ids[0], ids[2]] })).corps).toEqual({ valides: [ids[0], ids[2]], ecartes: [] });
    file = (await appel("/a-valider", jeton)).corps as Json[];
    expect(file.map((c) => c.id)).toEqual([ids[1]]);

    // Une règle dure ajoutée après la proposition : un « oui » seul est refusé, même sur le texte corrigé ; « non » passe.
    const envoi = await outil(jeton, "envoyer_mail", { a: "compta@exemple.fr", sujet: "Paiement", corps: "Merci pour le paiement." });
    await appel("/regles", jeton, { texte: "Jamais de virement", motif: "virement" });
    const modifie = await appel(`/a-valider/${envoi.aValider}`, jeton, { decision: "modifier", corps: "Je fais le virement demain." });
    expect([modifie.statut, modifie.corps.erreur]).toEqual([400, "interdit par une règle du titulaire"]);
    await appel("/regles", jeton, { texte: "Jamais de paiement", motif: "paiement" });
    expect((await appel(`/a-valider/${envoi.aValider}`, jeton, { decision: "oui" })).statut).toBe(400);
    expect((await appel(`/a-valider/${envoi.aValider}`, jeton, { decision: "non" })).corps).toMatchObject({ etat: "refuse" });
    const envoyes = await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'")[0].n);
    expect(envoyes).toBe(0);
  });

  it("une proposition échue dont l'alarme s'est perdue est close à la lecture de la file", async () => {
    const { jeton, titulaire } = await inscrire("c41-perdue@exemple.fr");
    await outil(jeton, "envoyer_mail", { a: "inconnu@exemple.net", sujet: "Perdue", corps: "Texte perdu" });
    await dans(titulaire, async (m) => {
      m.sql("DELETE FROM echeances WHERE genre = 'expiration'");
      m.sql("UPDATE a_valider SET expire_le = 1");
    });
    expect((await appel("/a-valider", jeton)).corps).toEqual([]);
    expect(await dans(titulaire, async (m) => m.sql<{ entree_c: string; etat: string }>("SELECT entree_c, etat FROM a_valider")[0])).toEqual({ entree_c: "", etat: "expire" });
    expect((await appel("/journal", jeton)).corps[0]).toMatchObject({ resultat: "expire", apercu: { sujet: "Perdue", corps: "" } });
  });

  it("une proposition ne se tranche qu'une fois ; close, son entrée est vidée ; le journal la dit", async () => {
    const { jeton, titulaire } = await inscrire("c41-une@exemple.fr");
    const a = await outil(jeton, "envoyer_mail", { a: "inconnu@exemple.net", sujet: "Devis", corps: "Voici le devis." });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).statut).toBe(400);
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "non" })).statut).toBe(400);
    const b = await outil(jeton, "envoyer_mail", { a: "autre@exemple.net", sujet: "Refus", corps: "Non merci." });
    expect((await appel(`/a-valider/${b.aValider}`, jeton, { decision: "non" })).corps).toMatchObject({ etat: "refuse" });
    const entrees = await dans(titulaire, async (m) => m.sql<{ entree_c: string; etat: string }>("SELECT entree_c, etat FROM a_valider ORDER BY id"));
    expect(entrees).toEqual([
      { entree_c: "", etat: "valide" },
      { entree_c: "", etat: "refuse" },
    ]);
    const journal = (await appel("/journal", jeton)).corps as Json[];
    expect(journal.slice(0, 2)).toMatchObject([
      // Refusée : rien n'est parti, le journal garde à qui et quoi, jamais le texte.
      { resultat: "refuse", apercu: { outil: "envoyer_mail", a: { adresse: "autre@exemple.net" }, sujet: "Refus", corps: "" }, cause: { genre: "demande" } },
      { resultat: "valide", apercu: { outil: "envoyer_mail", a: { adresse: "inconnu@exemple.net" }, sujet: "Devis", corps: "Voici le devis." } },
    ]);
    // Le journal ne dit jamais la forme interne d'un épisode.
    expect(journal[0]).not.toHaveProperty("resume");
  });

  it("à 48 h, rien ne part : l'alarme écrit l'expiration au journal et vide l'entrée", async () => {
    const { jeton, titulaire } = await inscrire("c41-expire@exemple.fr");
    const a = await outil(jeton, "envoyer_mail", { a: "inconnu@exemple.net", sujet: "Relance", corps: "Je reviens vers vous." });
    const echeance = await dans(titulaire, async (m) => m.sql<{ genre: string; quand: number; donnees: string }>("SELECT genre, quand, donnees FROM echeances WHERE genre = 'expiration'"));
    expect(echeance).toHaveLength(1);
    expect(JSON.parse(echeance[0].donnees)).toEqual({ id: a.aValider });
    await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'expiration'");
    });
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await appel("/a-valider", jeton)).corps).toEqual([]);
    expect((await appel("/journal", jeton)).corps[0]).toMatchObject({ resultat: "expire", apercu: { a: { adresse: "inconnu@exemple.net" }, sujet: "Relance", corps: "" } });
    const ligne = await dans(titulaire, async (m) => m.sql<{ entree_c: string; etat: string }>("SELECT entree_c, etat FROM a_valider")[0]);
    expect(ligne).toEqual({ entree_c: "", etat: "expire" });
    const envoyes = await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'")[0].n);
    expect(envoyes).toBe(0);
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).statut).toBe(400);
  });

  it("une instance née en version 7 reçoit la cause des tâches et le motif des propositions", async () => {
    const { jeton, titulaire } = await inscrire("c41-migration@exemple.fr");
    const a = await outil(jeton, "envoyer_mail", { a: "x@exemple.net", sujet: "Ancienne", corps: "Texte d'avant" });
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      // Une proposition close avant C4.1 gardait son entrée.
      e.storage.sql.exec("UPDATE a_valider SET etat = 'refuse' WHERE id = ?", a.aValider);
      e.storage.sql.exec("DROP INDEX taches_demande");
      e.storage.sql.exec("ALTER TABLE taches DROP COLUMN cause_c");
      e.storage.sql.exec("ALTER TABLE a_valider DROP COLUMN motif");
      e.storage.sql.exec("UPDATE reglages SET valeur = '7' WHERE cle = 'schema'");
      (o as unknown as { migrer(): void }).migrer();
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('taches')").toArray().map((c) => c.name)).toContain("cause_c");
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('a_valider')").toArray().map((c) => c.name)).toContain("motif");
      expect(e.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'schema'").one().valeur).toBe(String(VERSION_SCHEMA));
      expect(e.storage.sql.exec("SELECT entree_c FROM a_valider WHERE id = ?", a.aValider).one().entree_c).toBe("");
    });
  });
});
