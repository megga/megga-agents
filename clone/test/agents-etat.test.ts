// L'état d'un agent (lot M1 de la barre) : en pause, archivé (migration 35, src/titulaire/schema.ts), par PUT /agents/:id/etat
// (src/index.ts, instance.ts etatAgent, agents.ts poserEtat). Un agent en pause ou archivé n'est plus proposé à confier
// (delegation.ts), ses routines sautent leur occurrence (routines.ts, « pause »), sa demande en cours s'arrête ; lui écrire
// lève sa pause ; à un archivé, rien ne part (409). Le clone se met en pause par la même route, comme par POST /pause.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { delegation } from "../src/titulaire/delegation";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { INDEX, MIGRATIONS, PREUVES, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, jouer, journal, toutDechiffre, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const colonnes = (titulaire: string) => lignes(titulaire, "SELECT name FROM pragma_table_info('agents')").then((l) => l.map((c) => c.name as string));
const schema = (titulaire: string) => lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'");
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const etat = (jeton: string, id: number, corps: unknown) => appel(`/agents/${id}/etat`, jeton, corps, "PUT");
const instance = (titulaire: string) => instanceDe(env, titulaire, "europe");
const tours = async () => (await journal()).filter((x) => (x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")) && (JSON.parse(x.corps).tools ?? []).length > 0);

/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instance(titulaire), async (o, e) => {
    e.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    e.storage.sql.exec(INDEX);
  });
/** Tout ce que l'instance garde, déchiffré, sans la version du schéma. */
const tout = async (titulaire: string) => {
  const t = await toutDechiffre(titulaire);
  return { ...t, reglages: t.reglages.replace(/^(34|35)$/m, "") };
};
/** Le schéma d'avant le lot M1 (version 34) : les agents sans pause ni archive. */
const avant = (titulaire: string, ...garder: string[]) =>
  dans(titulaire, async (m) => {
    for (const c of ["pause", "archive_le"].filter((c) => !garder.includes(c))) m.sql(`ALTER TABLE agents DROP COLUMN ${c}`);
    m.sql("UPDATE reglages SET valeur = '34' WHERE cle = 'schema'");
  });

/** Un titulaire et un agent à spécialité libre (l'agent 2) ; `outils` : tous ceux du clone. */
async function avecAgent(courriel: string, prenom = "Margaux", outils = false) {
  const t = await inscrire(courriel);
  const r = await appel("/agents", t.jeton, { prenom, specialite: { libre: "Assistante administrative" }, ...(outils ? { outils: [...OUTILS_AGENT] } : {}) });
  expect(r.statut).toBe(201);
  return { ...t, agent: r.corps.id as number };
}

/** La retenue du faux fournisseur (test/faux-modeles.js) : les requêtes de modèle qui portent tous ces mots attendent. */
const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
const retenir = (...mots: string[]) => retenue({ mots, remettre: true });
const relacher = () => retenue({ mot: null });
async function attendreRetenue(): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if (((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues >= 1) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("aucune requête retenue");
}
/** Une demande à un agent (au clone : 1) lancée sans l'attendre. */
const lancer = (jeton: string, agent: number, texte: string) =>
  SELF.fetch(`https://clone.megga.ai${agent === 1 ? "" : `/agents/${agent}`}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
    body: JSON.stringify({ texte }),
  }).then(async (r) => ({ statut: r.status, corps: (await r.json()) as Json }));

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("la migration 34 → 35", () => {
  it("une instance née en 34, migrée deux fois, garde tout ; ses agents ne sont ni en pause ni archivés", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-migration@exemple.fr");
    await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." });
    await avant(titulaire);
    expect(await colonnes(titulaire)).not.toContain("pause");
    const donnees = await tout(titulaire);
    expect(MIGRATIONS[35]).toEqual(["ALTER TABLE agents ADD COLUMN pause INTEGER NOT NULL DEFAULT 0", "ALTER TABLE agents ADD COLUMN archive_le INTEGER"]);
    await reveiller(titulaire);
    await reveiller(titulaire);
    expect(VERSION_SCHEMA).toBe(35);
    expect(await schema(titulaire)).toEqual([{ valeur: "35" }]);
    expect(await tout(titulaire)).toEqual(donnees);
    expect(await lignes(titulaire, "SELECT id, pause, archive_le FROM agents ORDER BY id")).toEqual([
      { id: 1, pause: 0, archive_le: null },
      { id: agent, pause: 0, archive_le: null },
    ]);
    expect(((await appel("/agents", jeton)).corps as Json[]).map((a) => [a.id, a.pause, a.archive])).toEqual([[1, false, false], [agent, false, false]]);
  });

  it("reprise à moitié (une colonne déjà là), elle pose l'autre sans casse", async () => {
    const { titulaire } = await avecAgent("etat-moitie@exemple.fr");
    await avant(titulaire, "pause");
    await reveiller(titulaire);
    expect((await colonnes(titulaire)).slice(-2)).toEqual(["pause", "archive_le"]);
    expect(await schema(titulaire)).toEqual([{ valeur: "35" }]);
  });

  it("un clone qui naît a les deux colonnes ; une instance pas encore née, construite sous la version 34, est reconnue", async () => {
    const { titulaire } = await inscrire("etat-neuf@exemple.fr");
    expect(await schema(titulaire)).toEqual([{ valeur: "35" }]);
    expect(await lignes(titulaire, "SELECT name, \"notnull\", dflt_value FROM pragma_table_info('agents') WHERE name IN ('pause', 'archive_le') ORDER BY cid")).toEqual([
      { name: "pause", notnull: 1, dflt_value: "0" },
      { name: "archive_le", notnull: 0, dflt_value: null },
    ]);
    expect(PREUVES.at(-1)).toEqual([34, "agents", "pause"]);
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v34"));
    await runInDurableObject(vierge, async (o, e) => {
      e.storage.sql.exec(SCHEMA);
      e.storage.sql.exec("ALTER TABLE agents DROP COLUMN pause");
      e.storage.sql.exec("ALTER TABLE agents DROP COLUMN archive_le");
      (o as unknown as { migrer(): void }).migrer();
      e.storage.sql.exec(INDEX);
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('agents')").toArray().map((c) => c.name)).toEqual(expect.arrayContaining(["pause", "archive_le"]));
      expect(e.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});

describe("PUT /agents/:id/etat", () => {
  it("pause, reprise, archive, désarchive qui garde la pause ; rend l'agent", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-route@exemple.fr");
    const p = await etat(jeton, agent, { pause: true });
    expect(p).toMatchObject({ statut: 200, corps: { id: agent, pause: true, archive: false, prenom: "Margaux" } });
    expect((await etat(jeton, agent, { pause: false })).corps).toMatchObject({ pause: false, archive: false });
    expect((await etat(jeton, agent, { pause: true, archive: true })).corps).toMatchObject({ pause: true, archive: true });
    const [{ archive_le }] = await lignes(titulaire, "SELECT archive_le FROM agents WHERE id = ?", agent);
    expect(archive_le).toBeGreaterThan(0);
    // Archiver un archivé garde son heure.
    expect((await etat(jeton, agent, { archive: true })).corps).toMatchObject({ pause: true, archive: true });
    expect(await lignes(titulaire, "SELECT archive_le FROM agents WHERE id = ?", agent)).toEqual([{ archive_le }]);
    // Désarchiver laisse la pause telle quelle.
    expect((await etat(jeton, agent, { archive: false })).corps).toMatchObject({ pause: true, archive: false });
    expect(await lignes(titulaire, "SELECT pause, archive_le FROM agents WHERE id = ?", agent)).toEqual([{ pause: 1, archive_le: null }]);
    // Archiver garde la pause d'avant.
    await etat(jeton, agent, { pause: false });
    expect((await etat(jeton, agent, { archive: true })).corps).toMatchObject({ pause: false, archive: true });
    // La liste le dit aussi, dans son ordre.
    expect(((await appel("/agents", jeton)).corps as Json[]).map((a) => [a.id, a.pause, a.archive])).toEqual([[1, false, false], [agent, false, true]]);
  });

  it("le clone : en pause et repris par cette route, comme par POST /pause ; il ne s'archive pas", async () => {
    const { jeton, titulaire } = await inscrire("etat-clone@exemple.fr");
    expect((await etat(jeton, 1, { pause: true })).corps).toMatchObject({ id: 1, premier: true, pause: true, archive: false });
    expect((await appel("/moi", jeton)).corps.pause).toBe(true);
    // Sa ligne garde ses défauts : sa pause est le réglage du titulaire.
    expect(await lignes(titulaire, "SELECT pause, archive_le FROM agents WHERE id = 1")).toEqual([{ pause: 0, archive_le: null }]);
    expect((await etat(jeton, 1, { pause: false })).corps).toMatchObject({ pause: false });
    expect((await appel("/moi", jeton)).corps.pause).toBe(false);
    // POST /pause et la liste des agents disent la même chose.
    await appel("/pause", jeton, { pause: true });
    expect(((await appel("/agents", jeton)).corps as Json[])[0]).toMatchObject({ id: 1, pause: true, archive: false });
    for (const corps of [{ archive: true }, { archive: false }, { pause: true, archive: true }]) {
      const r = await etat(jeton, 1, corps);
      expect(r).toEqual({ statut: 409, corps: { erreur: "le premier agent ne s'archive pas", champ: "archive" } });
    }
    expect((await appel("/moi", jeton)).corps.pause).toBe(true);
  });

  it("coupé par MEGGA : le clone ne reprend pas par cette route (409) ; sa pause reste", async () => {
    const { jeton, titulaire } = await inscrire("etat-coupe@exemple.fr");
    expect((await appel("/interne/admin/couper", "admin-essai", { titulaire })).corps).toEqual({ coupe: true });
    const r = await etat(jeton, 1, { pause: false });
    expect(r).toEqual({ statut: 409, corps: { erreur: "clone coupé par MEGGA : relance impossible", champ: "pause" } });
    expect((await appel("/moi", jeton)).corps).toMatchObject({ pause: true, coupe: true });
    // Une pause demandée pendant la coupure passe.
    expect((await etat(jeton, 1, { pause: true })).statut).toBe(200);
  });

  it("les corps refusés : vide, clé en trop, type faux (400) ; un agent qui n'existe pas (404)", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-refus@exemple.fr");
    const refus: [unknown, string][] = [
      [{}, "pause"],
      [{ pause: true, prenom: "Zoé" }, "prenom"],
      [{ couleur: "#112233" }, "couleur"],
      [{ pause: "oui" }, "pause"],
      [{ archive: 1 }, "archive"],
      [{ pause: null }, "pause"],
      [{ pause: true, archive: "non" }, "archive"],
    ];
    for (const [corps, champ] of refus) {
      const r = await etat(jeton, agent, corps);
      expect(r.statut, JSON.stringify(corps)).toBe(400);
      expect(r.corps.champ, JSON.stringify(corps)).toBe(champ);
    }
    expect((await etat(jeton, 1, { pause: "oui" })).statut).toBe(400);
    expect((await etat(jeton, agent, [true])).statut).toBe(400);
    // Rien n'a changé.
    expect(await lignes(titulaire, "SELECT pause, archive_le FROM agents WHERE id = ?", agent)).toEqual([{ pause: 0, archive_le: null }]);
    for (const corps of [{ pause: true }, { archive: true }]) expect(await etat(jeton, 999, corps)).toEqual({ statut: 404, corps: { erreur: "agent introuvable", champ: "id" } });
    // Supprimé : introuvable lui aussi.
    expect((await appel(`/agents/${agent}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect((await etat(jeton, agent, { pause: true })).statut).toBe(404);
    // Sans session.
    expect((await etat("", agent, { pause: true })).statut).toBe(401);
  });
});

describe("les effets dans le moteur", () => {
  it("confier ne propose ni un agent en pause ni un archivé ; sans aucun autre, pas d'outil", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-confier@exemple.fr");
    const autre = (await appel("/agents", jeton, { prenom: "Zoé", specialite: { libre: "Rédactrice" } })).corps.id as number;
    const proposes = () => vrai(titulaire, async (m) => {
      const d = await delegation(m);
      return d ? ((d.outil.schema as Json).properties.agent.enum as number[]) : null;
    });
    expect(await proposes()).toEqual([agent, autre]);
    await etat(jeton, agent, { pause: true });
    expect(await proposes()).toEqual([autre]);
    const consigne = await vrai(titulaire, async (m) => (await delegation(m))!.consigne);
    expect(consigne).toContain("Zoé");
    expect(consigne).not.toContain("Margaux");
    await etat(jeton, autre, { archive: true });
    expect(await proposes()).toBeNull();
    // Repris et désarchivé : proposés de nouveau.
    await etat(jeton, agent, { pause: false });
    await etat(jeton, autre, { archive: false });
    expect(await proposes()).toEqual([agent, autre]);
    // Mis en pause après la liste, il est refusé à l'appel.
    const r = await vrai(titulaire, async (m) => {
      const d = (await delegation(m))!;
      m.sql("UPDATE agents SET pause = 1 WHERE id = ?", agent);
      return d.executer({ type: "outil", id: "toolu_x", nom: "confier", entree: { agent, demande: "Bonjour." } }, { id: crypto.randomUUID(), origine: "titulaire", gamme: "standard", cout: 1, systeme: "s", outils: [], nouveaux: [] }, { aLu: false, aLuTiers: false });
    });
    expect(JSON.stringify(r)).toContain("Invalid: give one of the agents and the request.");
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches WHERE agent = ?", agent)).toEqual([{ n: 0 }]);
  });

  it("la routine d'un agent en pause est sautée (« pause »), la suivante planifiée ; menée après la reprise", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-routine@exemple.fr");
    const c = await appel("/routines", jeton, { agent, consigne: "Bonjour.", frequence: { jour: "07:30" } });
    expect(c.statut).toBe(201);
    const id = c.corps.id as number;
    const echoir = async () => {
      await dans(titulaire, async (m) => {
        const prevue = Date.now();
        m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
        m.sql("UPDATE routines SET prochaine = ? WHERE id = ?", prevue, id);
      });
      await runDurableObjectAlarm(await instance(titulaire));
    };
    for (const corps of [{ pause: true }, { pause: false, archive: true }]) {
      await etat(jeton, agent, corps);
      await viderJournaux();
      await echoir();
      expect(await tours()).toEqual([]);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches")).toEqual([{ n: 0 }]);
      const [r] = await lignes(titulaire, "SELECT dernier_etat, derniere_tache, active, prochaine FROM routines WHERE id = ?", id);
      expect(r).toMatchObject({ dernier_etat: "pause", derniere_tache: null, active: 1 });
      expect(r.prochaine).toBeGreaterThan(Date.now());
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'routine'")).toEqual([{ n: 1 }]);
      // « Lancer maintenant » ne planifie rien qui serait sauté.
      expect((await appel(`/routines/${id}/lancer`, jeton, {})).statut).toBe(409);
    }
    await etat(jeton, agent, { archive: false });
    await echoir();
    const [r] = await lignes(titulaire, "SELECT dernier_etat, derniere_tache FROM routines WHERE id = ?", id);
    expect(r.dernier_etat).toBe("faite");
    expect(r.derniere_tache).toEqual(expect.any(String));
    expect(await lignes(titulaire, "SELECT agent FROM taches")).toEqual([{ agent }]);
  });

  it("la pause d'un agent arrête sa demande en cours, et la route répond pendant qu'elle tourne", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-arret@exemple.fr");
    await retenir("zz-etat-1");
    const p = lancer(jeton, agent, suite([["chercher_mails", { requete: "zz-etat-1" }], ["chercher_mails", {}]]));
    await attendreRetenue();
    const e = await etat(jeton, agent, { pause: true });
    expect(e).toMatchObject({ statut: 200, corps: { pause: true } });
    await relacher();
    expect((await p).corps).toMatchObject({ reponse: "", arretee: true, actions: [] });
    expect(await tours()).toHaveLength(1);
    expect(await lignes(titulaire, "SELECT agent, etat FROM taches")).toEqual([{ agent, etat: "arretee" }]);
  });

  it("la pause d'un autre agent n'arrête pas la demande en cours", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-arret-autre@exemple.fr");
    const autre = (await appel("/agents", jeton, { prenom: "Zoé", specialite: { libre: "Rédactrice" } })).corps.id as number;
    await retenir("zz-etat-2");
    const p = lancer(jeton, agent, suite([["chercher_mails", { requete: "zz-etat-2" }]]));
    await attendreRetenue();
    expect((await etat(jeton, autre, { archive: true })).statut).toBe(200);
    await relacher();
    expect((await p).corps.arretee).toBeFalsy();
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE agent = ?", agent)).not.toEqual([{ etat: "arretee" }]);
  });

  it("écrire à un agent en pause lève sa pause, puis la demande est menée ; à un archivé : 409, rien ne part", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-message@exemple.fr");
    await etat(jeton, agent, { pause: true });
    const r = await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." });
    expect(r.statut).toBe(200);
    expect(r.corps.reponse).toEqual(expect.any(String));
    expect(((await appel("/agents", jeton)).corps as Json[]).find((a) => a.id === agent)).toMatchObject({ pause: false, archive: false });

    await etat(jeton, agent, { pause: true, archive: true });
    await viderJournaux();
    const avantTaches = await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches");
    const avantEchanges = await lignes(titulaire, "SELECT COUNT(*) AS n FROM echanges WHERE agent = ?", agent);
    expect(await appel(`/agents/${agent}/messages`, jeton, { texte: "Et demain ?" })).toEqual({ statut: 409, corps: { erreur: "agent archivé" } });
    expect(await tours()).toEqual([]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches")).toEqual(avantTaches);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echanges WHERE agent = ?", agent)).toEqual(avantEchanges);
    // L'archivé garde sa pause : le message refusé ne la lève pas.
    expect(await lignes(titulaire, "SELECT pause FROM agents WHERE id = ?", agent)).toEqual([{ pause: 1 }]);
  });
});

/** Une adresse que la demande ne nomme pas (le faux modèle écrit « @ ») : l'envoi est proposé. */
const PAUL = { a: "paul (at) ailleurs.fr", sujet: "Relance", corps: "Bonjour Paul." };
const Q1 = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
const choisir = (jeton: string, tache: unknown, option: unknown, rang: unknown) => appel("/taches/choisir", jeton, { tache, option, rang });
const racineDe = async (titulaire: string, agent: number) => (await lignes(titulaire, "SELECT id FROM taches WHERE agent = ? AND trace = id ORDER BY cree_le DESC LIMIT 1", agent))[0].id as string;

describe("ce qui attend un agent en pause ou archivé", () => {
  it("un « Oui » sur sa proposition est refusé (409), elle reste en attente ; « non » passe ; repris, le « Oui » part", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-oui@exemple.fr", "Margaux", true);
    const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["envoyer_mail", PAUL]]) })).corps as Json;
    const a = r.actions[0].aValider as number;
    expect(a).toEqual(expect.any(Number));
    for (const [corps, erreur] of [[{ pause: true }, "agent en pause : rien ne part"], [{ pause: false, archive: true }, "agent archivé : rien ne part"]] as const) {
      await etat(jeton, agent, corps);
      for (const decision of ["oui", "modifier"]) {
        const x = await appel(`/a-valider/${a}`, jeton, { decision, ...(decision === "modifier" ? { corps: "Bonjour Paul, à bientôt." } : {}) });
        expect(x, decision).toEqual({ statut: 409, corps: { erreur } });
      }
      expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", a)).toEqual([{ etat: "en_attente" }]);
      expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
    }
    await etat(jeton, agent, { archive: false });
    expect((await appel(`/a-valider/${a}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", a)).not.toEqual([{ etat: "en_attente" }]);
  });

  it("« non » reste permis à un agent en pause", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-non@exemple.fr", "Margaux", true);
    const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["envoyer_mail", PAUL]]) })).corps as Json;
    await etat(jeton, agent, { pause: true, archive: true });
    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "non" })).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider")).not.toEqual([{ etat: "en_attente" }]);
  });

  it("un choix sur sa question est refusé (409), la question reste ouverte ; repris, il passe", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-choix@exemple.fr");
    expect((await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
    const tache = await racineDe(titulaire, agent);
    await etat(jeton, agent, { pause: true });
    expect(await choisir(jeton, tache, 1, 0)).toEqual({ statut: 409, corps: { erreur: "agent en pause" } });
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "attend" }]);
    await etat(jeton, agent, { pause: false });
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
  });

  it("une reprise due quand l'agent passe en pause est tenue ; elle repart à sa reprise, par la route ou par un message", async () => {
    for (const [i, reprendre] of (["route", "message"] as const).entries()) {
      const { jeton, titulaire, agent } = await avecAgent(`etat-tenue-${i}@exemple.fr`);
      expect((await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
      const tache = await racineDe(titulaire, agent);
      expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
      expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "prete" }]);
      // La pause tombe avant l'alarme.
      await etat(jeton, agent, { pause: true });
      await viderJournaux();
      await jouer(titulaire, "reprise");
      expect(await tours()).toEqual([]);
      expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "prete" }]);
      const [tenue] = await lignes(titulaire, "SELECT quand, json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'reprise'");
      expect(tenue.repos).toBe(agent);
      expect(tenue.quand).toBeGreaterThan(Date.now() + 300 * 86_400_000);
      if (reprendre === "route") await etat(jeton, agent, { pause: false });
      else expect((await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." })).statut).toBe(200);
      const [due] = await lignes(titulaire, "SELECT quand, json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'reprise'");
      expect(due.repos, reprendre).toBeNull();
      expect(due.quand).toBeLessThanOrEqual(Date.now());
      await jouer(titulaire, "reprise");
      expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache), reprendre).toEqual([{ etat: "faite" }]);
    }
  });

  it("la demande confiée par le clone s'arrête seule quand son agent passe en pause ; le clone reçoit « failed » et continue", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-confiee@exemple.fr");
    await retenir("zz-etat-3", "handed to you by the user's clone");
    const p = lancer(jeton, 1, suite([["confier", { agent, demande: suite([["chercher_mails", { requete: "zz-etat-3" }], ["chercher_mails", {}]]) }], ["chercher_mails", { requete: "apres" }]]));
    await attendreRetenue();
    expect((await etat(jeton, agent, { pause: true })).statut).toBe(200);
    await relacher();
    const r = await p;
    expect(r.statut).toBe(200);
    expect(r.corps.arretee).toBeFalsy();
    const taches = await lignes(titulaire, "SELECT agent, etat, arret_le FROM taches ORDER BY cree_le");
    expect(taches).toMatchObject([{ agent: null, etat: "finie", arret_le: null }, { agent, etat: "arretee" }]);
    // Le clone a reçu « failed » pour la délégation, puis a mené la suite de sa demande.
    const corps = (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
    expect(corps.some((c) => /status\W+failed/.test(c))).toBe(true);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM etapes WHERE genre = 'outil' AND nom = 'chercher_mails' AND agent = 1")).toEqual([{ n: 1 }]);
  });

  it("un message reçu avant la pause, encore dans la file quand elle tombe, est rendu non envoyé (409), sans tâche ni échange", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-file@exemple.fr");
    await retenir("zz-etat-4");
    const occupe = lancer(jeton, 1, suite([["chercher_mails", { requete: "zz-etat-4" }]]));
    await attendreRetenue();
    const enFile = lancer(jeton, agent, "Bonjour, une question.");
    // Le message est reçu (et dans la file) avant la pause.
    await new Promise((r) => setTimeout(r, 50));
    expect((await etat(jeton, agent, { pause: true })).statut).toBe(200);
    await relacher();
    expect((await occupe).statut).toBe(200);
    expect(await enFile).toEqual({ statut: 409, corps: { erreur: "agent en pause" } });
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches WHERE agent = ?", agent)).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echanges WHERE agent = ?", agent)).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT pause FROM agents WHERE id = ?", agent)).toEqual([{ pause: 1 }]);
  });
});

describe("ce qui attend un agent en pause : rien ne se perd, rien ne part (relecture de M1)", () => {
  /** Un agent avec une question choisie : sa reprise prête, puis sa pause avant l'alarme, qui la tient. */
  async function tenue(courriel: string) {
    const t = await avecAgent(courriel);
    expect((await appel(`/agents/${t.agent}/messages`, t.jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
    const tache = await racineDe(t.titulaire, t.agent);
    expect((await choisir(t.jeton, tache, 1, 0)).statut).toBe(200);
    await etat(t.jeton, t.agent, { pause: true });
    await jouer(t.titulaire, "reprise");
    expect(await lignes(t.titulaire, "SELECT json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'reprise'")).toEqual([{ repos: t.agent }]);
    return { ...t, tache };
  }

  it("une reprise tenue au-delà de son délai n'échoit pas à la purge de nuit ; l'agent repris, elle repart avec un délai neuf", async () => {
    const { jeton, titulaire, agent, tache } = await tenue("etat-tenue-longue@exemple.fr");
    // Plus de 24 heures passent : son délai est échu, la nuit purge.
    await lignes(titulaire, "UPDATE reprises SET expire_le = ? WHERE tache = ?", Date.now() - 1, tache);
    await vrai(titulaire, async (m) => (await import("../src/titulaire/reprise")).purger(m));
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "prete" }]);
    await etat(jeton, agent, { pause: false });
    const [{ expire_le }] = await lignes(titulaire, "SELECT expire_le FROM reprises WHERE tache = ?", tache);
    expect(expire_le).toBeGreaterThan(Date.now() + 23 * 3600_000);
    await jouer(titulaire, "reprise");
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "faite" }]);
    // Repris, la règle revient : échue, elle est abandonnée.
    await lignes(titulaire, "UPDATE reprises SET etat = 'prete', expire_le = ? WHERE tache = ?", Date.now() - 1, tache);
    await vrai(titulaire, async (m) => (await import("../src/titulaire/reprise")).purger(m));
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "abandonnee" }]);
  });

  it("la pause qui tombe pendant que la reprise attend la file : relue quand elle passe, la reprise est tenue, aucun tour", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-tenue-file@exemple.fr");
    expect((await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
    const tache = await racineDe(titulaire, agent);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
    await retenir("zz-etat-5");
    const occupe = lancer(jeton, 1, suite([["chercher_mails", { requete: "zz-etat-5" }]]));
    await attendreRetenue();
    // L'alarme passe : la reprise due attend derrière la demande du clone ; l'agent est mis en pause entre-temps.
    await lignes(titulaire, "UPDATE echeances SET quand = 0 WHERE genre = 'reprise'");
    const alarme = runDurableObjectAlarm(await instance(titulaire));
    await new Promise((r) => setTimeout(r, 50));
    expect((await etat(jeton, agent, { pause: true })).statut).toBe(200);
    await relacher();
    expect((await occupe).statut).toBe(200);
    await alarme;
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "prete" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM etapes WHERE trace = ? AND genre = 'reprise'", tache)).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'reprise'")).toEqual([{ repos: agent }]);
  });

  it("le Journal garde l'état réel de la demande du clone qui a continué après la pause de l'agent confié", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-confiee-journal@exemple.fr");
    await retenir("zz-etat-6", "handed to you by the user's clone");
    // Le clone continue et propose un mail : sa demande a une ligne au Journal.
    const p = lancer(jeton, 1, suite([["confier", { agent, demande: suite([["chercher_mails", { requete: "zz-etat-6" }], ["chercher_mails", {}]]) }], ["envoyer_mail", PAUL]]));
    await attendreRetenue();
    expect((await etat(jeton, agent, { pause: true })).statut).toBe(200);
    await relacher();
    expect((await p).statut).toBe(200);
    const [{ id }] = await lignes(titulaire, "SELECT id FROM taches WHERE agent IS NULL AND trace = id");
    const page = (await appel("/journal/taches", jeton)).corps as Json;
    const lignesJ = [...(page.en_cours ?? []), ...page.jours.flatMap((j: Json) => j.lignes)] as Json[];
    const ligne = lignesJ.find((l) => l.id === id);
    expect(ligne).toBeDefined();
    expect(ligne!.etat).not.toBe("arretee");
    // L'arrêt du titulaire sur la demande, lui, se lit toujours.
    await lignes(titulaire, "UPDATE taches SET arret_le = 1 WHERE id = ?", id);
    const apres = (await appel("/journal/taches", jeton)).corps as Json;
    expect([...(apres.en_cours ?? []), ...apres.jours.flatMap((j: Json) => j.lignes)].find((l: Json) => l.id === id)?.etat).toBe("arretee");
  });

  it("un message refusé (un secret) ne lève pas la pause et ne réveille rien ; un message mené la lève", async () => {
    const { jeton, titulaire, agent } = await tenue("etat-refuse@exemple.fr");
    const r = await appel(`/agents/${agent}/messages`, jeton, { texte: "Mon mot de passe Gmail est Tournesol-8841" });
    expect(r.statut).toBe(200);
    expect(await lignes(titulaire, "SELECT pause FROM agents WHERE id = ?", agent)).toEqual([{ pause: 1 }]);
    expect(await lignes(titulaire, "SELECT json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'reprise'")).toEqual([{ repos: agent }]);
    expect((await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." })).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT pause FROM agents WHERE id = ?", agent)).toEqual([{ pause: 0 }]);
    expect(await lignes(titulaire, "SELECT json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'reprise'")).toEqual([{ repos: null }]);
  });

  it("confier relit l'agent juste avant de partir : une pause tombée pendant son dossier ne lance rien", async () => {
    const { titulaire, agent } = await avecAgent("etat-confier-dossier@exemple.fr");
    const r = await vrai(titulaire, async (m) => {
      const d = (await delegation(m))!;
      const lire = m.d.bind(m);
      m.d = async (c: string, ou: string) => {
        if (ou === "agents:prenom") m.sql("UPDATE agents SET pause = 1 WHERE id = ?", agent);
        return lire(c, ou);
      };
      try {
        return await d.executer({ type: "outil", id: "toolu_y", nom: "confier", entree: { agent, demande: "Bonjour." } }, { id: crypto.randomUUID(), origine: "titulaire", gamme: "standard", cout: 1, systeme: "s", outils: [], nouveaux: [] }, { aLu: false, aLuTiers: false });
      } finally {
        delete (m as { d?: unknown }).d;
      }
    });
    expect(JSON.stringify(r)).toContain("Invalid: give one of the agents and the request.");
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches WHERE agent = ?", agent)).toEqual([{ n: 0 }]);
  });
});

describe("ce qui attend l'accord d'un agent au repos est gelé : ni la proposition ni la reprise n'échoient (relecture de M1)", () => {
  const mail = (sujet: string) => ["envoyer_mail", { a: "paul (at) ailleurs.fr", sujet, corps: "Bonjour Paul." }];
  const proposition = async (titulaire: string, id: number) => (await lignes(titulaire, "SELECT etat, expire_le FROM a_valider WHERE id = ?", id))[0];
  /** L'échéance « expiration » de cette proposition, rendue due, puis l'alarme. */
  const echoir = async (titulaire: string, id: number) => {
    await lignes(titulaire, "UPDATE echeances SET quand = 0 WHERE genre = 'expiration' AND json_extract(donnees, '$.id') = ?", id);
    await runDurableObjectAlarm(await instance(titulaire));
  };
  const purgerA = (titulaire: string, quand: number) => vrai(titulaire, async (m) => (await import("../src/titulaire/reprise")).purger(m, quand));

  for (const [repos, reprendre] of [[{ pause: true }, { pause: false }], [{ archive: true }, { archive: false }]] as const)
    it(`${"pause" in repos ? "en pause" : "archivé"} au-delà du délai : elles survivent à l'échéance et à la nuit ; repris, un délai neuf, le « oui » passe, puis la règle revient`, async () => {
      const { jeton, titulaire, agent } = await avecAgent(`etat-gel-${"pause" in repos ? "pause" : "archive"}@exemple.fr`, "Margaux", true);
      const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([mail("Un"), mail("Deux"), mail("Trois")]) })).corps as Json;
      const [a, b, c] = (r.actions as Json[]).map((x) => x.aValider as number);
      const tache = await racineDe(titulaire, agent);
      expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "attend" }]);
      const reste = (await proposition(titulaire, a)).expire_le - Date.now();
      await etat(jeton, agent, repos);
      // Leur échéance passe, la nuit passe trois jours plus tard : rien n'échoit.
      await echoir(titulaire, a);
      await echoir(titulaire, b);
      await purgerA(titulaire, Date.now() + 3 * 86_400_000);
      expect((await proposition(titulaire, a)).etat).toBe("en_attente");
      expect((await proposition(titulaire, b)).etat).toBe("en_attente");
      expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "attend" }]);
      // « non » passe pendant le repos ; close, elle retrouve une échéance réelle (la purge des closes la verra).
      expect((await appel(`/a-valider/${c}`, jeton, { decision: "non" })).statut).toBe(200);
      expect((await proposition(titulaire, c)).expire_le).toBeLessThanOrEqual(Date.now());
      // Repris : ce qui restait repart de maintenant, l'échéance reposée ; le « oui » passe.
      const avant = Date.now();
      await etat(jeton, agent, reprendre);
      for (const id of [a, b]) {
        const { expire_le } = await proposition(titulaire, id);
        expect(expire_le).toBeGreaterThanOrEqual(avant + reste - 60_000);
        expect(expire_le).toBeLessThanOrEqual(Date.now() + reste + 60_000);
        expect(await lignes(titulaire, "SELECT quand FROM echeances WHERE genre = 'expiration' AND json_extract(donnees, '$.id') = ?", id)).toEqual([{ quand: expire_le }]);
      }
      const [{ expire_le: repriseLe }] = await lignes(titulaire, "SELECT expire_le FROM reprises WHERE tache = ?", tache);
      expect(repriseLe).toBeLessThan(Date.now() + 30 * 86_400_000);
      expect((await appel(`/a-valider/${a}`, jeton, { decision: "oui" })).statut).toBe(200);
      // Le délai neuf écoulé : l'expiration normale revient.
      await echoir(titulaire, b);
      expect((await proposition(titulaire, b)).etat).toBe("expire");
      await purgerA(titulaire, Date.now() + 60 * 86_400_000);
      expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).not.toEqual([{ etat: "attend" }]);
    });

  it("une reprise close pendant le repos de son agent garde sa naissance pour la purge des closes", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-gel-purge@exemple.fr", "Margaux", true);
    await appel(`/agents/${agent}/messages`, jeton, { texte: suite([mail("Un")]) });
    const tache = await racineDe(titulaire, agent);
    await etat(jeton, agent, { pause: true });
    await lignes(titulaire, "UPDATE reprises SET etat = 'abandonnee' WHERE tache = ?", tache);
    await purgerA(titulaire, Date.now() + 31 * 86_400_000);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises WHERE tache = ?", tache)).toEqual([{ n: 0 }]);
  });
});

describe("la reprise du clone qui attend la proposition d'un agent au repos est gelée avec elle (relecture de M1)", () => {
  const GEL = Date.UTC(2200, 0, 1);
  const purgerA = (titulaire: string, quand: number) => vrai(titulaire, async (m) => (await import("../src/titulaire/reprise")).purger(m, quand));
  const repriseDuClone = async (titulaire: string) =>
    (await lignes(titulaire, "SELECT r.tache, r.etat, r.expire_le FROM reprises r JOIN taches t ON t.id = r.tache WHERE t.agent IS NULL AND t.trace = t.id"))[0];
  /** Le clone confie un mail à l'agent : la proposition est de l'agent, la reprise du clone l'attend. */
  const confiee = async (courriel: string) => {
    const t = await avecAgent(courriel, "Margaux", true);
    const r = await lancer(t.jeton, 1, suite([["confier", { agent: t.agent, demande: suite([["envoyer_mail", PAUL]]) }]]));
    expect(r.statut).toBe(200);
    const [{ id }] = await lignes(t.titulaire, "SELECT v.id FROM a_valider v JOIN taches t ON t.id = v.tache WHERE t.agent = ? AND v.etat = 'en_attente'", t.agent);
    const avant = await repriseDuClone(t.titulaire);
    expect(avant?.etat).toBe("attend");
    return { ...t, proposition: id as number, avant };
  };

  it("en pause au-delà du délai de la reprise et après la nuit : elle reste, avec son reste ; repris, le « oui » la relance", async () => {
    const { jeton, titulaire, agent, proposition, avant } = await confiee("etat-gel-clone@exemple.fr");
    const reste = (avant.expire_le as number) - Date.now();
    await etat(jeton, agent, { pause: true });
    expect((await repriseDuClone(titulaire)).expire_le).toBeGreaterThanOrEqual(GEL);
    await purgerA(titulaire, Date.now() + 3 * 86_400_000);
    expect((await repriseDuClone(titulaire)).etat).toBe("attend");
    const debut = Date.now();
    await etat(jeton, agent, { pause: false });
    const apres = await repriseDuClone(titulaire);
    expect(apres.etat).toBe("attend");
    expect(apres.expire_le).toBeGreaterThanOrEqual(debut + reste - 60_000);
    expect(apres.expire_le).toBeLessThanOrEqual(Date.now() + reste + 60_000);
    expect((await appel(`/a-valider/${proposition}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect((await repriseDuClone(titulaire)).etat).not.toBe("attend");
  });

  it("un « non » pendant le repos rend à la reprise du clone un délai réel", async () => {
    const { jeton, titulaire, agent, proposition } = await confiee("etat-gel-clone-non@exemple.fr");
    await etat(jeton, agent, { pause: true });
    expect((await repriseDuClone(titulaire)).expire_le).toBeGreaterThanOrEqual(GEL);
    expect((await appel(`/a-valider/${proposition}`, jeton, { decision: "non" })).statut).toBe(200);
    expect((await repriseDuClone(titulaire)).expire_le).toBeLessThan(Date.now() + 30 * 86_400_000);
  });

  it("une reprise qui attend aussi une question n'est pas gelée, ni quand elle est figée après la pause", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-gel-clone-question@exemple.fr", "Margaux", true);
    await retenir("zz-gel-q", 'waiting_approval\\"');
    const p = lancer(jeton, 1, suite([["confier", { agent, demande: suite([["envoyer_mail", PAUL]]) }], ["demander_choix", { ...Q1, question: "zz-gel-q ?" }]]));
    await attendreRetenue();
    expect((await etat(jeton, agent, { pause: true })).statut).toBe(200);
    await relacher();
    expect((await p).statut).toBe(200);
    const r = await repriseDuClone(titulaire);
    expect(r?.etat).toBe("attend");
    expect(r.expire_le).toBeLessThan(GEL);
    // Mise en pause une seconde fois : la question attend toujours, la reprise n'est pas gelée.
    await etat(jeton, agent, { pause: false });
    await etat(jeton, agent, { pause: true });
    expect((await repriseDuClone(titulaire)).expire_le).toBeLessThan(GEL);
  });

  for (const ordre of ["avant", "pendant"] as const)
    it(`le « oui » sur la proposition du clone ${ordre} la pause : il ne reste que la proposition gelée, la reprise est gelée ; repris, le « oui » la relance`, async () => {
      const { jeton, titulaire, agent } = await avecAgent(`etat-gel-mixte-${ordre}@exemple.fr`, "Margaux", true);
      expect((await lancer(jeton, 1, suite([["confier", { agent, demande: suite([["envoyer_mail", PAUL]]) }], ["envoyer_mail", { ...PAUL, sujet: "Du clone" }]]))).statut).toBe(200);
      const props = await lignes(titulaire, "SELECT v.id, t.agent FROM a_valider v JOIN taches t ON t.id = v.tache WHERE v.etat = 'en_attente' ORDER BY v.id");
      const duClone = props.find((x) => x.agent === null)!.id as number;
      const delAgent = props.find((x) => x.agent === agent)!.id as number;
      expect((await repriseDuClone(titulaire)).etat).toBe("attend");
      if (ordre === "avant") expect((await appel(`/a-valider/${duClone}`, jeton, { decision: "oui" })).statut).toBe(200);
      await etat(jeton, agent, { pause: true });
      if (ordre === "pendant") expect((await appel(`/a-valider/${duClone}`, jeton, { decision: "oui" })).statut).toBe(200);
      const gelee = await repriseDuClone(titulaire);
      expect(gelee.etat).toBe("attend");
      expect(gelee.expire_le).toBeGreaterThanOrEqual(GEL);
      await purgerA(titulaire, Date.now() + 3 * 86_400_000);
      expect((await repriseDuClone(titulaire)).etat).toBe("attend");
      await etat(jeton, agent, { pause: false });
      expect((await repriseDuClone(titulaire)).expire_le).toBeLessThan(GEL);
      expect((await appel(`/a-valider/${delAgent}`, jeton, { decision: "oui" })).statut).toBe(200);
      expect((await repriseDuClone(titulaire)).etat).not.toBe("attend");
    });

  it("une connexion faite pendant la pause, la dernière chose attendue avec la proposition gelée : la reprise est gelée ; repris, le « oui » la relance", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-gel-connexion@exemple.fr", "Margaux", true);
    expect((await lancer(jeton, 1, suite([["confier", { agent, demande: suite([["envoyer_mail", PAUL]]) }], ["proposer_connexion", { service: "essai" }]]))).statut).toBe(200);
    const [{ id }] = await lignes(titulaire, "SELECT v.id FROM a_valider v JOIN taches t ON t.id = v.tache WHERE t.agent = ? AND v.etat = 'en_attente'", agent);
    expect((await repriseDuClone(titulaire)).etat).toBe("attend");
    await etat(jeton, agent, { pause: true });
    // Le service encore attendu : la reprise n'est pas gelée.
    expect((await repriseDuClone(titulaire)).expire_le).toBeLessThan(GEL);
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    const gelee = await repriseDuClone(titulaire);
    expect(gelee.etat).toBe("attend");
    expect(gelee.expire_le).toBeGreaterThanOrEqual(GEL);
    await purgerA(titulaire, Date.now() + 3 * 86_400_000);
    expect((await repriseDuClone(titulaire)).etat).toBe("attend");
    await etat(jeton, agent, { pause: false });
    expect((await repriseDuClone(titulaire)).expire_le).toBeLessThan(GEL);
    expect((await appel(`/a-valider/${id}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect((await repriseDuClone(titulaire)).etat).not.toBe("attend");
  });

  it("figée pendant que la pause se pose (ses chiffrements) : la reprise qui n'attend que la proposition gelée est gelée", async () => {
    const { titulaire, agent } = await avecAgent("etat-gel-figer@exemple.fr", "Margaux", true);
    const vu = await runInDurableObject(await instance(titulaire), async (o) => {
      const inst = o as unknown as { m: VraiMagasin; message(t: string): Promise<Json>; etatAgent(id: number, c: Json): Promise<unknown> };
      const m = inst.m;
      const chiffrer = m.c.bind(m);
      let pause: Promise<unknown> | undefined;
      m.c = async (x: string, ou: string) => {
        // Ce que la reprise du clone attend, chiffré juste avant d'être écrit : la pause tombe pendant.
        if (ou.startsWith("reprises:attend:") && !pause) pause = inst.etatAgent(agent, { pause: true });
        return chiffrer(x, ou);
      };
      try {
        await inst.message(suite([["confier", { agent, demande: suite([["envoyer_mail", PAUL]]) }]]));
        await pause;
        return !!pause;
      } finally {
        delete (m as { c?: unknown }).c;
      }
    });
    expect(vu).toBe(true);
    const r = await repriseDuClone(titulaire);
    expect(r.etat).toBe("attend");
    expect(r.expire_le).toBeGreaterThanOrEqual(GEL);
    await purgerA(titulaire, Date.now() + 3 * 86_400_000);
    expect((await repriseDuClone(titulaire)).etat).toBe("attend");
  });
});
