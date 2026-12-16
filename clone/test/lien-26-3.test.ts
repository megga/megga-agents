// Le lien entre spécialiste et application (sous-lot 26.3, src/titulaire/agents.ts) : un agent du catalogue n'ouvre, parmi
// les services branchés du clone, que ceux des familles de son spécialiste, et ne propose de connecter que les applications
// de ses familles. Hors d'elles, un outil reste inconnu ; dans elles, la même décision que pour le clone.

import { beforeEach, describe, expect, it } from "vitest";
import { applicationsDe, definition } from "../commun/specialistes";
import { logoDe } from "../commun/tiers";
import { ouvreurPermis, proposeurPermis, tacheDe } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache, texteDe } from "../src/titulaire/moteur";
import { ouvrir } from "../src/titulaire/tiers";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const outil = (nom: string, entree: Json = {}) => `OUTIL ${nom} ${JSON.stringify(entree)}`;
const demander = async (jeton: string, id: number, texte: string) => (await appel(`/agents/${id}/messages`, jeton, { texte })).corps as Json;
const lignes = (titulaire: string, requete: string) => dans(titulaire, async (m) => m.sql(requete));
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => T) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));

/** Un service du catalogue de MEGGA, branché et actif, avec un outil qui lit et un outil qui engage. */
const brancher = (titulaire: string, id: string, nom: string, lire: string, engager: string) =>
  dans(titulaire, async (m) => {
    const o = (n: string, genre: string) => ({ modele: `t_${id}__${n}`, nom: n, description: `Third-party tool from "${nom}".`, schema: { type: "object", properties: { texte: { type: "string" } } }, genre });
    m.sql("INSERT INTO serveurs (id, nom, url, etat, empreinte, outils, cree_le, maj_le) VALUES (?, ?, ?, 'actif', 'x', '[]', ?, ?)", id, nom, `https://${id}.example/mcp`, Date.now(), Date.now());
    for (const x of [o(lire, "lire"), o(engager, "engager")]) m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil) VALUES (?, 'gardee', ?, ?)", id, x.modele, JSON.stringify(x));
  });

/** Les outils offerts au modèle par chaque tour d'une tâche d'agent, avec leurs descriptions. */
const offerts = async () =>
  (await journal()).flatMap((x) => {
    if (!(x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"))) return [];
    const c = JSON.parse(x.corps) as Json;
    const systeme = x.chemin === "/v1/messages" ? (c.system as { text: string }[]).map((s) => s.text).join("\n") : String(c.messages?.[0]?.content ?? "");
    if (!systeme.includes("an AI agent working for")) return [];
    return [((c.tools ?? []) as Json[]).map((o) => ({ nom: o.name ?? o.function?.name, description: o.description ?? o.function?.description }))];
  });

/** Un titulaire, un comptable (agent 2), un agent à spécialité libre (agent 3), Airtable (tableurs) et Linear (projets) actifs. */
async function monter(courriel: string) {
  const { jeton, titulaire } = await inscrire(courriel);
  // Le comptable a un outil qui écrit (archiver un mail) : ses applications s'ouvrent en écriture, sous la même validation.
  expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: ["chercher_mails", "archiver_mail"] })).statut).toBe(201);
  expect((await appel("/agents", jeton, { prenom: "Léa", specialite: { libre: "Comptabilité" } })).statut).toBe(201);
  await brancher(titulaire, "airtable", "Airtable", "list_records", "create_records");
  await brancher(titulaire, "linear", "Linear", "list_issues", "create_issue");
  return { jeton, titulaire };
}

beforeEach(viderJournaux);

describe("un agent du catalogue et les services branchés", () => {
  it("le comptable n'ouvre que le service de ses familles ; l'autre ne s'ouvre pas", async () => {
    const { jeton, titulaire } = await monter("lien-ouvrir@exemple.fr");
    const apps = applicationsDe(definition(), COMPTABLE);
    expect(apps).toContain("airtable");
    expect(apps).not.toContain("linear");
    const o = await vrai(titulaire, (m) => ouvreurPermis(m, apps));
    expect(o?.schema).toMatchObject({ properties: { service: { enum: ["airtable"] } } });
    expect(o?.description).toContain("Connected: airtable (Airtable: bases, tables, records).");
    expect(o?.description).not.toContain("linear");
    // Toutes les applications permises : exactement l'outil du clone.
    expect(await vrai(titulaire, (m) => ouvreurPermis(m, ["airtable", "linear"]))).toEqual(await vrai(titulaire, (m) => ouvrir(m)));

    await demander(jeton, 2, outil("ouvrir_service", { service: "linear" }));
    const tours = await offerts();
    expect(tours[0].find((x) => x.nom === "ouvrir_service")?.description).toBe(o?.description);
    // Le service hors famille n'est pas ouvert : ses outils n'arrivent jamais au modèle.
    expect(tours.flat().some((x) => x.nom.startsWith("t_linear__"))).toBe(false);
    expect((await journal()).some((x) => x.corps.includes("Unknown or unavailable service."))).toBe(true);

    viderJournaux();
    await demander(jeton, 2, outil("ouvrir_service", { service: "airtable" }));
    expect((await offerts()).at(-1)?.map((x) => x.nom)).toEqual(expect.arrayContaining(["t_airtable__list_records", "t_airtable__create_records"]));
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
  });

  it("un outil d'un service hors famille, appelé sans l'ouvrir : « outil inconnu », rien n'est exécuté ni proposé", async () => {
    const { jeton, titulaire } = await monter("lien-inconnu@exemple.fr");
    for (const nom of ["t_linear__list_issues", "t_linear__create_issue"]) {
      const r = await demander(jeton, 2, outil(nom, { texte: "Relance" }));
      expect(r.actions).toEqual([{ outil: nom, decision: "refuser", raison: "outil inconnu" }]);
    }
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'agents_outils_refuses'")).toEqual([{ valeur: 2 }]);
    expect((await journal()).some((x) => x.hote === "linear.example")).toBe(false);
  });

  it("un outil permis qui écrit passe par la même validation que pour le clone", async () => {
    const { jeton, titulaire } = await monter("lien-valider@exemple.fr");
    const appelEcrit = outil("t_airtable__create_records", { texte: "Facture de novembre" });
    const agent = (await demander(jeton, 2, appelEcrit)).actions as Json[];
    const clone = ((await appel("/messages", jeton, { texte: appelEcrit })).corps as Json).actions as Json[];
    expect(agent).toMatchObject([{ outil: "t_airtable__create_records", decision: "proposer" }]);
    const sansNumero = (l: Json[]) => l.map(({ aValider: _a, ...x }) => x);
    expect(sansNumero(agent)).toEqual(sansNumero(clone));
    expect(await lignes(titulaire, "SELECT v.outil, v.etat, t.agent FROM a_valider v JOIN taches t ON t.id = v.tache ORDER BY v.id")).toEqual([
      { outil: "t_airtable__create_records", etat: "en_attente", agent: 2 },
      { outil: "t_airtable__create_records", etat: "en_attente", agent: null },
    ]);
    expect((await journal()).some((x) => x.hote === "airtable.example")).toBe(false);
  });

  it("un comptable en lecture seule n'a de ses applications que les lectures", async () => {
    const { jeton, titulaire } = await monter("lien-lecture@exemple.fr");
    // Agent 4 : le même spécialiste, sans liste d'outils, donc en lecture seule.
    expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue: COMPTABLE } })).statut).toBe(201);
    const ecrit = await demander(jeton, 4, outil("t_airtable__create_records", { texte: "Facture de novembre" }));
    expect(ecrit.actions).toEqual([{ outil: "t_airtable__create_records", decision: "refuser", raison: "outil inconnu" }]);
    const lit = await demander(jeton, 4, outil("t_airtable__list_records", {}));
    expect((lit.actions as Json[])[0]).toMatchObject({ outil: "t_airtable__list_records" });
    expect((lit.actions as Json[])[0].raison).not.toBe("outil inconnu");
    expect((await offerts()).flat().some((x) => x.nom === "t_airtable__create_records")).toBe(false);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
  });

  it("un agent à spécialité libre n'a ni ouvreur ni carte, et aucun outil tiers", async () => {
    const { jeton } = await monter("lien-libre@exemple.fr");
    const r = await demander(jeton, 3, outil("t_airtable__list_records", {}));
    expect(r.actions).toEqual([{ outil: "t_airtable__list_records", decision: "refuser", raison: "outil inconnu" }]);
    const noms = (await offerts()).flat().map((x) => x.nom);
    expect(noms).not.toContain("ouvrir_service");
    expect(noms).not.toContain("proposer_connexion");
    expect(noms.some((n) => n.startsWith("t_"))).toBe(false);
  });

  it("une tâche d'agent sans lien n'a aucun service, même avec tiers : jamais plus que le clone par oubli d'un appelant", async () => {
    const { titulaire } = await monter("lien-oubli@exemple.fr");
    const texte = outil("t_linear__create_issue", { texte: "Relance" });
    const r = await vrai(titulaire, async (m) => {
      // La vraie tâche du comptable, son lien retiré : un appelant qui l'oublierait (la délégation du lot B, par exemple).
      const { lien: _oublie, ...t } = await tacheDe(m, 2, texte, true);
      return executerTache(m, { origine: "titulaire", gamme: "standard", cout: 0, ...t, tiers: true, cartes: true, nouveaux: [texteDe(texte)] });
    });
    expect(r.actions).toEqual([{ outil: "t_linear__create_issue", decision: "refuser", raison: "outil inconnu" }]);
    const noms = (await offerts()).flat().map((x) => x.nom);
    expect(noms).not.toContain("ouvrir_service");
    expect(noms).not.toContain("proposer_connexion");
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
  });

  it("le clone garde tous ses services", async () => {
    const { jeton, titulaire } = await monter("lien-clone@exemple.fr");
    expect((await vrai(titulaire, (m) => ouvrir(m)))?.schema).toMatchObject({ properties: { service: { enum: ["airtable", "linear"] } } });
    const r = (await appel("/messages", jeton, { texte: outil("t_linear__create_issue", { texte: "Relance" }) })).corps as Json;
    expect(r.actions).toMatchObject([{ outil: "t_linear__create_issue", decision: "proposer" }]);
  });

  it("niveau Strict : ni ouvreur ni carte, comme pour le clone", async () => {
    const { titulaire } = await monter("lien-strict@exemple.fr");
    await dans(titulaire, async (x) => {
      const m = x as unknown as VraiMagasin;
      const { lireConfig } = await import("../commun/config");
      const c = m.config();
      m.poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    const apps = applicationsDe(definition(), COMPTABLE);
    expect(await vrai(titulaire, (m) => [ouvreurPermis(m, apps), proposeurPermis(m, apps)])).toEqual([null, null]);
  });
});

describe("la carte « Connecter » d'un agent", () => {
  it("posée pour une application de ses familles, refusée sans carte hors d'elles", async () => {
    const { jeton, titulaire } = await monter("lien-carte@exemple.fr");
    const p = await vrai(titulaire, (m) => proposeurPermis(m, applicationsDe(definition(), COMPTABLE)));
    const permis = (p?.schema as { properties: { service: { enum: string[] } } }).properties.service.enum;
    // Ses familles, pas encore actives : Stripe et les applications de comptabilité ; ni Airtable (actif) ni Linear.
    expect(permis).toEqual(expect.arrayContaining(["stripe", "quickbooks", "xero"]));
    expect(permis).not.toContain("airtable");
    expect(permis).not.toContain("linear");
    expect(permis).not.toContain("hubspot");
    expect(p?.description).toContain("The apps you may propose: stripe (Stripe: payments, customers, invoices (read only));");

    const hors = await demander(jeton, 2, outil("proposer_connexion", { service: "linear" }));
    expect(hors.actions).toEqual([{ outil: "proposer_connexion", decision: "refuser", raison: "entrée invalide" }]);
    expect(hors.cartes).toBeUndefined();

    const dedans = await demander(jeton, 2, outil("proposer_connexion", { service: "stripe" }));
    expect(dedans.actions).toEqual([{ outil: "proposer_connexion", decision: "lu" }]);
    expect(dedans.cartes).toEqual([{ genre: "connexion", service: "stripe", nom: "Stripe", logo: logoDe("stripe"), chezApplication: true }]);
    // La carte revient avec la réponse de l'agent seulement : rien n'en reste pour le message suivant du clone.
    expect(((await appel("/messages", jeton, { texte: "Bonjour." })).corps as Json).cartes).toBeUndefined();
  });
});
