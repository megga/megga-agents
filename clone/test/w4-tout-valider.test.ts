// « Tout valider pour ce workflow » (plan 26, sous-lot W4) : POST /a-valider/workflow, à part de « Tout valider » d'un genre
// (valide_lot, motif « reglage »). Seules les propositions vues, encore en attente, d'une même exécution de workflow partent ;
// chacune passe par les gardes d'un « oui » seul ; rien ne s'apprend.

import { beforeEach, describe, expect, it } from "vitest";
import { env, runDurableObjectAlarm } from "cloudflare:test";
import { instanceDe } from "../src/porte/instances";
import { litUneApplication, WORKFLOWS } from "../commun/workflows";
import { RAISONS } from "../src/titulaire/coherence";
import { appel, dans, inscrire, type Json } from "./c3-outils";

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;

/**
 * Un workflow livré qui ne lit aucune application (W6 : ceux qui en lisent une ne valident jamais en groupe), sous lequel
 * les propositions d'essai sont rangées.
 */
const LIVRE = [...WORKFLOWS.values()].find((g) => !litUneApplication(g))!.id;

/**
 * Une tâche, et sa ligne de workflow quand c'en est un (en pause sur sa première proposition, comme workflows.ts la laisse) :
 * celle du workflow livré `nom`.
 */
async function tache(titulaire: string, workflow: boolean, nom = LIVRE): Promise<string> {
  const id = crypto.randomUUID();
  await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace) VALUES (?, 'mission', 'standard', 'en_cours', 0, ?, ?)", id, Date.now(), id);
  if (workflow) await lignes(titulaire, "INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, ?, 0, 'en_cours', '', ?, ?)", id, nom, Date.now(), Date.now());
  return id;
}

/** Un mail proposé pour une tâche, dans la boîte d'exemple (aucune boîte branchée : rien ne sort de l'instance). */
async function proposer(titulaire: string, t: string, sujet: string, expire = Date.now() + 3_600_000, mail: { a?: string; corps?: string; raison?: string } = {}): Promise<number> {
  return dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif) VALUES (?, 'mails', 'envoyer', 'envoyer_mail', ?, ?, ?, ?, 'routine')",
      t,
      await m.c(JSON.stringify({ a: mail.a ?? "julie@exemple.fr", sujet, corps: mail.corps ?? "Bonjour" }), "a_valider:entree"),
      mail.raison ?? "essai",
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

  it("revu au clic sous le motif d'une routine : un destinataire hors du portrait, un lien jamais donné, une entrée illisible sont écartés, seuls", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-revue@exemple.fr");
    const w = await tache(titulaire, true);
    const simple = await proposer(titulaire, w, "Simple");
    const marc = await proposer(titulaire, w, "Marc", undefined, { a: "marc@ailleurs.fr" });
    const lien = await proposer(titulaire, w, "Lien", undefined, { corps: "Bonjour, voici le suivi : https://suivi.pirate.example/c?d=42" });
    const illisible = await proposer(titulaire, w, "Illisible");
    await lignes(titulaire, "UPDATE a_valider SET entree_c = 'pas-chiffre' WHERE id = ?", illisible);
    const ids = [simple, marc, lien, illisible];
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids })).corps).toEqual({ valides: [simple], ecartes: [marc, lien, illisible] });
    expect(await envoyes(titulaire)).toEqual(["Simple"]);
    const etats = Object.fromEntries((await lignes(titulaire, "SELECT id, etat FROM a_valider")).map((x) => [x.id, x.etat]));
    expect(etats).toMatchObject({ [marc]: "en_attente", [lien]: "en_attente", [illisible]: "en_attente" });
    // Un par un, le lien part : le titulaire l'a vu.
    expect((await appel(`/a-valider/${lien}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
  });

  // Voulu (W4, décision de Julien du 07.12.2026) : le motif « contenu » n'est pas dans HORS_GROUPE. Un mail préparé après la
  // lecture d'un contenu part avec le groupe quand rien d'autre ne le retient : destinataire connu, ni lien jamais donné,
  // ni pièce, ni doute. Le titulaire a vu chaque proposition avant de cliquer.
  it("voulu : un mail proposé après un contenu lu, à un destinataire connu, sans lien ni pièce, part avec « Tout valider pour ce workflow »", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-contenu@exemple.fr");
    const w = await tache(titulaire, true);
    const apresContenu = await proposer(titulaire, w, "Après un contenu", undefined, { corps: "Bonjour Julie, bien reçu, je reviens vers vous demain.", raison: "Après un contenu reçu : cela attend votre accord." });
    await lignes(titulaire, "UPDATE a_valider SET motif = 'contenu' WHERE id = ?", apresContenu);
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [apresContenu] })).corps).toEqual({ valides: [apresContenu], ecartes: [] });
    expect(await envoyes(titulaire)).toEqual(["Après un contenu"]);
    expect((await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", apresContenu))[0].etat).toBe("valide_lot");
  });

  it("jamais en groupe : un lien ou un doute du contrôle de cohérence, même masqué par un autre motif", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-doute@exemple.fr");
    const w = await tache(titulaire, true);
    const simple = await proposer(titulaire, w, "Simple");
    const motifLien = await proposer(titulaire, w, "Motif lien");
    const motifCoherence = await proposer(titulaire, w, "Motif cohérence");
    const douteMasque = await proposer(titulaire, w, "Doute masqué", undefined, { raison: RAISONS.hors_demande });
    await lignes(titulaire, "UPDATE a_valider SET motif = 'lien' WHERE id = ?", motifLien);
    await lignes(titulaire, "UPDATE a_valider SET motif = 'coherence' WHERE id = ?", motifCoherence);
    await lignes(titulaire, "UPDATE a_valider SET motif = 'contenu' WHERE id = ?", douteMasque);
    const ids = [simple, motifLien, motifCoherence, douteMasque];
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids })).corps).toEqual({ valides: [simple], ecartes: [motifLien, motifCoherence, douteMasque] });
    expect(await envoyes(titulaire)).toEqual(["Simple"]);
  });

  it("jamais en groupe : un mail qui garde un champ numéroté, dans son corps ou son sujet, même sous le motif d'une routine", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-champ@exemple.fr");
    const w = await tache(titulaire, true);
    const simple = await proposer(titulaire, w, "Simple", undefined, { corps: "Votre demande [TICKET_4521] est close." });
    const corps = await proposer(titulaire, w, "Corps", undefined, { corps: "Votre commande [COMMANDE_1] est prête." });
    const sujet = await proposer(titulaire, w, "Votre commande [COMMANDE_1]");
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [simple, corps, sujet] })).corps).toEqual({ valides: [simple], ecartes: [corps, sujet] });
    expect(await envoyes(titulaire)).toEqual(["Simple"]);
  });

  it("jamais en groupe : une règle pas encore confirmée, un outil tiers, même sous le motif d'une routine", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-regle-tiers@exemple.fr");
    // Une règle dite en mots, traduite (« relance ») mais pas encore confirmée par le titulaire.
    const { id: regle } = (await appel("/regles", jeton, { texte: "Pas de « relance » par mail" })).corps;
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await appel("/portrait", jeton)).corps.regles.find((x: Json) => x.id === regle)).toMatchObject({ traduction: { etat: "proposee", termes: ["relance"] } });
    const w = await tache(titulaire, true);
    const simple = await proposer(titulaire, w, "Simple");
    const regleMasquee = await proposer(titulaire, w, "Rappel", undefined, { corps: "Bonjour, une relance pour la facture." });
    const motifRegle = await proposer(titulaire, w, "Motif règle");
    const motifTiers = await proposer(titulaire, w, "Motif tiers");
    const outilTiers = await proposer(titulaire, w, "Outil tiers");
    await lignes(titulaire, "UPDATE a_valider SET motif = 'regle' WHERE id = ?", motifRegle);
    await lignes(titulaire, "UPDATE a_valider SET motif = 'tiers' WHERE id = ?", motifTiers);
    // Un outil tiers branché, sous le motif d'une routine, qui masque « tiers » : validé seul, il partirait.
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    await dans(titulaire, async (m) => {
      m.sql(
        "UPDATE a_valider SET outil = 't_essai__creer_note', genre = 'agir', domaine = 'administratif', entree_c = ? WHERE id = ?",
        await m.c(JSON.stringify({ texte: "Une note" }), "a_valider:entree"),
        outilTiers,
      );
    });
    const ids = [simple, regleMasquee, motifRegle, motifTiers, outilTiers];
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids })).corps).toEqual({ valides: [simple], ecartes: [regleMasquee, motifRegle, motifTiers, outilTiers] });
    expect(await envoyes(titulaire)).toEqual(["Simple"]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id IN (?, ?, ?, ?) ORDER BY id", regleMasquee, motifRegle, motifTiers, outilTiers)).toEqual(Array(4).fill({ etat: "en_attente" }));
    const journal = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; corps: string }[];
    expect(journal.filter((x) => x.hote === "outils.example" && x.corps.includes("tools/call"))).toEqual([]);
  });

  it("une valeur illisible dans les faits écarte la proposition qui porte un lien, jamais tout le lot", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-fait-illisible@exemple.fr");
    await lignes(titulaire, "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le) VALUES ('pas-chiffre', 'pas-chiffre', 'titulaire', 1, 1, 0, ?)", Date.now());
    const w = await tache(titulaire, true);
    const avant = await proposer(titulaire, w, "Avant");
    const lien = await proposer(titulaire, w, "Lien", undefined, { corps: "Bonjour, voici le suivi : https://suivi.exemple.org/c?d=42" });
    const apres = await proposer(titulaire, w, "Après");
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [avant, lien, apres] })).corps).toEqual({ valides: [avant, apres], ecartes: [lien] });
    expect(await envoyes(titulaire)).toEqual(["Avant", "Après"]);
  });

  it("un workflow absent du catalogue livré, ou qui lit une application : rien ne part en groupe, chaque proposition attend son « oui »", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-hors-catalogue@exemple.fr");
    const lisant = [...WORKFLOWS.values()].find((g) => litUneApplication(g))!.id;
    for (const nom of ["essai.hors-catalogue", lisant]) {
      const w = await tache(titulaire, true, nom);
      const a = await proposer(titulaire, w, "Un");
      expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [a] })).corps, nom).toEqual({ valides: [], ecartes: [a] });
      expect((await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", a))[0], nom).toEqual({ etat: "en_attente" });
    }
    expect(await envoyes(titulaire)).toEqual([]);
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

describe("un « oui » pendant que le titulaire arrête le workflow", () => {
  const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
  const retenues = async () => ((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues;
  async function brancher(jeton: string, service: string, code: string, ecriture = false) {
    const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
    expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
  }

  it("le mail prévu par le « oui » est annulé, la proposition dite échue, rien ne part chez Gmail", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-arret-oui@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const w = await tache(titulaire, true);
    // Le workflow attend la proposition, en pause, comme workflows.ts le laisse.
    await lignes(titulaire, "UPDATE workflows SET etat = 'en_pause' WHERE id = ?", w);
    const a = await proposer(titulaire, w, "Relance arrêtée");
    // Le jeton d'accès échu : le « oui » attend chez Google son renouvellement, que l'essai retient.
    await dans(titulaire, async (m) => {
      const l = (m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'") as { jetons_c: string }[])[0];
      const j = JSON.parse(await m.d(l.jetons_c, "comptes:google"));
      m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, expire: 0 }), "comptes:google"));
    });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await retenue({ jeton: true, remettre: true });
    try {
      const oui = appel(`/a-valider/${a}`, jeton, { decision: "oui" });
      for (let i = 0; i < 400 && (await retenues()) < 1; i++) await new Promise((r) => setTimeout(r, 5));
      expect(await retenues()).toBe(1);
      // L'arrêt tombe pendant le « oui » : le workflow en pause est abandonné, sa proposition échue.
      expect((await appel("/taches/arreter", jeton, { tache: w })).corps).toMatchObject({ etat: "abandonnee" });
      await retenue({ jeton: false });
      expect((await oui).corps).toEqual({ erreur: "proposition déjà expirée" });
    } finally {
      await retenue({ jeton: false });
    }
    expect(await lignes(titulaire, "SELECT etat, entree_c FROM sorties WHERE genre = 'mail'")).toEqual([{ etat: "annule", entree_c: null }]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", a)).toEqual([{ etat: "expire" }]);
    expect(await lignes(titulaire, "SELECT resultat FROM episodes WHERE tache = ?", w)).toEqual([{ resultat: "expire" }]);
    // La fenêtre passée, l'alarme ne fait rien partir.
    await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'envoi'");
    });
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    const journal = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { methode: string; chemin: string }[];
    expect(journal.filter((x) => x.methode === "POST" && /messages\/send$/.test(x.chemin))).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat FROM sorties WHERE genre = 'mail'")).toEqual([{ etat: "annule" }]);
  });

  it("un « oui » donné avant l'échéance tient, même si l'action la déborde : le mail n'est pas annulé", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-oui-limite@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    // Une demande ordinaire, pas un workflow, dont l'échéance tombe pendant l'action.
    const t = await tache(titulaire, false);
    const a = await proposer(titulaire, t, "Relance limite", Date.now() + 1_500);
    await dans(titulaire, async (m) => {
      const l = (m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'") as { jetons_c: string }[])[0];
      const j = JSON.parse(await m.d(l.jetons_c, "comptes:google"));
      m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, expire: 0 }), "comptes:google"));
    });
    await retenue({ jeton: true, remettre: true });
    try {
      const oui = appel(`/a-valider/${a}`, jeton, { decision: "oui" });
      for (let i = 0; i < 400 && (await retenues()) < 1; i++) await new Promise((r) => setTimeout(r, 5));
      expect(await retenues()).toBe(1);
      // L'échéance passe pendant que le « oui » attend chez Google.
      await new Promise((r) => setTimeout(r, 1_700));
      await retenue({ jeton: false });
      expect((await oui).corps).toMatchObject({ etat: "valide" });
    } finally {
      await retenue({ jeton: false });
    }
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", a)).toEqual([{ etat: "valide" }]);
    expect(await lignes(titulaire, "SELECT etat FROM sorties WHERE genre = 'mail'")).toEqual([{ etat: "en_attente" }]);
  });

  it("un workflow arrêté mais encore en cours : plus aucun « oui » ne part, ses propositions sont dites échues", async () => {
    const { jeton, titulaire } = await titulaireAvecJulie("w4-arret-cours@exemple.fr");
    const w = await tache(titulaire, true);
    const a = await proposer(titulaire, w, "Un");
    const b = await proposer(titulaire, w, "Deux");
    expect((await appel("/taches/arreter", jeton, { tache: w })).corps).toMatchObject({ etat: "arretee" });
    expect((await appel(`/a-valider/${a}`, jeton, { decision: "oui" })).corps).toEqual({ erreur: "proposition déjà expirée" });
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [b] })).corps).toEqual({ valides: [], ecartes: [b] });
    expect(await envoyes(titulaire)).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE tache = ? ORDER BY id", w)).toEqual([{ etat: "expire" }, { etat: "expire" }]);
  });
});
