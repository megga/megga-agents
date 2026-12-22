// La conversation gardée de chaque agent (lot F du multi-agents, src/titulaire/conversations.ts) : ses échanges redonnés à
// lui seul, jamais à un autre ni au clone ; la recherche au-delà du fil récent, offerte seulement quand il en a besoin ; la
// dernière réponse d'une routine redonnée quand elle est partie vers l'extérieur ; la recherche bornée, jamais la conversation ;
// l'effacement avec lui.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT, tacheDe } from "../src/titulaire/agents";
import { CHERCHER_CONVERSATION, chercher, FIL_RECENT } from "../src/titulaire/conversations";
import { ECHANGES_CHERCHES } from "../src/titulaire/lectures";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const creer = async (jeton: string, prenom: string) => {
  const r = await appel("/agents", jeton, { prenom, specialite: { libre: "aide de bureau" }, outils: [...OUTILS_AGENT] });
  expect(r.statut).toBe(201);
  return r.corps.id as number;
};
const demander = async (jeton: string, id: number, texte: string) => {
  const r = await appel(`/agents/${id}/messages`, jeton, { texte });
  expect(r.statut).toBe(200);
  return r.corps as Json;
};
const lignes = (titulaire: string, q: string) => dans(titulaire, async (m) => m.sql(q));
const chercherDans = (titulaire: string, agent: number, requete: string, canal?: "app" | "whatsapp") =>
  dans(titulaire, async (m) => chercher(m as unknown as VraiMagasin, agent, requete, { canal }));

/** Les tours de tâche partis chez le modèle extérieur : leurs messages en un texte, leurs outils par leur nom. */
const tours = async () =>
  (await journal())
    .filter((x) => x.chemin === "/v1/messages")
    .map((x) => {
      const c = JSON.parse(x.corps) as Json;
      return { messages: JSON.stringify(c.messages), outils: ((c.tools ?? []) as { name: string }[]).map((o) => o.name) };
    });

beforeEach(viderJournaux);

describe("le cloisonnement", () => {
  it("un agent ne voit que sa conversation ; le clone ne voit pas celle de ses agents", async () => {
    const { jeton, titulaire } = await inscrire("lotf-cloison@exemple.fr");
    const deux = await creer(jeton, "Margaux");
    const trois = await creer(jeton, "Paul");
    expect((await appel("/messages", jeton, { texte: "Retiens le mot ananas." })).statut).toBe(200);
    await demander(jeton, deux, "Retiens le mot kiwi.");
    await demander(jeton, trois, "Retiens le mot mangue.");
    expect(await lignes(titulaire, "SELECT agent, COUNT(*) AS n, COUNT(tache) AS t FROM echanges WHERE canal = 'app' GROUP BY agent ORDER BY agent")).toEqual([
      { agent: 1, n: 2, t: 2 },
      { agent: deux, n: 2, t: 2 },
      { agent: trois, n: 2, t: 2 },
    ]);

    // L'agent deux reçoit ses échanges, et seulement les siens.
    await viderJournaux();
    await demander(jeton, deux, "Bonjour.");
    const [a] = await tours();
    expect(a.messages).toContain("conversation_history");
    expect(a.messages).toContain("kiwi");
    for (const autre of ["ananas", "mangue"]) expect(a.messages).not.toContain(autre);

    // Le clone reçoit les siens, jamais ceux de ses agents.
    await viderJournaux();
    expect((await appel("/messages", jeton, { texte: "Bonjour." })).statut).toBe(200);
    const [c] = await tours();
    expect(c.messages).toContain("ananas");
    for (const autre of ["kiwi", "mangue"]) expect(c.messages).not.toContain(autre);

    // La recherche, construite pour un agent, ne lit que ses échanges.
    expect((await chercherDans(titulaire, deux, "kiwi")).map((x) => x.texte)).toContain("Retiens le mot kiwi.");
    expect(await chercherDans(titulaire, deux, "ananas mangue")).toEqual([]);
    expect(await chercherDans(titulaire, 1, "kiwi mangue")).toEqual([]);

    // Les routes : chaque agent sa conversation ; GET /conversation reste celle du clone.
    const deLui = (await appel(`/agents/${deux}/conversation`, jeton)).corps as Json[];
    expect(deLui.map((e) => e.texte)).toEqual(["Retiens le mot kiwi.", "D'accord.", "Bonjour.", "D'accord."]);
    expect(((await appel(`/agents/${deux}/conversation?avant=${deLui[2].id}`, jeton)).corps as Json[]).map((e) => e.id)).toEqual([deLui[0].id, deLui[1].id]);
    const duClone = ((await appel("/conversation", jeton)).corps as Json[]).map((e) => e.texte).join("\n");
    expect(duClone).toContain("ananas");
    for (const autre of ["kiwi", "mangue"]) expect(duClone).not.toContain(autre);
    expect(((await appel("/agents/1/conversation", jeton)).corps as Json[]).map((e) => e.texte).join("\n")).toBe(duClone);
    expect((await appel("/agents/99/conversation", jeton)).statut).toBe(404);
    // L'export garde chaque conversation, chaque échange avec son agent.
    const exporte = (await appel("/export", jeton)).corps.conversation as Json[];
    expect(exporte.filter((e) => e.texte === "Retiens le mot mangue.").map((e) => e.agent)).toEqual([trois]);
  });
});

describe("un agent suit sa conversation", () => {
  it("un agent créé par le « + » reçoit ses échanges précédents avant sa demande suivante, hors de ses consignes", async () => {
    const { jeton } = await inscrire("lotf-suite@exemple.fr");
    const id = await creer(jeton, "Margaux");
    await demander(jeton, id, "Je préfère les réunions le matin.");
    await viderJournaux();
    await demander(jeton, id, "Et le vendredi ?");
    const corps = JSON.parse((await journal()).find((x) => x.chemin === "/v1/messages")!.corps) as Json;
    expect(JSON.stringify(corps.system)).not.toContain("réunions le matin");
    expect(corps.messages[0].content[0].text).toMatch(/^<conversation_history>[\s\S]*Owner: Je préfère les réunions le matin\.[\s\S]*You: D'accord\.[\s\S]*<\/conversation_history>$/);
  });

  it("un secret retiré est gardé hors du fil, sans tâche", async () => {
    const { jeton, titulaire } = await inscrire("lotf-secret@exemple.fr");
    const id = await creer(jeton, "Margaux");
    await demander(jeton, id, "Mon mot de passe est Tournesol-8841-Brume.");
    expect(await lignes(titulaire, `SELECT auteur, fil, tache FROM echanges WHERE agent = ${id}`)).toEqual([
      { auteur: "titulaire", fil: 0, tache: null },
      { auteur: "clone", fil: 0, tache: null },
    ]);
    expect(JSON.stringify(await appel(`/agents/${id}/conversation`, jeton))).not.toContain("Tournesol");
  });
});

describe("la recherche dans la conversation", () => {
  it("trouve un échange au-delà des 12 derniers ; n'est pas offerte quand tout tient dans le fil récent", async () => {
    const { jeton, titulaire } = await inscrire("lotf-recherche@exemple.fr");
    const id = await creer(jeton, "Margaux");
    await demander(jeton, id, "Ma couleur préférée est le turquoise.");
    // Tout tient dans le fil récent : ni l'agent ni le clone n'ont l'outil.
    await viderJournaux();
    await demander(jeton, id, "Note numéro 1.");
    expect((await appel("/messages", jeton, { texte: "Bonjour." })).statut).toBe(200);
    for (const t of await tours()) expect(t.outils).not.toContain(CHERCHER_CONVERSATION);

    for (let i = 2; i <= 6; i++) await demander(jeton, id, `Note numéro ${i}.`);
    expect(await lignes(titulaire, `SELECT COUNT(*) AS n FROM echanges WHERE agent = ${id} AND fil = 1`)).toEqual([{ n: 2 * 7 }]);
    await viderJournaux();
    const r = await demander(jeton, id, `OUTIL ${CHERCHER_CONVERSATION} {"requete":"couleur turquoise"}`);
    const [premier] = await tours();
    // Le premier échange n'est plus dans le fil récent, l'outil est offert ; l'extrait revient daté.
    expect(premier.outils).toContain(CHERCHER_CONVERSATION);
    expect(premier.messages).not.toContain("Ma couleur préférée");
    expect(FIL_RECENT).toBe(12);
    expect(r.actions).toEqual([{ outil: CHERCHER_CONVERSATION, decision: "lu" }]);
    expect(r.reponse).toMatch(/"date":"\d{4}-\d{2}-\d{2}","time":"\d{2}:\d{2}","from":"Owner","text":"Ma couleur préférée est le turquoise\."/);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'conversation_recherches'")).toEqual([{ valeur: 1 }]);
    // La tâche d'un agent pour une délégation ou une routine (tacheDe) ne le porte jamais.
    const propres = await dans(titulaire, async (m) => (await tacheDe(m as unknown as VraiMagasin, id, "couleur turquoise")).propres ?? []);
    expect(propres.map((p) => p.outil.nom)).not.toContain(CHERCHER_CONVERSATION);
    // Le clone, qui n'a que quelques échanges, ne l'a toujours pas.
    await viderJournaux();
    expect((await appel("/messages", jeton, { texte: "Bonjour." })).statut).toBe(200);
    for (const t of await tours()) expect(t.outils).not.toContain(CHERCHER_CONVERSATION);
  });

  // Choix de Julien du 06.12.2026 (recherche-passe.test.ts) : les échanges gardés chez MEGGA et ceux de classe A sont rendus,
  // marqués pour que la suite de la tâche reste sur les modèles maison ; sur WhatsApp, seulement les échanges « fil » sans
  // donnée de classe A, comme au lot F.
  it("dans l'app, un échange gardé chez MEGGA ou de classe A est rendu, marqué maison ; sur WhatsApp, seulement les échanges « fil » sans classe A", async () => {
    const { jeton, titulaire } = await inscrire("lotf-classe@exemple.fr");
    const id = await creer(jeton, "Margaux");
    await demander(jeton, id, "Le dossier citron avance.");
    await dans(titulaire, async (m) => {
      const le = Date.now();
      m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent) VALUES ('titulaire', 'app', ?, 1, ?, ?)", await m.c("Citron : IBAN FR76 3000 6000 0112 3456 7890 189", "echanges:texte"), le, id);
      m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent) VALUES ('titulaire', 'app', ?, 0, ?, ?)", await m.c("Citron hors du fil.", "echanges:texte"), le, id);
    });
    expect((await chercherDans(titulaire, id, "citron")).map((x) => [x.texte, x.maison])).toEqual([
      ["Le dossier citron avance.", false],
      ["D'accord.", false],
      ["Citron : IBAN FR76 3000 6000 0112 3456 7890 189", true],
      ["Citron hors du fil.", true],
    ]);
    expect((await chercherDans(titulaire, id, "citron", "whatsapp")).map((x) => x.texte)).toEqual(["Le dossier citron avance.", "D'accord."]);
  });
});

describe("la routine", () => {
  /** L'occurrence de cette routine, prévue maintenant, jouée tout de suite par l'alarme. */
  async function echoir(titulaire: string, id: number): Promise<void> {
    await dans(titulaire, async (m) => {
      const prevue = Date.now();
      m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
      m.sql("UPDATE routines SET prochaine = ? WHERE id = ?", prevue, id);
    });
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  }

  it("reçoit sa dernière réponse quand sa tâche est partie vers l'extérieur, et pas sinon", async () => {
    const { jeton, titulaire } = await inscrire("lotf-routine@exemple.fr");
    const r = await appel("/routines", jeton, { agent: 1, consigne: "Fais le point.", frequence: { jour: "07:30" } });
    expect(r.statut).toBe(201);
    const id = r.corps.id as number;
    // La première occurrence : rien avant elle.
    await echoir(titulaire, id);
    expect((await tours())[0].messages).not.toContain("conversation_history");
    const derniere = async () => (await lignes(titulaire, `SELECT dernier_etat, derniere_tache FROM routines WHERE id = ${id}`))[0] as Json;
    expect((await derniere()).dernier_etat).toBe("faite");
    expect(await lignes(titulaire, `SELECT route FROM taches WHERE id = '${(await derniere()).derniere_tache}'`)).toEqual([{ route: "exterieur" }]);

    // La suivante reçoit la réponse d'avant, balisée, avant sa consigne.
    await viderJournaux();
    await echoir(titulaire, id);
    const [t] = await tours();
    expect(t.messages).toMatch(/<conversation_history>.*You: D'accord\..*<\/conversation_history>/);
    expect(t.messages).not.toContain("Fais le point.</conversation_history>");

    // Une tâche restée sur les modèles maison : sa réponse n'est pas redonnée.
    await lignes(titulaire, `UPDATE taches SET route = 'maison' WHERE id = '${(await derniere()).derniere_tache}'`);
    await viderJournaux();
    await echoir(titulaire, id);
    expect((await tours())[0].messages).not.toContain("conversation_history");
    // Ni une réponse de classe A.
    await dans(titulaire, async (m) => {
      m.sql("UPDATE routines SET derniere_reponse_c = ? WHERE id = ?", await m.c("Le virement vers FR76 3000 6000 0112 3456 7890 189 est prêt.", "routines:reponse"), id);
    });
    await viderJournaux();
    await echoir(titulaire, id);
    const sortie = (await journal()).map((x) => x.corps).join("\n");
    expect(sortie).not.toContain("FR76");
    expect(sortie).not.toContain("conversation_history");
  });
});

describe("la suppression, et ce que la recherche lit", () => {
  it("supprimer un agent efface ses échanges ; ceux du clone et des autres restent", async () => {
    const { jeton, titulaire } = await inscrire("lotf-supprimer@exemple.fr");
    const deux = await creer(jeton, "Margaux");
    const trois = await creer(jeton, "Paul");
    await demander(jeton, deux, "Retiens le mot kiwi.");
    await demander(jeton, trois, "Retiens le mot mangue.");
    expect((await appel(`/agents/${deux}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await lignes(titulaire, `SELECT COUNT(*) AS n FROM echanges WHERE agent = ${deux}`)).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, `SELECT COUNT(*) AS n FROM echanges WHERE agent = ${trois}`)).toEqual([{ n: 2 }]);
    expect((await appel(`/agents/${deux}/conversation`, jeton)).statut).toBe(404);
  });

  it("la conversation n'a plus de borne en nombre : au-delà de 2 000 échanges, tout reste ; la recherche lit les plus récents de l'agent", async () => {
    const { jeton, titulaire } = await inscrire("lotf-borne@exemple.fr");
    const id = await creer(jeton, "Margaux");
    await dans(titulaire, async (m) => {
      const c = await m.c("Ancien.", "echanges:texte");
      const [oublie, trouve] = [await m.c("Le dossier Wombat.", "echanges:texte"), await m.c("Le dossier Okapi.", "echanges:texte")];
      const poser = (x: string, agent: number) => m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent) VALUES ('titulaire', 'app', ?, 0, ?, ?)", x, Date.now() - 8 * 86_400_000, agent);
      for (let i = 0; i < 5; i++) poser(c, 1);
      // Le plus ancien sort des 2 000 que la recherche lit quand la demande ajoute ses deux échanges ; le troisième y reste.
      poser(oublie, id);
      poser(c, id);
      poser(trouve, id);
      for (let i = 0; i < ECHANGES_CHERCHES - 3; i++) poser(c, id);
    });
    await demander(jeton, id, "Bonjour.");
    expect(await lignes(titulaire, `SELECT COUNT(*) AS n FROM echanges WHERE agent = ${id}`)).toEqual([{ n: ECHANGES_CHERCHES + 2 }]);
    expect((await chercherDans(titulaire, id, "dossier Okapi")).map((x) => x.texte)).toEqual(["Le dossier Okapi."]);
    expect((await chercherDans(titulaire, id, "dossier Wombat")).map((x) => x.texte)).not.toContain("Le dossier Wombat.");
  });
});
