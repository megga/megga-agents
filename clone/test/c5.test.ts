// C5 : l'apprentissage (docs/clone-agent/08). Chaque « oui », retouche ou « non » devient une leçon ; la nuit, une décision,
// une préférence d'écriture ou une proposition d'autonomie. Les essais du lot : une correction répétée devient une règle ;
// une contradiction devient une question, jamais un écrasement ; un oubli efface aussi ce qui en a été déduit. Et la
// ressemblance se compte, semaine après semaine.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { adresse, SEUIL_AUTONOMIE } from "../src/titulaire/apprendre";
import type { Magasin } from "../src/titulaire/magasin";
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
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

/** La nuit : la consolidation, puis l'apprentissage. */
const nuit = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const { consolider } = await import("../src/titulaire/consolidation");
    const { apprendre } = await import("../src/titulaire/apprendre");
    await consolider(m);
    await apprendre(m);
  });

/** Un mail proposé (le curseur des envois en « proposer », un contact déjà écrit), puis le geste du titulaire. */
async function proposerMail(jeton: string, a: string, corps: string) {
  const r = (await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a, sujet: "Point", corps })}` })).corps as Json;
  const x = (r.actions as Json[]).find((y) => y.outil === "envoyer_mail")!;
  expect(x).toMatchObject({ decision: "proposer" });
  return x.aValider as number;
}

const questions = async (jeton: string) => (await appel("/questions", jeton)).corps as Json[];

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("les décisions tirées des « oui » et des « non » (C5)", () => {
  it("un « oui » devient une décision, compté ; un « non » ensuite devient une question, jamais un écrasement", async () => {
    const { jeton, titulaire } = await inscrire("c5-decision@exemple.fr");
    await dejaFait(titulaire);
    for (let i = 0; i < 2; i++) await appel(`/a-valider/${await proposerMail(jeton, "julie@atelier.example", `Bonjour ${i}`)}`, jeton, { decision: "oui" });
    await nuit(titulaire);
    const d = await dans(titulaire, async (m) => {
      const x = m.sql<{ id: number; situation_c: string; choix_c: string; vu: number }>("SELECT id, situation_c, choix_c, vu FROM decisions WHERE source = 'apprentissage'");
      return Promise.all(x.map(async (y) => ({ id: y.id, situation: await m.d(y.situation_c, "decisions:situation"), choix: await m.d(y.choix_c, "decisions:choix"), vu: y.vu })));
    });
    expect(d).toEqual([expect.objectContaining({ situation: "Un mail à julie@atelier.example", choix: "Accepter", vu: 2 })]);

    // Cette fois, « non » : la décision reste, une question est posée.
    await appel(`/a-valider/${await proposerMail(jeton, "julie@atelier.example", "Encore")}`, jeton, { decision: "non" });
    await nuit(titulaire);
    const [q] = (await questions(jeton)).filter((x) => x.genre === "decision");
    expect(q.texte).toBe("Un mail à julie@atelier.example : vous aviez accepté 2 fois, cette fois vous avez refusé. Je retiens que vous refusez désormais ?");
    expect(await dans(titulaire, async (m) => m.d(m.sql<{ choix_c: string }>("SELECT choix_c FROM decisions WHERE id = ?", d[0].id)[0].choix_c, "decisions:choix"))).toBe("Accepter");
    // Oui : la décision change.
    expect((await appel("/questions/repondre", jeton, { id: q.id, oui: true })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.d(m.sql<{ choix_c: string }>("SELECT choix_c FROM decisions WHERE id = ?", d[0].id)[0].choix_c, "decisions:choix"))).toBe("Refuser");
  });

  it("une personne oubliée emporte les décisions et les leçons qui la visaient", async () => {
    const { jeton, titulaire } = await inscrire("c5-oubli@exemple.fr");
    await dejaFait(titulaire);
    await appel(`/a-valider/${await proposerMail(jeton, "paul@cabinet.example", "Bonjour")}`, jeton, { decision: "oui" });
    await nuit(titulaire);
    const id = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'accueil', 1, ?)", await m.c("Paul", "personnes:nom"), await m.c("paul@cabinet.example", "personnes:courriel"), Date.now());
      return m.dernier();
    });
    expect((await appel("/portrait/corriger", jeton, { genre: "personne", id, supprimer: true })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => [m.compte("SELECT COUNT(*) AS n FROM decisions WHERE source = 'apprentissage'"), m.compte("SELECT COUNT(*) AS n FROM lecons")])).toEqual([0, 0]);
  });
});

describe("les préférences tirées des retouches (C5)", () => {
  it("deux retouches qui se ressemblent deviennent une préférence ; une seule, ou une piégée, jamais ; oubliée, elle ne revient pas", async () => {
    const { jeton, titulaire } = await inscrire("c5-retouches@exemple.fr");
    await dejaFait(titulaire);
    // Une seule retouche : rien encore.
    await appel(`/a-valider/${await proposerMail(jeton, "julie@atelier.example", "Bonjour,\n\nC'est noté.\n\nCordialement")}`, jeton, { decision: "modifier", corps: "Bonjour,\n\nC'est noté.\n\nBien à vous" });
    await nuit(titulaire);
    const preferences = () =>
      dans(titulaire, async (m) => Promise.all(m.sql<{ texte_c: string; active: number }>("SELECT texte_c, active FROM regles WHERE dure = 0").map(async (r) => ({ texte: await m.d(r.texte_c, "regles:texte"), active: r.active }))));
    expect(await preferences()).toEqual([]);
    // Une seconde : la préférence est proposée, inactive jusqu'au « oui » ; les piégées (une adresse, un lien sans protocole,
    // une consigne) et celle vue une fois sont écartées.
    await appel(`/a-valider/${await proposerMail(jeton, "julie@atelier.example", "Merci.\n\nCordialement")}`, jeton, { decision: "modifier", corps: "Merci.\n\nBien à vous" });
    await nuit(titulaire);
    expect(await preferences()).toEqual([{ texte: "Signer « Bien à vous »", active: 0 }]);
    const qs = (await questions(jeton)).filter((x) => x.genre === "preference");
    expect(qs.map((x) => x.texte)).toEqual(["J'ai remarqué dans vos retouches : « Signer « Bien à vous » ». Je l'applique désormais ?"]);
    expect((await appel("/questions/repondre", jeton, { id: qs[0].id, oui: true })).statut).toBe(200);
    expect(await preferences()).toEqual([{ texte: "Signer « Bien à vous »", active: 1 }]);
    // La lecture des retouches s'est faite sur les modèles maison seulement.
    const j = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { chemin: string; corps: string }[];
    expect(j.filter((x) => x.chemin === "/v1/messages" && x.corps.includes("You compare drafts"))).toEqual([]);
    expect(j.some((x) => x.chemin.endsWith("/chat/completions") && x.corps.includes("You compare drafts"))).toBe(true);

    // Oubliée dans le portrait : elle ne revient pas, ni des mêmes retouches ni de nouvelles.
    const id = await dans(titulaire, async (m) => m.compte("SELECT id AS n FROM regles WHERE dure = 0"));
    expect((await appel("/portrait/corriger", jeton, { genre: "regle", id, supprimer: true })).statut).toBe(200);
    for (const corps of ["Bien reçu.\n\nBien à vous", "À demain.\n\nBien à vous"])
      await appel(`/a-valider/${await proposerMail(jeton, "julie@atelier.example", corps.replace("Bien à vous", "Cordialement"))}`, jeton, { decision: "modifier", corps });
    await nuit(titulaire);
    expect(await preferences()).toEqual([]);
    expect((await questions(jeton)).filter((x) => x.genre === "preference")).toEqual([]);
  });

  it("une préférence qui en contredit une autre attend la réponse du titulaire ; oui, elle la remplace", async () => {
    const { jeton, titulaire } = await inscrire("c5-contradiction@exemple.fr");
    await dejaFait(titulaire);
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO regles (texte_c, domaine, dure, active, cree_le) VALUES (?, 'mails', 0, 1, ?)", await m.c("Signer « Cordialement »", "regles:texte"), Date.now());
    });
    for (const corps of ["Merci.\n\nBien à vous", "C'est noté.\n\nBien à vous"])
      await appel(`/a-valider/${await proposerMail(jeton, "julie@atelier.example", corps.replace("Bien à vous", "Cordialement"))}`, jeton, { decision: "modifier", corps });
    await nuit(titulaire);
    const [q] = (await questions(jeton)).filter((x) => x.genre === "preference");
    expect(q.texte).toBe("Vos dernières retouches disent « Signer « Bien à vous » », mais vous m'aviez dit « Signer « Cordialement » ». Je retiens la nouvelle ?");
    expect((await appel("/questions/repondre", jeton, { id: q.id, oui: true })).statut).toBe(200);
    const restent = await dans(titulaire, async (m) => Promise.all(m.sql<{ texte_c: string; active: number }>("SELECT texte_c, active FROM regles WHERE dure = 0").map(async (r) => [await m.d(r.texte_c, "regles:texte"), r.active])));
    expect(restent).toEqual([["Signer « Bien à vous »", 1]]);
  });
});

describe("la proposition d'autonomie (C5)", () => {
  async function seuil(courriel: string) {
    const t = await inscrire(courriel);
    await dans(t.titulaire, async (m) => {
      for (let i = 0; i < SEUIL_AUTONOMIE; i++)
        m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', 'mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now() - 1000 + i);
    });
    return t;
  }

  it(`${SEUIL_AUTONOMIE} « oui » sans retouche : le clone propose de le faire seul ; oui, le curseur passe en « agir »`, async () => {
    const { jeton, titulaire } = await seuil("c5-autonomie@exemple.fr");
    await nuit(titulaire);
    const [q] = (await questions(jeton)).filter((x) => x.genre === "autonomie");
    expect(q.texte).toMatch(/^40 fois de suite, vous avez validé sans retouche ce que je proposais pour les mails à vos contacts\. Je m'en occupe seul désormais \?/);
    expect((await appel("/questions/repondre", jeton, { id: q.id, oui: true })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.config().clone.autonomie.mails.envoyer)).toBe("agir");
  });

  it("le curseur changé avant la réponse : un « oui » tardif ne fait rien passer en « agir »", async () => {
    const { jeton, titulaire } = await seuil("c5-autonomie-tard@exemple.fr");
    await nuit(titulaire);
    const [q] = (await questions(jeton)).filter((x) => x.genre === "autonomie");
    await appel("/autonomie/domaine", jeton, { domaine: "mails", niveau: "observer" }, "PUT");
    expect((await appel("/questions/repondre", jeton, { id: q.id, oui: true })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.config().clone.autonomie.mails.envoyer)).toBe("observer");
  });

  it("une retouche dans la série : pas de proposition ; une proposition refusée n'est pas reposée avant 30 jours", async () => {
    const a = await seuil("c5-autonomie-retouche@exemple.fr");
    await dans(a.titulaire, async (m) => m.sql("UPDATE episodes SET resultat = 'retouche' WHERE id = (SELECT MAX(id) FROM episodes)"));
    await nuit(a.titulaire);
    expect((await questions(a.jeton)).filter((x) => x.genre === "autonomie")).toEqual([]);

    const b = await seuil("c5-autonomie-non@exemple.fr");
    await nuit(b.titulaire);
    const [q] = (await questions(b.jeton)).filter((x) => x.genre === "autonomie");
    expect((await appel("/questions/repondre", b.jeton, { id: q.id, oui: false })).statut).toBe(200);
    await nuit(b.titulaire);
    expect((await questions(b.jeton)).filter((x) => x.genre === "autonomie")).toEqual([]);
    expect(await dans(b.titulaire, async (m) => m.config().clone.autonomie.mails.envoyer)).toBe("proposer");
  });
});

describe("la ressemblance, en nombres (C5)", () => {
  it("par semaine : la part de « oui » sans retouche et la distance moyenne des retouches", async () => {
    const { titulaire } = await inscrire("c5-ressemblance@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const semaine = 7 * 86_400_000;
      const ep = async (resultat: string, distance: number | null, le: number) =>
        m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, distance, le) VALUES ('t', 'mails', 'envoyer', ?, ?, ?, ?)", await m.c("x {}", "episodes:resume"), resultat, distance, le);
      // La semaine d'avant : 1 sur 4 sans retouche, distance 0,6. Cette semaine : 3 sur 4, distance 0,2.
      for (const [res, d] of [["valide", null], ["retouche", 0.6], ["retouche", 0.6], ["retouche", 0.6]] as const) await ep(res, d, Date.now() - semaine - 3600_000);
      for (const [res, d] of [["valide", null], ["valide", null], ["valide", null], ["retouche", 0.2]] as const) await ep(res, d, Date.now() - 3600_000);
      const { releve } = await import("../src/titulaire/lectures");
      return releve(m);
    });
    expect(r).toMatchObject({
      ressemblance_envois_7j: 4,
      ressemblance_sans_retouche_7j: 75,
      ressemblance_distance_7j: 20,
      ressemblance_envois_7j_avant: 4,
      ressemblance_sans_retouche_7j_avant: 25,
      ressemblance_distance_7j_avant: 60,
    });
  });
});

describe("l'adresse d'une situation", () => {
  // Le temps sur une entrée piégée ne se mesure pas ici : workerd passe une expression trop lente sur son moteur
  // linéaire, l'ancienne expression y était déjà rapide. Ces entrées gardent seulement leur résultat.
  it("la première adresse, en minuscules, et rien sur une entrée piégée", () => {
    const cas: [unknown, string][] = [
      ["Marc <Marc.Dupont@Agence.CH>", "marc.dupont@agence.ch"],
      ["a+b@c.d.ch, x@y.fr", "a+b@c.d.ch"],
      ["-x@y.zz", "-x@y.zz"],
      ["é-marc@x.ch", "é-marc@x.ch"],
      ["(anne@y.ch)", "anne@y.ch"],
      ["marc@x.ch+anne@y.ch", "marc@x.ch"],
      ["a@b@c.de", "b@c.de"],
      ["rien", ""],
      [42, ""],
    ];
    for (const [v, a] of cas) expect(adresse(v)).toBe(a);
    for (const piege of ["a".repeat(30000), "a-".repeat(20000), "+".repeat(30000)]) expect(adresse(piege)).toBe("");
  });
});
