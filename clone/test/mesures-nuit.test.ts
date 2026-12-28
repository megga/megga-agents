// Le lot S9 du plan 29, la nuit des mesures (choix de Julien du 14.12.2026) : les jours clos partent vers l'annuaire, ajoutés
// par zone et sans titulaire ; la marque ne recule jamais ; une panne de l'annuaire ne casse rien et la nuit suivante reprend.
// Puis l'alerte à MEGGA seule : plus de 25 % d'échecs techniques sur 20 appels au moins, une seule par jour, zone et
// application, quelle que soit l'instance qui la voit la première.

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { JOUR_MS, jourDe } from "../commun/mesures";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as mesures from "../src/titulaire/mesures";
import { dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const AUJOURDHUI = jourDe(Date.now());
const VEILLE = AUJOURDHUI - JOUR_MS;
const AVANT_VEILLE = VEILLE - JOUR_MS;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const annuaire = async (q: string, ...p: unknown[]) => (await env.ANNUAIRE.prepare(q).bind(...p).all<Json>()).results;
const courriels = async (): Promise<Json[]> => (await (await env.FAUX.fetch("https://x/__courriels")).json()) as Json[];

/** Des mesures posées telles que l'instance les écrit, pour un jour donné. */
async function poser(titulaire: string, jour: number, gestes: [application: string, issue: string, n: number][], workflows: [workflow: string, issue: string, n: number][] = []) {
  await dans(titulaire, async (m) => {
    for (const [application, issue, n] of gestes)
      m.sql("INSERT INTO mesures_gestes (jour, geste, application, version, issue, motif, n, duree_ms) VALUES (?, 'emailing__brouillon_campagne', ?, 7, ?, '', ?, ?)", jour, application, issue, n, n * 10);
    for (const [workflow, issue, n] of workflows)
      m.sql("INSERT INTO mesures_workflows (jour, workflow, specialiste, lanceur, issue, motif, n, credits, cout, duree_ms) VALUES (?, ?, 'specialiste-essai', 'titulaire', ?, '', ?, ?, ?, ?)", jour, workflow, issue, n, n, n * 100, n * 1000);
  });
}

/** La nuit jouée dans l'instance, l'environnement réécrit pour l'essai (ALERTES_A, un annuaire en panne). */
const nuit = (titulaire: string, e: (env: Json) => Json = (x) => x) =>
  dans(titulaire, async (m) => {
    const v = m as unknown as VraiMagasin;
    const autre = e(v.env as unknown as Json);
    const p = new Proxy(v, { get: (c, k) => (k === "env" ? autre : Reflect.get(c, k)) });
    await mesures.nuit(p);
  });
const avecAlertes = (x: Json) => ({ ...x, ALERTES_A: "alertes@megga.ai" });

beforeEach(async () => {
  await viderJournaux();
  await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });
  await env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: false }) });
  await env.ANNUAIRE.prepare("DELETE FROM mesures_gestes").run();
  await env.ANNUAIRE.prepare("DELETE FROM mesures_workflows").run();
  await env.ANNUAIRE.prepare("DELETE FROM alertes_envoyees").run();
});

describe("la nuit suivante", () => {
  it("la nuit entrée dans la file avant quatre heures, son tour venu après : la suivante est à venir, jamais déjà passée", async () => {
    const { titulaire } = await inscrire("s9-nuit-file@exemple.fr");
    const quand = await dans(titulaire, async (m) => {
      m.sql("DELETE FROM echeances WHERE genre = ?", mesures.NUIT);
      // Entrée hier à cette heure-ci : les quatre heures d'après sont passées, ou à moins d'une minute.
      await mesures.nuit(m as unknown as VraiMagasin, Date.now() - JOUR_MS);
      return (m.sql("SELECT quand FROM echeances WHERE genre = ?", mesures.NUIT) as Json[]).map((x) => x.quand as number);
    });
    expect(quand).toHaveLength(1);
    expect(quand[0]).toBeGreaterThan(Date.now());
  });
});

describe("la poussée vers l'annuaire", () => {
  it("les jours clos partent, ajoutés par zone ; aujourd'hui reste ; deux instances s'additionnent ; aucun titulaire dans l'annuaire", async () => {
    const a = await inscrire("s9-nuit-a@exemple.fr");
    const b = await inscrire("s9-nuit-b@exemple.fr");
    for (const t of [a, b]) {
      await poser(t.titulaire, AVANT_VEILLE, [["mailchimp", "ok", 2]], [["specialiste-essai.w", "finie", 1]]);
      await poser(t.titulaire, VEILLE, [["mailchimp", "erreur_application", 1]]);
      await poser(t.titulaire, AUJOURDHUI, [["mailchimp", "ok", 5]]);
    }
    await nuit(a.titulaire);
    await nuit(b.titulaire);
    expect(await annuaire("SELECT jour, zone, application, geste, version, issue, motif, n, duree_ms FROM mesures_gestes ORDER BY jour, issue")).toEqual([
      { jour: AVANT_VEILLE, zone: "europe", application: "mailchimp", geste: "emailing__brouillon_campagne", version: 7, issue: "ok", motif: "", n: 4, duree_ms: 40 },
      { jour: VEILLE, zone: "europe", application: "mailchimp", geste: "emailing__brouillon_campagne", version: 7, issue: "erreur_application", motif: "", n: 2, duree_ms: 20 },
    ]);
    expect(await annuaire("SELECT jour, zone, workflow, specialiste, lanceur, issue, n, credits, cout, duree_ms FROM mesures_workflows")).toEqual([
      { jour: AVANT_VEILLE, zone: "europe", workflow: "specialiste-essai.w", specialiste: "specialiste-essai", lanceur: "titulaire", issue: "finie", n: 2, credits: 2, cout: 200, duree_ms: 2000 },
    ]);
    // Aucune colonne de l'annuaire ne porte le titulaire.
    const colonnes = [...(await annuaire("SELECT name FROM pragma_table_info('mesures_gestes')")), ...(await annuaire("SELECT name FROM pragma_table_info('mesures_workflows')"))].map((x) => x.name);
    expect(colonnes.some((c) => /titulaire|courriel|nom_/.test(c))).toBe(false);
    expect(await lignes(a.titulaire, "SELECT valeur FROM reglages WHERE cle = 'mesures_poussees'")).toEqual([{ valeur: String(VEILLE) }]);
    // Une seconde nuit ne repousse rien.
    await nuit(a.titulaire);
    expect(await annuaire("SELECT SUM(n) AS n FROM mesures_gestes")).toEqual([{ n: 6 }]);
  });

  it("l'annuaire en panne : rien ne casse, la marque ne bouge pas, la nuit suivante pousse tout", async () => {
    const { titulaire } = await inscrire("s9-nuit-panne@exemple.fr");
    await poser(titulaire, VEILLE, [["mailchimp", "ok", 3]]);
    const panne = (x: Json) => ({ ...x, ANNUAIRE: { prepare: x.ANNUAIRE.prepare.bind(x.ANNUAIRE), batch: async () => Promise.reject(new Error("annuaire en panne")) } });
    await expect(nuit(titulaire, panne)).resolves.toBeUndefined();
    expect(await compteur(titulaire, "mesures_poussees_en_panne")).toBe(1);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'mesures_poussees'")).toEqual([]);
    expect(await annuaire("SELECT COUNT(*) AS n FROM mesures_gestes")).toEqual([{ n: 0 }]);
    // La nuit suivante est posée quand même.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'mesures'")).toEqual([{ n: 1 }]);
    await nuit(titulaire);
    expect(await annuaire("SELECT SUM(n) AS n FROM mesures_gestes")).toEqual([{ n: 3 }]);
  });

  it("l'échéance de nuit, jouée par l'alarme : la poussée faite, la nuit suivante reposée à quatre heures", async () => {
    const { titulaire } = await inscrire("s9-nuit-alarme@exemple.fr");
    await dans(titulaire, async (m) => mesures.mesurerGeste(m as unknown as VraiMagasin, { geste: "emailing__brouillon_campagne", application: "mailchimp", version: 7, issue: "ok", duree_ms: 5 }));
    await lignes(titulaire, "UPDATE mesures_gestes SET jour = ?", VEILLE);
    const [e] = await lignes(titulaire, "SELECT quand FROM echeances WHERE genre = 'mesures'");
    expect(e.quand).toBeGreaterThan(Date.now());
    await lignes(titulaire, "UPDATE echeances SET quand = ? WHERE genre = 'mesures'", Date.now() - 1);
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect(await annuaire("SELECT SUM(n) AS n FROM mesures_gestes")).toEqual([{ n: 1 }]);
    const suite = await lignes(titulaire, "SELECT quand FROM echeances WHERE genre = 'mesures'");
    expect(suite).toHaveLength(1);
    expect(suite[0].quand).toBeGreaterThan(Date.now());
  });

  it("pendant une coupure générale (COUPURE_GENERALE) : la nuit passe, poussée et purges comprises ; le reste attend une heure", async () => {
    const { titulaire } = await inscrire("s9-nuit-coupure-generale@exemple.fr");
    const objet = await instanceDe(env, titulaire, "europe");
    const ancien = jourDe(Date.now() - 401 * JOUR_MS);
    await poser(titulaire, ancien, [["mailchimp", "ok", 1]]);
    await poser(titulaire, VEILLE, [["mailchimp", "ok", 2]]);
    await dans(titulaire, async (m) => mesures.assurerNuit(m as unknown as VraiMagasin));
    const maintenant = Date.now();
    await lignes(titulaire, "UPDATE echeances SET quand = ? WHERE genre = 'mesures'", maintenant - 1);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'mesures' AND quand < ?", maintenant)).toEqual([{ n: 1 }]);
    // Une autre échéance due, qui doit, elle, attendre la fin de la coupure. À la place de celle de l'inscription : de 6 h 30 à
    // 7 h 30, elle tombe dans l'heure, et l'essai suivait alors son report à elle. Celle que l'essai pose est aussi relue par
    // son identifiant, pour que l'assertion dise ce qu'elle veut dire même si une autre échéance du genre réapparaissait.
    await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'point_du_jour'");
    await lignes(titulaire, "INSERT INTO echeances (genre, quand, donnees) VALUES ('point_du_jour', ?, '{}')", maintenant - 1);
    const due = (await lignes(titulaire, "SELECT MAX(id) AS id FROM echeances WHERE genre = 'point_du_jour'"))[0].id as number;
    await runInDurableObject(objet, async (o) => {
      (o as unknown as { env: Record<string, unknown> }).env.COUPURE_GENERALE = "1";
    });
    try {
      await runDurableObjectAlarm(objet);
    } finally {
      await runInDurableObject(objet, async (o) => {
        (o as unknown as { env: Record<string, unknown> }).env.COUPURE_GENERALE = undefined;
      });
    }
    // Poussée : les deux jours clos dans l'annuaire, la marque à la veille.
    expect(await annuaire("SELECT SUM(n) AS n FROM mesures_gestes")).toEqual([{ n: 3 }]);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'mesures_poussees'")).toEqual([{ valeur: String(VEILLE) }]);
    // Purgée : la mesure de plus de treize mois, déjà poussée ; celle de la veille reste.
    expect(await lignes(titulaire, "SELECT jour, n FROM mesures_gestes ORDER BY jour")).toEqual([{ jour: VEILLE, n: 2 }]);
    // La nuit suivante reposée ; le point du jour repoussé d'une heure.
    const [suite] = await lignes(titulaire, "SELECT quand FROM echeances WHERE genre = 'mesures'");
    expect(suite.quand).toBeGreaterThan(Date.now());
    const [point] = await lignes(titulaire, "SELECT quand FROM echeances WHERE id = ?", due);
    expect(point.quand).toBeGreaterThanOrEqual(maintenant + 3600_000 - 5000);
  });

  it("après un retour à un instant donné, la marque va au moins jusqu'à la veille et ne recule jamais", async () => {
    const { titulaire } = await inscrire("s9-nuit-retour@exemple.fr");
    await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      mesures.apresRestauration(v);
      expect(Number(v.reglage("mesures_poussees"))).toBe(VEILLE);
      v.poser("mesures_poussees", AUJOURDHUI);
      mesures.apresRestauration(v);
      expect(Number(v.reglage("mesures_poussees"))).toBe(AUJOURDHUI);
    });
  });
});

describe("l'alerte à MEGGA", () => {
  it("au-delà de 25 % d'échecs techniques sur 20 appels : une seule alerte par jour, zone et application, même vue par deux instances", async () => {
    const a = await inscrire("s9-alerte-a@exemple.fr");
    const b = await inscrire("s9-alerte-b@exemple.fr");
    // 12 ok et 3 délais d'un côté, 2 ok et 4 erreurs de l'autre : 21 appels, 7 échecs (33 %). Les refus et les propositions
    // n'en sont pas. L'autre application reste sous le seuil.
    await poser(a.titulaire, VEILLE, [["mailchimp", "ok", 12], ["mailchimp", "delai", 3], ["mailchimp", "refus", 40], ["brevo", "ok", 30], ["brevo", "erreur_application", 2]]);
    await poser(b.titulaire, VEILLE, [["mailchimp", "ok", 2], ["mailchimp", "erreur_application", 4], ["mailchimp", "propose", 9]]);
    const ecrits: string[] = [];
    const espion = vi.spyOn(console, "log").mockImplementation((...x: unknown[]) => void ecrits.push(x.map(String).join(" ")));
    try {
      await nuit(a.titulaire, avecAlertes);
      // A seule : 15 appels, sous les 20 ; pas d'alerte.
      expect(await annuaire("SELECT COUNT(*) AS n FROM alertes_envoyees")).toEqual([{ n: 0 }]);
      await nuit(b.titulaire, avecAlertes);
      // Une troisième instance du même jour, mêmes chiffres : l'alerte est déjà là.
      const c = await inscrire("s9-alerte-c@exemple.fr");
      await poser(c.titulaire, VEILLE, [["mailchimp", "erreur_application", 1]]);
      await nuit(c.titulaire, avecAlertes);
    } finally {
      espion.mockRestore();
    }
    expect(await annuaire("SELECT jour, zone, application, appels, echecs FROM alertes_envoyees")).toEqual([{ jour: VEILLE, zone: "europe", application: "mailchimp", appels: 21, echecs: 7 }]);
    const alertes = ecrits.filter((x) => x.includes('"instance":"alerte"')).map((x) => JSON.parse(x));
    expect(alertes).toEqual([{ instance: "alerte", jour: VEILLE, zone: "europe", application: "mailchimp", appels: 21, echecs: 7 }]);
    const envoyes = (await courriels()).filter((x) => JSON.stringify(x).includes("alertes@megga.ai"));
    expect(envoyes).toHaveLength(1);
    // Aucun titulaire dans l'e-mail ni dans la ligne.
    for (const t of [a, b]) {
      expect(JSON.stringify(envoyes)).not.toContain(t.titulaire);
      expect(JSON.stringify(alertes)).not.toContain(t.titulaire);
    }
  });

  it("sans ALERTES_A : la ligne de journal seule, aucun e-mail", async () => {
    const { titulaire } = await inscrire("s9-alerte-sans@exemple.fr");
    await poser(titulaire, VEILLE, [["mailchimp", "ok", 10], ["mailchimp", "hors_forme", 10]]);
    await nuit(titulaire);
    expect(await annuaire("SELECT application, appels, echecs FROM alertes_envoyees")).toEqual([{ application: "mailchimp", appels: 20, echecs: 10 }]);
    expect(await courriels()).toEqual([]);
  });

  it("exactement 25 % : pas d'alerte", async () => {
    const { titulaire } = await inscrire("s9-alerte-seuil@exemple.fr");
    await poser(titulaire, VEILLE, [["mailchimp", "ok", 15], ["mailchimp", "delai", 5]]);
    await nuit(titulaire, avecAlertes);
    expect(await annuaire("SELECT COUNT(*) AS n FROM alertes_envoyees")).toEqual([{ n: 0 }]);
  });
});
