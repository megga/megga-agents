// La recherche du Journal (lot J2, src/titulaire/journal.ts) : sur ce que les lignes montrent (le titre, les données des
// étapes, le prénom des agents, les applications), jamais le corps d'un mail ; 50 lignes au plus, puis la suite ; un
// parcours borné à 30 jours par appel. Les cas se préparent en écrivant les lignes dans l'instance.

import { describe, expect, it } from "vitest";
import { RECHERCHE, recherche, type Ligne, type Page } from "../src/titulaire/journal";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, type Json, type Magasin } from "./c3-outils";

const H = 3_600_000;
const JOUR = 24 * H;
/** Un jour d'hiver passé, à minuit UTC : à Paris (UTC+1), 9 h UTC est 10 h, le matin. */
const J0 = Date.UTC(2026, 11, 1);
const paris = (jour: number, heure: number, minute = 0) => J0 + jour * JOUR + (heure - 1) * H + minute * 60_000;
const FIN = Date.now() + 7 * JOUR;

type T = { le: number; texte?: string; agent?: number; origine?: string; services?: string[] };
async function demande(m: Magasin, t: T): Promise<string> {
  const id = crypto.randomUUID();
  m.sql(
    "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, cause_c, services, agent, trace) VALUES (?, ?, 'standard', 'finie', 0, ?, ?, ?, ?, ?)",
    id, t.origine ?? "titulaire", t.le, await m.c(JSON.stringify({ genre: "demande", texte: t.texte ?? "Une demande" }), "taches:cause"),
    t.services ? JSON.stringify(t.services) : null, t.agent ?? null, id,
  );
  return id;
}
async function envoi(m: Magasin, tache: string, a: string, sujet: string, le: number, resultat = "valide"): Promise<number> {
  m.sql(
    "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'envoyer', ?, ?, ?)",
    tache, await m.c(`envoyer_mail ${JSON.stringify({ a, sujet, corps: "Bonjour, le corps du mail zanzibar." })}`, "episodes:resume"), resultat, le,
  );
  const ep = m.dernier();
  m.sql("INSERT INTO sorties (episode, genre, part_le, etat, essais, cree_le) VALUES (?, 'mail', ?, 'parti', 0, ?)", ep, le, le);
  return ep;
}
async function personne(m: Magasin, nom: string, courriel: string): Promise<void> {
  m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)", await m.c(nom, "personnes:nom"), await m.c(courriel, "personnes:courriel"), Date.now());
}
async function agent(m: Magasin, prenom: string): Promise<number> {
  m.sql("INSERT INTO agents (prenom_c, outils, couleur, cree_le, maj_le) VALUES (?, '[]', '#336699', ?, ?)", await m.c(prenom, "agents:prenom"), Date.now(), Date.now());
  return m.dernier();
}

const chercher = (titulaire: string, q: string, o: { avant?: number; agent?: number } = {}) => dans(titulaire, async (m) => recherche(m as unknown as VraiMagasin, q, o));
const ids = (p: Page) => p.jours.flatMap((j) => j.lignes.map((l: Ligne) => l.id));
const nouveau = async (nom: string) => inscrire(`j2-recherche-${nom}-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);

describe("ce que la recherche lit", () => {
  it("le titre, le nom et l'adresse d'un destinataire, le sujet, le prénom d'un agent, une application ; chaque mot au début d'un mot ; jamais le corps", async () => {
    const { titulaire } = await nouveau("champs");
    const c = await dans(titulaire, async (m) => {
      await personne(m, "Julie Martin", "julie@exemple.fr");
      const margaux = await agent(m, "Margaux");
      const facture = await demande(m, { le: paris(3, 9), texte: "Envoie la facture de novembre à Julie" });
      await envoi(m, facture, "julie@exemple.fr", "Facture de novembre", paris(3, 9, 1));
      const budget = await demande(m, { le: paris(3, 10), texte: "Prépare le budget de l'été" });
      await envoi(m, budget, "paul@ailleurs.ch", "Budget été", paris(3, 10, 1));
      const sienne = await demande(m, { le: paris(3, 11), texte: "Relance les impayés", agent: margaux });
      await envoi(m, sienne, "compta@ailleurs.ch", "Rappel", paris(3, 11, 1));
      const tableur = await demande(m, { le: paris(3, 12), texte: "Ajoute la ligne", services: ["airtable"] });
      m.sql(
        "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'administratif', 'engager', ?, 'fait', ?)",
        tableur, await m.c('t_airtable__AIRTABLE_CREATE_RECORDS {"fields":{"Client":"Zorglub"}}', "episodes:resume"), paris(3, 12, 1),
      );
      return { facture, budget, sienne, tableur, margaux };
    });
    const vus = async (q: string) => ids(await chercher(titulaire, q));
    // Le titre, sans majuscules ni accents, chaque mot au début d'un mot.
    expect(await vus("factu")).toEqual([c.facture]);
    expect(await vus("FACTURE Novembre")).toEqual([c.facture]);
    expect(await vus("ete")).toEqual([c.budget]);
    expect(await vus("acture")).toEqual([]);
    expect(await vus("facture budget")).toEqual([]);
    // Le destinataire : son nom dans l'annuaire, son adresse ; le sujet.
    expect(await vus("martin")).toEqual([c.facture]);
    expect(await vus("ailleurs")).toEqual([c.sienne, c.budget]);
    expect(await vus("rappel")).toEqual([c.sienne]);
    // Le prénom de l'agent de la ligne, et une application.
    expect(await vus("margaux")).toEqual([c.sienne]);
    expect(await vus("airtable")).toEqual([c.tableur]);
    // Jamais le corps d'un mail, jamais les arguments d'un outil tiers.
    expect(await vus("zanzibar")).toEqual([]);
    expect(await vus("zorglub")).toEqual([]);
    // Le filtre par agent, comme la page.
    expect(ids(await chercher(titulaire, "ailleurs", { agent: c.margaux }))).toEqual([c.sienne]);
    expect(ids(await chercher(titulaire, "ailleurs", { agent: 1 }))).toEqual([c.budget]);
  });

  it("par la route : q obligatoire, coupé à 200 signes ; la ligne qui attend est dans en_cours, seulement sans `avant`", async () => {
    const { jeton, titulaire } = await nouveau("route");
    const r = await dans(titulaire, async (m) => {
      const attend = await demande(m, { le: paris(5, 9), texte: "Écris au notaire" });
      m.sql(
        "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le) VALUES (?, 'mails', 'envoyer', 'envoyer_mail', ?, 'r', ?, ?)",
        attend, await m.c(JSON.stringify({ a: "maitre@notaires.fr", sujet: "Acte", corps: "zanzibar" }), "a_valider:entree"), paris(5, 9, 1), FIN,
      );
      const close = await demande(m, { le: paris(5, 10), texte: "Remercie le notaire" });
      await envoi(m, close, "maitre@notaires.fr", "Merci", paris(5, 10, 1));
      return { attend, close };
    });
    expect((await appel("/journal/recherche", jeton)).statut).toBe(400);
    expect((await appel("/journal/recherche?q=%20%20", jeton)).statut).toBe(400);
    const p = (await appel("/journal/recherche?q=notaire", jeton)).corps as Page;
    expect(p.en_cours?.map((l) => [l.id, l.cours, l.attend])).toEqual([[r.attend, "attend", "validation"]]);
    expect(ids(p)).toEqual([r.close]);
    expect(p.suite).toBeNull();
    expect(p.agents).toMatchObject({ 1: { prenom: expect.any(String) } });
    // Avec `avant`, pas de lignes en cours.
    const q = (await appel(`/journal/recherche?q=notaire&avant=${Date.now()}`, jeton)).corps as Json;
    expect(q.en_cours).toBeUndefined();
    expect(ids(q as Page)).toEqual([r.close]);
    // Au-delà de 200 signes, le reste est coupé : le premier mot suffit à trouver.
    const long = `notaire ${"x".repeat(300)}`;
    expect(ids((await appel(`/journal/recherche?q=${encodeURIComponent(long)}`, jeton)).corps as Page)).toEqual([]);
    expect(ids((await appel(`/journal/recherche?q=${encodeURIComponent(`notaire ${" ".repeat(193)}zzz`)}`, jeton)).corps as Page)).toEqual([r.close]);
    expect(JSON.stringify(p)).not.toContain("zanzibar");
  });
});

describe("la suite d'une recherche", () => {
  it("50 lignes au plus, puis la suite reprend avant la dernière ; au-delà de 30 jours, le parcours s'arrête et la suite continue plus loin", async () => {
    const { titulaire } = await nouveau("suite");
    const c = await dans(titulaire, async (m) => {
      const l: string[] = [];
      for (let i = 0; i < 60; i++) {
        const le = paris(20, 8, i * 5);
        const r = await demande(m, { le, texte: `Facture numéro ${i}` });
        await envoi(m, r, "julie@exemple.fr", `Facture ${i}`, le + 1000);
        l.push(r);
      }
      // Une autre, sans le mot, entre les deux : la recherche passe sans la rendre.
      const autre = await demande(m, { le: paris(20, 7), texte: "Budget" });
      await envoi(m, autre, "paul@exemple.fr", "Budget", paris(20, 7, 1));
      // Une facture plus vieille de 40 jours que les autres.
      const vieille = await demande(m, { le: paris(20, 8) - 40 * JOUR, texte: "Facture ancienne" });
      await envoi(m, vieille, "julie@exemple.fr", "Facture ancienne", paris(20, 8) - 40 * JOUR + 1000);
      return { l: l.reverse(), vieille };
    });
    const avant = paris(21, 0);
    const p1 = await chercher(titulaire, "facture", { avant });
    expect(ids(p1)).toEqual(c.l.slice(0, RECHERCHE.lignes));
    const derniere = p1.jours.flatMap((j) => j.lignes)[RECHERCHE.lignes - 1];
    expect(p1.suite).toBe(Date.parse(derniere.le));
    // La suite : les dix autres, puis le parcours bute sur l'horizon de 30 jours ; la suite repart de la vieille facture.
    const p2 = await chercher(titulaire, "facture", { avant: p1.suite as number });
    expect(ids(p2)).toEqual(c.l.slice(RECHERCHE.lignes));
    expect(p2.suite).not.toBeNull();
    expect(p2.suite as number).toBeLessThan(paris(20, 7));
    const p3 = await chercher(titulaire, "facture", { avant: p2.suite as number });
    expect(ids(p3)).toEqual([c.vieille]);
    expect(p3.suite).toBeNull();
  });
});
