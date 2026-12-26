// Le lot A4 du plan 29 (docs/clone-agent/29-plan-80-workflows.md, bloc A), en données seulement : les résultats des campagnes
// d'e-mailing vers Kit et Omnisend, le rapport de la semaine des régies vers Meta Ads et TikTok Ads, la publication vers Reddit
// et Pinterest, tous sur la voie du fournisseur de connexions. Le compte d'une régie, la communauté Reddit, le tableau et
// l'image Pinterest sont des entrées facultatives du geste, tapées par le titulaire ; chaque forme est fermée dans le fichier
// de son application, sauf le lien de l'image (choix de Julien du 15.12.2026 : l'épingle est toujours proposée). Les réponses
// sont celles de test/faux-modeles.js (REPONSES_A4), à la forme des schémas de sortie relevés : aucune réponse réelle.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { couperReponse, COUPES_REPONSE, coupeReponseDe } from "../commun/coupes";
import { DONNEES_LIVREES, empreinteGesteDe } from "../commun/empreintes-gestes";
import { GESTES } from "../commun/gestes";
import { contientSecret } from "../commun/secrets";
import specialistesJson from "../commun/specialistes.json";
import { FICHIERS_APPLICATIONS } from "../commun/tables-applications";
import { PARTAGES, WORKFLOWS } from "../commun/workflows";
import { contientA } from "../passerelle/src/classes";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { texteArguments } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, reglerConnexions, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const OUTILS = import.meta.glob("./outils/*.json", { eager: true, import: "default" }) as Record<string, { application: string; version: string; outils: Json[] }>;
const outilsDe = (application: string) => Object.values(OUTILS).find((f) => f.application === application)!;

const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string | undefined;
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** Un lancement direct par le titulaire : chaque champ tapé, `exacts` ceux écrits exactement (tous, par défaut). */
const lancer = (titulaire: string, id: string, entree: Json, o: Json = {}) =>
  dans(titulaire, async (m) => workflows.lancer(vrai(m), id, entree, { parLeTitulaire: true, tapes: Object.keys(entree), exacts: Object.keys(entree), ...o })) as Promise<Json>;
/** Les exécutions d'outils parties chez le faux fournisseur de connexions : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les appels aux modèles : par la passerelle, ou aux modèles maison quand la demande y reste. */
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
const redactions = async () => (await appelsModele()).filter((c) => c.includes("You write short, clear messages"));

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Brancher une application du faux fournisseur de connexions : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}
async function titulaireAvec(courriel: string, ...applications: string[]) {
  const t = await inscrire(courriel);
  for (const a of applications) await brancher(t.jeton, a);
  await viderJournaux();
  return t;
}
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const premier = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;
/** Les workflows qu'offrent le clone et une routine. */
const offerts = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
    return { titulaire: enumDe(workflows.lanceur(vrai(m))), routine: enumDe(workflows.lanceur(vrai(m), undefined, undefined, { sansLeTitulaire: true })) };
  });

beforeEach(async () => {
  await viderJournaux();
  await reglerConnexions({ defaut: true });
});
afterEach(async () => {
  await reglerConnexions({ defaut: true });
});

const A4 = ["reddit", "pinterest", "metaads", "tiktok_ads", "kit", "omnisend"] as const;
const COMPTE_META = "act_120210000000000001";
const ANNONCEUR = "7012345678901234567";
const TABLEAU = "987654321098765432";
const IMAGE = "https://images.boulangerie-rive.example/pains-de-fete.jpg";

/** Les correspondances portées, geste par geste. */
const PORTES: Record<string, Json> = {
  reseaux_sociaux__publier: {
    reddit: {
      outil: "REDDIT_CREATE_REDDIT_POST", version: "20261214_00", champs: { texte: "text", titre: "title", communaute: "subreddit" }, libres: ["text", "title"], constantes: { kind: "self" },
      communautes_reddit: ["subreddit"],
    },
    pinterest: {
      outil: "PINTEREST_CREATE_PIN", version: "20261123_00", champs: { texte: "description", titre: "title", tableau: "board_id", image: "media_source.url" }, libres: ["description", "title"],
      constantes: { "media_source.source_type": "image_url" }, tableaux_pinterest: ["board_id"],
    },
  },
  publicite__rapport: {
    metaads: {
      outil: "METAADS_GET_INSIGHTS", version: "20261211_00", champs: { compte: "object_id" },
      constantes: { level: "campaign", date_preset: "last_7d", fields: "campaign_name,impressions,clicks,spend,actions", "sort.0": "spend_descending", limit: 50 },
      comptes_meta_ads: ["object_id"], coupe: "metaads_insights_semaine",
    },
    tiktok_ads: {
      outil: "TIKTOK_ADS_GET_REPORT_INTEGRATED", version: "20261204_00", champs: { compte: "advertiser_id" },
      constantes: {
        report_type: "BASIC", data_level: "AUCTION_CAMPAIGN", "dimensions.0": "campaign_id", "metrics.0": "campaign_name", "metrics.1": "spend", "metrics.2": "impressions", "metrics.3": "clicks",
        "metrics.4": "conversion", order_field: "spend", order_type: "DESC", page_size: 50,
      },
      dates: { start_date: "il_y_a_7_jours", end_date: "hier" }, annonceurs_tiktok: ["advertiser_id"], coupe: "tiktok_rapport_semaine",
    },
  },
  emailing__rapports_campagnes: {
    kit: { outil: "KIT_LIST_BROADCAST_STATS", version: "20261210_00", champs: {}, constantes: { status: "completed", per_page: 5 }, coupe: "kit_diffusions" },
    omnisend: { outil: "OMNISEND_LIST_CAMPAIGNS", version: "20261211_00", champs: {}, constantes: { status: "sent", type: "regular", limit: 5 }, coupe: "omnisend_campagnes" },
  },
};
const AVANT: Record<string, string[]> = {
  reseaux_sociaux__publier: ["linkedin"],
  publicite__rapport: ["googleads"],
  emailing__rapports_campagnes: ["mailchimp", "brevo", "mailerlite"],
};
const gesteJson = (nom: string) => (table as Json).gestes[nom] as Json;

describe("la table du lot A4 : relue au chargement", () => {
  it("chaque geste porté va vers ses applications, à la suite de celles d'avant, avec la correspondance de l'étude", () => {
    for (const [geste, portes] of Object.entries(PORTES)) {
      const x = GESTES.get(geste)!;
      expect(Object.keys(x.applications), geste).toEqual([...AVANT[geste], ...Object.keys(portes)]);
      for (const [a, c] of Object.entries(portes)) expect(gesteJson(geste).applications[a], `${geste} ${a}`).toEqual(c);
    }
    // Les entrées nouvelles : facultatives, du texte ; le texte du post reste seul exigé.
    expect(gesteJson("reseaux_sociaux__publier").entree).toEqual({
      type: "object",
      properties: { texte: { type: "string" }, titre: { type: "string" }, communaute: { type: "string" }, tableau: { type: "string" }, image: { type: "string" } },
      required: ["texte"],
    });
    expect(gesteJson("publicite__rapport").entree).toEqual({ type: "object", properties: { compte: { type: "string" } } });
    // Ni Facebook, ni Instagram, ni YouTube, ni Google Business Profile, ni ActiveCampaign ; le budget ne change pas.
    for (const geste of Object.keys(PORTES)) for (const a of ["facebook", "instagram", "youtube", "google_business_profile", "googlemybusiness", "activecampaign"]) expect(GESTES.get(geste)!.applications[a], `${geste} ${a}`).toBeUndefined();
    expect(Object.keys(GESTES.get("publicite__budget")!.applications)).toEqual(["googleads"]);
  });

  it("les six fichiers suivent ceux du lot A3 dans la liste importée ; chaque outil est épinglé à la version de la table", () => {
    // Chargebee (lot A5, test/workflows-a5.test.ts) les suit, puis les deux du lot A6 (test/workflows-a6.test.ts) et
    // les deux du lot A7 (test/workflows-a7.test.ts), les deux du lot A9 (test/workflows-a9.test.ts) et les trois de W19.
    expect(FICHIERS_APPLICATIONS.slice(-25, -19).map(([n]) => n)).toEqual([...A4]);
    for (const [geste, portes] of Object.entries(PORTES))
      for (const [a, c] of Object.entries(portes)) {
        const f = outilsDe(a);
        expect(f.version, a).toBe(c.version);
        // W19 ajoute un outil à Pinterest, Kit et Omnisend (test/workflows-w19-diffusion.test.ts).
        const w19 = ["PINTEREST_GET_ACCOUNT_ANALYTICS", "KIT_CREATE_SUBSCRIBER", "OMNISEND_CREATE_OR_UPDATE_CONTACT"];
        expect(f.outils.map((o) => o.slug).filter((o) => !w19.includes(o)), a).toEqual([c.outil]);
        expect(gesteJson(geste).applications[a].version, a).toBe(f.version);
      }
  });

  it("les familles : Pinterest aux réseaux sociaux, TikTok Ads à la publicité, Kit et Omnisend à l'e-mailing", () => {
    const familles = (specialistesJson as Json).familles as Record<string, string[]>;
    expect(familles.reseaux_sociaux.slice(-2)).toEqual(["tiktok", "pinterest"]);
    expect(familles.reseaux_sociaux).toContain("reddit");
    expect(familles.publicite).toEqual(["googleads", "metaads", "tiktok_ads"]);
    expect(familles.emailing.slice(-2)).toEqual(["kit", "omnisend"]);
  });

  it("les workflows touchés prennent leurs entrées et les passent au geste ; version et consigne inchangées", () => {
    const pub = WORKFLOWS.get(premier("tableau-publicite-semaine"))! as unknown as Json;
    expect(pub.metadata.version).toBe(2);
    expect(pub.inputSchema.properties.compte).toEqual({ type: "string", description: "Only when the user gave the ad account id of the application: as the user wrote it." });
    expect(pub.inputSchema.required).toEqual(["sujet"]);
    expect(JSON.parse((pub.graph as Json[]).find((s) => s.id === "rapport-prepare")!.mapConfig)).toEqual({ compte: { initData: true, path: "compte" } });
    const post = WORKFLOWS.get(premier("rediger-post"))! as unknown as Json;
    expect(post.metadata.version).toBe(1);
    expect(post.inputSchema.required).toEqual(["sujet"]);
    expect(Object.keys(post.inputSchema.properties)).toEqual(["sujet", "elements", "ton", "langue", "application", "titre", "communaute", "tableau", "image"]);
    expect(JSON.parse((post.graph as Json[]).find((s) => s.id === "publication-prepare")!.mapConfig)).toEqual({
      texte: { step: "post", path: "text" },
      titre: { initData: true, path: "titre" },
      communaute: { initData: true, path: "communaute" },
      tableau: { initData: true, path: "tableau" },
      image: { initData: true, path: "image" },
    });
    // La consigne reste celle de Julien, écrite pour LinkedIn.
    expect(JSON.parse((post.graph as Json[]).find((s) => s.id === "consigne")!.mapConfig).prompt.template).toMatch(/^Write a LinkedIn post for the user/);
    // Les résultats des campagnes ne changent pas : Kit et Omnisend lisent sans entrée.
    const mails = WORKFLOWS.get(premier("resultats-campagnes"))! as unknown as Json;
    expect(JSON.parse((mails.graph as Json[]).find((s) => s.id === "rapports-prepare")!.mapConfig)).toEqual({});
  });
});

// Les réponses des coupes, à la forme des schémas de sortie relevés, avec ce que la coupe retire.
const META = (n: number) => ({
  data: Array.from({ length: n }, (_, i) => ({
    campaign_id: `12021000000000010${i}`, campaign_name: `Campagne ${i}`, account_id: "120210000000000001", impressions: "1000", clicks: "10", spend: "12.50",
    actions: [{ action_type: "purchase", value: "2" }], date_start: "2026-12-08", date_stop: "2026-12-14",
  })),
  paging: { cursors: { before: "QVFIUmFfYmVmb3Jl", after: "QVFIUmFfYWZ0ZXI" }, next: "https://graph.facebook.com/v21.0/act_120210000000000001/insights?after=QVFIUmFfYWZ0ZXI" },
});
const TIKTOK = (n: number) => ({
  rows: Array.from({ length: n }, (_, i) => ({ dimensions: { campaign_id: `179000000000000010${i}` }, metrics: { campaign_name: `Campagne ${i}`, spend: "5.00", impressions: "100", clicks: "3", conversion: "1" } })),
  has_more: false, page_info: { page: 1, page_size: 50, total_page: 1, total_number: n }, request_id: "20261215080000A1B2C3D4E5F6", next_cursor: "eyJwYWdlIjoyfQ",
});
const KIT = (n: number) => ({
  broadcasts: Array.from({ length: n }, (_, i) => ({
    id: 4321900 + i, subject: `Lettre ${i}`, send_at: "2026-12-10T08:00:00Z",
    stats: { status: "completed", progress: 100, recipients: 800, emails_opened: 400, open_rate: 50, total_clicks: 40, click_rate: 5, unsubscribes: 2, unsubscribe_rate: 0.25, show_total_clicks: true, open_tracking_disabled: false, click_tracking_disabled: false },
  })),
  pagination: { has_previous_page: false, has_next_page: false, start_cursor: "WzQzMjE5ODdd", end_cursor: "WzQzMjE5ODdd", per_page: 5 },
});
const OMNISEND = (n: number) => ({
  campaigns: Array.from({ length: n }, (_, i) => ({
    campaignID: `65a1b2c3d4e5f60718293a4${i}`, name: `Lettre ${i}`, subject: "Nos pains", type: "regular", status: "sent", fromName: "Camille Rive", segments: ["65a1b2c3d4e5f60718293a00"],
    createdAt: "2026-12-01T08:00:00Z", startDate: "2026-12-10T08:00:00Z", endDate: "2026-12-10T09:00:00Z", sent: 800, opened: 400, clicked: 40, bounced: 3, unsubscribed: 2, complained: 0,
  })),
  paging: { limit: 5, offset: 0, next: "https://api.omnisend.com/v5/campaigns?offset=5&limit=5" },
});
const COUPES: Record<string, { reponse: (n: number) => Json; racine: string; outil: string; application: string }> = {
  metaads_insights_semaine: { reponse: META, racine: "data", outil: "METAADS_GET_INSIGHTS", application: "metaads" },
  tiktok_rapport_semaine: { reponse: TIKTOK, racine: "rows", outil: "TIKTOK_ADS_GET_REPORT_INTEGRATED", application: "tiktok_ads" },
  kit_diffusions: { reponse: KIT, racine: "broadcasts", outil: "KIT_LIST_BROADCAST_STATS", application: "kit" },
  omnisend_campagnes: { reponse: OMNISEND, racine: "campaigns", outil: "OMNISEND_LIST_CAMPAIGNS", application: "omnisend" },
};
/** Ce que chaque coupe retire : identifiants, curseurs, liens, expéditeur et segments. */
const PARTIS = ["120210000000000", "1790000000000000", "4321900", "65a1b2c3", "QVFIUm", "eyJwYWdl", "WzQzMjE5", "https://", "Camille Rive", "20261215080000A1B2"];

describe("les coupes des quatre lectures", () => {
  it("chacune sur son outil, de son application, à son plafond", () => {
    for (const [coupe, { outil, application }] of Object.entries(COUPES)) {
      expect(COUPES_REPONSE[coupe], coupe).toMatchObject({ application, outil });
      expect(coupeReponseDe(coupe, outil), coupe).toBe(COUPES_REPONSE[coupe]);
      for (const autre of Object.values(COUPES).filter((x) => x.outil !== outil)) expect(coupeReponseDe(coupe, autre.outil), `${coupe} ${autre.outil}`).toBeUndefined();
    }
    expect(Object.fromEntries(Object.keys(COUPES).map((c) => [c, COUPES_REPONSE[c].plafond]))).toEqual({ metaads_insights_semaine: 100, tiktok_rapport_semaine: 50, kit_diffusions: 5, omnisend_campagnes: 5 });
  });

  it("normale : seuls les chiffres et les noms restent ; identifiants, curseurs, liens, expéditeur et segments partent", () => {
    expect(couperReponse(META(1), "metaads_insights_semaine")).toEqual({
      data: [{ campaign_name: "Campagne 0", impressions: "1000", clicks: "10", spend: "12.50", actions: [{ action_type: "purchase", value: "2" }], date_start: "2026-12-08", date_stop: "2026-12-14" }],
    });
    expect(couperReponse(TIKTOK(1), "tiktok_rapport_semaine")).toEqual({
      rows: [{ metrics: { campaign_name: "Campagne 0", spend: "5.00", impressions: "100", clicks: "3", conversion: "1" } }], has_more: false, page_info: { total_number: 1 },
    });
    expect(couperReponse(KIT(1), "kit_diffusions")).toEqual({
      broadcasts: [{
        subject: "Lettre 0", send_at: "2026-12-10T08:00:00Z",
        stats: { status: "completed", recipients: 800, emails_opened: 400, open_rate: 50, total_clicks: 40, click_rate: 5, unsubscribes: 2, unsubscribe_rate: 0.25, open_tracking_disabled: false, click_tracking_disabled: false },
      }],
      pagination: { has_next_page: false },
    });
    expect(couperReponse(OMNISEND(1), "omnisend_campagnes")).toEqual({
      campaigns: [{ name: "Lettre 0", subject: "Nos pains", type: "regular", status: "sent", startDate: "2026-12-10T08:00:00Z", endDate: "2026-12-10T09:00:00Z", sent: 800, opened: 400, clicked: 40, bounced: 3, unsubscribed: 2, complained: 0 }],
    });
    for (const [coupe, { reponse }] of Object.entries(COUPES)) {
      const texte = JSON.stringify(couperReponse(reponse(3), coupe));
      for (const parti of PARTIS) expect(texte, `${coupe} ${parti}`).not.toContain(parti);
      expect(contientSecret(texte), coupe).toBe(false);
    }
  });

  it("vide, elle se lit ; hors de sa forme ou au-delà du plafond, elle est refusée, fermée", () => {
    for (const [coupe, { reponse, racine }] of Object.entries(COUPES)) {
      expect(couperReponse(reponse(0), coupe), coupe).toMatchObject({ [racine]: [] });
      const { plafond, exiges } = COUPES_REPONSE[coupe];
      expect(couperReponse(reponse(plafond!), coupe), `${coupe} ${plafond}`).not.toBeNull();
      const un = reponse(1);
      for (const [cas, r] of [
        ["au-delà du plafond", reponse(plafond! + 1)],
        ["sans sa clé exigée", Object.fromEntries(Object.entries(un).filter(([k]) => k !== exiges![0]))],
        ["liste en objet", { ...un, [racine]: { a: 1 } }],
        ["racine en liste", [un]],
        ["vide", {}],
      ] as [string, unknown][])
        expect(couperReponse(r, coupe), `${coupe} ${cas}`).toBeNull();
    }
  });
});

describe("les formes des identifiants tapés : le compte Meta, l'annonceur TikTok, la communauté Reddit, le tableau Pinterest", () => {
  const RAPPORT = premier("tableau-publicite-semaine");
  const POST = premier("rediger-post");

  it("Meta : « act_ » puis des chiffres, tels qu'écrits ; sans « act_ », avec un zéro devant ou des lettres, refusé au lancement", async () => {
    const { titulaire } = await titulaireAvec("a4-meta-forme@exemple.fr", "metaads");
    for (const compte of ["120210000000000001", "act_", "act_0120210000000001", "act_12021a", "ACT_120210000000000001", "act_123456789012345678901", " act_1202"])
      expect(await lancer(titulaire, RAPPORT, { sujet: "La semaine", compte }), compte).toEqual({ refus: "identifiant" });
    // Écrit par le modèle, et non par le titulaire : refusé aussi.
    expect(await lancer(titulaire, RAPPORT, { sujet: "La semaine", compte: COMPTE_META }, { exacts: ["sujet"] })).toEqual({ refus: "identifiant" });
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(8);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("TikTok : des chiffres ; Reddit : lettres, chiffres et « _ », sans « r/ » ; Pinterest : des chiffres", async () => {
    const t = await titulaireAvec("a4-formes@exemple.fr", "tiktok_ads", "reddit", "pinterest");
    for (const compte of ["advertiser-7012", "07012345678901234567", "70123456789012345678901"])
      expect(await lancer(t.titulaire, RAPPORT, { sujet: "La semaine", compte }), compte).toEqual({ refus: "identifiant" });
    for (const communaute of ["r/boulangerie", "ab", "boulangerie geneve", "boulangerie-geneve", "a".repeat(22)])
      expect(await lancer(t.titulaire, POST, { sujet: "Nos pains", application: "reddit", titre: "Nos pains", communaute }), communaute).toEqual({ refus: "identifiant" });
    for (const tableau of ["pains-de-fete", "0987", "98765432109876543210123"])
      expect(await lancer(t.titulaire, POST, { sujet: "Nos pains", application: "pinterest", tableau, image: IMAGE }), tableau).toEqual({ refus: "identifiant" });
    expect(await executions()).toEqual([]);
  });

  it("les mesures : le compte Meta en « act_ » n'est jamais pris pour une donnée sensible ; un annonceur TikTok à clé de Luhn valable est refusé (un sur dix environ d'après la mesure du plan, non rejouée ici)", () => {
    expect(contientA(texteArguments({ object_id: COMPTE_META }))).toBe(false);
    expect(contientSecret(texteArguments({ object_id: COMPTE_META }))).toBe(false);
    // Des chiffres qui ont la longueur, le début et la clé d'une carte.
    expect(contientA(texteArguments({ object_id: "act_3515982603696650" }))).toBe(false);
    // Les mêmes chiffres sans « act_ » : 15 chiffres qui commencent par 1 ou 2 (« secu-fr »).
    expect(contientA(texteArguments({ object_id: "120210000000001" }))).toBe(true);
    expect(contientA(texteArguments({ advertiser_id: ANNONCEUR }))).toBe(false);
    // Accepté comme pour Asana au lot A1 : l'appel est alors refusé au sas.
    expect(contientA(texteArguments({ advertiser_id: "7012345678901234562" }))).toBe(true);
  });
});

describe("tableau-publicite-semaine, avec Meta Ads et TikTok Ads", () => {
  const ID = premier("tableau-publicite-semaine");

  it("Meta : le compte tapé part à object_id, avec les constantes de la table ; le rapport coupé est résumé et envoyé au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("a4-meta@exemple.fr", "metaads");
    const r = await lancer(titulaire, ID, { sujet: "La semaine", compte: COMPTE_META });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([
      { outil: "METAADS_GET_INSIGHTS", args: { object_id: COMPTE_META, level: "campaign", date_preset: "last_7d", fields: "campaign_name,impressions,clicks,spend,actions", sort: ["spend_descending"], limit: 50 } },
    ]);
    const redaction = (await redactions()).at(-1)!;
    expect(redaction).toContain("Soldes d'hiver");
    expect(redaction).toContain("812.40");
    for (const parti of PARTIS) expect(redaction, parti).not.toContain(parti);
    expect(redaction).not.toMatch(/_execution_message|Executed through the provider/);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe("a4-meta@exemple.fr");
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).length).toBe(1);
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("Meta : un compte dont les chiffres ont la clé d'une carte part de même", async () => {
    const { titulaire } = await titulaireAvec("a4-meta-cle@exemple.fr", "metaads");
    const compte = "act_3515982603696650";
    expect(await lancer(titulaire, ID, { sujet: "La semaine", compte })).toMatchObject({ etat: "en_pause" });
    expect((await executions()).map((x) => (x.args as { object_id: string }).object_id)).toEqual([compte]);
  });

  it("TikTok : l'annonceur tapé part à advertiser_id, les dates de la semaine posées par MEGGA ; les lignes coupées sont résumées", async () => {
    const { titulaire } = await titulaireAvec("a4-tiktok@exemple.fr", "tiktok_ads");
    const r = await lancer(titulaire, ID, { sujet: "La semaine", compte: ANNONCEUR });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [x] = await executions();
    expect(x.outil).toBe("TIKTOK_ADS_GET_REPORT_INTEGRATED");
    const { start_date, end_date, ...reste } = x.args;
    expect(reste).toEqual({
      advertiser_id: ANNONCEUR, report_type: "BASIC", data_level: "AUCTION_CAMPAIGN", dimensions: ["campaign_id"], metrics: ["campaign_name", "spend", "impressions", "clicks", "conversion"],
      order_field: "spend", order_type: "DESC", page_size: 50,
    });
    expect(start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(end_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(end_date) - Date.parse(start_date)).toBe(6 * 86_400_000);
    const redaction = (await redactions()).at(-1)!;
    expect(redaction).toContain("Atelier du samedi");
    for (const parti of PARTIS) expect(redaction, parti).not.toContain(parti);
  });

  it("sans compte : rien ne le contrôle au lancement ; Meta échoue à la lecture, avant tout appel et tout modèle, TikTok part sans annonceur", async () => {
    // L'outil de Meta exige object_id (son schéma) : le moteur refuse l'étape. Celui de TikTok n'exige que report_type.
    const meta = await titulaireAvec("a4-sans-compte-meta@exemple.fr", "metaads");
    expect(await lancer(meta.titulaire, ID, { sujet: "La semaine" })).toMatchObject({ etat: "echec" });
    expect(await executions()).toEqual([]);
    expect(await appelsModele()).toEqual([]);
    const tiktok = await titulaireAvec("a4-sans-compte-tiktok@exemple.fr", "tiktok_ads");
    await lancer(tiktok.titulaire, ID, { sujet: "La semaine" });
    const [x] = await executions();
    expect(x.outil).toBe("TIKTOK_ADS_GET_REPORT_INTEGRATED");
    expect(x.args.advertiser_id).toBeUndefined();
  });

  it("vide, une semaine se résume ; hors de sa forme, au-delà du plafond ou avec un secret, la lecture échoue avant tout modèle", async () => {
    const { titulaire } = await titulaireAvec("a4-meta-coupe@exemple.fr", "metaads");
    const fausses = [{}, { data: { a: 1 } }, META(101)];
    for (const a4Reponse of fausses) {
      await viderJournaux();
      await reglerConnexions({ w3: { a4Reponse } });
      expect(await lancer(titulaire, ID, { sujet: "La semaine", compte: COMPTE_META }), JSON.stringify(a4Reponse).slice(0, 40)).toMatchObject({ etat: "echec" });
      expect(await appelsModele()).toEqual([]);
    }
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(fausses.length);
    // Un nom de campagne piégé d'un mot de passe : la réponse coupée est vidée par le relais, la lecture échoue.
    await viderJournaux();
    const piegee = META(1);
    piegee.data[0].campaign_name = "Mot de passe : Sonnenblume-8841";
    await reglerConnexions({ w3: { a4Reponse: piegee } });
    expect(await lancer(titulaire, ID, { sujet: "La semaine", compte: COMPTE_META })).toMatchObject({ etat: "echec" });
    expect(await appelsModele()).toEqual([]);
    expect(await compteur(titulaire, "tiers_coupes_secrets")).toBe(1);
    await viderJournaux();
    await reglerConnexions({ w3: { a4Reponse: META(0) } });
    expect(await lancer(titulaire, ID, { sujet: "La semaine", compte: COMPTE_META })).toMatchObject({ etat: "en_pause" });
  });

  it("deux régies branchées : le défaut sert sans nom, puis celui que le titulaire choisit ; le nom tapé passe avant", async () => {
    const { jeton, titulaire } = await titulaireAvec("a4-regies-deux@exemple.fr", "googleads", "metaads");
    const lu = async (e: Json) => {
      await viderJournaux();
      await lancer(titulaire, ID, e);
      return (await executions()).map((x) => x.outil);
    };
    expect(await lu({ sujet: "La semaine" })).toEqual(["GOOGLEADS_SEARCH_GAQL"]);
    expect(await lu({ sujet: "La semaine", application: "metaads", compte: COMPTE_META })).toEqual(["METAADS_GET_INSIGHTS"]);
    expect((await appel("/applications/defaut", jeton, { famille: "publicite", application: "metaads" }, "PUT")).statut).toBe(200);
    expect(await lu({ sujet: "La semaine", compte: COMPTE_META })).toEqual(["METAADS_GET_INSIGHTS"]);
    expect(await lu({ sujet: "La semaine", application: " Googleads " })).toEqual(["GOOGLEADS_SEARCH_GAQL"]);
    // Google Ads ignore le compte : sa requête est une constante.
    expect(await lu({ sujet: "La semaine", application: "googleads", compte: COMPTE_META })).toEqual(["GOOGLEADS_SEARCH_GAQL"]);
  });
});

describe("resultats-campagnes, avec Kit et Omnisend", () => {
  const ID = premier("resultats-campagnes");

  for (const [a, outil, args, garde] of [
    ["kit", "KIT_LIST_BROADCAST_STATS", { status: "completed", per_page: 5 }, "Nos pains de fête"],
    ["omnisend", "OMNISEND_LIST_CAMPAIGNS", { status: "sent", type: "regular", limit: 5 }, "Lettre de décembre"],
  ] as const)
    it(`${a} : la liste part seule, par les constantes de la table, coupée ; le point est envoyé au titulaire au « oui »`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`a4-mails-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, ID, { sujet: "Le point" });
      expect(r).toMatchObject({ etat: "en_pause" });
      expect(await executions()).toEqual([{ outil, args }]);
      const redaction = (await redactions()).at(-1)!;
      expect(redaction).toContain(garde);
      for (const parti of PARTIS) expect(redaction, parti).not.toContain(parti);
      const props = await propositions(titulaire, r.id);
      expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
      await decider(jeton, titulaire, props[0].id as number, "oui");
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  it("deux outils d'e-mailing branchés : le premier branché sert sans nom, le nom tapé passe avant", async () => {
    const { titulaire } = await titulaireAvec("a4-mails-deux@exemple.fr", "kit", "omnisend");
    await lancer(titulaire, ID, { sujet: "Le point" });
    expect((await executions()).map((x) => x.outil)).toEqual(["KIT_LIST_BROADCAST_STATS"]);
    await viderJournaux();
    await lancer(titulaire, ID, { sujet: "Le point", application: "omnisend" });
    expect((await executions()).map((x) => x.outil)).toEqual(["OMNISEND_LIST_CAMPAIGNS"]);
  });

  it("une réponse hors de sa forme ou au-delà de cinq fait échouer la lecture, avant tout modèle", async () => {
    const { titulaire } = await titulaireAvec("a4-mails-forme@exemple.fr", "omnisend");
    const fausses = [{}, { campaigns: null }, OMNISEND(6)];
    for (const a4Reponse of fausses) {
      await viderJournaux();
      await reglerConnexions({ w3: { a4Reponse } });
      expect(await lancer(titulaire, ID, { sujet: "Le point" })).toMatchObject({ etat: "echec" });
      expect(await appelsModele()).toEqual([]);
    }
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(fausses.length);
  });
});

describe("rediger-post, avec Reddit et Pinterest", () => {
  const ID = premier("rediger-post");

  it("Reddit : le post rédigé, son titre et la communauté tapés sont proposés, puis partent au « oui »", async () => {
    const { jeton, titulaire } = await titulaireAvec("a4-reddit@exemple.fr", "reddit");
    const r = await lancer(titulaire, ID, { sujet: "Nos pains de fête", titre: "Nos pains de fête", communaute: "boulangerie_geneve" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([]);
    const props = await propositions(titulaire, r.id);
    expect(props).toHaveLength(1);
    const entree = await entreeProposee(titulaire, props[0].id as number);
    expect(entree).toMatchObject({ title: "Nos pains de fête", subreddit: "boulangerie_geneve", kind: "self" });
    expect(typeof entree.text).toBe("string");
    await decider(jeton, titulaire, props[0].id as number, "oui");
    const [x] = await executions();
    expect(x.outil).toBe("REDDIT_CREATE_REDDIT_POST");
    expect(x.args).toEqual({ text: entree.text, title: "Nos pains de fête", subreddit: "boulangerie_geneve", kind: "self" });
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("Pinterest : la description, le titre, le tableau et le lien de l'image tapés sont proposés, puis partent au « oui »", async () => {
    const { jeton, titulaire } = await titulaireAvec("a4-pinterest@exemple.fr", "pinterest");
    const r = await lancer(titulaire, ID, { sujet: "Nos pains de fête", titre: "Pains de fête", tableau: TABLEAU, image: IMAGE });
    expect(r).toMatchObject({ etat: "en_pause" });
    const props = await propositions(titulaire, r.id);
    expect(props).toHaveLength(1);
    await decider(jeton, titulaire, props[0].id as number, "oui");
    const [x] = await executions();
    expect(x.outil).toBe("PINTEREST_CREATE_PIN");
    const { description, ...reste } = x.args;
    expect(typeof description).toBe("string");
    expect(reste).toEqual({ title: "Pains de fête", board_id: TABLEAU, media_source: { source_type: "image_url", url: IMAGE } });
  });

  it("sans communauté, Reddit échoue après la rédaction, sans proposition ; sans image, l'épingle est proposée et part sans lien", async () => {
    // Rien ne les contrôle au lancement (les requis d'un fichier ne visent que les écritures contrôlées) : le moteur refuse
    // l'étape Reddit, dont l'outil exige subreddit ; media_source existe toujours chez Pinterest (son type est une constante).
    const reddit = await titulaireAvec("a4-reddit-sans@exemple.fr", "reddit");
    const r = await lancer(reddit.titulaire, ID, { sujet: "Nos pains", titre: "Nos pains" });
    expect(r).toMatchObject({ etat: "echec" });
    expect((await redactions()).length).toBeGreaterThan(0);
    expect(await propositions(reddit.titulaire, r.id)).toEqual([]);
    expect(await executions()).toEqual([]);
    const pin = await titulaireAvec("a4-pinterest-sans@exemple.fr", "pinterest");
    const p = await lancer(pin.titulaire, ID, { sujet: "Nos pains", tableau: TABLEAU });
    const [x] = await propositions(pin.titulaire, p.id);
    await decider(pin.jeton, pin.titulaire, x.id as number, "oui");
    const [e] = await executions();
    expect(e.args.media_source).toEqual({ source_type: "image_url" });
  });

  it("le « non » ferme la proposition : rien ne part, le workflow finit", async () => {
    const { jeton, titulaire } = await titulaireAvec("a4-reddit-non@exemple.fr", "reddit");
    const r = await lancer(titulaire, ID, { sujet: "Nos pains", titre: "Nos pains", communaute: "boulangerie_geneve" });
    const [p] = await propositions(titulaire, r.id);
    await decider(jeton, titulaire, p.id as number, "non");
    expect(await executions()).toEqual([]);
    expect(await etat(titulaire, r.id)).not.toBe("en_pause");
  });

  it("deux réseaux branchés : LinkedIn, branché le premier, sert sans nom ; Reddit tapé passe avant", async () => {
    const { titulaire } = await titulaireAvec("a4-reseaux-deux@exemple.fr", "linkedin", "reddit");
    const r1 = await lancer(titulaire, ID, { sujet: "Nos pains" });
    const e1 = await entreeProposee(titulaire, (await propositions(titulaire, r1.id))[0].id as number);
    expect(e1).toHaveProperty("commentary");
    const r2 = await lancer(titulaire, ID, { sujet: "Nos pains", application: "Reddit", titre: "Nos pains", communaute: "boulangerie_geneve" });
    const e2 = await entreeProposee(titulaire, (await propositions(titulaire, r2.id))[0].id as number);
    expect(e2).toMatchObject({ subreddit: "boulangerie_geneve", title: "Nos pains" });
    // Le nom d'une application que le titulaire n'a pas tapé : refusé.
    expect(await lancer(titulaire, ID, { sujet: "Nos pains", application: "reddit" }, { tapes: ["sujet"] })).toEqual({ refus: "application_tapee" });
  });
});

describe("les lanceurs et les pauses", () => {
  it("une routine ne reçoit aucun des trois : deux par le titulaire seul, le troisième publie en son nom", async () => {
    const { titulaire } = await titulaireAvec("a4-lanceurs@exemple.fr", "metaads", "kit", "reddit");
    const o = await offerts(titulaire);
    for (const nom of ["tableau-publicite-semaine", "resultats-campagnes", "rediger-post"]) {
      expect(o.titulaire.filter((x) => x.endsWith(`.${nom}`)), nom).toEqual([premier(nom)]);
      expect(o.routine.filter((x) => x.endsWith(`.${nom}`)), nom).toEqual([]);
    }
    expect(await dans(titulaire, async (m) => workflows.lancer(vrai(m), premier("rediger-post"), { sujet: "x" }, { parLeTitulaire: false }))).toEqual({ refus: "titulaire" });
  });

  it("pause puis reprise : la publication Reddit attend le « oui », une alarme ne la fait pas partir ; au « oui », elle part et le workflow finit", async () => {
    const { jeton, titulaire } = await titulaireAvec("a4-reprise@exemple.fr", "reddit");
    const r = await lancer(titulaire, premier("rediger-post"), { sujet: "Nos pains", titre: "Nos pains", communaute: "boulangerie_geneve" });
    expect(await etat(titulaire, r.id)).toBe("en_pause");
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect(await executions()).toEqual([]);
    const [p] = await propositions(titulaire, r.id);
    await decider(jeton, titulaire, p.id as number, "oui");
    expect((await executions()).map((x) => x.outil)).toEqual(["REDDIT_CREATE_REDDIT_POST"]);
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("au déploiement : l'en-tête de publier et de rapport change, celui des résultats des campagnes non", async () => {
    // La table d'avant A4, refaite : les entrées d'avant, sans les applications ajoutées ni leurs fichiers.
    const gestes = structuredClone((table as Json).gestes) as Json;
    gestes.reseaux_sociaux__publier.entree = { type: "object", properties: { texte: { type: "string" } }, required: ["texte"] };
    gestes.publicite__rapport.entree = { type: "object", properties: {} };
    for (const [geste, portes] of Object.entries(PORTES)) for (const a of Object.keys(portes)) delete gestes[geste].applications[a];
    const avant = { gestes, fichiers: new Map([...DONNEES_LIVREES.fichiers].filter(([a]) => !(A4 as readonly string[]).includes(a))) };
    for (const [geste, a, change] of [
      ["reseaux_sociaux__publier", "linkedin", true], ["publicite__rapport", "googleads", true],
      ["emailing__rapports_campagnes", "mailchimp", false], ["emailing__rapports_campagnes", "brevo", false], ["emailing__rapports_campagnes", "mailerlite", false],
      ["publicite__budget", "googleads", false],
    ] as const)
      expect((await empreinteGesteDe(avant, geste, [a])) !== (await empreinteGesteDe(DONNEES_LIVREES, geste, [a])), `${geste} ${a}`).toBe(change);
  });
});
