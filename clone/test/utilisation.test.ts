// La page Utilisation (docs/clone-agent/25) : chaque tâche garde les applications qu'elle a utilisées, et GET /utilisation
// rend les crédits de la période, jour par jour, par application et par agent. Des identifiants et des nombres seulement.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { MIGRATIONS, VERSION_SCHEMA } from "../src/titulaire/schema";
import { bornes, jourDans, noterService, partager, utilisation } from "../src/titulaire/utilisation";
import { appel, brancherBoite, dans as dansBrut, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

/** Le magasin de l'instance, avec ses vrais types. */
const dans = <T>(titulaire: string, f: (m: Magasin) => Promise<T>) => dansBrut(titulaire, (m) => f(m as unknown as Magasin));

const message = async (jeton: string, texte: string) => (await appel("/messages", jeton, { texte })).corps as Json;
const outil = async (jeton: string, nom: string, entree: unknown) => (await message(jeton, `OUTIL ${nom} ${JSON.stringify(entree)}`)).actions as Json[];
const servicesDes = (titulaire: string) =>
  dans(titulaire, async (m) => m.sql<{ services: string | null }>("SELECT services FROM taches ORDER BY cree_le").map((t) => (t.services ? JSON.parse(t.services) : [])));

/** Une tâche posée telle quelle : ses crédits, son instant, ses applications. */
const poserTache = (m: Magasin, id: string, credits: number, le: number, services?: string[]) =>
  m.sql(
    "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, services) VALUES (?, 'titulaire', 'standard', 'finie', ?, ?, ?)",
    id,
    credits,
    le,
    services ? JSON.stringify(services) : null,
  );

/** Le premier instant de la période en cours (le mois calendaire, en UTC), et un jour de ce mois à midi. */
const periode = () => new Date().toISOString().slice(0, 7);
const midi = (jour: number) => Date.UTC(Number(periode().slice(0, 4)), Number(periode().slice(5, 7)) - 1, jour, 12);

beforeEach(viderJournaux);

describe("ce que chaque tâche a utilisé", () => {
  it("une lecture de mails est rangée sous la boîte branchée, une simple réponse sous Conversations", async () => {
    const { jeton, titulaire } = await inscrire("util-boite@exemple.fr");
    await brancherBoite(jeton, "camille");
    const [a] = await outil(jeton, "chercher_mails", { requete: "devis" });
    expect(a).toMatchObject({ outil: "chercher_mails", decision: "lu" });
    expect((await message(jeton, "Bonjour.")).credits).toBe(1);
    expect(await servicesDes(titulaire)).toEqual([["gmail"], []]);

    const u = (await appel("/utilisation", jeton)).corps as Json;
    expect(u.jauge).toMatchObject({ inclus: 25, utilises: 2 });
    expect(u.services).toEqual([
      { id: "conversation", nom: "Conversations", credits: 1 },
      { id: "gmail", nom: "Gmail", credits: 1 },
    ]);
    expect(u.jours).toHaveLength(1);
    expect(u.jours[0]).toMatchObject({ credits: 2, services: { gmail: 1, conversation: 1 } });
    expect(u.jours[0].jour).toBe(u.periode.aujourdhui);
    expect(u.agents).toEqual([{ id: "clone", nom: expect.any(String), credits: 2 }]);
  });

  it("un outil tiers est rangé sous son service, avec son nom", async () => {
    const { jeton, titulaire } = await inscrire("util-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    const [a] = await outil(jeton, "t_essai__lire_notes", { requete: "pain" });
    expect(a).toMatchObject({ outil: "t_essai__lire_notes", decision: "lu" });
    expect(await servicesDes(titulaire)).toEqual([["essai"]]);
    const u = (await appel("/utilisation", jeton)).corps as Json;
    const nom = await dans(titulaire, async (m) => m.sql<{ nom: string }>("SELECT nom FROM serveurs WHERE id = 'essai'")[0].nom);
    expect(u.services).toEqual([{ id: "essai", nom, credits: 1 }]);
  });

  it("une tâche refusée avant tout appel ne note rien ; une application n'est notée qu'une fois, dix au plus", async () => {
    const { jeton, titulaire } = await inscrire("util-noter@exemple.fr");
    // Une entrée incomplète : l'outil n'est pas appelé.
    const [a] = await outil(jeton, "envoyer_mail", { sujet: "Sans destinataire" });
    expect(a.decision).toBe("refuser");
    expect(await servicesDes(titulaire)).toEqual([[]]);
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
});

describe("la lecture de la période", () => {
  it("les crédits d'une tâche à plusieurs applications se partagent, les arrondis aux plus grands restes", async () => {
    const { titulaire } = await inscrire("util-partage@exemple.fr");
    const u = await dans(titulaire, async (m) => {
      poserTache(m, "a", 2, midi(3), ["gmail", "google_agenda", "c-slack"]);
      poserTache(m, "b", 1, midi(3), ["gmail"]);
      poserTache(m, "c", 5, midi(4));
      // Une tâche gratuite ou remboursée ne compte pas ; une tâche d'une autre période non plus.
      poserTache(m, "d", 0, midi(4), ["gmail"]);
      poserTache(m, "e", 3, bornes(periode()).debut - 1, ["gmail"]);
      return utilisation(m);
    });
    // Le 3 : Gmail 1 + 2/3, l'agenda et Slack 2/3 chacun ; à restes égaux, la plus grande part, puis l'identifiant.
    expect(u.jours).toEqual([
      { jour: `${periode()}-03`, credits: 3, services: { gmail: 2, "c-slack": 1 } },
      { jour: `${periode()}-04`, credits: 5, services: { conversation: 5 } },
    ]);
    expect(u.services.map((s) => [s.id, s.nom, s.credits])).toEqual([
      ["conversation", "Conversations", 5],
      ["gmail", "Gmail", 2],
      ["c-slack", "Slack", 1],
    ]);
    expect(u.agents).toEqual([{ id: "clone", nom: expect.any(String), credits: 8 }]);
  });

  it("partager rend toujours le total, sans part nulle", () => {
    expect(partager(2, new Map([["a", 2 / 3], ["b", 2 / 3], ["c", 2 / 3]]))).toEqual({ a: 1, b: 1 });
    expect(partager(7, new Map([["a", 3.5], ["b", 3.5]]))).toEqual({ a: 4, b: 3 });
    expect(partager(0, new Map([["a", 0]]))).toEqual({});
  });

  it("les jours sont ceux du fuseau du titulaire ; une tâche au bord compte au jour du mois le plus proche", async () => {
    const { titulaire } = await inscrire("util-fuseau@exemple.fr");
    const { debut, fin } = bornes(periode());
    const u = await dans(titulaire, async (m) => {
      m.poserConfig({ ...m.config(), fuseau: "America/New_York" });
      // Le premier du mois à 2 h en UTC : la veille à New York, compté au premier jour du mois.
      poserTache(m, "bord-debut", 1, debut + 2 * 3_600_000, ["gmail"]);
      // Le 3 à 2 h en UTC : le 2 à New York.
      poserTache(m, "veille", 1, debut + (2 * 24 + 2) * 3_600_000, ["gmail"]);
      return utilisation(m, fin - 3_600_000);
    });
    expect(u.jours.map((j) => j.jour)).toEqual([`${periode()}-01`, `${periode()}-02`]);
    expect(u.periode).toEqual({
      debut: `${periode()}-01`,
      fin: new Date(fin - 1).toISOString().slice(0, 10),
      renouvellement: new Date(fin).toISOString().slice(0, 10),
      aujourdhui: jourDans("America/New_York", fin - 3_600_000),
    });
  });

  it("les noms et les logos : les comptes directs, un service du catalogue, une application de Composio retirée", async () => {
    const { titulaire } = await inscrire("util-noms@exemple.fr");
    const u = await dans(titulaire, async (m) => {
      const maintenant = Date.now();
      m.sql(
        "INSERT INTO serveurs (id, nom, url, etat, empreinte, outils, cree_le, maj_le) VALUES ('notion', 'Notion', 'https://mcp.notion.com/mcp', 'actif', 'x', '[]', ?, ?)",
        maintenant,
        maintenant,
      );
      poserTache(m, "n", 3, midi(2), ["notion"]);
      poserTache(m, "s", 2, midi(2), ["c-google_sheets"]);
      poserTache(m, "o", 1, midi(2), ["outlook_agenda"]);
      return utilisation(m);
    });
    expect(u.services).toEqual([
      { id: "notion", nom: "Notion", credits: 3, logo: "https://logos.composio.dev/api/notion" },
      { id: "c-google_sheets", nom: "Google sheets", credits: 2, logo: "https://logos.composio.dev/api/google_sheets" },
      { id: "outlook_agenda", nom: "Agenda Outlook", credits: 1 },
    ]);
  });

  it("une période sans tâche : la jauge et les jours, ni service ni agent", async () => {
    const { jeton } = await inscrire("util-vide@exemple.fr");
    const u = (await appel("/utilisation", jeton)).corps as Json;
    expect(u).toMatchObject({ offre: "free", jauge: { inclus: 25, utilises: 0, reste: 25 }, jours: [], services: [], agents: [] });
    expect(u.periode.debut).toBe(`${periode()}-01`);
  });

  it("sans session, rien", async () => {
    expect((await appel("/utilisation")).statut).toBe(401);
  });
});

describe("le schéma et l'export", () => {
  it("une instance née en version 15 reçoit les applications de ses tâches", async () => {
    const { titulaire } = await inscrire("util-migration@exemple.fr");
    expect(VERSION_SCHEMA).toBeGreaterThanOrEqual(16);
    expect(MIGRATIONS[16]).toEqual(["ALTER TABLE taches ADD COLUMN services TEXT"]);
    await dans(titulaire, async (m) => {
      m.sql("ALTER TABLE taches DROP COLUMN services");
      m.sql("UPDATE reglages SET valeur = '15' WHERE cle = 'schema'");
    });
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      (o as unknown as { migrer(): void }).migrer();
      const colonnes = e.storage.sql.exec("SELECT name FROM pragma_table_info('taches')").toArray().map((c) => c.name);
      expect(colonnes).toContain("services");
      expect(e.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'schema'").one().valeur).toBe(String(VERSION_SCHEMA));
    });
  });

  it("l'export rend les applications de chaque tâche", async () => {
    const { jeton } = await inscrire("util-export@exemple.fr");
    await brancherBoite(jeton, "camille");
    await outil(jeton, "chercher_mails", { requete: "devis" });
    const x = (await appel("/export", jeton)).corps as Json;
    expect(x.taches.map((t: Json) => t.services)).toEqual([["gmail"]]);
  });
});
