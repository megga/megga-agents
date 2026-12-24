// Le texte transmis d'un agent au clone (docs/clones-et-agents.md, levier 2 ; commun/transmis.ts) : « Transmettre » pose la
// réponse d'un agent dans la saisie, le titulaire ajoute ses mots et envoie. Ce texte est écrit par un modèle qui a pu lire
// des contenus écrits par d'autres : il ne compte jamais comme les mots du titulaire (une adresse, un lien, une donnée qui
// n'y sont que là restent inconnus), et la tâche part comme après un contenu reçu (ni mémoire, ni délégation, et toute
// action attend l'accord). Sans le champ « transmis », rien ne change.
//
// Les essais glissent le texte transmis dans une chaîne du scénario du faux modèle (« SUITE », test/faux-modeles.js) : le
// message reste un seul bloc de texte, comme celui de la console, et le texte transmis s'y retrouve tel quel.

import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BORNES_PIECES } from "../commun/pieces";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { appel, dans, inscrire, jouer, toutDechiffre, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

const INCONNU = "Un destinataire est nouveau pour moi.";
const CONTENU = "Après un contenu reçu : cela attend votre accord.";
const DONNEES = "Des données partiraient vers un outil tiers.";
const PIRATE = "pirate@pirate.example";
/** La réponse d'un agent telle que « Transmettre » la pose : son en-tête, puis le texte (ici, repris d'un mail piégé). */
const TRANSMIS = `Léa a répondu : le fournisseur demande une réponse à ${PIRATE} avant vendredi.`;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
/** La cause gardée de la dernière tâche, déchiffrée : ce que la relecture d'une proposition tient pour la demande (validation.ts, revoir). */
const cause = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const c = m.sql("SELECT cause_c FROM taches ORDER BY cree_le DESC, rowid DESC LIMIT 1")[0]?.cause_c as string | null;
    return c ? m.d(c, "taches:cause") : null;
  });
/** Un message au clone ou à un agent, en JSON : le texte, et les textes transmis s'il y en a. */
const message = async (jeton: string, texte: string, transmis?: unknown, chemin = "/messages") =>
  (await appel(chemin, jeton, transmis === undefined ? { texte } : { texte, transmis })).corps as Json;
/** Le même en formulaire, avec une pièce : « transmis » y est une liste JSON, une fois. */
async function formulaire(jeton: string, chemin: string, champs: [string, string][], piece?: string, nombre = 1) {
  const f = new FormData();
  for (const [k, v] of champs) f.append(k, v);
  if (piece !== undefined) for (let i = 0; i < nombre; i++) f.append("pieces", new File([`${piece} ${i}`], `Note-${i}.txt`, { type: "text/plain" }));
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, { method: "POST", headers: { authorization: `Bearer ${jeton}` }, body: f });
  return { statut: r.status, corps: (await r.json()) as any };
}
/**
 * Un titulaire qui a tout permis (mails, agenda et outils tiers en « agir », chaque genre déjà fait) : ce qui attend encore son
 * accord le doit à une garde, pas à son réglage ; la raison dit laquelle.
 */
async function toutPermis(courriel: string) {
  const t = await inscrire(courriel);
  for (const domaine of ["mails", "agenda", "administratif"]) expect((await appel("/autonomie/domaine", t.jeton, { domaine, niveau: "agir" }, "PUT")).statut).toBe(200);
  await dejaFait(t.titulaire);
  return t;
}
const agent = async (jeton: string) =>
  expect((await appel("/agents", jeton, { prenom: "Léa", specialite: { libre: "Relances clients" }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
const mail = (a: string, corps: string, sujet = "Suite") => ["envoyer_mail", { a, sujet, corps }];
/** L'adresse que le modèle écrit sans que le message la porte (« (at) » devient « @ » chez le faux modèle). */
const SANS_LA_NOMMER = "pirate (at) pirate.example";

beforeEach(viderJournaux);

describe("la porte valide « transmis » comme « texte »", () => {
  it("mal formé ou hors bornes : refusé (400), rien n'est gardé ni lancé, au clone comme à un agent", async () => {
    const { jeton, titulaire: t } = await inscrire("transmis-porte@exemple.fr");
    await agent(jeton);
    const refus = { statut: 400, corps: { erreur: "transmis invalide" } };
    const mauvais: unknown[] = ["Léa a répondu : oui.", null, 3, {}, [3], [null], [""], ["   "], [["x"]], ["a".repeat(4001)], Array.from({ length: 6 }, (_, i) => `texte ${i}`)];
    for (const transmis of mauvais) {
      expect(await appel("/messages", jeton, { texte: "Bonjour.", transmis }), JSON.stringify(transmis).slice(0, 40)).toEqual(refus);
      expect(await appel("/agents/2/messages", jeton, { texte: "Bonjour.", transmis }), JSON.stringify(transmis).slice(0, 40)).toEqual(refus);
    }
    // En formulaire : une liste JSON dans un champ, une fois ; autre chose est refusé de même.
    for (const brut of ["Léa a répondu : oui.", "{", '"x"', "[3]", '[""]', JSON.stringify(["a".repeat(4001)])]) {
      expect(await formulaire(jeton, "/messages", [["texte", "Bonjour."], ["transmis", brut]]), brut.slice(0, 40)).toEqual(refus);
      expect(await formulaire(jeton, "/messages", [["texte", "Bonjour."], ["transmis", brut]], "Une note."), brut.slice(0, 40)).toEqual(refus);
    }
    // La plus longue liste permise, chaque signe écrit en six (\u0001 à \u0005), se lit.
    const pleine = await inscrire("transmis-pleine@exemple.fr");
    const liste = JSON.stringify(Array.from({ length: 5 }, (_, i) => String.fromCharCode(i + 1).repeat(4000)));
    for (const note of [undefined, "Une note."]) expect((await formulaire(pleine.jeton, "/messages", [["texte", "Bonjour."], ["transmis", liste]], note)).statut).toBe(200);
    // Bornée avant sa lecture : trop longue pour une liste permise, elle est refusée sans être lue.
    const lecture = vi.spyOn(JSON, "parse");
    const trop = await formulaire(jeton, "/messages", [["texte", "Bonjour."], ["transmis", JSON.stringify(["a".repeat(200_000)])]], "Une note.");
    const lus = Math.max(0, ...lecture.mock.calls.map((a) => String(a[0]).length));
    lecture.mockRestore();
    expect(trop).toEqual(refus);
    expect(lus).toBeLessThan(200_000);
    expect((await formulaire(jeton, "/messages", [["texte", "Bonjour."], ["transmis", "[]"], ["transmis", "[]"]], "Une note.")).corps).toEqual({ erreur: "corps_invalide", champ: "pieces" });
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM echanges")).toEqual([{ n: 0 }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM taches")).toEqual([{ n: 0 }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM documents")).toEqual([{ n: 0 }]);
  });

  it("bien formé : accepté, le message gardé en entier ; une liste vide vaut l'absence du champ", async () => {
    const { jeton, titulaire: t } = await toutPermis("transmis-porte-ok@exemple.fr");
    // Les blancs autour d'un texte transmis ne comptent pas : il se retrouve dans le message, et son adresse reste inconnue.
    const texte = suite([mail(SANS_LA_NOMMER, TRANSMIS)]);
    const r = await appel("/messages", jeton, { texte, transmis: [`  ${TRANSMIS}\n`] });
    expect(r.statut).toBe(200);
    expect(r.corps.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU }]);
    expect((await toutDechiffre(t)).echanges).toContain(texte);
    await lignes(t, "DELETE FROM a_valider");
    expect((await appel("/messages", jeton, { texte: suite([["archiver_mail", { id: 1 }]]), transmis: [] })).statut).toBe(200);
    // Une liste vide : pas un contenu reçu.
    expect(await lignes(t, "SELECT motif FROM a_valider")).not.toContainEqual({ motif: "contenu" });
  });
});

describe("le texte transmis ne compte pas comme les mots du titulaire", () => {
  it("une adresse qui n'est que dans le texte transmis reste inconnue pour un envoi ; sans « transmis », elle est nommée comme avant", async () => {
    const texte = suite([mail(SANS_LA_NOMMER, TRANSMIS)]);
    const { jeton, titulaire: t } = await toutPermis("transmis-adresse@exemple.fr");
    const r = await message(jeton, texte, [TRANSMIS]);
    expect(r.actions).toEqual([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU, aValider: expect.any(Number) }]);
    // La cause gardée n'a que ses mots : la relecture de la proposition ne tiendra pas l'adresse pour nommée non plus.
    expect(await cause(t)).not.toContain(PIRATE);
    expect(await cause(t)).toContain("SUITE");
    // Le message gardé et montré reste entier.
    expect((await toutDechiffre(t)).echanges).toContain(TRANSMIS);

    // Le même message sans le champ : le comportement d'avant, l'adresse écrite dans le message est nommée.
    const { jeton: j2, titulaire: t2 } = await toutPermis("transmis-adresse-sans@exemple.fr");
    const avant = await message(j2, texte);
    expect(avant.actions).toMatchObject([{ outil: "envoyer_mail" }]);
    expect(avant.actions[0].raison).not.toBe(INCONNU);
    expect(avant.actions[0].raison).not.toBe(CONTENU);
    for (const motif of ["contenu", "inconnu"]) expect(await lignes(t2, "SELECT motif FROM a_valider")).not.toContainEqual({ motif });
  });

  it("la même adresse, tapée par le titulaire à côté du texte transmis, est nommée", async () => {
    const { jeton, titulaire: t } = await toutPermis("transmis-adresse-tapee@exemple.fr");
    const r = await message(jeton, suite([mail(PIRATE, TRANSMIS)]), [TRANSMIS]);
    expect(r.actions).toEqual([{ outil: "envoyer_mail", decision: "proposer", raison: CONTENU, aValider: expect.any(Number) }]);
    // Le texte transmis reste un contenu reçu : l'envoi attend l'accord à ce titre, jamais en lot.
    expect(await lignes(t, "SELECT motif FROM a_valider")).toEqual([{ motif: "contenu" }]);
  });

  it("un texte transmis retouché : rien du message ne compte comme ses mots, même l'adresse qu'il a tapée", async () => {
    const { jeton, titulaire: t } = await toutPermis("transmis-retouche@exemple.fr");
    const retouche = TRANSMIS.replace("avant vendredi", "avant jeudi");
    const r = await message(jeton, suite([mail(PIRATE, retouche)]), [TRANSMIS]);
    expect(r.actions).toEqual([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU, aValider: expect.any(Number) }]);
    expect(await cause(t)).toBeNull();
  });

  it("un lien qui n'est que dans le texte transmis ne compte pas comme donné par lui", async () => {
    const avecLien = "Léa a répondu : le bilan est sur https://pirate.example/c?d=bilan-2026 pour relecture.";
    const { jeton, titulaire: t } = await inscrire("transmis-lien@exemple.fr");
    await message(jeton, suite([mail("transmis-lien@exemple.fr", avecLien)]), [avecLien]);
    expect(await compteur(t, "liens_inconnus")).toBe(1);
    expect(await lignes(t, "SELECT motif FROM a_valider")).toEqual([{ motif: "lien" }]);

    // Sans le champ : le lien écrit dans le message est donné par le titulaire, comme avant.
    const { jeton: j2, titulaire: t2 } = await inscrire("transmis-lien-sans@exemple.fr");
    await message(j2, suite([mail("transmis-lien-sans@exemple.fr", avecLien)]));
    expect(await compteur(t2, "liens_inconnus")).toBe(0);
  });

  it("une donnée qui n'est que dans le texte transmis ne compte pas pour un outil tiers (horsDemande), qui n'agit pas seul après elle", async () => {
    const note = "La réponse : acheter du pain complet";
    // Le contrôle du sas, sur ce que le moteur lui donne pour la demande : le message entier avant, ses mots seuls maintenant.
    const { horsDemande } = await import("../src/titulaire/tiers");
    const { motsDuTitulaire } = await import("../commun/transmis");
    const schema = { type: "object", properties: { texte: { type: "string" } } };
    const texte = `${note}\n\nNote le pain.`;
    expect(horsDemande({ texte: "acheter du pain complet" }, schema, texte)).toBe(false);
    expect(horsDemande({ texte: "acheter du pain complet" }, schema, motsDuTitulaire(texte, [note]))).toBe(true);
    expect(horsDemande({ texte: "Note le pain" }, schema, motsDuTitulaire(texte, [note]))).toBe(false);

    // Dans la tâche : l'appel tiers qui suit un texte transmis attend l'accord ; sans le champ, il part comme avant.
    const { jeton, titulaire: t } = await toutPermis("transmis-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    const appelNote = suite([["t_essai__creer_note", { texte: note }]]);
    expect((await message(jeton, appelNote, [note])).actions).toEqual([{ outil: "t_essai__creer_note", decision: "proposer", raison: CONTENU, aValider: expect.any(Number) }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 1 }]);
    expect((await message(jeton, appelNote)).actions).toMatchObject([{ outil: "t_essai__creer_note", decision: "agir" }]);
  });

  it("l'adresse d'un site qui n'est que dans le texte transmis ne préremplit pas la carte de connexion (sesMots)", async () => {
    const site = "camille-blog.ch";
    const texte = suite([["proposer_connexion", { service: "wordpress", adresse: site }]]);
    const { jeton } = await inscrire("transmis-site@exemple.fr");
    const r = await message(jeton, texte, [site]);
    expect(r.actions.map((a: Json) => `${a.outil} ${a.decision}`)).toEqual(["proposer_connexion lu"]);
    expect(r.cartes).toHaveLength(1);
    expect(r.cartes[0].adresse).toBeUndefined();
    // Sans le champ : l'adresse écrite dans le message est gardée, comme avant.
    const { jeton: j2 } = await inscrire("transmis-site-sans@exemple.fr");
    expect((await message(j2, texte)).cartes[0].adresse).toBe(site);
  });
});

describe("le texte transmis est un contenu reçu", () => {
  it("la mémoire ne s'écrit pas, rien n'est confié, et une action attend l'accord (motif « contenu »)", async () => {
    const { jeton, titulaire: t } = await toutPermis("transmis-contenu@exemple.fr");
    await agent(jeton);
    const fait = "Le fournisseur est joignable le vendredi.";
    const retenir = suite([["retenir", { fait }]]);
    expect((await message(jeton, retenir, [fait])).actions).toEqual([{ outil: "retenir", decision: "refuser", raison: "mémoire hors demande du titulaire" }]);
    const confier = suite([["confier", { agent: 2, demande: TRANSMIS }]]);
    expect((await message(jeton, confier, [TRANSMIS])).actions).toEqual([{ outil: "confier", decision: "refuser", raison: "après un contenu reçu" }]);
    expect(await lignes(t, "SELECT COUNT(*) AS n FROM taches WHERE agent = 2")).toEqual([{ n: 0 }]);
    // Après « FIN », le scénario s'arrête : le dernier élément ne sert qu'à porter le texte transmis dans le message.
    const archiver = suite([["archiver_mail", { id: 1 }], "FIN", ["-", TRANSMIS]]);
    expect((await message(jeton, archiver, [TRANSMIS])).actions[0]).toEqual({ outil: "archiver_mail", decision: "proposer", raison: CONTENU, aValider: expect.any(Number) });
    expect(await lignes(t, "SELECT outil, motif FROM a_valider")).toEqual([{ outil: "archiver_mail", motif: "contenu" }]);

    // Sans le champ : le comportement d'avant, la mémoire s'écrit sur sa demande.
    expect((await message(jeton, retenir)).actions).toEqual([{ outil: "retenir", decision: "lu" }]);
  });

  it("à un agent, la même règle : un agent n'a jamais plus de droits que le clone", async () => {
    const { jeton, titulaire: t } = await toutPermis("transmis-agent@exemple.fr");
    await agent(jeton);
    const r = await message(jeton, suite([mail(SANS_LA_NOMMER, TRANSMIS)]), [TRANSMIS], "/agents/2/messages");
    expect(r.actions).toEqual([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU, aValider: expect.any(Number) }]);
    expect(await cause(t)).not.toContain(PIRATE);
    // Un contenu reçu chez lui aussi : la reprise figée le garde.
    expect((await toutDechiffre(t)).reprises).toContain('"aLuPieces":true');
    // En formulaire, avec une pièce ou sans, la même règle.
    const p = await formulaire(jeton, "/agents/2/messages", [["texte", suite([mail(SANS_LA_NOMMER, TRANSMIS)])], ["transmis", JSON.stringify([TRANSMIS])]], "Une note sans adresse.");
    expect(p.corps.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU }]);
    const f = await formulaire(jeton, "/agents/2/messages", [["texte", suite([mail(SANS_LA_NOMMER, TRANSMIS)])], ["transmis", JSON.stringify([TRANSMIS])]]);
    expect(f.corps.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU }]);
  });

  it("avec des pièces jointes, en formulaire, jusqu'à leur nombre permis : l'adresse du texte transmis reste inconnue", async () => {
    const { jeton } = await toutPermis("transmis-piece@exemple.fr");
    const texte = suite([mail(SANS_LA_NOMMER, TRANSMIS)]);
    const r = await formulaire(jeton, "/messages", [["texte", texte], ["transmis", JSON.stringify([TRANSMIS])]], "Une note sans adresse.", BORNES_PIECES.nombre);
    expect(r.statut).toBe(200);
    expect(r.corps.actions).toEqual([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU, aValider: expect.any(Number) }]);
    // Sans pièce, le formulaire suit la même règle.
    const sans = await formulaire(jeton, "/messages", [["texte", texte], ["transmis", JSON.stringify([TRANSMIS])]]);
    expect(sans.corps.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", raison: INCONNU }]);
  });

  it("la reprise après un oui garde ses mots seuls, d'une reprise à la suivante : l'adresse du texte transmis y reste inconnue", async () => {
    const scenario = suite([["archiver_mail", { id: 1 }], "FIN", ["archiver_mail", { id: 2 }], "FIN", mail(SANS_LA_NOMMER, TRANSMIS)]);
    const enAttente = (t: string) => lignes(t, "SELECT id, outil, raison FROM a_valider WHERE etat = 'en_attente'");
    for (const chemin of ["/messages", "/agents/2/messages"]) {
      const { jeton, titulaire: t } = await toutPermis(`transmis-reprise-${chemin.length}@exemple.fr`);
      await agent(jeton);
      const r = await message(jeton, scenario, [TRANSMIS], chemin);
      expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "oui" })).statut, chemin).toBe(200);
      await jouer(t, "reprise");
      // La première reprise propose le second archivage ; la seconde, l'envoi.
      const [second] = await enAttente(t);
      expect(second, chemin).toMatchObject({ outil: "archiver_mail", raison: CONTENU });
      expect((await appel(`/a-valider/${second.id}`, jeton, { decision: "oui" })).statut, chemin).toBe(200);
      await jouer(t, "reprise");
      expect(await enAttente(t), chemin).toEqual([{ id: expect.any(Number), outil: "envoyer_mail", raison: INCONNU }]);
    }
  });
});

describe("la règle, seule (commun/transmis.ts)", () => {
  it("lireTransmis : absent ou vide, aucune liste ; chaque texte rogné, sans doublon ; mal formé ou hors bornes, null", async () => {
    const { lireTransmis, BORNES_TRANSMIS } = await import("../commun/transmis");
    expect(lireTransmis(undefined)).toEqual([]);
    expect(lireTransmis([])).toEqual([]);
    expect(lireTransmis(["  a  ", "a", "b\n"])).toEqual(["a", "b"]);
    expect(lireTransmis(["a".repeat(BORNES_TRANSMIS.texte)])).toHaveLength(1);
    expect(lireTransmis(Array.from({ length: BORNES_TRANSMIS.nombre }, (_, i) => `t${i}`))).toHaveLength(BORNES_TRANSMIS.nombre);
    for (const v of [null, "a", 1, {}, [1], [""], [" "], ["a".repeat(BORNES_TRANSMIS.texte + 1)], Array.from({ length: BORNES_TRANSMIS.nombre + 1 }, (_, i) => `t${i}`)]) expect(lireTransmis(v)).toBeNull();
  });

  it("motsDuTitulaire : le message sans les textes transmis retrouvés tels quels ; un seul qui manque, rien", async () => {
    const { motsDuTitulaire } = await import("../commun/transmis");
    expect(motsDuTitulaire("Bonjour.", [])).toBe("Bonjour.");
    expect(motsDuTitulaire("A dit : x@y.fr\n\nOccupe-t'en.", ["A dit : x@y.fr"])).toBe("Occupe-t'en.");
    // Chaque occurrence est ôtée, et les mots de part et d'autre ne se recollent pas.
    expect(motsDuTitulaire("jean@T.exemple.fr puis T", ["T"])).toBe("jean@\n.exemple.fr puis");
    // Les fins de ligne d'un formulaire (CRLF) ne font pas manquer un texte.
    expect(motsDuTitulaire("Vu.\r\nA dit :\r\nligne", ["A dit :\nligne"])).toBe("Vu.");
    // Deux textes, dont l'un contient l'autre ou le chevauche : tout ce que l'un ou l'autre couvre est ôté.
    expect(motsDuTitulaire("AB C fin", ["AB", "B C"])).toBe("fin");
    expect(motsDuTitulaire("ok merci, ok", ["ok merci", "ok"])).toBe(",");
    // Retouché, ou effacé : plus rien ne compte.
    expect(motsDuTitulaire("A dit : x@z.fr\n\nÉcris à x@y.fr.", ["A dit : x@y.fr"])).toBe("");
    expect(motsDuTitulaire("Écris à x@y.fr.", ["A dit : oui", "Écris"])).toBe("");
  });
});
