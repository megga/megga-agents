// L'application par défaut de chaque famille (plan 29, lot S1 ; section 5 et checklist « Un workflow » de la section 8). Deux
// applications d'une même famille branchées (Pipedrive et HubSpot) ne refusent plus jamais un lancement : le défaut de la
// famille sert (la première branchée, ou celle que le titulaire a choisie par PUT /applications/defaut), le nom tapé par le
// titulaire passe devant, et l'application retenue est figée dans l'état au lancement. Aucun compte réel.

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { choixAuLancement, correspondance, PARTAGES, type Graphe, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { INDEX, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import * as defauts from "../src/titulaire/defauts";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, reglerConnexions, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const JETON = "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0";
const reglerApplications = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const regler = async () => {
  await reglerConnexions({ defaut: true });
  await reglerApplications({ defaut: true });
};

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
/** Un lancement par le titulaire : chaque champ de l'entrée compte comme tapé par lui, sauf `tapes`. */
const lancerPar = (titulaire: string, id: string, entree: unknown, o: Json = {}) =>
  dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: Object.keys(entree as Json), ...o })) as Promise<Json>;
/** Ce que le faux Pipedrive a reçu. */
const versPipedrive = async () => (await journal()).filter((x) => x.hote === "api.pipedrive.com");
/** Les exécutions d'outils parties chez le faux fournisseur de connexions (HubSpot). */
const executions = async () => (await journal()).filter((x) => x.hote !== "api.pipedrive.com" && x.chemin.includes("/tools/execute/")).map((x) => x.chemin.split("/").at(-1)!);
/** Vers quelle application la lecture est partie : « pipedrive », « hubspot », ou les deux/aucune si autre chose est arrivé. */
async function versQui(): Promise<string[]> {
  return [...((await versPipedrive()).length ? ["pipedrive"] : []), ...((await executions()).length ? ["hubspot"] : [])];
}
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const defaut = (jeton: string) => appel("/applications/defaut", jeton).then((r) => (r.corps.familles as Json[]).find((f) => f.famille === "crm"));
const choisir = (jeton: string, corps: unknown) => appel("/applications/defaut", jeton, corps, "PUT");
const table = (titulaire: string) => lignes(titulaire, "SELECT famille, application FROM applications_defaut ORDER BY famille");

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Brancher une application du faux fournisseur : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}
/** Un titulaire qui a branché Pipedrive (son jeton d'API), puis les applications du faux fournisseur nommées, dans cet ordre. */
async function titulaireAvec(courriel: string, { pipedrive = true, slugs = [] as string[] } = {}) {
  const t = await inscrire(courriel);
  if (pipedrive) expect((await appel("/applications/cle", t.jeton, { application: "pipedrive", cle: { secret_text: JETON } })).statut).toBe(201);
  for (const s of slugs) await brancher(t.jeton, s);
  await viderJournaux();
  return t;
}
/** Pipedrive branché le premier, HubSpot ensuite. */
const deuxCrm = (courriel: string) => titulaireAvec(courriel, { slugs: ["hubspot"] });
/** Le serveur que HubSpot a pris dans l'instance. */
const serveurHubspot = async (titulaire: string) => String((await lignes(titulaire, "SELECT id FROM serveurs WHERE id != 'k-pipedrive' ORDER BY cree_le"))[0].id);

const REVUE = ["sales-pipeline-analyst.revue-pipeline", { sujet: "Le pipeline" }] as const;
const RELANCER = ["sales-outbound-strategist.relancer-prospect", { courriel: "ada@exemple.fr", objet: "offre", sujet: "Notre échange" }] as const;

beforeEach(async () => {
  await viderJournaux();
  await regler();
});
afterEach(regler);

describe("Un workflow, deux applications dans la famille (checklist de la section 8, S1)", () => {
  it("(a) sans nom : le défaut sert, jamais de refus ; changer le défaut change le lancement suivant", async () => {
    const { jeton, titulaire } = await deuxCrm("defaut-a@exemple.fr");
    expect(await lancerPar(titulaire, ...REVUE)).toMatchObject({ etat: "en_pause" });
    expect(await versQui()).toEqual(["pipedrive"]);
    // Le résultat du PUT est la liste des familles, avec le nouveau défaut.
    const r = await choisir(jeton, { famille: "crm", application: "hubspot" });
    expect(r.statut).toBe(200);
    expect((r.corps.familles as Json[]).find((f) => f.famille === "crm")).toEqual({ famille: "crm", application: "hubspot", branchees: ["pipedrive", "hubspot"] });
    await viderJournaux();
    expect(await lancerPar(titulaire, ...REVUE)).toMatchObject({ etat: "en_pause" });
    expect(await versQui()).toEqual(["hubspot"]);
    expect(await executions()).toEqual(["HUBSPOT_LIST_DEALS"]);
    // Et de retour sur Pipedrive.
    expect((await choisir(jeton, { famille: "crm", application: "pipedrive" })).statut).toBe(200);
    await viderJournaux();
    await lancerPar(titulaire, ...REVUE);
    expect(await versQui()).toEqual(["pipedrive"]);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'workflows_refus_plusieurs'")).toEqual([]);
  });

  it("(b) le nom tapé par le titulaire passe devant le défaut ; un nom qu'il n'a pas tapé est refusé", async () => {
    const { titulaire } = await deuxCrm("defaut-b@exemple.fr");
    expect(await lancerPar(titulaire, REVUE[0], { ...REVUE[1], application: "hubspot" })).toMatchObject({ etat: "en_pause" });
    expect(await versQui()).toEqual(["hubspot"]);
    await viderJournaux();
    // Tapé avec des majuscules et des espaces : le même nom.
    expect(await lancerPar(titulaire, REVUE[0], { ...REVUE[1], application: " Pipedrive " })).toMatchObject({ etat: "en_pause" });
    expect(await versQui()).toEqual(["pipedrive"]);
    await viderJournaux();
    // Un nom tiré d'un contenu lu, pas tapé : refusé avant toute étape, même quand il est celui du défaut.
    const avant = (await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows"))[0].n;
    for (const application of ["hubspot", "pipedrive"])
      expect(await lancerPar(titulaire, REVUE[0], { ...REVUE[1], application }, { tapes: ["sujet"] }), application).toEqual({ refus: "application_tapee" });
    // Sans le titulaire : refusé aussi.
    expect(await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, REVUE[0], { ...REVUE[1], application: "hubspot" }, { parLeTitulaire: false }))).toMatchObject({ refus: expect.stringMatching(/application_tapee|titulaire/) });
    // Une application qui n'est pas branchée : « application ».
    expect(await lancerPar(titulaire, REVUE[0], { ...REVUE[1], application: "zendesk" })).toEqual({ refus: "application" });
    expect(await versQui()).toEqual([]);
    expect((await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows"))[0].n).toBe(avant);
  });

  it("(b bis) le nom écrit comme le titulaire l'écrit (« Zoho Invoice ») vaut le nom court (« zoho_invoice ») ; jamais un nom absent de sa demande", async () => {
    const { titulaire } = await titulaireAvec("defaut-b-bis@exemple.fr", { pipedrive: false, slugs: ["stripe", "zoho_invoice"] });
    const POINT = "finance-bookkeeper-controller.point-paiements";
    const demander = (texte: string, application: string) =>
      dans(titulaire, async (m) => {
        const lance = workflows.lanceur(m as unknown as VraiMagasin)!;
        const nouveaux = [{ role: "titulaire", blocs: [{ type: "texte", texte }] }];
        const tache = { id: crypto.randomUUID(), origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux, demande: nouveaux, workflow: lance };
        const entree = { sujet: "Point", organisation: "60064402512", application };
        const r = await lance.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: POINT, entree } }, tache as never, { aLu: false, aLuTiers: false, aLuDocuments: false });
        return JSON.parse(r.contenu) as Json;
      });
    const retenues = async () => (await journal()).filter((x) => x.chemin.includes("/tools/execute/")).map((x) => x.chemin.split("/").at(-1)!.split("_")[0]);
    // Ce que le modèle rend, dans les mots du titulaire ou en nom court, avec ou sans le préfixe de son outil : Zoho Invoice.
    for (const application of ["Zoho Invoice", "zoho invoice", "zoho_invoice", "ZohoInvoice", "c-zoho_invoice"]) {
      await viderJournaux();
      expect(await demander("Fais-moi le point « Point » des paiements dans Zoho Invoice, organisation 60064402512.", application), application).toMatchObject({ status: "started" });
      expect(await retenues(), application).toEqual(["ZOHO"]);
    }
    await viderJournaux();
    // Pas dans la demande, ou un morceau d'un autre mot : refusé, rien n'est lu.
    for (const texte of ["Fais-moi le point « Point » des paiements, organisation 60064402512.", "Fais le point « Point » de zohoinvoicey, organisation 60064402512."])
      expect(await demander(texte, "zoho_invoice"), texte).toMatchObject({ status: "refused", reason: expect.stringContaining("the user did not name this application") });
    // Nommée, mais pas branchée.
    expect(await demander("Fais-moi le point « Point » dans Zoho Books, organisation 60064402512.", "Zoho Books")).toMatchObject({ status: "refused", reason: expect.stringContaining("not connected") });
    expect(await retenues()).toEqual([]);
  });

  it("(c) une routine (sans le titulaire) passe, et prend le défaut ; un nom que la routine tire d'un contenu est refusé", async () => {
    const { jeton, titulaire } = await deuxCrm("defaut-c@exemple.fr");
    // Un workflow d'essai qui ne demande rien au titulaire : une lecture du CRM branché, rien d'envoyé.
    const g = verifier({
      id: "sales-pipeline-analyst.essai-routine",
      metadata: { specialiste: "sales-pipeline-analyst", version: 1, source: "MEGGA" },
      inputSchema: { type: "object", properties: { application: { type: "string" } } },
      outputSchema: { type: "object" },
      graph: [
        { type: "mapping", id: "lire-prepare", mapConfig: "{}" },
        { type: "tool", id: "lire", toolId: "geste_crm__affaires" },
      ],
    });
    WORKFLOWS.set(g.id, g);
    try {
      expect(choixAuLancement(g)).toBe(true);
      const lancerParRoutine = (entree: Json) =>
        dans(titulaire, async (m) => {
          const lance = workflows.lanceur(m as unknown as VraiMagasin, undefined, undefined, { sansLeTitulaire: true })!;
          expect(((lance.outil.schema as Json).properties.workflow.enum as string[]), "offert à une routine").toContain(g.id);
          // La tâche d'une routine : origine « mission », cause « routine » (routines.ts).
          const tache = { id: crypto.randomUUID(), origine: "mission" as const, cause: { genre: "routine" as const }, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: "Lis les affaires" }] }], demande: [], workflow: lance };
          const r = await lance.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: g.id, entree } }, tache as never, { aLu: false, aLuTiers: false, aLuDocuments: false });
          return JSON.parse(r.contenu) as Json;
        });
      // Une routine ne lit rien chez un tiers sans l'accord du titulaire : la lecture est proposée (motif « routine »), dans
      // l'application retenue, et rien ne part avant le « oui ».
      const proposees = async () => (await lignes(titulaire, "SELECT outil, motif FROM a_valider ORDER BY id")).map((x) => `${x.outil} ${x.motif}`);
      // Sans nom : lancé, le défaut (Pipedrive) sert.
      expect(await lancerParRoutine({})).toMatchObject({ status: "started" });
      expect(await proposees()).toEqual(["t_k-pipedrive__list_deals routine"]);
      // Le défaut changé : la routine suivante prend le nouveau.
      expect((await choisir(jeton, { famille: "crm", application: "hubspot" })).statut).toBe(200);
      expect(await lancerParRoutine({})).toMatchObject({ status: "started" });
      expect((await proposees()).at(-1)).toMatch(/HUBSPOT_LIST_DEALS routine$/);
      expect(await proposees()).toHaveLength(2);
      // Un nom dans l'entrée d'une routine n'est jamais tapé par le titulaire : refusé, rien n'est lancé ni proposé.
      expect(await lancerParRoutine({ application: "pipedrive" })).toMatchObject({ status: "refused", reason: expect.stringContaining("the user did not name this application") });
      expect(await proposees()).toHaveLength(2);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 2 }]);
      expect(await versQui()).toEqual([]);
    } finally {
      WORKFLOWS.delete(g.id);
    }
  });

  it("(d) un workflow en pause reprend avec l'application figée à son lancement, même si le défaut change entre-temps", async () => {
    const { jeton, titulaire } = await deuxCrm("defaut-d@exemple.fr");
    const r = await lancerPar(titulaire, ...RELANCER);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await versQui()).toEqual(["pipedrive"]);
    // L'application retenue est dans l'état : une par famille.
    const [envoi] = await propositions(titulaire, r.id);
    expect(envoi.outil).toBe("envoyer_mail");
    // Pendant l'attente du « oui » : le défaut passe à HubSpot.
    expect((await choisir(jeton, { famille: "crm", application: "hubspot" })).statut).toBe(200);
    await viderJournaux();
    await decider(jeton, titulaire, envoi.id as number, "oui");
    // La tâche est proposée dans la même application qu'au lancement : Pipedrive, jamais HubSpot.
    const tache = (await propositions(titulaire, r.id)).at(-1)!;
    expect(tache).toMatchObject({ etat: "en_attente" });
    expect(String(tache.outil)).toMatch(/k-pipedrive__create_activity$/);
    expect((await propositions(titulaire, r.id)).map((x) => String(x.outil)).filter((o) => o.includes("HUBSPOT"))).toEqual([]);
    expect(await executions()).toEqual([]);
    expect(await entreeProposee(titulaire, tache.id as number)).toBeTruthy();
    // Un workflow lancé après le changement prend le nouveau défaut.
    const suivant = await lancerPar(titulaire, ...RELANCER);
    expect(suivant).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual(["HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA"]);
  });
});

describe("la table et les routes", () => {
  it("GET rend les familles avec les applications branchées dans l'ordre du branchement et celle qui sert ; le premier branchement fixe le défaut, sans rien demander", async () => {
    const { jeton, titulaire } = await inscrire("defaut-lire@exemple.fr");
    expect((await appel("/applications/defaut", jeton)).corps).toEqual({ familles: [] });
    expect(await table(titulaire)).toEqual([]);
    expect((await appel("/applications/cle", jeton, { application: "pipedrive", cle: { secret_text: JETON } })).statut).toBe(201);
    expect(await defaut(jeton)).toEqual({ famille: "crm", application: "pipedrive", branchees: ["pipedrive"] });
    // Écrit au branchement, sans que le titulaire ait rien choisi.
    expect(await table(titulaire)).toContainEqual({ famille: "crm", application: "pipedrive" });
    await brancher(jeton, "hubspot");
    // La deuxième arrive : le défaut ne bouge pas.
    expect(await defaut(jeton)).toEqual({ famille: "crm", application: "pipedrive", branchees: ["pipedrive", "hubspot"] });
    expect(await table(titulaire)).toContainEqual({ famille: "crm", application: "pipedrive" });
    // Seules les familles dont une application est branchée.
    for (const f of (await appel("/applications/defaut", jeton)).corps.familles as Json[]) {
      expect(f.branchees).toContain(f.application);
      expect(Object.keys(f).sort()).toEqual(["application", "branchees", "famille"]);
    }
  });

  it("l'ordre du branchement, pas l'ordre alphabétique : HubSpot branché le premier est le défaut", async () => {
    const { jeton } = await titulaireAvec("defaut-ordre@exemple.fr", { pipedrive: false, slugs: ["hubspot"] });
    expect((await appel("/applications/cle", jeton, { application: "pipedrive", cle: { secret_text: JETON } })).statut).toBe(201);
    expect(await defaut(jeton)).toEqual({ famille: "crm", application: "hubspot", branchees: ["hubspot", "pipedrive"] });
  });

  it("une application sans geste n'est jamais posée comme défaut : TikTok branché avant LinkedIn, c'est LinkedIn (relecture du 15.12.2026)", async () => {
    const { titulaire } = await inscrire("defaut-sans-geste@exemple.fr");
    // Deux serveurs branchés à la main (le faux fournisseur ne connaît pas TikTok) ; TikTok ne porte aucun geste (YouTube en porte un depuis W19).
    const brancherServeur = (application: string, quand: number) =>
      dans(titulaire, async (m) => {
        m.sql("INSERT INTO serveurs (id, nom, url, etat, empreinte, outils, cree_le, maj_le) VALUES (?, ?, ?, 'actif', 'x', '[]', ?, ?)", `c-${application}`, application, `https://${application}.example/mcp`, quand, quand);
        defauts.apresBranchement(m as unknown as VraiMagasin);
      });
    const reseaux = () => dans(titulaire, async (m) => defauts.lire(m as unknown as VraiMagasin).find((f) => f.famille === "reseaux_sociaux"));
    const ligne = async () => (await table(titulaire)).filter((x: Json) => x.famille === "reseaux_sociaux");
    await brancherServeur("tiktok", 1);
    // Seul TikTok : montré, jamais écrit (un geste à venir ne le ferait pas servir en silence).
    expect(await reseaux()).toEqual({ famille: "reseaux_sociaux", application: "tiktok", branchees: ["tiktok"] });
    expect(await ligne()).toEqual([]);
    await brancherServeur("linkedin", 2);
    expect(await reseaux()).toEqual({ famille: "reseaux_sociaux", application: "linkedin", branchees: ["tiktok", "linkedin"] });
    expect(await ligne()).toEqual([{ famille: "reseaux_sociaux", application: "linkedin" }]);
    // Le titulaire ne peut pas la choisir : elle ne servirait pas.
    await expect(dans(titulaire, async (m) => defauts.choisir(m as unknown as VraiMagasin, "reseaux_sociaux", "tiktok"))).rejects.toThrow("application sans geste dans cette famille");
    expect(await ligne()).toEqual([{ famille: "reseaux_sociaux", application: "linkedin" }]);
    // Une ligne d'avant la relecture, pour TikTok : jamais montrée, LinkedIn est dit, comme au lancement.
    await dans(titulaire, async (m) => m.sql("UPDATE applications_defaut SET application = 'tiktok' WHERE famille = 'reseaux_sociaux'"));
    expect(await reseaux()).toEqual({ famille: "reseaux_sociaux", application: "linkedin", branchees: ["tiktok", "linkedin"] });
  });

  it("PUT refuse une famille inconnue, une application non branchée, un corps invalide ; rien ne change", async () => {
    const { jeton, titulaire } = await titulaireAvec("defaut-put@exemple.fr");
    const avant = await table(titulaire);
    for (const corps of [
      { famille: "inconnue", application: "pipedrive" },
      { famille: "crm", application: "hubspot" },
      { famille: "crm", application: "zendesk" },
      // Une famille qui existe, avec une application d'une autre famille.
      { famille: "crm", application: "gmail" },
      { famille: "crm" },
      { application: "pipedrive" },
      { famille: 3, application: "pipedrive" },
      { famille: "crm", application: ["pipedrive"] },
      { famille: "__proto__", application: "pipedrive" },
      { famille: "constructor", application: "pipedrive" },
      {},
    ]) {
      const r = await choisir(jeton, corps);
      expect(r.statut, JSON.stringify(corps)).toBeGreaterThanOrEqual(400);
      expect(r.statut, JSON.stringify(corps)).toBeLessThan(500);
    }
    expect(await table(titulaire)).toEqual(avant);
    // Sans jeton : refusé.
    expect((await appel("/applications/defaut", undefined, { famille: "crm", application: "pipedrive" }, "PUT")).statut).toBe(401);
    expect((await appel("/applications/defaut")).statut).toBe(401);
  });

  it("retirer l'application par défaut passe le défaut à la première restante ; en retirer une autre ne le change pas", async () => {
    // Le défaut est Pipedrive : retirer HubSpot ne change rien, retirer Pipedrive passe à HubSpot.
    const a = await deuxCrm("defaut-retrait-a@exemple.fr");
    const hubspotA = await serveurHubspot(a.titulaire);
    expect((await appel("/outils/retirer", a.jeton, { id: hubspotA })).statut).toBe(200);
    expect(await defaut(a.jeton)).toEqual({ famille: "crm", application: "pipedrive", branchees: ["pipedrive"] });
    expect(await table(a.titulaire)).toContainEqual({ famille: "crm", application: "pipedrive" });

    const b = await deuxCrm("defaut-retrait-b@exemple.fr");
    expect((await appel("/outils/retirer", b.jeton, { id: "k-pipedrive" })).statut).toBe(200);
    expect(await defaut(b.jeton)).toEqual({ famille: "crm", application: "hubspot", branchees: ["hubspot"] });
    expect(await table(b.titulaire)).toContainEqual({ famille: "crm", application: "hubspot" });

    // Le défaut choisi (HubSpot) retiré : la première restante (Pipedrive) le remplace ; la dernière retirée, la famille s'efface.
    const c = await deuxCrm("defaut-retrait-c@exemple.fr");
    expect((await choisir(c.jeton, { famille: "crm", application: "hubspot" })).statut).toBe(200);
    expect((await appel("/outils/retirer", c.jeton, { id: await serveurHubspot(c.titulaire) })).statut).toBe(200);
    expect(await defaut(c.jeton)).toEqual({ famille: "crm", application: "pipedrive", branchees: ["pipedrive"] });
    expect((await appel("/outils/retirer", c.jeton, { id: "k-pipedrive" })).statut).toBe(200);
    expect(await defaut(c.jeton)).toBeUndefined();
    expect((await table(c.titulaire)).filter((x) => x.famille === "crm")).toEqual([]);

    // Un choix du titulaire sur une autre application que la première reste après le retrait de la première.
    const d = await deuxCrm("defaut-retrait-d@exemple.fr");
    expect((await choisir(d.jeton, { famille: "crm", application: "hubspot" })).statut).toBe(200);
    expect((await appel("/outils/retirer", d.jeton, { id: "k-pipedrive" })).statut).toBe(200);
    expect(await defaut(d.jeton)).toEqual({ famille: "crm", application: "hubspot", branchees: ["hubspot"] });
  });

  it("l'export du titulaire rend applications_defaut : famille, application, maj_le", async () => {
    const { jeton } = await deuxCrm("defaut-export@exemple.fr");
    const apres = Date.now();
    expect((await choisir(jeton, { famille: "crm", application: "hubspot" })).statut).toBe(200);
    const exporte = (await appel("/export", jeton)).corps as Json;
    expect(exporte.applications_defaut).toEqual(expect.arrayContaining([{ famille: "crm", application: "hubspot", maj_le: expect.any(Number) }]));
    const ligne = (exporte.applications_defaut as Json[]).find((x) => x.famille === "crm")!;
    expect(ligne.maj_le).toBeGreaterThanOrEqual(apres);
    // Des noms courts de MEGGA seulement.
    expect(Object.keys(ligne).sort()).toEqual(["application", "famille", "maj_le"]);
  });
});

describe("la migration 28 → 29", () => {
  /** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
  const reveiller = async (titulaire: string) =>
    runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
      etat.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      etat.storage.sql.exec(INDEX);
    });

  it("une instance d'avant (schéma 28, table absente) passe à 29 sans perdre ses applications, et prend la première branchée pour défaut", async () => {
    expect(VERSION_SCHEMA).toBe(41);
    const { jeton, titulaire } = await deuxCrm("defaut-migration@exemple.fr");
    const serveurs = await lignes(titulaire, "SELECT id, etat FROM serveurs ORDER BY cree_le");
    expect(serveurs).toHaveLength(2);
    await dans(titulaire, async (m) => {
      m.sql("DROP TABLE applications_defaut");
      m.sql("UPDATE reglages SET valeur = '28' WHERE cle = 'schema'");
    });
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m: any) => m.reglage("schema"))).toBe("41");
    expect(await lignes(titulaire, "SELECT id, etat FROM serveurs ORDER BY cree_le")).toEqual(serveurs);
    // Une instance d'avant n'a aucune ligne : la première branchée sert, avant même qu'on la lise.
    expect(await table(titulaire)).toEqual([]);
    expect(await defaut(jeton)).toEqual({ famille: "crm", application: "pipedrive", branchees: ["pipedrive", "hubspot"] });
    expect(await table(titulaire)).toContainEqual({ famille: "crm", application: "pipedrive" });
    // Et un lancement la prend aussi, avant toute lecture du défaut.
    await dans(titulaire, async (m) => m.sql("DELETE FROM applications_defaut"));
    expect(await lancerPar(titulaire, ...REVUE)).toMatchObject({ etat: "en_pause" });
    expect(await versQui()).toEqual(["pipedrive"]);
    // Rejouée, la migration ne change rien.
    await reveiller(titulaire);
    expect(await defaut(jeton)).toEqual({ famille: "crm", application: "pipedrive", branchees: ["pipedrive", "hubspot"] });
  });
});

describe("le catalogue : aucun workflow partagé ne nomme une application", () => {
  type Entree = { nom: string; specialistes: string[]; workflow: Json };
  const partages = PARTAGES as Entree[];
  const correspondances = (g: { graph: unknown[] }) => toutesLesEtapes(g as unknown as Graphe).filter((e) => e.type === "mapping").map((e) => correspondance(e as never));

  // Les workflows partagés qui posaient `application` en constante dans une correspondance avant le lot S1, avec leur version d'alors.
  // relancer-impaye passe à la version 2 au lot E du plan 29, puis 3 (le rappel après le mail) : sa version y est celle d'après.
  const MIGRES: [string, number][] = [
    ["tableau-visites-semaine", 1], ["point-mensuel", 1], ["relancer-impaye", 3], ["trier-ticket", 1], ["commenter-ticket", 1], ["resume-pr", 1],
    ["resume-page", 1], ["retour-commande", 1], ["point-ventes", 1], ["ruptures-stock", 1], ["resultats-campagnes", 1], ["brouillon-campagne", 1],
    ["point-paiements", 1], ["synthese-enquete", 1], ["point-avancement", 1], ["resume-canaux", 1], ["tableau-publicite-semaine", 2], ["alerte-budget-publicite", 1],
    ["rapport-positions", 1], ["candidatures-poste", 1], ["relancer-candidat", 1], ["synthese-demandes", 1], ["rapport-table", 1],
  ];

  it("aucune correspondance d'aucun workflow livré ne pose une clé « application » (constante ou autre)", () => {
    expect(partages.length).toBeGreaterThan(MIGRES.length);
    for (const x of partages) for (const c of correspondances(x.workflow as { graph: unknown[] })) expect(Object.keys(c), x.nom).not.toContain("application");
    for (const [id, g] of WORKFLOWS.entries()) for (const c of correspondances(g)) expect(Object.keys(c), id).not.toContain("application");
  });

  it("chacun des 23 workflows migrés déclare « application » dans son entrée (facultative) et sa version ne change pas (les pauses en cours reprennent)", () => {
    expect(new Set(MIGRES.map(([n]) => n)).size).toBe(23);
    for (const [nom, ancienne] of MIGRES) {
      const x = partages.find((y) => y.nom === nom);
      expect(x, nom).toBeDefined();
      const w = x!.workflow;
      expect(Object.keys(w.inputSchema.properties), nom).toContain("application");
      expect(w.inputSchema.properties.application.type, nom).toBe("string");
      expect(w.inputSchema.required ?? [], nom).not.toContain("application");
      expect(w.metadata.version, nom).toBe(ancienne);
      // Chargé : le premier spécialiste porte la copie vérifiée, qui laisse le choix au lancement.
      const g = WORKFLOWS.get(`${x!.specialistes[0]}.${nom}`)!;
      expect(g, nom).toBeDefined();
      expect(choixAuLancement(g), nom).toBe(true);
    }
  });
});
