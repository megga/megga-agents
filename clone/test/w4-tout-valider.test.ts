// « Tout valider pour ce workflow » (plan 26, sous-lot W4) : POST /a-valider/workflow, à part de « Tout valider » d'un genre
// (valide_lot, motif « reglage »). Seules les propositions vues, encore en attente, d'une même exécution de workflow partent ;
// chacune passe par les gardes d'un « oui » seul ; rien ne s'apprend.

import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import { appel, dans, inscrire, type Json } from "./c3-outils";

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;

/** Une tâche, et sa ligne de workflow quand c'en est un (en pause sur sa première proposition, comme workflows.ts la laisse). */
async function tache(titulaire: string, workflow: boolean): Promise<string> {
  const id = crypto.randomUUID();
  await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace) VALUES (?, 'mission', 'standard', 'en_cours', 0, ?, ?)", id, Date.now(), id);
  if (workflow) await lignes(titulaire, "INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, 'essai.workflow', 0, 'en_cours', '', ?, ?)", id, Date.now(), Date.now());
  return id;
}

/** Un mail proposé pour une tâche, dans la boîte d'exemple (aucune boîte branchée : rien ne sort de l'instance). */
async function proposer(titulaire: string, t: string, sujet: string, expire = Date.now() + 3_600_000): Promise<number> {
  return dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif) VALUES (?, 'mails', 'envoyer', 'envoyer_mail', ?, 'essai', ?, ?, 'routine')",
      t,
      await m.c(JSON.stringify({ a: "julie@exemple.fr", sujet, corps: "Bonjour" }), "a_valider:entree"),
      Date.now(),
      expire,
    );
    return m.dernier();
  });
}
const envoyes = async (titulaire: string) =>
  dans(titulaire, async (m) => {
    const l = [];
    for (const x of m.sql("SELECT sujet_c FROM mails WHERE sens = 'envoye' ORDER BY id") as { sujet_c: string }[]) l.push(await m.d(x.sujet_c, "mails:sujet"));
    return l;
  });

/** Un titulaire inscrit, Julie confirmée dans son portrait : un destinataire connu, que la revue ne retient pas. */
async function titulaireAvecJulie(courriel: string) {
  const r = await inscrire(courriel);
  await dans(r.titulaire, async (m) => {
    m.sql(
      "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)",
      await m.c("Julie", "personnes:nom"),
      await m.c("julie@exemple.fr", "personnes:courriel"),
      Date.now(),
    );
  });
  return r;
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("tout valider pour ce workflow", () => {
  it("seules les propositions vues et en attente de ce workflow partent ; une autre tâche reste ; rien n'est rejoué", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-tout@exemple.fr");
    const w = await tache(titulaire, true);
    const autreW = await tache(titulaire, true);
    const t = await tache(titulaire, false);
    const a = await proposer(titulaire, w, "Un");
    const b = await proposer(titulaire, w, "Deux");
    const deja = await proposer(titulaire, w, "Déjà");
    const nonVue = await proposer(titulaire, w, "Pas vue");
    const ailleurs = await proposer(titulaire, t, "Ailleurs");
    const autre = await proposer(titulaire, autreW, "Autre workflow");
    const echue = await proposer(titulaire, w, "Échue", Date.now() - 1);
    // Une proposition déjà tranchée : refusée par le titulaire.
    expect((await appel(`/a-valider/${deja}`, jeton, { decision: "non" })).corps).toEqual({ etat: "refuse" });
    const r = await appel("/a-valider/workflow", jeton, { workflow: w, ids: [a, b, deja, ailleurs, autre, echue, a, 999_999] });
    expect(r).toEqual({ statut: 200, corps: { valides: [a, b], ecartes: [deja, ailleurs, autre, echue, 999_999] } });
    expect(await envoyes(titulaire)).toEqual(["Un", "Deux"]);
    const etats = Object.fromEntries((await lignes(titulaire, "SELECT id, etat FROM a_valider")).map((x) => [x.id, x.etat]));
    expect(etats).toMatchObject({ [a]: "valide_lot", [b]: "valide_lot", [deja]: "refuse", [nonVue]: "en_attente", [ailleurs]: "en_attente", [autre]: "en_attente" });
    // Rejouée : plus rien ne part, rien n'est écrit deux fois au journal.
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [a, b] })).corps).toEqual({ valides: [], ecartes: [a, b] });
    expect(await envoyes(titulaire)).toEqual(["Un", "Deux"]);
    expect(await lignes(titulaire, "SELECT resultat, COUNT(*) AS n FROM episodes WHERE tache = ? GROUP BY resultat ORDER BY resultat", w)).toEqual([
      { resultat: "refuse", n: 1 },
      { resultat: "valide_lot", n: 2 },
    ]);
    expect(await compteur(titulaire, "validations_workflow")).toBe(2);
  });

  it("rien n'est appris : ni leçon, ni exemple, ni jour d'apprentissage, et le genre n'en devient pas sûr", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-appris@exemple.fr");
    const w = await tache(titulaire, true);
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push(await proposer(titulaire, w, `Mail ${i}`));
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids })).corps).toEqual({ valides: ids, ecartes: [] });
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM lecons")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM exemples WHERE source = 'retouche'")).toEqual([{ n: 0 }]);
    expect(await compteur(titulaire, "apprentissage_validation")).toBe(0);
    // Six « oui » d'un coup ne rendent pas le genre sûr pour « Tout valider » d'un genre.
    const t = await tache(titulaire, false);
    const x = await proposer(titulaire, t, "Après");
    await lignes(titulaire, "UPDATE a_valider SET motif = 'reglage' WHERE id = ?", x);
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "envoyer", ids: [x] })).statut).toBe(400);
  });

  it("les gardes d'un « oui » seul : en pause rien ne part, coupé par MEGGA refusé", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-gardes@exemple.fr");
    const w = await tache(titulaire, true);
    const a = await proposer(titulaire, w, "Un");
    await appel("/pause", jeton, { pause: true });
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [a] })).corps).toEqual({ valides: [], ecartes: [a] });
    await appel("/pause", jeton, { pause: false });
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO reglages (cle, valeur) VALUES ('coupe_megga', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'");
    });
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [a] })).corps).toEqual({ erreur: "clone coupé par MEGGA : rien ne part" });
    await dans(titulaire, async (m) => {
      m.sql("UPDATE reglages SET valeur = '0' WHERE cle = 'coupe_megga'");
    });
    expect(await envoyes(titulaire)).toEqual([]);
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [a] })).corps).toEqual({ valides: [a], ecartes: [] });
  });

  it("jamais en groupe : un engagement, un destinataire inconnu, un mail avec des pièces jointes (choix de Julien du 07.12.2026)", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-risques@exemple.fr");
    const w = await tache(titulaire, true);
    const simple = await proposer(titulaire, w, "Simple");
    const engagement = await proposer(titulaire, w, "Engagement");
    const inconnu = await proposer(titulaire, w, "Inconnu");
    const motifPieces = await proposer(titulaire, w, "Motif pièces");
    const avecPieces = await proposer(titulaire, w, "Avec pièces");
    await lignes(titulaire, "UPDATE a_valider SET genre = 'engager' WHERE id = ?", engagement);
    await lignes(titulaire, "UPDATE a_valider SET motif = 'inconnu' WHERE id = ?", inconnu);
    await lignes(titulaire, "UPDATE a_valider SET motif = 'pieces' WHERE id = ?", motifPieces);
    // Des pièces dans l'entrée, sous un autre motif (une routine) : écarté quand même.
    await dans(titulaire, async (m) => {
      m.sql(
        "UPDATE a_valider SET entree_c = ? WHERE id = ?",
        await m.c(JSON.stringify({ a: "julie@exemple.fr", sujet: "Avec pièces", corps: "Bonjour", pieces: [1] }), "a_valider:entree"),
        avecPieces,
      );
    });
    const ids = [simple, engagement, inconnu, motifPieces, avecPieces];
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids })).corps).toEqual({ valides: [simple], ecartes: [engagement, inconnu, motifPieces, avecPieces] });
    expect(await envoyes(titulaire)).toEqual(["Simple"]);
    const etats = Object.fromEntries((await lignes(titulaire, "SELECT id, etat FROM a_valider")).map((x) => [x.id, x.etat]));
    expect(etats).toMatchObject({ [engagement]: "en_attente", [inconnu]: "en_attente", [motifPieces]: "en_attente", [avecPieces]: "en_attente" });
  });

  it("un workflow inconnu, des ids absents ou mal formés : refusés", async () => {
    const { jeton, titulaire } = await inscrire("w4-forme@exemple.fr");
    const t = await tache(titulaire, false);
    const x = await proposer(titulaire, t, "Pas un workflow");
    expect((await appel("/a-valider/workflow", jeton, { workflow: t, ids: [x] })).statut).toBe(404);
    expect((await appel("/a-valider/workflow", jeton, { workflow: "../x", ids: [x] })).statut).toBe(400);
    expect((await appel("/a-valider/workflow", jeton, { workflow: t, ids: [] })).statut).toBe(400);
    expect((await appel("/a-valider/workflow", jeton, { workflow: t, ids: ["1"] })).statut).toBe(400);
    expect((await appel("/a-valider/workflow", undefined, { workflow: t, ids: [x] })).statut).toBe(401);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", x)).toEqual([{ etat: "en_attente" }]);
  });
});
