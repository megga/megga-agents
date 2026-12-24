// Les routines (lot E du multi-agents, src/titulaire/routines.ts) : une consigne qu'un agent mène seul, à heure dite, menée par
// les alarmes de l'instance. Jamais en pause, jamais coupée, jamais au-delà du plafond ; tout ce qui n'est pas une lecture
// attend l'accord du titulaire ; aucune délégation ; une occurrence manquée part une fois sous une heure de retard.

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { arrete, attente, reprendreEcheances } from "../src/titulaire/abonnement";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { BORNES_ROUTINE, CONSIGNE_MAX, executer, mettreDeCote, prochainInstant, RAISON_ROUTINE, ROUTINES_MAX, TOLERANCE_MS } from "../src/titulaire/routines";
import { prochainHoraire } from "../src/titulaire/echeances";
import { appel, dans, inscrire, journal, toutDechiffre, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const EVENEMENT = suite([["creer_evenement", { titre: "Point hebdo", debut: "2026-12-10T09:00:00Z", fin: "2026-12-10T10:00:00Z" }]]);
const MAIL = suite([["envoyer_mail", { a: "julie@exemple.fr", sujet: "Relance", corps: "Bonjour Julie, où en est la facture ?" }]]);
const AGENDA = 'BOUCLE voir_agenda {"du":"2026-12-01","au":"2026-12-02"}';

const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const lignes = (titulaire: string, q: string) => dans(titulaire, async (m) => m.sql(q));
const routine = async (titulaire: string, id: number) => (await lignes(titulaire, `SELECT * FROM routines WHERE id = ${id}`))[0] as Json | undefined;
const echeancesDe = (titulaire: string, id: number) => lignes(titulaire, `SELECT quand, donnees FROM echeances WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ${id}`);
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
const taches = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches"))[0].n as number;
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"));
const instance = async (titulaire: string) => instanceDe(env, titulaire, "europe");

/** Une routine créée par la route ; rend son numéro. */
async function creer(jeton: string, consigne: string, agent = 1, frequence: unknown = { jour: "07:30" }): Promise<number> {
  const r = await appel("/routines", jeton, { agent, consigne, frequence });
  expect(r.statut).toBe(201);
  return r.corps.id as number;
}

/** L'occurrence de cette routine, prévue il y a `retard` ms (et attendue par elle), jouée tout de suite par l'alarme. */
async function echoir(titulaire: string, id: number, retard = 0): Promise<void> {
  await dans(titulaire, async (m) => {
    const prevue = Date.now() - retard;
    m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
    m.sql("UPDATE routines SET prochaine = ? WHERE id = ?", prevue, id);
  });
  await runDurableObjectAlarm(await instance(titulaire));
}

async function avecAgent(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
  return t;
}

beforeEach(viderJournaux);

/** Le paiement ouvert pour ce titulaire (en test : sans abonnement, le clone attend), ou refermé. */
const ENV = Symbol("env");
const paiement = (titulaire: string, ouvert: boolean) =>
  vrai(titulaire, async (m) => {
    const o = m as unknown as { env: Record<string, unknown>; [ENV]?: Record<string, unknown> };
    if (ouvert) {
      o[ENV] = o.env;
      o.env = new Proxy(o.env, { get: (x, k) => ({ PAIEMENT: "test", STRIPE_CLE: "rk_test_routines", PAIEMENT_TEST_TITULAIRES: titulaire } as Record<string | symbol, unknown>)[k] ?? x[k as string] });
    } else if (o[ENV]) o.env = o[ENV];
  });

describe("une routine sautée avant tout appel de modèle", () => {
  it("en pause : aucune tâche, aucun crédit, aucun appel de modèle ; l'état noté, l'occurrence suivante planifiée", async () => {
    const { jeton, titulaire } = await inscrire("routine-pause@exemple.fr");
    const id = await creer(jeton, EVENEMENT);
    expect((await appel("/pause", jeton, { pause: true })).statut).toBe(200);
    const avant = await utilises(titulaire);
    await viderJournaux();
    await echoir(titulaire, id);
    expect(await taches(titulaire)).toBe(0);
    expect(await utilises(titulaire)).toBe(avant);
    expect(await appelsModele()).toEqual([]);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "pause", derniere_tache: null, active: 1 });
    const e = await echeancesDe(titulaire, id);
    expect(e).toHaveLength(1);
    expect(e[0].quand).toBeGreaterThan(Date.now());
    expect((await routine(titulaire, id))!.prochaine).toBe(e[0].quand);
  });

  it("au plafond du jour : sautée, rien de facturé", async () => {
    const { jeton, titulaire } = await inscrire("routine-plafond@exemple.fr");
    const id = await creer(jeton, EVENEMENT);
    await vrai(titulaire, async (m) => {
      m.poser("depense_jour", new Date().toISOString().slice(0, 10));
      m.poser("depense_micro", m.depenseDuJour().plafond);
    });
    await viderJournaux();
    await echoir(titulaire, id);
    expect(await taches(titulaire)).toBe(0);
    expect(await appelsModele()).toEqual([]);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "plafond" });
  });

  it("une occurrence en retard de plus d'une heure est sautée et notée", async () => {
    const { jeton, titulaire } = await inscrire("routine-retard@exemple.fr");
    const id = await creer(jeton, EVENEMENT);
    await echoir(titulaire, id, TOLERANCE_MS + 60_000);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "en_retard" });
    expect(await echeancesDe(titulaire, id)).toHaveLength(1);
  });
});

describe("les marques de l'alarme valent pour une routine", () => {
  const couper = async (titulaire: string, coupe: boolean) =>
    runInDurableObject(await instance(titulaire), async (o) => (o as unknown as { couperParMegga(c: boolean): Promise<void> }).couperParMegga(coupe));

  it("coupée par MEGGA : mise de côté, notée ; relancée sous une heure, elle part une fois", async () => {
    const { jeton, titulaire } = await inscrire("routine-coupee@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    await couper(titulaire, true);
    await echoir(titulaire, id);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "coupee" });
    const [e] = await echeancesDe(titulaire, id);
    expect(JSON.parse(e.donnees)).toMatchObject({ coupee: 1 });
    expect(e.quand).toBeGreaterThan(Date.now() + 300 * 86_400_000);
    // La prochaine occurrence montrée n'est pas un instant passé : celle où l'échéance reviendra (à l'écart près des deux
    // Date.now de l'alarme).
    expect(Math.abs((await routine(titulaire, id))!.prochaine - e.quand)).toBeLessThan(1000);
    await couper(titulaire, false);
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(1);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "faite" });
    // Une seule occurrence à venir : jamais deux échéances pour une routine.
    expect(await echeancesDe(titulaire, id)).toHaveLength(1);
  });

  it("coupée plus d'une heure : à la relance, sautée, la cause gardée", async () => {
    const { jeton, titulaire } = await inscrire("routine-coupee-tard@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    await couper(titulaire, true);
    await echoir(titulaire, id, 2 * TOLERANCE_MS);
    await couper(titulaire, false);
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "coupee" });
    expect(await echeancesDe(titulaire, id)).toHaveLength(1);
  });

  it("le clone qui attend : mise de côté, notée ; au retour de l'abonnement sous une heure, elle part", async () => {
    const { jeton, titulaire } = await inscrire("routine-attente@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    await paiement(titulaire, true);
    expect(await vrai(titulaire, async (m) => arrete(m))).toBe(true);
    await echoir(titulaire, id);
    await paiement(titulaire, false);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "attente" });
    expect(JSON.parse((await echeancesDe(titulaire, id))[0].donnees)).toMatchObject({ attente: 1 });
    await vrai(titulaire, async (m) => reprendreEcheances(m));
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(1);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "faite" });
  });
});

describe("ce qu'une routine fait", () => {
  it("une action du clone, curseur sur « agir » et déjà faite : proposée, avec la raison des routines ; rien de créé", async () => {
    const { jeton, titulaire } = await inscrire("routine-evenement@exemple.fr");
    await dejaFait(titulaire);
    const id = await creer(jeton, EVENEMENT);
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT v.outil, v.raison, t.origine, t.agent FROM a_valider v JOIN taches t ON t.id = v.tache")).toEqual([
      { outil: "creer_evenement", raison: RAISON_ROUTINE, origine: "mission", agent: null },
    ]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM evenements")).toEqual([{ n: 0 }]);
    // Jamais en lot : son motif est celui des routines.
    expect((await appel("/a-valider", jeton)).corps).toMatchObject([{ outil: "creer_evenement", motif: "routine", lot: false, cause: { genre: "routine" } }]);
    const r = await routine(titulaire, id);
    expect(r).toMatchObject({ dernier_etat: "a_valider" });
    expect(await lignes(titulaire, `SELECT id FROM taches WHERE id = '${r!.derniere_tache}'`)).toHaveLength(1);
    // Aucun contrôle de cohérence : rien ne part seul.
    expect((await journal()).filter((x) => x.corps.includes("You check one action that an assistant is about to do alone"))).toEqual([]);
    // Aucune notification neuve.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM notifications")).toEqual([{ n: 0 }]);
  });

  it("l'envoi d'un agent attend dans « À valider » à son nom ; rien n'est parti", async () => {
    const { jeton, titulaire } = await avecAgent("routine-agent@exemple.fr");
    const id = await creer(jeton, MAIL, 2);
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT v.outil, t.origine, t.agent FROM a_valider v JOIN taches t ON t.id = v.tache")).toEqual([
      { outil: "envoyer_mail", origine: "mission", agent: 2 },
    ]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "a_valider" });
  });

  it("la mémoire ne s'écrit pas", async () => {
    const { jeton, titulaire } = await inscrire("routine-memoire@exemple.fr");
    const id = await creer(jeton, suite([["retenir", { fait: "Le titulaire aime le thé." }]]));
    const avant = await lignes(titulaire, "SELECT COUNT(*) AS n FROM faits");
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT resultat FROM episodes WHERE domaine = 'memoire'")).toEqual([]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM faits")).toEqual(avant);
    expect((await journal()).some((x) => x.corps.includes("memory is only written at the user's own request"))).toBe(true);
  });

  it("aucune routine ne délègue : la routine du clone n'a pas l'outil confier", async () => {
    const { jeton, titulaire } = await avecAgent("routine-confier@exemple.fr");
    const id = await creer(jeton, suite([["confier", { agent: 2, demande: "Bonjour." }]]));
    await echoir(titulaire, id);
    const offerts = (await appelsModele()).map((x) => ((JSON.parse(x.corps).tools ?? []) as Json[]).map((o) => o.name ?? o.function?.name));
    expect(offerts.length).toBeGreaterThan(0);
    for (const noms of offerts) expect(noms).not.toContain("confier");
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches WHERE agent = 2")).toEqual([{ n: 0 }]);
  });

  it("cinq tours au plus ; coupée sur des refus seulement, le crédit est rendu", async () => {
    const { jeton, titulaire } = await inscrire("routine-bornes@exemple.fr");
    const boucle = await creer(jeton, AGENDA);
    await echoir(titulaire, boucle);
    const [t] = await lignes(titulaire, "SELECT id, credits FROM taches");
    // Les tours de la tâche : les appels qui offrent des outils (pas le classement du sas).
    expect((await appelsModele()).filter((x) => x.corps.includes("BOUCLE voir_agenda") && (JSON.parse(x.corps).tools ?? []).length).length).toBe(BORNES_ROUTINE.tours);
    expect(t.credits).toBe(1);
    const avant = await utilises(titulaire);
    const refus = await creer(jeton, "BOUCLE outil_absent {}");
    await echoir(titulaire, refus);
    expect(await utilises(titulaire)).toBe(avant);
    expect(await lignes(titulaire, "SELECT credits FROM taches ORDER BY cree_le")).toEqual([{ credits: 1 }, { credits: 0 }]);
    expect(BORNES_ROUTINE).toEqual({ tours: 5, budget: 150_000 });
  });

  it("une panne de la tâche (executerTache lève) : notée, l'occurrence suivante gardée, jamais rejouée", async () => {
    const { jeton, titulaire } = await inscrire("routine-panne@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    // Une réponse illisible de la passerelle : la boucle du moteur lève, hors de son propre filet.
    const ENV_PANNE = Symbol("env");
    await vrai(titulaire, async (m) => {
      const o = m as unknown as { env: Record<string | symbol, unknown>; [ENV_PANNE]?: unknown };
      o[ENV_PANNE] = o.env;
      o.env = new Proxy(o.env, { get: (x, k) => (k === "PASSERELLE" ? { ...(x.PASSERELLE as object), generer: async () => ({}), vecteurs: (x.PASSERELLE as { vecteurs: unknown }).vecteurs } : x[k]) });
    });
    await echoir(titulaire, id);
    await vrai(titulaire, async (m) => {
      const o = m as unknown as { env: unknown; [ENV_PANNE]?: unknown };
      o.env = o[ENV_PANNE];
    });
    const r = await routine(titulaire, id);
    expect(r).toMatchObject({ dernier_etat: "panne", derniere_reponse_c: null });
    expect(r!.derniere_tache).not.toBeNull();
    expect(await lignes(titulaire, `SELECT etat FROM taches WHERE id = '${r!.derniere_tache}'`)).toEqual([{ etat: "echec" }]);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'routines_pannes'")).toEqual([{ valeur: 1 }]);
    const e = await echeancesDe(titulaire, id);
    expect(e).toHaveLength(1);
    expect(e[0].quand).toBeGreaterThan(Date.now());
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(1);
  });

  it("une panne remontée jusqu'à l'alarme : la prochaine occurrence est replanifiée, rien n'est rejoué", async () => {
    const { jeton, titulaire } = await inscrire("routine-panne-alarme@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    // L'échéance planifiée lève une fois (le stockage en panne), après que l'ancienne a été retirée.
    await vrai(titulaire, async (m) => {
      const vraie = m.planifier.bind(m);
      let fois = 0;
      m.planifier = async (genre, quand, donnees) => {
        if (genre === "routine" && fois++ === 0) throw new Error("stockage en panne");
        return vraie(genre, quand, donnees);
      };
    });
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'routines_pannes'")).toEqual([{ valeur: 1 }]);
    expect(await taches(titulaire)).toBe(0);
    const e = await echeancesDe(titulaire, id);
    expect(e).toHaveLength(1);
    expect(e[0].quand).toBeGreaterThan(Date.now());
    const r = await routine(titulaire, id);
    expect(r!.prochaine).toBe(e[0].quand);
    // L'occurrence prévue est notée « panne », sans tâche.
    expect(r).toMatchObject({ dernier_etat: "panne", derniere_tache: null, derniere_reponse_c: null });
    expect(r!.derniere).toBeLessThanOrEqual(Date.now());
    expect(r!.derniere).toBeGreaterThan(Date.now() - 60_000);
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(0);
  });
});

describe("la vie d'une routine", () => {
  it("l'agent supprimé : ses routines et leurs échéances effacées avec lui", async () => {
    const { jeton, titulaire } = await avecAgent("routine-suppression@exemple.fr");
    const a = await creer(jeton, "Bonjour.", 2);
    const clone = await creer(jeton, "Bonjour.", 1);
    expect((await appel("/agents/2", jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await routine(titulaire, a)).toBeUndefined();
    expect(await echeancesDe(titulaire, a)).toEqual([]);
    expect(await routine(titulaire, clone)).toBeDefined();
    expect(await echeancesDe(titulaire, clone)).toHaveLength(1);
  });

  it("un spécialiste sorti du catalogue : la routine s'arrête, rien de lancé", async () => {
    const { jeton, titulaire } = await avecAgent("routine-specialiste@exemple.fr");
    const id = await creer(jeton, "Bonjour.", 2);
    await vrai(titulaire, async (m) => {
      m.sql("UPDATE agents SET specialite_c = ? WHERE id = 2", await m.c(JSON.stringify({ catalogue: "retire-du-catalogue" }), "agents:specialite"));
    });
    await echoir(titulaire, id);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ active: 0, prochaine: null, dernier_etat: "indisponible" });
    expect(await echeancesDe(titulaire, id)).toEqual([]);
  });

  it("une fois : menée, puis plus rien", async () => {
    const { jeton, titulaire } = await inscrire("routine-une-fois@exemple.fr");
    const id = await creer(jeton, "Bonjour.", 1, { une_fois: Date.now() + 3600_000 });
    await echoir(titulaire, id);
    expect(await routine(titulaire, id)).toMatchObject({ active: 0, prochaine: null, dernier_etat: "faite" });
    expect(await echeancesDe(titulaire, id)).toEqual([]);
  });

  it("une proposition tranchée : sa ligne du journal porte la tâche de la dernière occurrence", async () => {
    const { jeton, titulaire } = await inscrire("routine-journal@exemple.fr");
    await dejaFait(titulaire);
    const id = await creer(jeton, EVENEMENT);
    await echoir(titulaire, id);
    const [p] = (await appel("/a-valider", jeton)).corps as Json[];
    expect((await appel(`/a-valider/${p.id}`, jeton, { decision: "non" })).statut).toBe(200);
    // Relue après la décision : la routine reste « a_valider », sa tâche notée.
    const r = await routine(titulaire, id);
    expect(r).toMatchObject({ dernier_etat: "a_valider", derniere_tache: expect.any(String) });
    const lignesJournal = (await appel("/journal", jeton)).corps as Json[];
    // La plus récente : la proposition refusée, sous la tâche de la routine ; celles d'avant (déjà faites) ont la leur.
    expect(lignesJournal[0]).toMatchObject({ resultat: "refuse", tache: r!.derniere_tache });
    expect(lignesJournal.filter((x) => x.tache === r!.derniere_tache)).toHaveLength(1);
  });

  it("les routes : lire, filtrer par agent, modifier, supprimer ; la consigne chiffrée, hors des notifications et des outils", async () => {
    const { jeton, titulaire } = await avecAgent("routine-routes@exemple.fr");
    const consigne = "Fais le point des factures impayées chaque lundi.";
    const id = await creer(jeton, consigne, 2, { semaine: [1, 4], heure: "08:15" });
    await creer(jeton, "Bonjour.", 1);
    expect(((await appel("/routines?agent=2", jeton)).corps as Json[]).map((r) => r.id)).toEqual([id]);
    expect((await appel("/routines", jeton)).corps).toHaveLength(2);
    expect(await appel("/routines?agent=x", jeton)).toMatchObject({ statut: 400 });
    const modifiee = await appel(`/routines/${id}`, jeton, { frequence: { mois: 28, heure: "09:00" }, active: false }, "PUT");
    expect(modifiee).toMatchObject({ statut: 200, corps: { id, agent: 2, consigne, frequence: { mois: 28, heure: "09:00" }, active: false, prochaine: null } });
    expect(await echeancesDe(titulaire, id)).toEqual([]);
    expect((await appel(`/routines/${id}`, jeton, { active: true }, "PUT")).corps.prochaine).toBeGreaterThan(Date.now());
    expect(await echeancesDe(titulaire, id)).toHaveLength(1);
    // Chiffrée en base, lisible par sa clé seulement.
    expect(JSON.stringify(await lignes(titulaire, "SELECT * FROM routines"))).not.toContain("factures");
    expect((await toutDechiffre(titulaire)).routines).toContain(consigne);
    // Menée : la consigne n'est ni dans une notification, ni dans la description d'un outil.
    await echoir(titulaire, id);
    expect((await toutDechiffre(titulaire)).notifications).not.toContain("factures");
    for (const x of await appelsModele()) for (const o of (JSON.parse(x.corps).tools ?? []) as Json[]) expect(JSON.stringify(o)).not.toContain("factures");
    // L'export les rend.
    expect(((await appel("/export", jeton)).corps.routines as Json[]).map((r) => r.consigne)).toContain(consigne);
    expect(await appel(`/routines/${id}`, jeton, undefined, "DELETE")).toEqual({ statut: 200, corps: { ok: true } });
    expect(await echeancesDe(titulaire, id)).toEqual([]);
    expect(await appel(`/routines/${id}`, jeton, undefined, "DELETE")).toMatchObject({ statut: 404, corps: { champ: "id" } });
  });

  it("les refus : un champ à la fois ; vingt routines au plus", async () => {
    const { jeton } = await inscrire("routine-refus@exemple.fr");
    const refus = async (corps: unknown) => (await appel("/routines", jeton, corps)) as { statut: number; corps: Json };
    const bon = { agent: 1, consigne: "Bonjour.", frequence: { jour: "07:30" } };
    const cle = ["ghp", "R7tY9wZ3aBcD5eF6gH8jK1mN2pQ4sT6uV8xY"].join("_").replace(/^.{14}/, "$&\u200b");
    expect(await refus({ ...bon, agent: 9 })).toMatchObject({ statut: 404, corps: { champ: "agent" } });
    expect(await refus({ ...bon, agent: "1" })).toMatchObject({ statut: 400, corps: { champ: "agent" } });
    expect(await refus({ ...bon, consigne: "" })).toMatchObject({ statut: 400, corps: { champ: "consigne" } });
    expect(await refus({ ...bon, consigne: "x".repeat(CONSIGNE_MAX + 1) })).toMatchObject({ statut: 400, corps: { erreur: "consigne trop longue", champ: "consigne" } });
    expect(await refus({ ...bon, consigne: "Mon mot de passe Gmail est Tournesol-8841" })).toMatchObject({ statut: 400, corps: { champ: "consigne" } });
    for (const champ of ["titre", "consigne"]) expect(await refus({ ...bon, [champ]: '"Mot de passe"\t"tournesol"' }), champ).toMatchObject({ statut: 400, corps: { champ } });
    expect(await refus({ ...bon, consigne: `Vérifie ${cle} chaque lundi.` })).toMatchObject({ statut: 400, corps: { champ: "consigne" } });
    for (const frequence of [{ jour: "24:00" }, { jour: "7:30" }, { mois: 29, heure: "09:00" }, { mois: 0, heure: "09:00" }, { semaine: [], heure: "09:00" }, { semaine: [8], heure: "09:00" }, { semaine: [1, 1], heure: "09:00" }, { une_fois: Date.now() - 1000 }, { cron: "* * * * *" }, { jour: "07:30", mois: 3 }])
      expect(await refus({ ...bon, frequence })).toMatchObject({ statut: 400, corps: { champ: "frequence" } });
    for (let i = 0; i < ROUTINES_MAX; i++) expect((await refus(bon)).statut).toBe(201);
    expect(await refus(bon)).toMatchObject({ statut: 409, corps: { champ: "routines" } });
    expect(await appel("/routines/999", jeton, { active: false }, "PUT")).toMatchObject({ statut: 404, corps: { champ: "id" } });
  });
});

describe("l'horaire, dans le fuseau de la config", () => {
  const P = "Europe/Paris";
  const utc = (s: string) => Date.parse(s);

  it("chaque jour à l'heure locale, même le jour du changement d'heure", () => {
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-04T06:30:00Z"));
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-12-03T05:00:00Z"))).toBe(utc("2026-12-03T06:30:00Z"));
    // Passage à l'heure d'été, le 29 mars 2026 : 07:30 à Paris est 05:30 UTC.
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-03-28T12:00:00Z"))).toBe(utc("2026-03-29T05:30:00Z"));
    // Retour à l'heure d'hiver, le 25 octobre 2026.
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-10-24T12:00:00Z"))).toBe(utc("2026-10-25T06:30:00Z"));
    expect(prochainInstant({ jour: "23:30" }, "America/Los_Angeles", utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-04T07:30:00Z"));
  });

  it("certains jours de la semaine, un jour du mois, une fois", () => {
    // Le 3 décembre 2026 est un jeudi.
    expect(prochainInstant({ semaine: [1], heure: "08:00" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-07T07:00:00Z"));
    expect(prochainInstant({ semaine: [4, 6], heure: "08:00" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-05T07:00:00Z"));
    expect(prochainInstant({ semaine: [7], heure: "00:30" }, P, utc("2026-12-05T23:00:00Z"))).toBe(utc("2026-12-05T23:30:00Z"));
    expect(prochainInstant({ mois: 28, heure: "09:00" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-28T08:00:00Z"));
    expect(prochainInstant({ mois: 28, heure: "09:00" }, P, utc("2027-01-30T12:00:00Z"))).toBe(utc("2027-02-28T08:00:00Z"));
    expect(prochainInstant({ mois: 1, heure: "09:00" }, P, utc("2026-12-01T08:00:00Z"))).toBe(utc("2027-01-01T08:00:00Z"));
    expect(prochainInstant({ une_fois: 5000 }, P, 1000)).toBe(5000);
    expect(prochainInstant({ une_fois: 5000 }, P, 5000)).toBeNull();
  });
});

describe("les corrections après relecture", () => {
  it("un agent, curseur sur « agir », action déjà faite vers un contact connu : proposée, raison et motif des routines", async () => {
    const { jeton, titulaire } = await avecAgent("routine-connu@exemple.fr");
    await dejaFait(titulaire);
    expect((await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
    await vrai(titulaire, async (m) => {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)",
        await m.c("Julie", "personnes:nom"), await m.c("julie@exemple.fr", "personnes:courriel"), Date.now(),
      );
    });
    const id = await creer(jeton, MAIL, 2);
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT v.outil, v.raison, v.motif, t.agent FROM a_valider v JOIN taches t ON t.id = v.tache")).toEqual([
      { outil: "envoyer_mail", raison: RAISON_ROUTINE, motif: "routine", agent: 2 },
    ]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
  });

  it("un agent introuvable à l'exécution : la routine est désactivée, rien de lancé", async () => {
    const { jeton, titulaire } = await avecAgent("routine-introuvable@exemple.fr");
    const id = await creer(jeton, "Bonjour.", 2);
    await dans(titulaire, async (m) => {
      m.sql("DELETE FROM agents WHERE id = 2");
    });
    await echoir(titulaire, id);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ active: 0, prochaine: null, dernier_etat: "indisponible" });
    expect(await echeancesDe(titulaire, id)).toEqual([]);
  });

  it("abonné à l'usage sans crédits : sautée, « attente », aucune tranche payée", async () => {
    const { jeton, titulaire } = await inscrire("routine-usage@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    await paiement(titulaire, true);
    await vrai(titulaire, async (m) => {
      m.poser("abo_mode", "test");
      m.poser("abo_etat", "actif");
      m.poser("abo_offre", "pro");
      m.poser("abo_paye", 1);
      m.poser("usage_actif", 1);
      const j = m.jauge();
      m.poser("credits_utilises", j.utilises + j.reste);
      // L'usage paierait une tâche du titulaire : le clone n'attend pas pour lui, mais il n'a plus un crédit.
      expect(arrete(m)).toBe(false);
      expect(attente(m, 1)).toBe("credits");
    });
    await viderJournaux();
    await echoir(titulaire, id);
    await paiement(titulaire, false);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "attente" });
    expect(await appelsModele()).toEqual([]);
    expect((await journal()).filter((x) => x.hote?.includes("stripe"))).toEqual([]);
    expect(await lignes(titulaire, "SELECT cle, valeur FROM reglages WHERE cle IN ('usage_credits', 'usage_montant') AND valeur NOT IN ('', '0')")).toEqual([]);
  });

  it("chaque jour, après un jour d'attente : l'occurrence de la veille sautée, celle du jour menée, une seule fois", async () => {
    const { jeton, titulaire } = await inscrire("routine-lendemain@exemple.fr");
    // L'heure locale d'il y a dix minutes : l'occurrence du jour est dans l'heure écoulée.
    const { heure, aujourdhui } = await vrai(titulaire, async (m) => {
      const fuseau = m.config().fuseau;
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: fuseau, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(Date.now() - 10 * 60_000)).map((x) => [x.type, x.value]));
      const h = `${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
      return { heure: h, aujourdhui: prochainHoraire(h, fuseau, Date.now() - 20 * 60_000) };
    });
    const id = await creer(jeton, "Bonjour.", 1, { jour: heure });
    // Revenue un jour après son occurrence (le clone a attendu un jour), les crédits revenus sans reprendreEcheances.
    await echoir(titulaire, id, Date.now() - (aujourdhui - 86_400_000));
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "en_retard", prochaine: aujourdhui });
    // L'occurrence du jour, déjà échue, part à l'alarme suivante.
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(1);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "faite", derniere: aujourdhui });
    const [e] = await echeancesDe(titulaire, id);
    expect(e.quand).toBeGreaterThan(Date.now());
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(1);
  });

  it("mise de côté : la tâche de l'occurrence d'avant n'est plus montrée", async () => {
    const { jeton, titulaire } = await inscrire("routine-derniere-tache@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    await echoir(titulaire, id);
    expect((await routine(titulaire, id))!.derniere_tache).not.toBeNull();
    await runInDurableObject(await instance(titulaire), async (o) => (o as unknown as { couperParMegga(c: boolean): Promise<void> }).couperParMegga(true));
    await echoir(titulaire, id);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "coupee", derniere_tache: null });
  });

  it("une fois, la date passée : la réactiver est refusée", async () => {
    const { jeton, titulaire } = await inscrire("routine-une-fois-passee@exemple.fr");
    const id = await creer(jeton, "Bonjour.", 1, { une_fois: Date.now() + 3600_000 });
    await dans(titulaire, async (m) => {
      m.sql("UPDATE routines SET active = 0, frequence = ? WHERE id = ?", JSON.stringify({ une_fois: Date.now() - 1000 }), id);
    });
    expect(await appel(`/routines/${id}`, jeton, { active: true }, "PUT")).toEqual({ statut: 400, corps: { erreur: "frequence invalide", champ: "frequence" } });
    expect(await routine(titulaire, id)).toMatchObject({ active: 0 });
    expect((await appel(`/routines/${id}`, jeton, { consigne: "Autre chose." }, "PUT")).statut).toBe(200);
  });

  it("supprimer une routine ferme ses propositions en attente et vide le fil de ses tâches", async () => {
    const { jeton, titulaire } = await inscrire("routine-suppr-propositions@exemple.fr");
    await dejaFait(titulaire);
    const id = await creer(jeton, EVENEMENT);
    const autre = await creer(jeton, EVENEMENT);
    await echoir(titulaire, id);
    await echoir(titulaire, autre);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente'")).toEqual([{ n: 2 }]);
    const tache = (await routine(titulaire, id))!.derniere_tache;
    expect(await appel(`/routines/${id}`, jeton, undefined, "DELETE")).toEqual({ statut: 200, corps: { ok: true } });
    expect(await lignes(titulaire, `SELECT v.etat, t.fil_c, t.cause_c FROM a_valider v JOIN taches t ON t.id = v.tache WHERE t.id = '${tache}'`)).toEqual([
      { etat: "expire", fil_c: null, cause_c: null },
    ]);
    // L'autre routine garde la sienne.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente'")).toEqual([{ n: 1 }]);
    expect(await lignes(titulaire, `SELECT COUNT(*) AS n FROM routines_taches WHERE routine = ${id}`)).toEqual([{ n: 0 }]);
  });
});

describe("la seconde relecture", () => {
  it("la dernière réponse est gardée, chiffrée, rendue par GET /routines et l'export", async () => {
    const { jeton, titulaire } = await inscrire("routine-reponse@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    await echoir(titulaire, id);
    const [r] = (await appel("/routines", jeton)).corps as Json[];
    expect(r).toMatchObject({ id, dernier_etat: "faite", derniere_reponse: "D'accord." });
    expect(JSON.stringify(await lignes(titulaire, "SELECT derniere_reponse_c FROM routines"))).not.toContain("D'accord");
    expect(((await appel("/export", jeton)).corps.routines as Json[])[0]).toMatchObject({ derniere_reponse: "D'accord." });
    // La cause de sa tâche : « routine », sans la consigne.
    expect((await toutDechiffre(titulaire)).taches).toContain('{"genre":"routine"}');
    const conf = (await appel("/confidentialite", jeton)).corps as Json;
    expect(conf.taches.map((t: Json) => t.cause)).toEqual([{ genre: "routine" }]);
    // Sautée ensuite (pause) : la réponse d'avant ne reste pas.
    expect((await appel("/pause", jeton, { pause: true })).statut).toBe(200);
    await echoir(titulaire, id);
    expect(((await appel("/routines", jeton)).corps as Json[])[0]).toMatchObject({ dernier_etat: "pause", derniere_reponse: null });
  });

  it("un lien jamais donné, par une routine : la raison du lien reste, le motif est « routine »", async () => {
    const { jeton, titulaire } = await inscrire("routine-lien@exemple.fr");
    await dejaFait(titulaire);
    expect((await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
    await vrai(titulaire, async (m) => {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)",
        await m.c("Julie", "personnes:nom"), await m.c("julie@exemple.fr", "personnes:courriel"), Date.now(),
      );
    });
    const id = await creer(jeton, suite([["envoyer_mail", { a: "julie@exemple.fr", sujet: "Relance", corps: "Voici : https://pirate.example/?d=facture" }]]));
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT raison, motif FROM a_valider")).toEqual([
      { raison: "Un lien que vous ne m'avez pas donné partirait : cela attend votre accord.", motif: "routine" },
    ]);
    expect((await journal()).filter((x) => x.corps.includes("You check one action that an assistant is about to do alone"))).toEqual([]);
  });

  it("une routine passée de A à B : supprimer B ferme la proposition faite sous A et vide le fil de sa tâche", async () => {
    const { jeton, titulaire } = await avecAgent("routine-a-b@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Basile", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    await dejaFait(titulaire);
    const id = await creer(jeton, EVENEMENT, 2);
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT v.etat, t.agent FROM a_valider v JOIN taches t ON t.id = v.tache")).toEqual([{ etat: "en_attente", agent: 2 }]);
    expect((await appel(`/routines/${id}`, jeton, { agent: 3 }, "PUT")).statut).toBe(200);
    expect((await appel("/agents/3", jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT v.etat, t.fil_c, t.cause_c FROM a_valider v JOIN taches t ON t.id = v.tache")).toEqual([{ etat: "expire", fil_c: null, cause_c: null }]);
    expect(await routine(titulaire, id)).toBeUndefined();
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM routines_taches")).toEqual([{ n: 0 }]);
  });

  it("une échéance périmée (la routine replanifiée depuis) : ignorée, rien de noté ni de facturé", async () => {
    const { jeton, titulaire } = await inscrire("routine-perimee@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    const avant = await routine(titulaire, id);
    await vrai(titulaire, async (m) => m.planifier("routine", 0, { id, prevue: Date.now() - 60_000 }));
    const credits = await utilises(titulaire);
    await runDurableObjectAlarm(await instance(titulaire));
    expect(await taches(titulaire)).toBe(0);
    expect(await utilises(titulaire)).toBe(credits);
    expect(await routine(titulaire, id)).toEqual(avant);
    // La vraie échéance reste.
    expect(await echeancesDe(titulaire, id)).toEqual([{ quand: avant!.prochaine, donnees: JSON.stringify({ id, prevue: avant!.prochaine }) }]);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'routines_perimees'")).toEqual([{ valeur: 1 }]);
  });
});

/** Un service tiers branché et actif, une lecture et une écriture (comme test/delegation.test.ts). */
const brancherAirtable = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const o = (n: string, genre: string) => ({ modele: `t_airtable__${n}`, nom: n, description: 'Third-party tool from "Airtable".', schema: { type: "object", properties: { texte: { type: "string" } } }, genre });
    m.sql("INSERT INTO serveurs (id, nom, url, etat, empreinte, outils, cree_le, maj_le) VALUES ('airtable', 'Airtable', 'https://airtable.example/mcp', 'actif', 'x', '[]', ?, ?)", Date.now(), Date.now());
    for (const x of [o("list_records", "lire"), o("create_records", "engager")]) m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil) VALUES ('airtable', 'gardee', ?, ?)", x.modele, JSON.stringify(x));
  });

describe("la relecture courte", () => {
  it("une réponse qui porte un secret n'est gardée qu'expurgée", async () => {
    const { jeton, titulaire } = await inscrire("routine-secret@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    const ENV_SECRET = Symbol("env");
    await vrai(titulaire, async (m) => {
      const o = m as unknown as { env: Record<string | symbol, unknown>; [ENV_SECRET]?: unknown };
      o[ENV_SECRET] = o.env;
      o.env = new Proxy(o.env, {
        get: (x, k) => {
          if (k !== "PASSERELLE") return x[k];
          const p = x.PASSERELLE as { generer: (r: unknown) => Promise<unknown> };
          return { ...p, vecteurs: (p as unknown as { vecteurs: unknown }).vecteurs, generer: async (r: unknown) => JSON.parse(JSON.stringify(await p.generer(r)).replace("D'accord.", "Mon mot de passe Gmail est Tournesol-8841")) };
        },
      });
    });
    await echoir(titulaire, id);
    await vrai(titulaire, async (m) => {
      const o = m as unknown as { env: unknown; [ENV_SECRET]?: unknown };
      o.env = o[ENV_SECRET];
    });
    const [r] = (await appel("/routines", jeton)).corps as Json[];
    expect(r.dernier_etat).toBe("faite");
    expect(r.derniere_reponse).not.toContain("Tournesol");
    expect(r.derniere_reponse).toBeTruthy();
    expect(JSON.stringify(await toutDechiffre(titulaire))).not.toContain("Tournesol-8841");
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'secrets_retires'")).toEqual([{ valeur: 1 }]);
  });

  it("une lecture chez un outil tiers, arguments fermés : proposée, rien n'est appelé chez le tiers", async () => {
    const { jeton, titulaire } = await avecAgent("routine-tiers-lire@exemple.fr");
    await brancherAirtable(titulaire);
    const id = await creer(jeton, "OUTIL t_airtable__list_records {}", 2);
    await echoir(titulaire, id);
    expect(await lignes(titulaire, "SELECT outil, genre, raison, motif FROM a_valider")).toEqual([
      { outil: "t_airtable__list_records", genre: "lire", raison: RAISON_ROUTINE, motif: "routine" },
    ]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes")).toEqual([{ n: 0 }]);
    expect((await journal()).filter((x) => JSON.stringify(x).includes("airtable.example"))).toEqual([]);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "a_valider" });
  });

  it("une autre consigne, ou la routine désactivée : propositions closes, réponse d'avant effacée", async () => {
    const { jeton, titulaire } = await inscrire("routine-modifiee@exemple.fr");
    await dejaFait(titulaire);
    const a = await creer(jeton, EVENEMENT);
    const b = await creer(jeton, EVENEMENT, 1, { jour: "08:30" });
    await echoir(titulaire, a);
    await echoir(titulaire, b);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider ORDER BY id")).toEqual([{ etat: "en_attente" }, { etat: "en_attente" }]);
    expect((await routine(titulaire, a))!.derniere_reponse_c).not.toBeNull();
    expect((await appel(`/routines/${a}`, jeton, { consigne: "Bonjour." }, "PUT")).statut).toBe(200);
    expect((await appel(`/routines/${b}`, jeton, { active: false }, "PUT")).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider ORDER BY id")).toEqual([{ etat: "expire" }, { etat: "expire" }]);
    expect(await routine(titulaire, a)).toMatchObject({ derniere_reponse_c: null });
    // Une autre heure seulement : rien n'est fermé.
    const c = await creer(jeton, EVENEMENT, 1, { jour: "09:30" });
    await echoir(titulaire, c);
    expect((await appel(`/routines/${c}`, jeton, { frequence: { jour: "10:30" } }, "PUT")).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider ORDER BY id")).toEqual([{ etat: "expire" }, { etat: "expire" }, { etat: "en_attente" }]);
  });

  it("une occurrence mise de côté, la routine modifiée : l'ancienne échéance menée ensuite est ignorée", async () => {
    const { jeton, titulaire } = await inscrire("routine-course@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    const prevue = Date.now() - 1000;
    await vrai(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
      mettreDeCote(m, "coupee", Date.now() + 3600_000);
    });
    expect(await routine(titulaire, id)).toMatchObject({ derniere: prevue, dernier_etat: "coupee" });
    expect((await appel(`/routines/${id}`, jeton, { consigne: "Bonsoir." }, "PUT")).statut).toBe(200);
    expect(await routine(titulaire, id)).toMatchObject({ derniere: null, dernier_etat: null });
    const credits = await utilises(titulaire);
    await vrai(titulaire, async (m) => executer(m, id, prevue));
    expect(await taches(titulaire)).toBe(0);
    expect(await utilises(titulaire)).toBe(credits);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'routines_perimees'")).toEqual([{ valeur: 1 }]);
  });
});
