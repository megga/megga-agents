// Les workflows des spécialistes, sous-lot W7 (choix de Julien du 11.12.2026) : le rapport des positions et la synthèse d'une
// enquête. Une seule lecture d'application par workflow, la première, lancée par le titulaire seul ; chaque résultat va au
// titulaire par un e-mail proposé. Quatre formes fermées de plus pour les identifiants tapés (un fichier Google, un formulaire
// Typeform, une page Facebook, une propriété Search Console), le nom d'un outil coupé avec son empreinte au-delà de 64 signes
// (nomTiers), l'horloge comptée comme une valeur de MEGGA pour une lecture sans demande (calculDeMegga), et le lien d'une
// propriété Search Console tapée exactement compté comme donné par le titulaire (moteur.ts, liensDonnes). Les applications
// sont celles du faux fournisseur (test/faux-modeles.js), sous les noms et versions relevés le 11.12.2026 : aucun compte réel.
// L'alerte de budget, les classeurs et documents Google, et les pages Facebook sont laissés de côté : le sas ne les laisse pas
// passer (« laissés de côté »).

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import {
  FICHIER_GOOGLE, FORMES_FERMEES, FORMULAIRE_TYPEFORM, GESTES, gesteDe, GestesInvalides, LITIGE, lireGeste, lireGestes, NOM_TIERS_MAX, nomTiers, PAGE_FACEBOOK,
  PROPRIETE_SEARCH_CONSOLE, TEXTE_LIBRE_PAR_APPLICATION, UUID,
} from "../commun/gestes";
import { calculDeMegga, copieDuClone, PARTAGES, reserveAuTitulaire, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { contientSecret } from "../commun/secrets";
import { contientA } from "../passerelle/src/classes";
import { nouvelleTable, pseudonymiser } from "../passerelle/src/pseudonymes";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { garder } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: unknown, parLeTitulaire = true) =>
  dans(titulaire, async (m) => {
    const cles = parLeTitulaire ? Object.keys(entree as Json) : [];
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire, tapes: cles, exacts: cles });
  }) as Promise<Json>;
/** Un lancement par le clone, depuis la demande du titulaire : seuls les champs que la demande porte comptent comme tapés. */
const parLeClone = (titulaire: string, id: string, entree: Json, demande: string) => {
  const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }], id: crypto.randomUUID() };
  return dans(titulaire, async (m) =>
    workflows.lanceur(m as unknown as VraiMagasin)!.executer(
      { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: id, entree } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
    ),
  ) as Promise<Json>;
};
const derniere = async (titulaire: string) => ((await lignes(titulaire, "SELECT id, etat FROM workflows ORDER BY cree_le DESC, rowid DESC LIMIT 1")) as Json[])[0];
/** Les exécutions d'outils d'application parties chez le faux fournisseur : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les consignes envoyées à l'agent de rédaction, par la passerelle ou aux modèles maison. */
const redactions = async () =>
  (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps).filter((c) => c.includes("You write short, clear messages"));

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
  await viderJournaux();
}
async function titulaireAvec(courriel: string, ...slugs: string[]) {
  const t = await inscrire(courriel);
  for (const s of slugs) await brancher(t.jeton, s);
  return t;
}
/** Le résultat proposé au titulaire : un seul e-mail en attente, à sa propre adresse ; son « oui » l'envoie, rien d'autre ne part. */
async function resultatAuTitulaire(jeton: string, titulaire: string, courriel: string, id: string) {
  const props = (await propositions(titulaire, id)).filter((x) => x.etat === "en_attente");
  expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
  expect(props[0]).toMatchObject({ etat: "en_attente" });
  expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe(courriel);
  const avant = (await executions()).length;
  await decider(jeton, titulaire, props[0].id as number, "oui");
  expect((await executions()).length).toBe(avant);
  expect((await etat(titulaire, id)).etat).toBe("finie");
}
/** Le jour de l'instance (UTC, à un jour près selon son fuseau), décalé de `j` jours. */
const autourDe = (j: number) => [-1, 0, 1].map((d) => new Date(Date.now() + (j + d) * 86_400_000).toISOString().slice(0, 10));

const W7 = ["rapport-positions", "synthese-enquete"];
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const copie = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;
const POSITIONS = copie("rapport-positions");
const ENQUETE = copie("synthese-enquete");
/** Les outils d'un workflow, dans l'ordre du graphe. */
const outilsDe = (id: string) => toutesLesEtapes(WORKFLOWS.get(id)!).flatMap((e) => (e.type === "tool" ? [e.toolId as string] : []));

const SITE = "https://www.boulangerie.example/";
const FORMULAIRE = "aBc123XyZ";
// Un numéro de page qu'aucun détecteur de données sensibles ne prend : pour sa forme seule.
const PAGE = "61550123456789";
const OUTIL_POSITIONS = "GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY";

/** Un workflow vérifié, livré le temps d'un essai. */
async function avec<T>(g: Json, f: (id: string) => Promise<T>): Promise<T> {
  WORKFLOWS.set(g.id, verifier(g as never));
  try {
    return await f(g.id);
  } finally {
    WORKFLOWS.delete(g.id);
  }
}

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("la table de W7 : relue au chargement", () => {
  it("deux lectures, chacune à sa version relevée, ses constantes et la forme fermée de son identifiant tapé", () => {
    const g = lireGestes(table);
    const attendus: Record<string, [string[], Json]> = {
      referencement__positions: [
        ["site", "debut", "fin"],
        {
          google_search_console: {
            outil: OUTIL_POSITIONS, version: "20261116_00", champs: { site: "site_url", debut: "start_date", fin: "end_date" },
            constantes: { "dimensions.0": "query", row_limit: 25 }, proprietes_search_console: ["site_url"],
          },
        },
      ],
      formulaires_enquetes__reponses: [
        ["formulaire"],
        { typeform: { outil: "TYPEFORM_GET_FORM_RESPONSES", version: "20261201_00", champs: { formulaire: "form_id" }, constantes: { page_size: 25, "response_type.0": "completed" }, formulaires_typeform: ["form_id"] } },
      ],
    };
    for (const [n, [entree, applications]] of Object.entries(attendus)) {
      const x = g.get(n)!;
      expect(x.genre, n).toBe("lire");
      expect(Object.keys(x.entree.properties), n).toEqual(entree);
      expect(x.applications, n).toEqual(applications);
    }
  });

  it("aucun classeur, document ni dossier Google, aucune alerte de budget, aucune page Facebook : laissés de côté", () => {
    expect(JSON.stringify(table)).not.toMatch(/GOOGLESHEETS_|GOOGLEDOCS_|GOOGLEDRIVE_|FACEBOOK_|amount_micros/);
    for (const n of ["publicite__budget", "reseaux_sociaux__resultats_page", "reseaux_sociaux__messages_page"]) expect(gesteDe(`geste_${n}`), n).toBeNull();
    const noms = (PARTAGES as Json[]).map((x) => x.nom);
    for (const n of ["ajouter-ligne-tableur", "rapport-tableur", "document-modele", "alerte-budget-publicite", "resultats-page", "brouillons-messages-page"])
      expect(noms, n).not.toContain(n);
    // Pourquoi. L'identifiant d'un classeur ou d'un document Google (44 lettres et chiffres) a la forme d'un secret : le sas
    // refuserait l'appel, le relais retirerait la réponse qui le porte.
    const fichier = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";
    expect(FICHIER_GOOGLE.test(fichier)).toBe(true);
    expect(contientSecret(JSON.stringify({ spreadsheet_id: fichier, range: "A1:Z26" }))).toBe(true);
    // Un montant en micros (dès 1 franc, sept chiffres) est masqué avant le modèle : l'alerte ne pourrait comparer aucun
    // budget à aucune dépense.
    const { texte } = pseudonymiser('{"amountMicros":"10000000","costMicros":"400000000"}', nouvelleTable(), []);
    expect(texte).not.toMatch(/\d{7}/);
    // Un numéro de page de quinze chiffres commençant par 1 a la forme d'un numéro de sécurité sociale : le sas refuserait
    // l'appel (tiers.filtre), pour la plupart des pages.
    const page = "100064523456789";
    expect(PAGE_FACEBOOK.test(page)).toBe(true);
    expect(contientA(JSON.stringify({ page_id: page, metrics: "page_follows" }))).toBe(true);
  });

  it("les quatre formes de W7 : la valeur entière, rien d'autre", () => {
    const cas: [RegExp, string[], string[]][] = [
      [FICHIER_GOOGLE, ["a".repeat(25), "1BxiMVs0XRA5nFMdKvBdBZjg-_7", "z".repeat(64)], ["a".repeat(24), "a".repeat(65), "1BxiMVs0XRA5nFMdKvBdBZjg.x", "../../1BxiMVs0XRA5nFMdKvBdBZ", `${"a".repeat(30)} `, "1BxiMVs0XRA5nFMdKvBdBZjgｍ"]],
      [FORMULAIRE_TYPEFORM, [FORMULAIRE, "abcdef", "A1".repeat(8)], ["abcde", "a".repeat(17), "abc-123", "abc_1234", "abc 1234", "../forms", "ａbcdef"]],
      [PAGE_FACEBOOK, [PAGE, "1", "9".repeat(20)], ["", "1".repeat(21), "12a", "-1", "1 2", "me", "١٢٣"]],
      [
        PROPRIETE_SEARCH_CONSOLE,
        [SITE, "http://boulangerie.example/", "https://boulangerie.example/fr/blog/", "sc-domain:boulangerie.example", "sc-domain:a-b.co.uk", "https://xn--bckerei-5wa.example/"],
        [
          "boulangerie.example", "https://boulangerie.example", "https://WWW.boulangerie.example/", "ftp://boulangerie.example/", "https://boulangerie.example:8080/",
          "https://boulangerie.example/?q=1", "https://boulangerie.example/#x", "https://user@boulangerie.example/", "sc-domain:Boulangerie.example", "sc-domain:boulangerie.example/",
          "sc-domain:-a.example", "https://boulangerie.example/ x", " sc-domain:boulangerie.example", "https://localhost/", "sc-domain:boulangerie", `https://a.example/${"x".repeat(300)}`,
        ],
      ],
    ];
    for (const [forme, bonnes, mauvaises] of cas) {
      for (const v of bonnes) expect(forme.test(v), v).toBe(true);
      for (const v of mauvaises) expect(forme.test(v), v).toBe(false);
    }
    expect(Object.keys(FORMES_FERMEES)).toEqual(["uuids", "litiges", "fichiers_google", "formulaires_typeform", "pages_facebook", "proprietes_search_console"]);
    expect(FORMES_FERMEES.uuids).toBe(UUID);
    expect(FORMES_FERMEES.litiges).toBe(LITIGE);
  });

  it("chaque forme de W7 : sur le chemin d'une chaîne tapée du geste, une fois, jamais deux formes sur le même chemin", () => {
    const geste = (app: Json = {}) => () =>
      lireGeste("documents_notes__essai", {
        genre: "lire",
        entree: { type: "object", properties: { id: { type: "string" }, texte: { type: "string" } }, required: ["id"] },
        applications: { essai: { outil: "LIRE_ESSAI", champs: { id: "ident", texte: "corps" }, ...app } },
      });
    for (const f of ["fichiers_google", "formulaires_typeform", "pages_facebook", "proprietes_search_console"]) {
      expect(geste({ [f]: ["ident"] }), f).not.toThrow();
      for (const v of [[], ["ident", "ident"], ["autre"], "ident"]) expect(geste({ [f]: v }), `${f} ${JSON.stringify(v)}`).toThrow(GestesInvalides);
      expect(geste({ [f]: ["ident"], uuids: ["ident"] }), f).toThrow(GestesInvalides);
      expect(geste({ [f]: ["ident"], entiers: ["ident"] }), f).toThrow(GestesInvalides);
      expect(geste({ [f]: ["corps"], libres: ["corps"] }), f).toThrow(GestesInvalides);
      // Une forme inconnue : refusée comme toute clé que la correspondance ne connaît pas.
      expect(geste({ [`${f}_x`]: ["ident"] }), f).toThrow(GestesInvalides);
    }
  });

  it("les textes libres de W6 restent les seuls : un titre ou un corps de document Google, refusé", () => {
    expect(TEXTE_LIBRE_PAR_APPLICATION).toEqual({ title: ["linear", "notion"], description: ["linear"], markdown: ["notion"], uncategorized_text: ["stripe"] });
    const geste = (libre: string) => () =>
      lireGeste("documents_notes__essai", {
        genre: "engager",
        entree: { type: "object", properties: { corps: { type: "string" } }, required: ["corps"] },
        applications: { googledocs: { outil: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN", champs: { corps: libre }, libres: [libre] } },
      });
    for (const libre of ["title", "markdown", "markdown_text"]) expect(geste(libre), libre).toThrow(/libre « .+ » invalide/);
  });
});

describe("le nom d'un outil tiers : le même pour l'instance et le pont", () => {
  it("64 signes ou moins : tel quel, au signe près ; au-delà, un début, puis l'empreinte du nom entier, en 64 signes", () => {
    expect(nomTiers("c-zendesk", "ZENDESK_REPLY_ZENDESK_TICKET")).toBe("t_c-zendesk__ZENDESK_REPLY_ZENDESK_TICKET");
    expect(nomTiers("notion", "notion-search")).toBe("t_notion__notion-search");
    expect(nomTiers("essai", "notes.creer")).toBe("t_essai__notes_creer");
    const juste = "x".repeat(NOM_TIERS_MAX - "t_c-essai__".length);
    expect(nomTiers("c-essai", juste)).toBe(`t_c-essai__${juste}`);
    const plein = `t_c-google_search_console__${OUTIL_POSITIONS}`;
    expect(plein.length).toBe(71);
    const coupe = nomTiers("c-google_search_console", OUTIL_POSITIONS);
    expect(coupe).toHaveLength(NOM_TIERS_MAX);
    expect(coupe).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(coupe.startsWith(plein.slice(0, NOM_TIERS_MAX - 14))).toBe(true);
    expect(coupe).toMatch(/_[0-9a-z]{13}$/);
    expect(nomTiers("c-google_search_console", OUTIL_POSITIONS)).toBe(coupe);
    // Deux noms au même début ne se confondent plus.
    expect(nomTiers("c-google_search_console", `${OUTIL_POSITIONS}_V2`)).not.toBe(coupe);
    expect(nomTiers("c-essai", `${"x".repeat(60)}A`)).not.toBe(nomTiers("c-essai", `${"x".repeat(60)}B`));
    // Le serveur le plus long d'une application (« c- » et 40 signes) garde son « t_<serveur>__ ».
    const serveur = `c-${"a".repeat(40)}`;
    expect(nomTiers(serveur, "B".repeat(80)).startsWith(`t_${serveur}__`)).toBe(true);
  });

  it("l'instance garde le même nom ; deux outils au même début restent deux, quand la coupe d'avant n'en gardait qu'un", () => {
    const outil = (nom: string) => ({ nom, description: "Read.", schema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } });
    const a = OUTIL_POSITIONS;
    const b = `${OUTIL_POSITIONS}_V2`;
    expect(`t_c-google_search_console__${a}`.slice(0, 64)).toBe(`t_c-google_search_console__${b}`.slice(0, 64));
    const { gardes } = garder("c-google_search_console", { id: "c-google_search_console", nom: "Search Console", url: "https://x.example" }, { outils: [outil(a), outil(b)] });
    expect(gardes.map((x) => [x.nom, x.modele])).toEqual([
      [a, nomTiers("c-google_search_console", a)],
      [b, nomTiers("c-google_search_console", b)],
    ]);
  });
});

describe("l'horloge, une valeur de MEGGA", () => {
  /** Le rapport des positions dont le début est calculé depuis une date de l'entrée. */
  const mixte = () => {
    const g = structuredClone(WORKFLOWS.get(POSITIONS)!) as unknown as Json;
    g.id = `${g.metadata.specialiste}.positions-essai-w7`;
    g.inputSchema.properties.depuis = { type: "string" };
    (g.graph as Json[]).find((e) => e.id === "debut")!.args.date = { initData: true, path: "depuis" };
    return g;
  };

  it("un calcul fait seulement de l'horloge et de constantes compte ; un calcul qui prend l'entrée, non ; une autre étape, non", () => {
    const g = WORKFLOWS.get(POSITIONS)!;
    expect(calculDeMegga(g, "debut")).toBe(true);
    expect(calculDeMegga(g, "fin")).toBe(true);
    expect(calculDeMegga(WORKFLOWS.get("finance-bookkeeper-controller.relancer-impaye")!, "jour")).toBe(true);
    for (const e of ["positions-prepare", "positions", "consigne", "rapport", "absente"]) expect(calculDeMegga(g, e), e).toBe(false);
    const m = verifier(mixte() as never);
    expect(calculDeMegga(m, "debut")).toBe(false);
    expect(calculDeMegga(m, "fin")).toBe(true);
  });

  it("le rapport des positions part sans demande, ses dates calculées par l'horloge ; un début tiré de l'entrée le fait proposer", async () => {
    const { titulaire } = await titulaireAvec("w7-horloge@exemple.fr", "google_search_console");
    const r = await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [x] = await executions();
    expect(x.outil).toBe(OUTIL_POSITIONS);
    expect(autourDe(-30)).toContain(x.args.start_date);
    expect(autourDe(-3)).toContain(x.args.end_date);
    await viderJournaux();
    // Le calcul du début prend une date tapée par le titulaire : sa valeur ne vient plus de MEGGA seul, la lecture est proposée.
    const proposee = await avec(mixte(), (id) => lancer(titulaire, id, { site: SITE, sujet: "Positions", depuis: "2026-12-01" }));
    expect(await executions()).toEqual([]);
    expect((await etat(titulaire, proposee.id)).etat).toBe("en_pause");
    expect((await propositions(titulaire, proposee.id)).map((p) => p.outil)).toEqual([nomTiers("c-google_search_console", OUTIL_POSITIONS)]);
  });
});

describe("les workflows de W7 : relus au chargement", () => {
  it("chacun recopié sous ses spécialistes, réservé au titulaire, lit en premier ; le premier spécialiste porte la copie du clone", () => {
    const specialistes: Record<string, string[]> = {
      "rapport-positions": ["marketing-seo-specialist", "marketing-aeo-foundations", "marketing-agentic-search-optimizer"],
      "synthese-enquete": ["product-feedback-synthesizer", "design-ux-researcher", "organizational-psychologist"],
    };
    const lecture: Record<string, string> = {
      "rapport-positions": "geste_referencement__positions",
      "synthese-enquete": "geste_formulaires_enquetes__reponses",
    };
    for (const nom of W7) {
      const x = partage(nom);
      expect(x.specialistes, nom).toEqual(specialistes[nom]);
      expect(x.workflow.metadata, nom).toEqual({ version: 1, source: "MEGGA", parLeTitulaire: true });
      for (const [i, s] of (x.specialistes as string[]).entries()) {
        const g = WORKFLOWS.get(`${s}.${nom}`)!;
        expect(reserveAuTitulaire(g), g.id).toBe(true);
        expect(copieDuClone(g), g.id).toBe(i === 0);
        expect(outilsDe(g.id), g.id).toEqual([lecture[nom], "clone_envoyer_mail"]);
      }
    }
  });

  it("une adresse ou un identifiant tirés de la lecture sont refusés au chargement ; aucune rédaction ne s'arrête", () => {
    const casse = (id: string, etape: string, f: (c: Json) => Json) => {
      const x = structuredClone(WORKFLOWS.get(id)!) as unknown as Json;
      const e = (x.graph as Json[]).find((y) => y.id === etape)!;
      e.mapConfig = JSON.stringify(f(JSON.parse(e.mapConfig)));
      return () => verifier(x as never);
    };
    expect(casse(ENQUETE, "envoi-prepare", (c) => ({ ...c, a: { step: "reponses", path: "contenu" } }))).toThrow(/un contenu lu ne remplit pas/);
    expect(casse(POSITIONS, "envoi-prepare", (c) => ({ ...c, a: { step: "positions", path: "contenu" } }))).toThrow(/un contenu lu ne remplit pas/);
    for (const n of W7) expect(toutesLesEtapes(WORKFLOWS.get(copie(n))!).some((e) => e.type === "agent" && e.arret), n).toBe(false);
  });
});

describe("le rapport des positions", () => {
  it("la propriété tapée part telle quelle, par l'outil au nom coupé ; le rapport va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w7-positions@exemple.fr", "google_search_console");
    const r = await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    const [x] = await executions();
    expect(x).toEqual({ outil: OUTIL_POSITIONS, args: { site_url: SITE, start_date: x.args.start_date, end_date: x.args.end_date, dimensions: ["query"], row_limit: 25 } });
    const [redaction] = await redactions();
    expect(redaction).toContain("boulangerie lausanne");
    expect(redaction).toContain(`<from>${x.args.start_date}</from>`);
    await resultatAuTitulaire(jeton, titulaire, "w7-positions@exemple.fr", r.id);
  });

  it("le site d'un autre domaine que le courriel du titulaire, tapé exactement : un lien qu'il a donné, la lecture part seule", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-lien@exemple.fr", "google_search_console");
    // Par le clone, la propriété écrite telle quelle dans la demande.
    await parLeClone(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, `Fais-moi le rapport des positions de ${SITE} sur le dernier mois.`);
    const w = await derniere(titulaire);
    expect((await executions()).map((x) => [x.outil, x.args.site_url])).toEqual([[OUTIL_POSITIONS, SITE]]);
    expect((await propositions(titulaire, w.id)).map((x) => x.outil)).toEqual(["envoyer_mail"]);
    // Une propriété de domaine, de même.
    await viderJournaux();
    await parLeClone(titulaire, POSITIONS, { site: "sc-domain:boulangerie.example", sujet: "Positions" }, "Le rapport des positions de sc-domain:boulangerie.example, merci.");
    expect((await executions()).map((x) => x.args.site_url)).toEqual(["sc-domain:boulangerie.example"]);
    expect(await compteur(titulaire, "liens_inconnus")).toBe(0);
  });

  it("un second lien, tapé mais hors d'une forme fermée, dans les mêmes arguments : la lecture reste proposée, rien ne part", async () => {
    // Le geste des positions, avec un filtre de page en plus : un champ tapé par le titulaire, sans forme fermée.
    const nom = "referencement__positions_filtre";
    const def = structuredClone((table as Json).gestes.referencement__positions);
    def.entree.properties.filtre = { type: "string" };
    def.applications.google_search_console.champs.filtre = "dimension_filter_groups.0.filters.0.expression";
    GESTES.set(nom, lireGeste(nom, def));
    const g = structuredClone(WORKFLOWS.get(POSITIONS)!) as unknown as Json;
    g.id = `${g.metadata.specialiste}.positions-filtre-w7`;
    g.inputSchema.properties.filtre = { type: "string" };
    const prepare = (g.graph as Json[]).find((e) => e.id === "positions-prepare")!;
    prepare.mapConfig = JSON.stringify({ ...JSON.parse(prepare.mapConfig), filtre: { initData: true, path: "filtre" } });
    (g.graph as Json[]).find((e) => e.id === "positions")!.toolId = `geste_${nom}`;
    try {
      const { titulaire } = await titulaireAvec("w7-positions-second@exemple.fr", "google_search_console");
      const r = await avec(g, (id) => lancer(titulaire, id, { site: SITE, filtre: "https://autre.example/promo", sujet: "Positions" }));
      expect(await executions()).toEqual([]);
      const [p] = await propositions(titulaire, r.id);
      expect(p).toMatchObject({ outil: nomTiers("c-google_search_console", OUTIL_POSITIONS), motif: "lien", etat: "en_attente" });
      expect(await compteur(titulaire, "liens_inconnus")).toBe(1);
      // Le lien du site lui-même, posé dans le filtre : lu comme toute autre valeur, il reste inconnu.
      const s2 = await avec(g, (id) => lancer(titulaire, id, { site: SITE, filtre: SITE, sujet: "Positions" }));
      expect((await propositions(titulaire, s2.id)).map((x) => x.motif)).toEqual(["lien"]);
      expect(await executions()).toEqual([]);
    } finally {
      GESTES.delete(nom);
    }
  });

  it("sans le titulaire (une routine) ni par un agent, la propriété ne compte jamais comme donnée : rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-routine@exemple.fr", "google_search_console");
    // La copie livrée : refusée à une routine et à un agent avant toute étape.
    expect(await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, false)).toEqual({ refus: "titulaire" });
    const parUnAgent = await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, POSITIONS, { site: SITE, sujet: "Positions" }, { parLeTitulaire: true, agent: 1, droits: { outils: ["envoyer_mail"], applications: ["google_search_console"], lecture: false } }),
    );
    expect(parUnAgent).toEqual({ refus: "titulaire" });
    // Une copie sans la marque, lancée comme une routine, la propriété donnée comme exacte : l'entrée d'une routine compte comme
    // un contenu reçu, et un contenu reçu ne remplit jamais un identifiant ; l'étape échoue avant le sas.
    const g = structuredClone(WORKFLOWS.get(POSITIONS)!) as unknown as Json;
    g.id = `${g.metadata.specialiste}.positions-routine-w7`;
    delete g.metadata.parLeTitulaire;
    const r = (await avec(g, (id) =>
      dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, { site: SITE, sujet: "Positions" }, { parLeTitulaire: false, tapes: ["site"], exacts: ["site"] })),
    )) as Json;
    expect((await etat(titulaire, r.id)).etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_contenu_recu")).toBe(1);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("une propriété de domaine passe aussi ; une propriété mal formée fait échouer le workflow avant toute lecture", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-forme@exemple.fr", "google_search_console");
    await lancer(titulaire, POSITIONS, { site: "sc-domain:boulangerie.example", sujet: "Positions" });
    expect((await executions()).map((x) => x.args.site_url)).toEqual(["sc-domain:boulangerie.example"]);
    await viderJournaux();
    const formes = ["boulangerie.example", "https://boulangerie.example", "https://WWW.boulangerie.example/", "https://boulangerie.example/?q=1", "sc-domain:Boulangerie.example", "ftp://boulangerie.example/"];
    for (const site of formes) {
      const r = await lancer(titulaire, POSITIONS, { site, sujet: "Positions" });
      expect((await etat(titulaire, r.id)).etat, site).toBe("echec");
      expect(await propositions(titulaire, r.id), site).toEqual([]);
    }
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(formes.length);
    expect(await executions()).toEqual([]);
  });

  it("une propriété que la demande ne porte pas exactement : le workflow échoue ; écrite telle quelle, la lecture part", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-tape@exemple.fr", "google_search_console");
    await parLeClone(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, "Fais-moi le rapport des positions de mon site.");
    expect((await derniere(titulaire)).etat).toBe("echec");
    await parLeClone(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, "Fais-moi le rapport des positions de https://www.boulangerie.example");
    expect((await derniere(titulaire)).etat).toBe("echec");
    // Tapée mais pas exacte (un appel direct sans les champs exacts) : de même.
    const direct = (await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, POSITIONS, { site: SITE, sujet: "Positions" }, { parLeTitulaire: true, tapes: ["site", "sujet"] }),
    )) as Json;
    expect((await etat(titulaire, direct.id)).etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(3);
    expect(await executions()).toEqual([]);
    await parLeClone(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, `Fais-moi le rapport des positions de ${SITE} sur le dernier mois.`);
    expect((await derniere(titulaire)).etat).toBe("en_pause");
    expect((await executions()).map((x) => x.outil)).toEqual([OUTIL_POSITIONS]);
  });
});

describe("la synthèse d'une enquête", () => {
  it("les réponses complètes du formulaire tapé partent seules ; la synthèse n'invente aucune question, elle va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w7-enquete@exemple.fr", "typeform");
    const r = await lancer(titulaire, ENQUETE, { formulaire: FORMULAIRE, sujet: "Enquête" });
    expect(await executions()).toEqual([{ outil: "TYPEFORM_GET_FORM_RESPONSES", args: { form_id: FORMULAIRE, page_size: 25, response_type: ["completed"] } }]);
    const [redaction] = await redactions();
    expect(redaction).toContain("never invent or guess a question");
    expect(redaction).toContain("Livraison trop lente");
    await resultatAuTitulaire(jeton, titulaire, "w7-enquete@exemple.fr", r.id);
  });

  it("un formulaire mal formé, ou que la demande ne porte pas exactement : le workflow échoue, rien n'est lu", async () => {
    const { titulaire } = await titulaireAvec("w7-enquete-forme@exemple.fr", "typeform");
    const formes = ["abc", "a".repeat(17), "abc-1234", "../forms", "abc 1234"];
    for (const formulaire of formes) {
      const r = await lancer(titulaire, ENQUETE, { formulaire, sujet: "Enquête" });
      expect((await etat(titulaire, r.id)).etat, formulaire).toBe("echec");
    }
    await parLeClone(titulaire, ENQUETE, { formulaire: FORMULAIRE, sujet: "Enquête" }, "Fais la synthèse de mon enquête de satisfaction.");
    expect((await derniere(titulaire)).etat).toBe("echec");
    await parLeClone(titulaire, ENQUETE, { formulaire: FORMULAIRE, sujet: "Enquête" }, `Fais la synthèse de mon enquête ${FORMULAIRE.toLowerCase()}.`);
    expect((await derniere(titulaire)).etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(formes.length + 2);
    expect(await executions()).toEqual([]);
    await parLeClone(titulaire, ENQUETE, { formulaire: FORMULAIRE, sujet: "Enquête" }, `Fais la synthèse de mon enquête ${FORMULAIRE}.`);
    expect((await derniere(titulaire)).etat).toBe("en_pause");
    expect((await executions()).length).toBe(1);
  });
});


describe("les routines", () => {
  it("aucune routine ne se voit offrir un workflow de W7, ni ne le lance ; le titulaire les voit", async () => {
    const entrees: Record<string, Json> = {
      "rapport-positions": { site: SITE, sujet: "Positions" },
      "synthese-enquete": { formulaire: FORMULAIRE, sujet: "Enquête" },
    };
    const { titulaire } = await titulaireAvec("w7-routine@exemple.fr", "google_search_console", "typeform");
    const droits = { outils: ["envoyer_mail"], applications: ["google_search_console", "typeform"], lecture: false };
    const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
    const routine = { origine: "mission", cause: { genre: "routine" }, gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() };
    const ids = W7.map(copie);
    const r = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const offerts = [
        ...enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true })),
        ...W7.flatMap((n) => (partage(n).specialistes as string[]).flatMap((s) => [
          ...enumDe(workflows.lanceur(v, s, droits, { sansLeTitulaire: true })),
          ...enumDe(workflows.lanceur(v, s, droits)),
        ])),
      ];
      const actions = [];
      for (const n of W7)
        actions.push(...(await workflows.lanceur(v)!.executer(
          { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: copie(n), entree: entrees[n] } }, routine as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
        )).actions);
      return { offerts, titulaire: enumDe(workflows.lanceur(v)), actions };
    });
    const toutes = W7.flatMap((n) => (partage(n).specialistes as string[]).map((s) => `${s}.${n}`));
    expect(r.offerts.filter((x) => toutes.includes(x))).toEqual([]);
    for (const id of ids) expect(r.titulaire, id).toContain(id);
    expect(r.actions).toEqual(ids.map(() => ({ outil: "lancer_workflow", decision: "refuser", raison: "titulaire" })));
    expect(await executions()).toEqual([]);
  });
});
