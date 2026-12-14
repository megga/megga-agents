// Sous-lot S6 du plan 29 : les applications en essai (APPLICATIONS_EN_ESSAI). Même format que APPLICATIONS_FERMEES ; un id
// en essai n'est ouvert qu'aux titulaires d'essai de sa voie (COMPOSIO_TITULAIRES pour « c-<id> », APPLICATIONS_CLE_TITULAIRES
// pour « k-<id> »). Pour les autres, elle se comporte comme une application fermée : ni proposée, ni branchée, ni offerte au
// modèle, ni appelée ; un compte déjà branché est gardé, suspendu, retirable, et remarche dès que le titulaire entre dans la
// liste d'essai ou que l'id sort de la liste. Les réglages sont posés sur l'instance le temps d'un essai.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GESTES, lireGeste } from "../commun/gestes";
import { verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import { proposeurPermis } from "../src/titulaire/agents";
import type { Magasin } from "../src/titulaire/magasin";
import * as tiers from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";

type Json = Record<string, any>;
type Reglages = { APPLICATIONS_FERMEES?: string; APPLICATIONS_EN_ESSAI?: string; COMPOSIO_TITULAIRES?: string; APPLICATIONS_CLE_TITULAIRES?: string };

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

/** Le temps de `f`, ces réglages posés sur l'instance ; ceux d'avant remis ensuite. */
const avec = <T>(titulaire: string, r: Reglages, f: (m: Magasin) => Promise<T>) =>
  dans(titulaire, async (m) => {
    const e = m.env as Reglages;
    const cles = Object.keys(r) as (keyof Reglages)[];
    const avant = cles.map((c) => [c, e[c]] as const);
    for (const c of cles) e[c] = r[c];
    try {
      return await f(m);
    } finally {
      for (const [c, v] of avant) e[c] = v;
    }
  });

const erreur = (p: Promise<unknown>) => p.then(() => "", (x: Error) => x.message);

type Ligne = { methode: string; hote: string; chemin: string; corps: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const chezFournisseur = async () => (await journal()).filter((x) => x.hote === "composio.example");
const reglerFournisseur = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const reglerApplications = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await reglerFournisseur({ defaut: true });
  await reglerApplications({ defaut: true });
});
afterEach(async () => {
  await reglerFournisseur({ defaut: true });
  await reglerApplications({ defaut: true });
});

/** Le compte et l'état du dernier lien ouvert chez le faux fournisseur de connexions, depuis l'adresse rendue. */
async function lienDe(url: string) {
  const compte = new URL(url).pathname.split("ln_")[1];
  const etat = new URLSearchParams(JSON.parse((await chezFournisseur()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps).callback_url.split("?")[1]).get("application")!;
  return { compte, etat };
}

/** Brancher « notes » par la porte, sans réglage d'essai : le lien, puis le retour avec son compte. */
async function brancherNotes(jeton: string) {
  const r = await appel("/applications", jeton, { slug: "notes" });
  expect(r.statut).toBe(200);
  const { compte, etat } = await lienDe(r.corps.url);
  return { compte, etat, retour: () => appel("/applications/retour", jeton, { etat, compte, statut: "success" }) };
}

const BREVO = { secret_text: "xkeysib-cle-essai-brevo1" };

/** Ce que l'instance montre et offre d'un serveur, tel quel en base. */
const vu = (m: Magasin, id: string) => ({
  serveur: tiers.serveurs(m).find((x) => x.id === id),
  ouvrir: tiers.ouvrir(m)?.schema,
  outils: tiers.outilsTiers(m).filter((o) => o.nom.startsWith(`t_${id}__`)).length,
  ligne: m.sql<{ etat: string; connexion_c: string | null }>("SELECT etat, connexion_c FROM serveurs WHERE id = ?", id)[0],
  liste: tiers.gardesDe(m, id),
});

describe("la liste des applications en essai", () => {
  it("même format que les fermées ; un id vaut pour les deux voies, chacune avec ses titulaires d'essai ; jamais un serveur du catalogue", () => {
    const e = { APPLICATIONS_EN_ESSAI: " Notes ,c-Brevo,, ", COMPOSIO_TITULAIRES: "t-c, t-deux", APPLICATIONS_CLE_TITULAIRES: " t-k " };
    const ids = ["c-notes", "k-notes", "c-brevo", "k-brevo", "c-autre", "notes", "essai"];
    // Hors des deux listes : fermée dans les deux voies.
    expect(ids.map((id) => tiers.applicationFermeePour(e, "t-hors", id))).toEqual([true, true, true, true, false, false, false]);
    // Titulaire d'essai du fournisseur de connexions : ouverte chez lui seulement ; celui de l'autre voie ne compte pas.
    expect(ids.map((id) => tiers.applicationFermeePour(e, "t-deux", id))).toEqual([false, true, false, true, false, false, false]);
    // Titulaire d'essai des applications à clé : l'inverse.
    expect(ids.map((id) => tiers.applicationFermeePour(e, "t-k", id))).toEqual([true, false, true, false, false, false, false]);
    // Vide ou absente : rien en essai.
    expect(["c-notes", "k-brevo"].map((id) => tiers.applicationFermeePour({ APPLICATIONS_EN_ESSAI: "" }, "t-hors", id))).toEqual([false, false]);
    expect(["c-notes", "k-brevo"].map((id) => tiers.applicationFermeePour({}, "t-hors", id))).toEqual([false, false]);
    // Un id dans les deux listes : fermé pour tous, titulaires d'essai compris.
    const f = { ...e, APPLICATIONS_FERMEES: "notes" };
    expect(["t-hors", "t-c", "t-k"].flatMap((t) => [tiers.applicationFermeePour(f, t, "c-notes"), tiers.applicationFermeePour(f, t, "k-notes")])).toEqual([true, true, true, true, true, true]);
  });
});

describe("une application du fournisseur de connexions en essai", () => {
  it("hors de la liste d'essai : ni proposée, ni au catalogue, ni branchée ; le retour d'un lien ouvert avant est refusé, son compte retiré", async () => {
    const { jeton, titulaire } = await inscrire("essai-c-hors@exemple.fr");
    const b = await brancherNotes(jeton);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = await avec(titulaire, { APPLICATIONS_EN_ESSAI: "notes", COMPOSIO_TITULAIRES: "autre-titulaire" }, async (m) => ({
      catalogue: (await tiers.applications(m)).applications.map((a) => a.slug),
      brancher: await erreur(tiers.brancherApplication(m, "notes")),
      proposer: await erreur(tiers.proposerConnexion(m, "notes")),
      proposerId: await erreur(tiers.proposerConnexion(m, "c-notes")),
      agent: proposeurPermis(m, ["notes"]),
      retour: await erreur(tiers.retourApplication(m, b.etat, b.compte, "success")),
      lignes: m.sql("SELECT id FROM serveurs").length,
    }));
    expect(r).toEqual({ catalogue: ["cle_api"], brancher: "application : fermée", proposer: "unknown app", proposerId: "unknown app", agent: null, retour: "application : fermée", lignes: 0 });
    expect((await chezFournisseur()).filter((x) => x.methode === "DELETE").map((x) => x.chemin.split("/").at(-1))).toContain(b.compte);
  });

  it("un compte branché, hors de la liste d'essai : suspendu (« fermee »), refusé à l'appel, retirable ; entré dans la liste, il remarche sans rien rebrancher", async () => {
    const { jeton, titulaire } = await inscrire("essai-c-suspendu@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    const avant = await dans(titulaire, async (m) => vu(m, "c-notes"));
    expect(avant.serveur).toMatchObject({ etat: "actif" });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const hors = await avec(titulaire, { APPLICATIONS_EN_ESSAI: "notes" }, async (m) => ({
      ...vu(m, "c-notes"),
      utilisable: tiers.utilisable(m, "t_c-notes__NOTES_LIRE"),
      appel: await erreur(tiers.appeler(m, "t_c-notes__NOTES_LIRE", { requete: "pain" })),
    }));
    expect(hors).toEqual({
      serveur: { id: "c-notes", nom: "Notes", etat: "fermee", outils: avant.liste.length },
      ouvrir: undefined,
      outils: 0,
      utilisable: false,
      appel: "application : fermée",
      ligne: avant.ligne,
      liste: avant.liste,
    });
    expect(await chezFournisseur()).toEqual([]);
    // Entré dans la liste d'essai : actif tel qu'avant, et l'appel passe.
    const dedans = await avec(titulaire, { APPLICATIONS_EN_ESSAI: "notes", COMPOSIO_TITULAIRES: titulaire }, async (m) => ({ ...vu(m, "c-notes"), appel: await tiers.appeler(m, "t_c-notes__NOTES_LIRE", { requete: "pain" }) }));
    expect(dedans.serveur).toMatchObject({ etat: "actif" });
    expect(dedans.outils).toBe(avant.outils);
    expect(dedans.appel).toContain("Third-party result");
    // L'id sorti de la liste : de même.
    expect(await avec(titulaire, { APPLICATIONS_EN_ESSAI: "" }, async (m) => vu(m, "c-notes"))).toEqual(avant);
    // Hors de la liste, le titulaire la retire : la ligne part, le compte est retiré chez le fournisseur.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = await avec(titulaire, { APPLICATIONS_EN_ESSAI: "notes" }, async (m) => ({ retire: await tiers.retirer(m, "c-notes"), lignes: m.sql("SELECT id FROM serveurs").length }));
    expect(r).toEqual({ retire: { attente: [], acces: null }, lignes: 0 });
    expect((await chezFournisseur()).some((x) => x.methode === "DELETE")).toBe(true);
  });

  it("dans la liste d'essai : proposée, branchée et appelée ; fermée à tous, elle l'est aussi pour lui", async () => {
    const { titulaire } = await inscrire("essai-c-dedans@exemple.fr");
    const r = await avec(titulaire, { APPLICATIONS_EN_ESSAI: "notes", COMPOSIO_TITULAIRES: titulaire }, async (m) => {
      const catalogue = (await tiers.applications(m)).applications.map((a) => a.slug);
      const agent = proposeurPermis(m, ["notes"])?.description.includes("notes");
      const { url } = await tiers.brancherApplication(m, "notes");
      const { compte, etat } = await lienDe(url);
      const branche = await tiers.retourApplication(m, etat, compte, "success");
      return { catalogue, agent, branche: branche.outils > 0, serveur: vu(m, "c-notes").serveur?.etat, appel: await tiers.appeler(m, "t_c-notes__NOTES_LIRE", { requete: "pain" }) };
    });
    expect(r.catalogue).toContain("notes");
    expect(r).toMatchObject({ agent: true, branche: true, serveur: "actif" });
    expect(r.appel).toContain("Third-party result");
    const ferme = await avec(titulaire, { APPLICATIONS_EN_ESSAI: "notes", COMPOSIO_TITULAIRES: titulaire, APPLICATIONS_FERMEES: "notes" }, async (m) => ({
      serveur: vu(m, "c-notes").serveur?.etat,
      appel: await erreur(tiers.appeler(m, "t_c-notes__NOTES_LIRE", { requete: "pain" })),
    }));
    expect(ferme).toEqual({ serveur: "fermee", appel: "application : fermée" });
  });
});

describe("une application à clé en essai", () => {
  it("hors de la liste d'essai : ni offerte, ni branchée ; le titulaire d'essai de l'autre voie non plus", async () => {
    const { titulaire } = await inscrire("essai-k-hors@exemple.fr");
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    for (const reglages of [{ APPLICATIONS_EN_ESSAI: "brevo" }, { APPLICATIONS_EN_ESSAI: "brevo", COMPOSIO_TITULAIRES: titulaire }]) {
      const r = await avec(titulaire, reglages, async (m) => ({
        brancher: await erreur(tiers.brancherCle(m, "brevo", BREVO)),
        proposer: await erreur(tiers.proposerConnexion(m, "k-brevo")),
        offerte: tiers.serveursCle(m).some((x) => x.id === "k-brevo") || tiers.serveurs(m).some((x) => x.id === "k-brevo"),
        proposeur: tiers.proposeur(m)?.description.includes("k-brevo"),
        // Le proposeur d'un agent du catalogue ne la propose pas non plus par la voie à clé.
        agent: !!proposeurPermis(m, ["brevo"])?.description.includes("k-brevo"),
      }));
      expect(r).toEqual({ brancher: "application : fermée", proposer: "unknown app", offerte: false, proposeur: false, agent: false });
    }
    // La clé n'est jamais partie chez l'éditeur pour être vérifiée.
    expect((await journal()).some((x) => x.hote === "api.brevo.com")).toBe(false);
  });

  it("dans la liste d'essai : offerte et branchée ; sorti de la liste, le compte est suspendu, puis remarche quand il y revient", async () => {
    const { titulaire } = await inscrire("essai-k-dedans@exemple.fr");
    const essai = { APPLICATIONS_EN_ESSAI: "brevo", APPLICATIONS_CLE_TITULAIRES: titulaire };
    const r = await avec(titulaire, essai, async (m) => ({
      offerte: tiers.serveursCle(m).some((x) => x.id === "k-brevo"),
      proposeur: tiers.proposeur(m)?.description.includes("k-brevo"),
      agent: !!proposeurPermis(m, ["brevo"])?.description.includes("k-brevo"),
      branche: (await tiers.brancherCle(m, "brevo", BREVO)).outils > 0,
    }));
    expect(r).toEqual({ offerte: true, proposeur: true, agent: true, branche: true });
    const avant = await avec(titulaire, essai, async (m) => vu(m, "k-brevo"));
    expect(avant.serveur).toMatchObject({ etat: "actif" });
    const hors = await avec(titulaire, { APPLICATIONS_EN_ESSAI: "brevo" }, async (m) => {
      const outil = vu(m, "k-brevo").liste[0].modele;
      return { ...vu(m, "k-brevo"), appel: await erreur(tiers.appeler(m, outil, {})), rebrancher: await erreur(tiers.brancherCle(m, "brevo", BREVO)) };
    });
    expect(hors).toMatchObject({
      serveur: { id: "k-brevo", etat: "fermee", outils: avant.liste.length },
      ouvrir: undefined,
      outils: 0,
      appel: "application : fermée",
      rebrancher: "application : fermée",
      ligne: avant.ligne,
    });
    expect(await avec(titulaire, essai, async (m) => vu(m, "k-brevo"))).toEqual(avant);
    expect(await avec(titulaire, { APPLICATIONS_EN_ESSAI: "brevo" }, async (m) => ({ retire: await tiers.retirer(m, "k-brevo"), lignes: m.sql("SELECT id FROM serveurs").length }))).toEqual({ retire: { attente: [], acces: null }, lignes: 0 });
  });
});

describe("le pont des workflows et une application en essai", () => {
  // Un geste de lecture sur « notes », le temps de l'essai, et un workflow d'essai qui l'appelle.
  const NOM = "documents_notes__lire_essai_s6";
  const graphe = {
    id: "finance-bookkeeper-controller.essai-s6",
    metadata: { specialiste: "finance-bookkeeper-controller", version: 1, source: "MEGGA" },
    inputSchema: { type: "object", properties: {} },
    outputSchema: { type: "object" },
    graph: [
      { type: "mapping", id: "avant", mapConfig: JSON.stringify({ sujet: { template: "pain" } }) },
      { type: "tool", id: "notes", toolId: `geste_${NOM}` },
    ],
  };
  afterEach(() => {
    GESTES.delete(NOM);
    WORKFLOWS.delete(graphe.id);
  });

  it("hors de la liste d'essai, le compte branché n'est pas candidat (pont_aucune) ; dans la liste, le geste passe", async () => {
    GESTES.set(NOM, lireGeste(NOM, { genre: "lire", entree: { type: "object", properties: { sujet: { type: "string" } }, required: ["sujet"] }, applications: { notes: { outil: "NOTES_LIRE", champs: { sujet: "requete" } } } }));
    WORKFLOWS.set(graphe.id, verifier(graphe));
    const { jeton, titulaire } = await inscrire("essai-c-pont@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    const lancer = (r: Reglages) => avec(titulaire, r, async (m) => (await workflows.lancer(m as never, graphe.id, {}, { parLeTitulaire: true })) as Json);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const hors = await lancer({ APPLICATIONS_EN_ESSAI: "notes" });
    expect(hors).toMatchObject({ etat: "echec" });
    expect(await dans(titulaire, async (m) => m.sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = 'workflows_echecs_pont_aucune'")[0]?.valeur)).toBe(1);
    expect((await chezFournisseur()).some((x) => x.chemin.endsWith("/tools/execute/NOTES_LIRE"))).toBe(false);
    const dedans = await lancer({ APPLICATIONS_EN_ESSAI: "notes", COMPOSIO_TITULAIRES: titulaire });
    // Le compte est candidat : le geste est retenu pour « notes », et sa lecture, proposée au titulaire, met le workflow en pause.
    expect(dedans.etat).toBe("en_pause");
    expect(await dans(titulaire, async (m) => m.sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = 'workflows_echecs_pont_aucune'")[0]?.valeur)).toBe(1);
    expect(await dans(titulaire, async (m) => m.sql<{ outil: string }>("SELECT outil FROM a_valider WHERE tache = ?", dedans.id).map((x) => x.outil))).toEqual(["t_c-notes__NOTES_LIRE"]);
  });
});
