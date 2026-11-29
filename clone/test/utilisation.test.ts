// La page Utilisation (docs/clone-agent/25) : chaque tâche garde les applications dont elle s'est vraiment servie, et
// GET /utilisation rend les crédits de la période, jour par jour, par application et par agent. Des identifiants et des
// nombres seulement.

import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { rediger } from "../src/titulaire/premier";
import { INDEX, MIGRATIONS, VERSION_SCHEMA } from "../src/titulaire/schema";
import { bornes, noterService, partager, utilisation } from "../src/titulaire/utilisation";
import { appel, brancherBoite, dans as dansBrut, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

/** Le magasin de l'instance, avec ses vrais types. */
const dans = <T>(titulaire: string, f: (m: Magasin) => Promise<T>) => dansBrut(titulaire, (m) => f(m as unknown as Magasin));

const message = async (jeton: string, texte: string) => (await appel("/messages", jeton, { texte })).corps as Json;
const outil = async (jeton: string, nom: string, entree: unknown) => (await message(jeton, `OUTIL ${nom} ${JSON.stringify(entree)}`)).actions as Json[];
/** Les applications de chaque tâche, de la plus ancienne à la plus récente ; null pour une tâche d'avant le suivi. */
const servicesDes = (titulaire: string) =>
  dans(titulaire, async (m) =>
    m.sql<{ services: string | null }>("SELECT services FROM taches ORDER BY cree_le, rowid").map((t) => (t.services === null ? null : (JSON.parse(t.services) as string[]))),
  );

/** Une tâche posée telle quelle : ses crédits, son instant, ses applications (null : une tâche d'avant le suivi). */
const poserTache = (m: Magasin, id: string, credits: number, le: number, services: string[] | null = []) =>
  m.sql(
    "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, services) VALUES (?, 'titulaire', 'standard', 'finie', ?, ?, ?)",
    id,
    credits,
    le,
    services === null ? null : JSON.stringify(services),
  );

/** La période en cours (le mois calendaire, en UTC), et un jour de ce mois à midi. */
const periode = () => new Date().toISOString().slice(0, 7);
const midi = (jour: number) => Date.UTC(Number(periode().slice(0, 4)), Number(periode().slice(5, 7)) - 1, jour, 12);

/** Le temps arrêté à un instant : seule la date est simulée, pour fixer la période de la jauge. */
const arreterA = (instant: number) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
};

beforeEach(viderJournaux);
afterEach(() => {
  vi.useRealTimers();
});

describe("ce que chaque tâche a utilisé", () => {
  it("une lecture de mails est rangée sous la boîte branchée, une simple réponse sous Conversations", async () => {
    const { jeton, titulaire } = await inscrire("util-boite@exemple.fr");
    await brancherBoite(jeton, "camille");
    const [a] = await outil(jeton, "chercher_mails", { requete: "devis" });
    expect(a).toMatchObject({ outil: "chercher_mails", decision: "lu" });
    expect((await message(jeton, "Bonjour.")).credits).toBe(1);
    // Une tâche naît avec sa liste, même vide.
    expect(await servicesDes(titulaire)).toEqual([["gmail"], []]);

    const u = (await appel("/utilisation", jeton)).corps as Json;
    expect(u.jauge).toMatchObject({ inclus: 25, utilises: 2 });
    expect(u.services).toEqual([
      { id: "conversation", nom: "Conversations", credits: 1 },
      { id: "gmail", nom: "Gmail", credits: 1 },
    ]);
    expect(u.jours).toHaveLength(1);
    expect(u.jours[0]).toMatchObject({ credits: 2, services: { gmail: 1, conversation: 1 }, agents: { clone: 2 } });
    expect(u.jours[0].jour).toBe(u.periode.aujourdhui);
    expect(u.agents).toEqual([{ id: "clone", nom: expect.any(String), credits: 2 }]);
  });

  it("un outil tiers est rangé sous son service, avec son nom ; ouvrir le service sans s'en servir ne note rien", async () => {
    const { jeton, titulaire } = await inscrire("util-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    const [o] = await outil(jeton, "ouvrir_service", { service: "essai" });
    expect(o).toBeUndefined();
    const [a] = await outil(jeton, "t_essai__lire_notes", { requete: "pain" });
    expect(a).toMatchObject({ outil: "t_essai__lire_notes", decision: "lu" });
    expect(await servicesDes(titulaire)).toEqual([[], ["essai"]]);
    const u = (await appel("/utilisation", jeton)).corps as Json;
    const nom = await dans(titulaire, async (m) => m.sql<{ nom: string }>("SELECT nom FROM serveurs WHERE id = 'essai'")[0].nom);
    expect(u.services).toEqual([
      { id: "conversation", nom: "Conversations", credits: 1 },
      { id: "essai", nom, credits: 1 },
    ]);
  });

  it("une action proposée note son application ; un échec, une observation ou un refus ne notent rien", async () => {
    const { jeton, titulaire } = await inscrire("util-noter@exemple.fr");
    await brancherBoite(jeton, "camille");
    // L'agenda n'est pas branché : l'appel échoue, rien n'est noté.
    const [agenda] = await outil(jeton, "voir_agenda", { du: "2026-11-24T00:00:00Z", au: "2026-12-05T00:00:00Z" });
    expect(agenda).toMatchObject({ decision: "refuser", raison: "échec" });
    // Un envoi attend l'accord du titulaire : la boîte a servi à le préparer.
    const [envoi] = await outil(jeton, "envoyer_mail", { a: "paul@exemple.fr", sujet: "Devis", corps: "Bonjour Paul, voici le devis." });
    expect(envoi.decision).toBe("proposer");
    // Une entrée incomplète : l'outil n'est pas appelé.
    const [incomplet] = await outil(jeton, "envoyer_mail", { sujet: "Sans destinataire" });
    expect(incomplet).toMatchObject({ decision: "refuser", raison: "entrée incomplète" });
    // Le clone en pause observe une lecture tierce sans la faire.
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    await dans(titulaire, async (m) => m.poser("pause", "1"));
    const [pause] = await outil(jeton, "t_essai__lire_notes", { requete: "pain" });
    expect(pause.decision).toBe("observer");
    expect(await servicesDes(titulaire)).toEqual([[], ["gmail"], [], []]);
  });

  it("une application n'est notée qu'une fois par tâche, dix au plus", async () => {
    const { titulaire } = await inscrire("util-dix@exemple.fr");
    await dans(titulaire, async (m) => {
      poserTache(m, "t-noter", 1, Date.now());
      noterService(m, "t-noter", "gmail");
      noterService(m, "t-noter", "gmail");
      noterService(m, "t-noter", "pas un identifiant !");
      for (let i = 0; i < 12; i++) noterService(m, "t-noter", `c-app${i}`);
      noterService(m, "inconnue", "gmail");
      const l = JSON.parse(m.sql<{ services: string }>("SELECT services FROM taches WHERE id = 't-noter'")[0].services) as string[];
      expect(l).toHaveLength(10);
      expect(l.slice(0, 2)).toEqual(["gmail", "c-app0"]);
      expect(m.sql("SELECT 1 FROM taches WHERE id = 'inconnue'")).toHaveLength(0);
    });
  });

  it("un brouillon compte pour la boîte dont vient son mail", async () => {
    const { jeton, titulaire } = await inscrire("util-brouillon@exemple.fr");
    await brancherBoite(jeton, "camille");
    const texte = await dans(titulaire, async (m) => rediger(m, { de: "paul@exemple.fr", sujet: "Devis", corps: "Bonjour, pouvez-vous m'envoyer le devis ?" }, 1));
    expect(texte).toBeTruthy();
    expect(await servicesDes(titulaire)).toEqual([["gmail"]]);
  });
});

describe("la lecture de la période", () => {
  it("les crédits d'une tâche à plusieurs applications se partagent ; une tâche d'avant le suivi n'a pas d'application", async () => {
    const { titulaire } = await inscrire("util-partage@exemple.fr");
    const u = await dans(titulaire, async (m) => {
      poserTache(m, "a", 2, midi(3), ["gmail", "google_agenda"]);
      poserTache(m, "b", 1, midi(3), ["gmail"]);
      poserTache(m, "c", 5, midi(4));
      // Une tâche gratuite ou remboursée ne compte pas ; une tâche d'une autre période non plus.
      poserTache(m, "d", 0, midi(4), ["gmail"]);
      poserTache(m, "e", 3, midi(1) - 2 * 86_400_000, ["gmail"]);
      // D'avant le suivi : dans les crédits de son jour et pour l'agent, pour aucune application.
      poserTache(m, "f", 4, midi(5), null);
      return utilisation(m);
    });
    expect(u.jours).toEqual([
      { jour: `${periode()}-03`, credits: 3, services: { gmail: 2, google_agenda: 1 }, agents: { clone: 3 } },
      { jour: `${periode()}-04`, credits: 5, services: { conversation: 5 }, agents: { clone: 5 } },
      { jour: `${periode()}-05`, credits: 4, services: {}, agents: { clone: 4 } },
    ]);
    expect(u.services.map((s) => [s.id, s.nom, s.credits])).toEqual([
      ["conversation", "Conversations", 5],
      ["gmail", "Gmail", 2],
      ["google_agenda", "Agenda Google", 1],
    ]);
    expect(u.agents).toEqual([{ id: "clone", nom: expect.any(String), credits: 12 }]);
  });

  it("à parts égales, l'arrondi va tantôt à l'une, tantôt à l'autre ; le total d'une application est la somme de ses jours", async () => {
    const { titulaire } = await inscrire("util-egales@exemple.fr");
    const u = await dans(titulaire, async (m) => {
      // Une tâche d'un crédit par jour, sur Gmail et Slack : avant, Slack (« c- » avant « g ») prenait tout.
      for (let j = 1; j <= 28; j++) poserTache(m, `t${j}`, 1, midi(j), ["gmail", "c-slack"]);
      return utilisation(m);
    });
    const total = (id: string) => u.services.find((s) => s.id === id)?.credits ?? 0;
    expect(total("gmail") + total("c-slack")).toBe(28);
    expect(Math.min(total("gmail"), total("c-slack"))).toBeGreaterThanOrEqual(3);
    for (const s of u.services) expect(u.jours.reduce((a, j) => a + (j.services[s.id] ?? 0), 0)).toBe(s.credits);
  });

  it("partager rend toujours le total, sans part nulle ; à restes égaux, l'ordre change avec la graine", () => {
    let a = 0;
    for (let j = 1; j <= 30; j++) {
      const r = partager(1, new Map([["a", 0.5], ["b", 0.5]]), `2026-11-${String(j).padStart(2, "0")}`);
      expect(Object.values(r)).toEqual([1]);
      if (r.a) a++;
    }
    expect(Math.min(a, 30 - a)).toBeGreaterThanOrEqual(10);
    const r = partager(2, new Map([["a", 2 / 3], ["b", 2 / 3], ["c", 2 / 3]]), "2026-11-03");
    expect(Object.values(r)).toEqual([1, 1]);
    expect(partager(3, new Map([["a", 1 + 2 / 3], ["b", 2 / 3], ["c", 2 / 3]]), "x").a).toBeGreaterThanOrEqual(1);
    expect(Object.values(partager(7, new Map([["a", 3.5], ["b", 3.5]]), "x")).sort()).toEqual([3, 4]);
    expect(partager(0, new Map([["a", 0]]))).toEqual({});
  });

  it("les jours sont ceux du fuseau du titulaire ; une tâche au bord compte au jour le plus proche de la période", async () => {
    const { titulaire } = await inscrire("util-fuseau@exemple.fr");
    // Février 2027, à New York (UTC-5).
    arreterA(Date.UTC(2027, 1, 10, 12));
    const u = await dans(titulaire, async (m) => {
      m.poserConfig({ ...m.config(), fuseau: "America/New_York" });
      // Le premier du mois à 2 h en UTC : la veille à New York, comptée au premier jour de la période.
      poserTache(m, "bord-debut", 1, Date.UTC(2027, 1, 1, 2), ["gmail"]);
      // Le 3 à 2 h en UTC : le 2 à New York.
      poserTache(m, "veille", 1, Date.UTC(2027, 1, 3, 2), ["gmail"]);
      return utilisation(m, Date.UTC(2027, 1, 28, 23));
    });
    expect(u.jours.map((j) => j.jour)).toEqual(["2027-02-01", "2027-02-02"]);
    expect(u.periode).toEqual({ debut: "2027-02-01", fin: "2027-02-28", renouvellement: "2027-03-01", aujourdhui: "2027-02-28" });
  });

  it("à l'est de UTC, le bord de fin d'année : la tâche et aujourd'hui ramenés au dernier jour", async () => {
    const { titulaire } = await inscrire("util-tokyo@exemple.fr");
    // Décembre 2027, à Tokyo (UTC+9) : le 31 à 20 h en UTC, c'est déjà le 1er janvier là-bas.
    arreterA(Date.UTC(2027, 11, 15, 12));
    const u = await dans(titulaire, async (m) => {
      m.poserConfig({ ...m.config(), fuseau: "Asia/Tokyo" });
      poserTache(m, "bord-fin", 2, Date.UTC(2027, 11, 31, 20), ["gmail"]);
      return utilisation(m, Date.UTC(2027, 11, 31, 22));
    });
    expect(u.jours).toEqual([{ jour: "2027-12-31", credits: 2, services: { gmail: 2 }, agents: { clone: 2 } }]);
    expect(u.periode).toEqual({ debut: "2027-12-01", fin: "2027-12-31", renouvellement: "2028-01-01", aujourdhui: "2027-12-31" });
  });

  it("les bornes : le mois calendaire, l'anniversaire d'un abonné (PR #202), une clé illisible", () => {
    expect(bornes("2026-11")).toEqual({ debut: Date.UTC(2026, 10, 1), fin: Date.UTC(2026, 11, 1) });
    expect(bornes("2026-12")).toEqual({ debut: Date.UTC(2026, 11, 1), fin: Date.UTC(2027, 0, 1) });
    // Un premier paiement le 31 janvier à 9 h : la période de février va du 28 février au 31 mars, à 9 h.
    const debut = Date.UTC(2026, 0, 31, 9);
    expect(bornes("2026-02-28", debut)).toEqual({ debut: Date.UTC(2026, 1, 28, 9), fin: Date.UTC(2026, 2, 31, 9) });
    expect(bornes("2026-12-31", debut)).toEqual({ debut: Date.UTC(2026, 11, 31, 9), fin: Date.UTC(2027, 0, 31, 9) });
    // Sans l'instant du premier paiement : minuit, le jour de la clé.
    expect(bornes("2026-11-28")).toEqual({ debut: Date.UTC(2026, 10, 28), fin: Date.UTC(2026, 11, 28) });
    for (const x of ["", "2026", "2026-13", "2026-00", "2026-11-32", "periode-passee"]) expect(bornes(x)).toBeNull();
  });

  it("les noms et les logos : les comptes directs, un service branché, un service du catalogue et une application de Composio retirés", async () => {
    const { titulaire } = await inscrire("util-noms@exemple.fr");
    const u = await dans(titulaire, async (m) => {
      const maintenant = Date.now();
      m.sql(
        "INSERT INTO serveurs (id, nom, url, etat, empreinte, outils, cree_le, maj_le) VALUES ('notion', 'Notion', 'https://mcp.notion.com/mcp', 'actif', 'x', '[]', ?, ?)",
        maintenant,
        maintenant,
      );
      poserTache(m, "n", 4, midi(2), ["notion"]);
      poserTache(m, "s", 3, midi(2), ["c-google_sheets"]);
      poserTache(m, "k", 2, midi(2), ["clickup"]);
      poserTache(m, "o", 1, midi(2), ["outlook_agenda"]);
      return utilisation(m);
    });
    expect(u.services).toEqual([
      { id: "notion", nom: "Notion", credits: 4, logo: "https://logos.composio.dev/api/notion" },
      { id: "c-google_sheets", nom: "Google Sheets", credits: 3, logo: "https://logos.composio.dev/api/google_sheets" },
      { id: "clickup", nom: "ClickUp", credits: 2, logo: "https://logos.composio.dev/api/clickup" },
      { id: "outlook_agenda", nom: "Agenda Outlook", credits: 1 },
    ]);
  });

  it("une période sans tâche : la jauge et les jours, ni service ni agent", async () => {
    const { jeton } = await inscrire("util-vide@exemple.fr");
    const u = (await appel("/utilisation", jeton)).corps as Json;
    expect(u).toEqual({
      periode: { debut: `${periode()}-01`, fin: expect.any(String), renouvellement: expect.any(String), aujourdhui: expect.any(String) },
      jauge: { inclus: 25, recharges: 0, offerts: 0, utilises: 0, reste: 25 },
      jours: [],
      services: [],
      agents: [],
    });
  });

  it("sans session, rien", async () => {
    expect((await appel("/utilisation")).statut).toBe(401);
  });
});

describe("le schéma et l'export", () => {
  it("une instance née en version 15 : ses tâches d'avant restent sans application, les suivantes naissent avec leur liste", async () => {
    const { jeton, titulaire } = await inscrire("util-migration@exemple.fr");
    expect(VERSION_SCHEMA).toBeGreaterThanOrEqual(16);
    expect(MIGRATIONS[16]).toEqual(["ALTER TABLE taches ADD COLUMN services TEXT"]);
    await dans(titulaire, async (m) => {
      m.sql("DROP INDEX IF EXISTS taches_cree_le");
      m.sql("ALTER TABLE taches DROP COLUMN services");
      m.sql("UPDATE reglages SET valeur = '15' WHERE cle = 'schema'");
      m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le) VALUES ('avant', 'titulaire', 'standard', 'finie', 2, ?)", Date.now() - 1000);
    });
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      // Comme au réveil de l'instance : les migrations, puis les index.
      (o as unknown as { migrer(): void }).migrer();
      e.storage.sql.exec(INDEX);
      const colonnes = e.storage.sql.exec("SELECT name FROM pragma_table_info('taches')").toArray().map((c) => c.name);
      expect(colonnes).toContain("services");
      expect(e.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'taches_cree_le'").toArray()).toHaveLength(1);
      expect(e.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'schema'").one().valeur).toBe(String(VERSION_SCHEMA));
    });
    expect((await message(jeton, "Bonjour.")).credits).toBe(1);
    expect(await servicesDes(titulaire)).toEqual([null, []]);
    const u = (await appel("/utilisation", jeton)).corps as Json;
    expect(u.jours).toEqual([{ jour: u.periode.aujourdhui, credits: 3, services: { conversation: 1 }, agents: { clone: 3 } }]);
    expect(u.services).toEqual([{ id: "conversation", nom: "Conversations", credits: 1 }]);
    expect(u.agents).toEqual([{ id: "clone", nom: expect.any(String), credits: 3 }]);
  });

  it("l'export rend les applications de chaque tâche", async () => {
    const { jeton } = await inscrire("util-export@exemple.fr");
    await brancherBoite(jeton, "camille");
    await outil(jeton, "chercher_mails", { requete: "devis" });
    const x = (await appel("/export", jeton)).corps as Json;
    expect(x.taches.map((t: Json) => t.services)).toEqual([["gmail"]]);
  });
});
