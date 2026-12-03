// La question à choix (lot G du multi-agents, src/titulaire/question.ts) : le modèle demande au titulaire de choisir ; la
// tâche s'arrête dessus, sans autre tour ; le choix la reprend par le seul résultat de l'outil, sans crédit de plus.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { appel, dans, inscrire, journal, jouer, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const COMPTABLE = "finance-bookkeeper-controller";
const QUESTION = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
const choix = (q: unknown = QUESTION) => ["demander_choix", q];

const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
const message = async (jeton: string, texte: string) => (await appel("/messages", jeton, { texte })).corps as Json;
const choisir = (jeton: string, tache: unknown, option: unknown, rang: unknown = 0) => appel("/taches/choisir", jeton, { tache, option, rang });
/** Les requêtes d'un tour chez un modèle (avec des outils). */
const requetes = async () => (await journal()).filter((x) => (x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")) && (JSON.parse(x.corps).tools ?? []).length > 0);
const nomsOutils = (corps: string): string[] => (JSON.parse(corps).tools as Json[]).map((o) => o.name ?? o.function?.name);
const offerte = async () => (await requetes()).map((x) => nomsOutils(x.corps).includes("demander_choix"));
const racine = async (titulaire: string) => (await lignes(titulaire, "SELECT id FROM taches WHERE trace = id OR trace IS NULL ORDER BY cree_le DESC LIMIT 1"))[0].id as string;
const reprise = async (titulaire: string, tache: string) => (await lignes(titulaire, "SELECT etat, declencheur, nombre FROM reprises WHERE tache = ?", tache))[0] as Json | undefined;
const carte = async (jeton: string, tache: string, agent?: number) =>
  ((await appel(agent ? `/agents/${agent}/conversation` : "/conversation", jeton)).corps as Json[]).flatMap((e) => e.cartes ?? []).find((c: Json) => c.genre === "choix" && c.tache === tache);

async function avecAgent(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
  return t;
}

beforeEach(viderJournaux);

describe("où la question est offerte", () => {
  it("dans une demande de l'app au clone et à un agent ; jamais sur WhatsApp, dans l'accueil, une délégation ni une routine", async () => {
    const { jeton, titulaire } = await avecAgent("question-offerte@exemple.fr");
    await message(jeton, "Bonjour.");
    expect(await offerte()).toEqual([true]);
    await viderJournaux();
    expect((await appel("/agents/2/messages", jeton, { texte: "Bonjour." })).statut).toBe(200);
    expect(await offerte()).toEqual([true]);

    await viderJournaux();
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), (o) => (o as unknown as { message(t: string, c: string): Promise<unknown> }).message("Bonjour.", "whatsapp"));
    expect(await offerte()).toEqual([false]);
    await viderJournaux();
    await appel("/accueil", jeton, { message: "Bonjour, je suis graphiste." });
    expect((await requetes()).length).toBeGreaterThan(0);
    expect(await offerte()).not.toContain(true);
    // Une délégation : le clone l'a, l'agent jamais.
    await viderJournaux();
    await message(jeton, suite([["confier", { agent: 2, demande: "Bonjour." }]]));
    expect(await offerte()).toEqual([true, false, true]);
    // Une routine : jamais.
    await viderJournaux();
    expect((await appel("/routines", jeton, { agent: 1, consigne: "Bonjour.", frequence: { jour: "07:30" } })).statut).toBe(201);
    await jouer(titulaire, "routine", 1);
    expect(await offerte()).toEqual([false]);
  });

  it("retirée dès qu'un mail de Gmail est lu : appelée quand même, elle est refusée", async () => {
    const { jeton, titulaire } = await inscrire("question-gmail@exemple.fr");
    const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail" })).corps.url);
    expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat: u.searchParams.get("state") })).statut).toBe(200);
    await viderJournaux();
    const r = await message(jeton, suite([["chercher_mails", {}], choix()]));
    expect(await offerte()).toEqual([true, false, false]);
    expect(r.actions.map((a: Json) => [a.outil, a.decision])).toEqual([
      ["chercher_mails", "lu"],
      ["demander_choix", "refuser"],
    ]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises")).toEqual([{ n: 0 }]);
  });
});

describe("la question dans la boucle", () => {
  it("une question invalide revient au modèle, qui continue : une option, cinq options, des textes trop longs", async () => {
    const { jeton, titulaire } = await inscrire("question-invalide@exemple.fr");
    const r = await message(
      jeton,
      suite([
        choix({ question: "Lequel ?", options: ["Un"] }),
        choix({ question: "Lequel ?", options: ["1", "2", "3", "4", "5"] }),
        choix({ question: "x".repeat(501), options: ["Un", "Deux"] }),
        choix({ question: "Lequel ?", options: ["Un", "y".repeat(151)] }),
      ]),
    );
    expect(r.reponse).toBe("Fini.");
    expect(r.actions.map((a: Json) => a.decision)).toEqual(["refuser", "refuser", "refuser", "refuser"]);
    expect(r.cartes).toBeUndefined();
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises")).toEqual([{ n: 0 }]);
    const resultats = JSON.stringify((await requetes()).map((x) => JSON.parse(x.corps).messages.at(-1)));
    expect(resultats).toContain("Invalid: 2 to 4 options.");
    expect(resultats).toContain("Invalid: a question of 1 to 500 characters.");
    expect(resultats).toContain("Invalid: each option has 1 to 150 characters.");
  });

  it("une question valide arrête la boucle sans autre tour ; les autres appels du tour ne sont pas faits ; la carte est chiffrée", async () => {
    const { jeton, titulaire } = await inscrire("question-valide@exemple.fr");
    const r = await message(jeton, suite([{ ensemble: [["chercher_mails", {}], choix()] }, ["chercher_mails", {}]]));
    const tache = await racine(titulaire);
    expect(await requetes()).toHaveLength(1);
    expect(r.actions).toEqual([]);
    expect(r.question).toBeUndefined();
    expect(r.cartes).toEqual([{ genre: "choix", tache, rang: 0, ...QUESTION, etat: "attend" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes")).toEqual([{ n: 0 }]);
    expect(await reprise(titulaire, tache)).toEqual({ etat: "attend", declencheur: null, nombre: 0 });
    expect((await lignes(titulaire, "SELECT genre FROM etapes WHERE trace = ? ORDER BY id", tache)).map((x) => x.genre)).toEqual(["tour", "question", "fin"]);
    // Ni la question ni une option en clair dans la conversation gardée.
    const gardees = (await lignes(titulaire, "SELECT cartes FROM echanges WHERE cartes IS NOT NULL")).map((x) => x.cartes as string).join("\n");
    expect(gardees).toContain('"genre":"choix"');
    for (const t of [QUESTION.question, ...QUESTION.options, "devis"]) expect(gardees).not.toContain(t);
    expect(await carte(jeton, tache)).toEqual({ genre: "choix", tache, rang: 0, ...QUESTION, etat: "attend" });
  });
});

describe("le choix", () => {
  it("reprend la tâche par le seul résultat de l'outil : le fil d'avant, aucune lecture refaite, aucun crédit", async () => {
    const { jeton, titulaire } = await inscrire("question-choix@exemple.fr");
    await message(jeton, suite([{ ensemble: [["chercher_mails", {}], choix()] }, "FIN"]));
    const tache = await racine(titulaire);
    const credits = await utilises(titulaire);
    const [avant] = await requetes();
    const appelChoix = (JSON.parse(avant.corps).messages as Json[]).length;
    expect((await choisir(jeton, tache, 2)).statut).toBe(200);
    expect(await reprise(titulaire, tache)).toEqual({ etat: "prete", declencheur: "question", nombre: 0 });
    await viderJournaux();
    await jouer(titulaire, "reprise");

    const [apres] = await requetes();
    const messages = JSON.parse(apres.corps).messages as Json[];
    // Le fil d'avant (la demande, le tour du modèle), puis les seuls résultats d'outils.
    expect(messages).toHaveLength(appelChoix + 2);
    const appels = (messages.at(-2)!.content as Json[]).filter((b) => b.type === "tool_use");
    expect(appels.map((b) => b.name)).toEqual(["chercher_mails", "demander_choix"]);
    expect(messages.at(-1)!.content).toEqual([
      { type: "tool_result", tool_use_id: appels[1].id, content: '{"choice":2}', is_error: false },
      { type: "tool_result", tool_use_id: appels[0].id, content: "Not done: you asked the user first.", is_error: true },
    ]);
    expect(await requetes()).toHaveLength(1);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes")).toEqual([{ n: 0 }]);
    expect(await utilises(titulaire)).toBe(credits);
    expect(await reprise(titulaire, tache)).toEqual({ etat: "faite", declencheur: "question", nombre: 1 });
    expect(await carte(jeton, tache)).toMatchObject({ etat: "choisie", choisie: 2 });
    expect(((await appel("/conversation", jeton)).corps as Json[]).filter((e) => e.auteur === "clone" && e.texte === "Fini.")).toHaveLength(1);
  });

  it("une option qui porte une adresse : l'envoi qui suit reste proposé, le destinataire inconnu", async () => {
    const { jeton, titulaire } = await inscrire("question-adresse@exemple.fr");
    await message(jeton, suite([choix({ question: "À qui ?", options: ["marc (at) exemple.fr", "luc (at) exemple.fr"] }), ["envoyer_mail", { a: "marc (at) exemple.fr", sujet: "Devis", corps: "Bonjour." }]]));
    expect((await choisir(jeton, await racine(titulaire), 1)).statut).toBe(200);
    await jouer(titulaire, "reprise");
    expect(await lignes(titulaire, "SELECT outil, motif FROM a_valider")).toEqual([{ outil: "envoyer_mail", motif: "inconnu" }]);
  });

  it("un double choix ne reprend qu'une fois ; une option hors bornes est refusée ; une question échue est close", async () => {
    const { jeton, titulaire } = await inscrire("question-bornes@exemple.fr");
    await message(jeton, suite([choix(), "FIN"]));
    const tache = await racine(titulaire);
    expect((await choisir(jeton, tache, 3)).statut).toBe(400);
    expect((await choisir(jeton, tache, 0)).statut).toBe(400);
    expect((await choisir(jeton, tache, "1")).statut).toBe(400);
    expect((await choisir(jeton, crypto.randomUUID(), 1)).statut).toBe(404);
    expect((await choisir(jeton, tache, 1)).statut).toBe(200);
    expect((await choisir(jeton, tache, 2)).statut).toBe(409);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'reprise'")).toEqual([{ n: 1 }]);
    await jouer(titulaire, "reprise");
    expect(await reprise(titulaire, tache)).toMatchObject({ etat: "faite", nombre: 1 });
    expect(await carte(jeton, tache)).toMatchObject({ etat: "choisie", choisie: 1 });

    await message(jeton, suite([choix(), "FIN"]));
    const echue = await racine(titulaire);
    await lignes(titulaire, "UPDATE reprises SET expire_le = ? WHERE tache = ?", Date.now() - 1, echue);
    expect((await choisir(jeton, echue, 1)).statut).toBe(409);
    expect(await reprise(titulaire, echue)).toMatchObject({ etat: "abandonnee" });
    expect(await carte(jeton, echue)).toMatchObject({ etat: "close" });
  });

  it("un clone en pause refuse le choix (409) et garde la question ouverte", async () => {
    const { jeton, titulaire } = await inscrire("question-pause@exemple.fr");
    await message(jeton, suite([choix(), "FIN"]));
    const tache = await racine(titulaire);
    await appel("/pause", jeton, { pause: true });
    expect((await choisir(jeton, tache, 1)).statut).toBe(409);
    expect(await reprise(titulaire, tache)).toMatchObject({ etat: "attend" });
    expect(await carte(jeton, tache)).toMatchObject({ etat: "attend" });
    await appel("/pause", jeton, { pause: false });
    expect((await choisir(jeton, tache, 1)).statut).toBe(200);
  });

  it("un message écrit à la place ferme la question (« remplacee ») et part avec le fil qui la montre", async () => {
    const { jeton, titulaire } = await inscrire("question-remplacee@exemple.fr");
    await message(jeton, suite([choix(), "FIN"]));
    const tache = await racine(titulaire);
    await viderJournaux();
    await message(jeton, "Ni l'un ni l'autre.");
    expect(await reprise(titulaire, tache)).toMatchObject({ etat: "abandonnee" });
    expect(await compteur(titulaire, "reprises_abandonnees_remplacee")).toBe(1);
    expect(await carte(jeton, tache)).toMatchObject({ etat: "close" });
    expect((await choisir(jeton, tache, 1)).statut).toBe(409);
    const [r] = await requetes();
    expect(r.corps).toContain("(Question: Quel devis envoyer ? 1. Le devis de mars 2. Le devis d'avril)");
  });

  it("REPRISES_MAX atteint : à la dernière reprise, la question n'est plus permise ; le fil garde l'outil", async () => {
    const { jeton, titulaire } = await inscrire("question-max@exemple.fr");
    await message(jeton, suite([choix(), choix(), "FIN"]));
    const tache = await racine(titulaire);
    await lignes(titulaire, "UPDATE reprises SET nombre = 2 WHERE tache = ?", tache);
    expect((await choisir(jeton, tache, 1)).statut).toBe(200);
    await viderJournaux();
    await jouer(titulaire, "reprise");
    // L'outil reste dans la liste (le fil l'appelle), mais la seconde question est refusée : la tâche finit sans attendre.
    expect(await offerte()).toEqual([true, true]);
    expect(JSON.parse((await requetes())[1].corps).messages.at(-1).content[0]).toMatchObject({ content: "Not available now: ask the user in your answer instead.", is_error: true });
    expect(await reprise(titulaire, tache)).toMatchObject({ etat: "faite", nombre: 3 });
  });
});

describe("l'effacement et l'export", () => {
  it("un agent supprimé emporte sa question ; l'export montre la question déchiffrée, jamais le fil", async () => {
    const { jeton, titulaire } = await avecAgent("question-effacee@exemple.fr");
    expect((await appel("/agents/2/messages", jeton, { texte: suite([choix(), "FIN"]) })).statut).toBe(200);
    const tache = await racine(titulaire);
    expect(await carte(jeton, tache, 2)).toMatchObject({ etat: "attend", ...QUESTION });
    const exp = JSON.stringify((await appel("/export", jeton)).corps);
    expect(exp).toContain(QUESTION.question);
    expect(exp).not.toContain("choix_c");
    expect(exp).not.toContain("tool_use");
    expect((await appel("/agents/2", jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echanges WHERE cartes LIKE '%choix%'")).toEqual([{ n: 0 }]);
    expect((await choisir(jeton, tache, 1)).statut).toBe(404);
  });
});
