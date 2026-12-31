// Les workflows des spécialistes, sous-lot W6 (choix de Julien du 11.12.2026) : la relance d'un impayé, la relance d'un ticket,
// le résumé des canaux, les tâches d'un compte rendu collé, le compte rendu par e-mail ou dans un document, la fiche avant un
// rendez-vous (le CRM lu d'abord) et la réponse à un litige, sans aucune lecture du litige. Une seule lecture d'application par
// workflow, et en premier ; une valeur lue ne remplit jamais un identifiant ni une adresse ; chaque écriture dans une
// application est proposée, validée une par une. Un identifiant tapé par le titulaire est contrôlé par une forme fermée écrite
// dans le code (« uuids » pour une équipe ou une page parente, « litiges » pour un litige). Les applications sont celles du
// faux fournisseur (test/faux-modeles.js), sous les noms et versions relevés le 11.12.2026 : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { FORMES_FERMEES, gesteDe, GestesInvalides, lireGeste, lireGestes, TEXTE_LIBRE_OUTIL, TEXTE_LIBRE_PAR_APPLICATION, uuidAvecTirets } from "../commun/gestes";
import { definition, specialiste } from "../commun/specialistes";
import { litUneApplication, reserveAuTitulaire, toutesLesEtapes, verifier, workflowDe, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { AVANT, entreeDe, offertA } from "./catalogue-workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";
import { marqueDesLisants, verifierChacun } from "./invariants";

/** W16 : la recherche HubSpot garde cinq fiches et ses champs nommés (coupe « hubspot_contacts »). */
const RECHERCHE_HUBSPOT = { limit: 5, properties: ["email", "firstname", "lastname", "jobtitle", "company", "createdate", "lastmodifieddate"] };

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
/** Le refus d'un identifiant au lancement (relecture de W8), tel que le modèle le lit. */
const REFUS_IDENTIFIANT = { status: "refused", reason: "an identifier in the input has the wrong form or is not exactly what the user wrote: ask the user for the exact identifier" };
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: unknown, parLeTitulaire = true) =>
  dans(titulaire, async (m) => {
    const cles = parLeTitulaire ? Object.keys(entree as Json) : [];
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire, tapes: cles, exacts: cles });
  }) as Promise<Json>;
/** Les exécutions d'outils d'application parties chez le faux fournisseur : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les appels aux modèles : par la passerelle, ou aux modèles maison quand la demande y reste. */
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
/** Les consignes envoyées à l'agent de rédaction (son message système le distingue de l'extraction). */
const redactions = async () => (await appelsModele()).filter((c) => c.includes("You write short, clear messages"));
const extractions = async () => (await appelsModele()).filter((c) => c.includes("You extract fields"));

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
/** Un mail reçu dans la boîte d'exemple. */
async function recu(titulaire: string, de: string, sujet: string, corps: string) {
  await dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('recu', ?, ?, ?, ?, ?, 0)",
      await m.c(de, "mails:de"), await m.c("moi@exemple.fr", "mails:a"), await m.c(sujet, "mails:sujet"), await m.c(corps, "mails:corps"), Date.now(),
    );
  });
}
/** Un événement de l'agenda d'exemple. */
async function evenement(titulaire: string, titre: string, debut: string, fin: string) {
  await dans(titulaire, async (m) => {
    m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le, externe) VALUES (?, ?, ?, 1, ?)", await m.c(titre, "evenements:titre"), debut, fin, `essai-${crypto.randomUUID()}`);
  });
}
/**
 * Ce que le faux modèle d'extraction rendra, encodé pour une adresse : sans longue suite de lettres et de chiffres, rien n'y
 * ressemble à un jeton (une réponse d'application traverse la recherche de secrets du relais).
 */
const extraitUri = (o: unknown) => `EXTRAITURI:${encodeURIComponent(JSON.stringify(o))}`;
/** Hier, aujourd'hui et demain (UTC) : la date du jour de l'instance, quel que soit son fuseau. */
const autourDAujourdhui = () => [-1, 0, 1].map((j) => new Date(Date.now() + j * 86_400_000).toISOString().slice(0, 10));

const UUID_EQUIPE = "0b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6f";
const UUID_PAGE = "9f8e7d6c-5b4a-4321-8fed-cba987654321";
const W6 = ["relancer-impaye", "relancer-ticket", "resume-canaux", "taches-compte-rendu", "compte-rendu", "compte-rendu-document", "fiche-avant-rendez-vous", "repondre-litige"];
const LITIGE_TAPE = "dp_1QaZ2wSx3EdC";
const partage = entreeDe;
/** Les gestes d'un workflow, dans l'ordre du graphe. */
const gestesDe = (id: string) => toutesLesEtapes(WORKFLOWS.get(id)!).flatMap((e) => (e.type === "tool" && gesteDe(e.toolId) ? [gesteDe(e.toolId)!] : []));
/** Les outils d'un workflow, dans l'ordre du graphe. */
const outilsDe = (id: string) => toutesLesEtapes(WORKFLOWS.get(id)!).flatMap((e) => (e.type === "tool" ? [e.toolId as string] : []));
/** Une copie modifiable d'un workflow chargé, et la correspondance d'une de ses étapes, réécrite. */
const avecCorrespondance = (id: string, etape: string, f: (cfg: Json) => Json) => {
  const g = structuredClone(WORKFLOWS.get(id)!) as unknown as Json;
  const trouver = (etapes: Json[]): Json | undefined => etapes.flatMap((e) => (e.type === "foreach" ? e.steps : [e])).find((e: Json) => e.id === etape);
  const e = trouver(g.graph)!;
  e.mapConfig = JSON.stringify(f(JSON.parse(e.mapConfig)));
  return g;
};

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("la table de W6 : relue au chargement", () => {
  it("deux lectures à constantes seules, trois écritures toujours proposées, chacune à sa version relevée", () => {
    const g = lireGestes(table);
    const lectures = { comptabilite__factures_en_retard: ["quickbooks", { status: "Overdue", max_results: 25 }], messagerie_equipe__messages_veille: ["slack", { query: "during:yesterday", count: 25, sort: "timestamp", sort_dir: "desc" }] } as const;
    for (const [n, [app, constantes]] of Object.entries(lectures)) {
      const x = g.get(n)!;
      expect(x.genre, n).toBe("lire");
      // Depuis le lot A2, les factures en retard prennent l'organisation, facultative, que seul Zoho Books lit
      // (test/workflows-a2.test.ts).
      expect(Object.keys(x.entree.properties), n).toEqual(n === "comptabilite__factures_en_retard" ? ["organisation"] : []);
      // L'application de W6 en tête ; une autre peut s'y ajouter, comme Odoo aux factures en retard au lot N1
      // (test/workflows-n1.test.ts). S3 : chacune lit sans aucun champ de l'entrée, Zoho Books mis à part.
      expect(Object.keys(x.applications)[0], n).toBe(app);
      for (const [a, c] of Object.entries(x.applications)) expect(c.champs, `${n}/${a}`).toEqual(a === "zoho_books" ? { organisation: "organization_id" } : {});
      expect(x.applications[app].constantes, n).toEqual(constantes);
      expect(x.applications[app].version, n).toMatch(/^\d{8}_\d{2}$/);
    }
    const tache = g.get("gestion_projet__creer_tache")!;
    expect(tache.genre).toBe("engager");
    expect(tache.applications.linear).toMatchObject({ outil: "LINEAR_CREATE_LINEAR_ISSUE", champs: { titre: "title", description: "description", equipe: "team_id" }, libres: ["title", "description"], uuids: ["team_id"] });
    const page = g.get("documents_notes__creer_page")!;
    expect(page.genre).toBe("engager");
    expect(page.applications.notion).toMatchObject({ outil: "NOTION_CREATE_NOTION_PAGE", champs: { page: "parent_id", titre: "title", corps: "markdown" }, libres: ["title", "markdown"], uuids: ["parent_id"] });
    // La réponse à un litige : l'identifiant tapé, le texte des preuves libre, jamais soumise.
    const litige = g.get("facturation_paiement__repondre_litige")!;
    expect(litige.genre).toBe("engager");
    expect(litige.applications).toEqual({
      stripe: {
        outil: "STRIPE_UPDATE_DISPUTE",
        version: "20261210_00",
        champs: { litige: "dispute", texte: "evidence.uncategorized_text" },
        libres: ["evidence.uncategorized_text"],
        constantes: { submit: false },
        litiges: ["dispute"],
      },
    });
    // Aucune lecture des litiges : seule leur mise à jour est dans la table.
    expect(JSON.stringify(table).match(/STRIPE_[A-Z_]*DISPUTE[A-Z_]*/g)).toEqual(["STRIPE_UPDATE_DISPUTE"]);
  });

  it("les textes libres de W6 ne valent que pour leur application : déclarés pour une autre, la table est refusée", () => {
    // Le titre sert à Linear (une tâche) et à Notion (une page). W8 ajoute les trois champs d'un brouillon Mailchimp ; W11, le
    // titre d'un article WordPress, le nom et le message d'un document à signer PandaDoc.
    expect(TEXTE_LIBRE_PAR_APPLICATION).toEqual({
      title: ["linear", "notion", "wordpress", "pipedrive", "microsoft_planner", "salesforce", "reddit", "pinterest", "ghost"], description: ["linear", "zendesk", "clickup", "jira", "capsule_crm", "dynamics365", "pinterest"], markdown: ["notion"], uncategorized_text: ["stripe"],
      settings__subject__line: ["mailchimp"], settings__preview__text: ["mailchimp"], settings__title: ["mailchimp"], message: ["pandadoc"],
      // N2 : le nom d'une campagne Brevo ou MailerLite, et le texte d'aperçu de Brevo.
      name: ["brevo", "mailerlite", "pandadoc", "trello", "asana", "clickup", "coda", "dynamics365"], preview_text: ["brevo"],
      // A1 : le titre et la description d'une tâche Trello, Asana, Jira ou monday (test/workflows-a1.test.ts).
      desc: ["trello"], notes: ["asana"], summary: ["jira"], item_name: ["monday"],
      // A2 : la tâche de Capsule et de Dynamics 365 ; chez Capsule, le sujet est « description », le corps « detail »
      // (test/workflows-a2.test.ts).
      detail: ["capsule_crm"],
      // W16 : le titre d'une note Salesforce, le nom d'une affaire HubSpot et Dynamics 365, le texte d'une note Dynamics 365.
      dealname: ["hubspot"], note_text: ["dynamics365"],
      // A4 : le texte et le titre d'un post Reddit, la description et le titre d'une épingle (test/workflows-a4.test.ts).
      text: ["reddit"],
      // A7 : le corps d'un article Ghost (test/workflows-a7.test.ts).
      html: ["ghost"],
    });
    for (const c of Object.keys(TEXTE_LIBRE_PAR_APPLICATION)) expect(TEXTE_LIBRE_OUTIL, c).not.toContain(c);
    // Un geste qui écrit un titre et un corps : chaque champ libre accepté pour son application, refusé pour toute autre. Une
    // application des écritures contrôlées (W11, commun/ecritures.ts) est fermée : son texte libre va à un outil de la table,
    // jamais au bout d'un chemin.
    const FERMEES: Record<string, string> = { wordpress: "create_blog_post", pandadoc: "send_document", brevo: "create_email_campaign", mailerlite: "create_campaign_draft", coda: "create_page",
      // A2 : la tâche des CRM portés.
      capsule_crm: "CAPSULE_CRM_CREATE_TASK", dynamics365: "DYNAMICS365_CREATE_TASK",
      // W16 : la note Salesforce, l'affaire HubSpot.
      salesforce: "SALESFORCE_CREATE_NOTE", hubspot: "HUBSPOT_CREATE_DEAL",
      // A7 : l'article Ghost en brouillon.
      ghost: "ghost_create_post",
      // P2 : le titre d'une affaire Pipedrive.
      pipedrive: "create_deal",
    };
    // W16 : chez Dynamics 365, le nom va à l'affaire, le texte à la note.
    const DYNAMICS: Record<string, string> = { name: "DYNAMICS365_DYNAMICSCRM_CREATE_OPPORTUNITY", note_text: "DYNAMICS365_CREATE_ANNOTATION" };
    // Le nom d'un document PandaDoc n'est un texte contrôlé que pour sa création.
    const outilDe = (app: string, libre: string) =>
      app === "pandadoc" && libre.endsWith("name") ? "create_document_from_template" : app === "dynamics365" && Object.hasOwn(DYNAMICS, libre) ? DYNAMICS[libre] : (FERMEES[app] ?? "OUTIL_ESSAI");
    const geste = (app: string, libre: string) => () =>
      lireGeste("documents_notes__essai", {
        genre: "engager",
        entree: { type: "object", properties: { corps: { type: "string" } }, required: ["corps"] },
        applications: { [app]: { outil: outilDe(app, libre), champs: { corps: libre }, libres: [libre] } },
      });
    for (const [libre, siennes] of Object.entries(TEXTE_LIBRE_PAR_APPLICATION)) {
      for (const app of siennes) {
        expect(geste(app, libre), `${libre} pour ${app}`).not.toThrow();
        // Aussi au bout d'un chemin, hors d'une application fermée.
        if (Object.hasOwn(FERMEES, app)) expect(geste(app, `page.${libre}`), `page.${libre} pour ${app}`).toThrow(/hors des écritures contrôlées/);
        else expect(geste(app, `page.${libre}`), `page.${libre} pour ${app}`).not.toThrow();
      }
      for (const autre of ["linear", "notion", "stripe", "hubspot", "clickup", "mailchimp"].filter((a) => !siennes.includes(a))) {
        expect(geste(autre, libre), `${libre} pour ${autre}`).toThrow(/libre « .+ » invalide/);
        expect(geste(autre, `page.${libre}`), `page.${libre} pour ${autre}`).toThrow(/libre « .+ » invalide/);
      }
    }
  });

  it("la forme d'un litige : « du_ » ou « dp_ » puis 8 à 64 lettres ou chiffres, rien d'autre", () => {
    for (const v of [LITIGE_TAPE, "du_12345678", `dp_${"a".repeat(64)}`]) expect(FORMES_FERMEES.litiges.test(v), v).toBe(true);
    for (const v of ["", "dp_1234567", `dp_${"a".repeat(65)}`, "ch_1QaZ2wSx3EdC", "DP_1QaZ2wSx3EdC", ` ${LITIGE_TAPE}`, `${LITIGE_TAPE}/close`, "dp_1QaZ2wSx-3EdC", "dp_../../x", "dp_1QaZ2wSx3EdＣ"])
      expect(FORMES_FERMEES.litiges.test(v), v).toBe(false);
  });

  it("« litiges » : comme « uuids », sur le chemin d'une chaîne tapée du geste, et jamais les deux formes sur le même chemin", () => {
    const geste = (app: Json = {}) => () =>
      lireGeste("facturation_paiement__essai", {
        genre: "engager",
        entree: { type: "object", properties: { litige: { type: "string" }, texte: { type: "string" } }, required: ["litige", "texte"] },
        applications: { stripe: { outil: "STRIPE_UPDATE_DISPUTE", champs: { litige: "dispute", texte: "evidence.uncategorized_text" }, libres: ["evidence.uncategorized_text"], litiges: ["dispute"], ...app } },
      });
    expect(geste()).not.toThrow();
    for (const litiges of [[], ["dispute", "dispute"], ["autre"], ["evidence.uncategorized_text"], "dispute"]) expect(geste({ litiges }), JSON.stringify(litiges)).toThrow(GestesInvalides);
    expect(geste({ uuids: ["dispute"] })).toThrow(GestesInvalides);
    expect(geste({ entiers: ["dispute"] })).toThrow(GestesInvalides);
  });

  it("la forme d'un UUID : 36 signes avec ses tirets, ou 32 chiffres hexadécimaux ; rendue avec ses tirets", () => {
    for (const v of [UUID_EQUIPE, UUID_EQUIPE.toUpperCase(), UUID_EQUIPE.replaceAll("-", "")]) expect(FORMES_FERMEES.uuids.test(v), v).toBe(true);
    for (const v of ["", "pas-un-uuid", `${UUID_EQUIPE}x`, ` ${UUID_EQUIPE}`, UUID_EQUIPE.slice(1), "0b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6g", "0b5c3f7e1d2a-4c6b-9e8f-1a2b3c4d5e6f", "../../teams", "０b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6f"])
      expect(FORMES_FERMEES.uuids.test(v), v).toBe(false);
    expect(uuidAvecTirets(UUID_EQUIPE.replaceAll("-", ""))).toBe(UUID_EQUIPE);
    expect(uuidAvecTirets(UUID_EQUIPE)).toBe(UUID_EQUIPE);
  });

  it("« uuids » : sur le chemin d'un champ du geste seulement, une chaîne, ni texte libre, ni lue, ni entier, ni préfixée", () => {
    const geste = (app: Json = {}, props: Json = {}) => () =>
      lireGeste("gestion_projet__essai", {
        genre: "engager",
        entree: { type: "object", properties: { titre: { type: "string" }, equipe: { type: "string" }, ...props }, required: ["titre", "equipe"] },
        applications: { linear: { outil: "LINEAR_CREATE_LINEAR_ISSUE", champs: { titre: "title", equipe: "team_id" }, libres: ["title"], uuids: ["team_id"], ...app } },
      });
    expect(geste()).not.toThrow();
    for (const uuids of [[], ["team_id", "team_id"], ["autre"], ["title"], "team_id", [1]]) expect(geste({ uuids }), JSON.stringify(uuids)).toThrow(GestesInvalides);
    expect(geste({ entiers: ["team_id"] })).toThrow(GestesInvalides);
    expect(geste({ prefixes: { team_id: "teams/" } })).toThrow(GestesInvalides);
    // Un champ du geste qui n'est pas une chaîne ne porte pas d'UUID.
    expect(geste({}, { equipe: { type: "integer" } })).toThrow(GestesInvalides);
  });
});

describe("les workflows de W6 : relus au chargement", () => {
  it("chacun offert à ses spécialistes, réservé au titulaire", () => {
    for (const nom of W6) {
      const x = partage(nom);
      expect(x, nom).toBeDefined();
      for (const s of AVANT[nom]) {
        const g = workflowDe(`${s}.${nom}`)!;
        expect(g, `${s}.${nom}`).not.toBeNull();
        expect(reserveAuTitulaire(g), g.id).toBe(true);
      }
    }
    // Deux spécialistes rattachés en fin de liste (workflows-rattachements.test.ts) ; deux retirés par le bloc RF du plan 29.
    expect(offertA("relancer-impaye")).toEqual(expect.arrayContaining(["finance-bookkeeper-controller", "support-finance-tracker", "legal-billing-time-tracking", "medical-billing-coding-specialist"]));
    // W9 : deux spécialistes rattachés en fin de liste ; le bloc RF retire chief-financial-officer et ajoute engineering-payments-billing-engineer.
    expect(offertA("repondre-litige")).toEqual(expect.arrayContaining([
      "finance-bookkeeper-controller", "support-finance-tracker", "legal-billing-time-tracking", "medical-billing-coding-specialist", "engineering-payments-billing-engineer",
    ]));
    // La fiche avant un rendez-vous : des spécialistes de la famille CRM seulement.
    const fiche = ["sales-account-strategist", "customer-success-manager", "sales-engineer", "sales-outreach", "real-estate-buyer-seller", "sales-deal-strategist"];
    expect(offertA("fiche-avant-rendez-vous")).toEqual(expect.arrayContaining(fiche));
    for (const s of fiche) expect(specialiste(definition(), s)!.familles_applications, s).toContain("crm");
    // Fixer un rendez-vous s'ouvre au recrutement et à l'intégration des nouveaux employés.
    expect(AVANT["fixer-rendez-vous"]).toEqual(expect.arrayContaining(["recruitment-specialist", "hr-onboarding"]));
  });

  it("une seule lecture d'application par workflow, en premier ; les outils de MEGGA après", () => {
    const attendus: Record<string, string[]> = {
      // Le lot E du plan 29 : le rappel facultatif dans l'agenda, après le mail depuis la version 3 (test/workflows-e.test.ts).
      "relancer-impaye": ["geste_comptabilite__factures_en_retard", "clone_envoyer_mail", "clone_creer_evenement"],
      "relancer-ticket": ["geste_support_client__lire_ticket", "geste_support_client__repondre"],
      "resume-canaux": ["geste_messagerie_equipe__messages_veille", "clone_envoyer_mail"],
      "taches-compte-rendu": ["geste_gestion_projet__creer_tache"],
      "compte-rendu": ["clone_voir_agenda", "clone_envoyer_mail"],
      "compte-rendu-document": ["clone_voir_agenda", "geste_documents_notes__creer_page"],
      "fiche-avant-rendez-vous": ["geste_crm__chercher_contact", "clone_voir_agenda", "clone_chercher_mails", "clone_envoyer_mail"],
      // Aucune lecture du litige : les en-têtes des mails du client, puis la réponse proposée.
      "repondre-litige": ["clone_chercher_mails", "geste_facturation_paiement__repondre_litige"],
      // Préparer un rendez-vous reste comme avant W6 : les seuls outils du clone.
      "preparer-rendez-vous": ["clone_voir_agenda", "clone_chercher_mails", "clone_envoyer_mail"],
    };
    for (const [id, outils] of Object.entries(attendus)) {
      expect(outilsDe(id), id).toEqual(outils);
      expect(gestesDe(id).filter((x) => x.geste.genre === "lire").length, id).toBeLessThanOrEqual(1);
    }
    expect(WORKFLOWS.get("preparer-rendez-vous")!.metadata.version).toBe(1);
    expect(gestesDe("repondre-litige").map((x) => x.geste.genre)).toEqual(["engager"]);
  });

  it("la relance d'un impayé : la rédaction ne voit que l'extraction, la date du jour et l'entrée, jamais la liste lue", () => {
    const g = WORKFLOWS.get("relancer-impaye")! as unknown as Json;
    const consigne = JSON.parse((g.graph as Json[]).find((e) => e.id === "consigne")!.mapConfig).prompt.template as string;
    expect(consigne).not.toContain("stepResults.retard");
    // Chaque référence avec son champ : les cinq champs de l'extraction, la date calculée, trois champs tapés (le niveau de la
    // relance, facultatif, depuis le lot E du plan 29).
    expect([...consigne.matchAll(/\$\{([\w.-]+)\}/g)].map((x) => x[1]).sort()).toEqual(
      ["initData.client", "initData.facture", "initData.niveau", "stepResults.jour.valeur", ...["devise", "echeance", "solde", "total", "trouvee"].map((c) => `stepResults.extrait.${c}`)].sort(),
    );
    expect((g.graph as Json[]).find((e) => e.id === "jour")).toEqual({ type: "calcul", id: "jour", op: "date_plus_jours", args: { date: { horloge: "aujourdhui" }, jours: { const: 0 } } });
    expect(consigne).toContain('starts exactly with "Ne pas envoyer : "');
  });

  it("un identifiant ou une adresse tirés d'un contenu lu sont refusés au chargement", () => {
    // La page parente tirée de l'agenda lu, l'adresse de la relance tirée de la liste lue, le ticket tiré des échanges lus.
    const casses = [
      avecCorrespondance("compte-rendu-document", "page-prepare", (c) => ({ ...c, page: { step: "agenda", path: "contenu" } })),
      avecCorrespondance("relancer-impaye", "envoi-prepare", (c) => ({ ...c, a: { step: "retard", path: "contenu" } })),
      avecCorrespondance("relancer-ticket", "reponse-prepare", (c) => ({ ...c, ticket: { step: "lecture", path: "contenu" } })),
      // Le litige tiré des mails lus, ou du texte rédigé.
      avecCorrespondance("repondre-litige", "depot-prepare", (c) => ({ ...c, litige: { step: "echanges", path: "contenu" } })),
      avecCorrespondance("repondre-litige", "depot-prepare", (c) => ({ ...c, litige: { step: "texte", path: "text" } })),
    ];
    for (const g of casses) expect(() => verifier(g as never), g.id).toThrow(/un contenu lu ne remplit pas/);
  });

  // Vingt depuis le lot E du plan 29 (dix avant) : BOUCLE_MAX.
  it("la boucle des tâches : vingt au plus, comme la liste extraite ; une boucle plus courte que la liste est refusée", () => {
    const g = structuredClone(WORKFLOWS.get("taches-compte-rendu")!) as unknown as Json;
    const boucle = (g.graph as Json[]).find((e) => e.type === "foreach")!;
    expect(boucle.max).toBe(20);
    boucle.max = 19;
    expect(() => verifier(g as never)).toThrow(/peut dépasser les 19 éléments/);
  });
});

describe("les quatre workflows qui lisent une application en premier : lancés par le titulaire seul", () => {
  const SEULS = ["relancer-impaye", "relancer-ticket", "resume-canaux", "fiche-avant-rendez-vous"];

  it("offerts au clone et à un agent qui écrit, jamais à un agent en lecture seule, même avec toutes les applications et tous les outils, ni à une routine", async () => {
    expect(W6.filter((n) => partage(n).workflow.metadata.parLeTitulaire === true)).toEqual(SEULS);
    const { titulaire } = await inscrire("w6-seuls@exemple.fr");
    const offres = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
      const parAgent: Record<string, string[]> = {};
      const enLecture: Record<string, string[]> = {};
      for (const n of SEULS)
        for (const s of AVANT[n]) {
          const g = workflowDe(`${s}.${n}`)!;
          const outils = toutesLesEtapes(g).flatMap((e) => (e.type === "tool" && !gesteDe(e.toolId) ? [e.toolId.slice("clone_".length)] : []));
          const applications = toutesLesEtapes(g).flatMap((e) => (e.type === "tool" && gesteDe(e.toolId) ? Object.keys(gesteDe(e.toolId)!.geste.applications) : []));
          parAgent[`${s}.${n}`] = enumDe(workflows.lanceur(v, s, { outils, applications, lecture: false }));
          enLecture[`${s}.${n}`] = enumDe(workflows.lanceur(v, s, { outils, applications, lecture: true }));
        }
      return { parAgent, enLecture, clone: enumDe(workflows.lanceur(v)), routine: enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true })) };
    });
    for (const [id, offerts] of Object.entries(offres.parAgent)) expect(offerts, id).toContain(id.split(".")[1]);
    for (const [id, offerts] of Object.entries(offres.enLecture)) expect(offerts, id).not.toContain(id.split(".")[1]);
    for (const n of SEULS) {
      expect(reserveAuTitulaire(WORKFLOWS.get(n)!), n).toBe(true);
      expect(offres.clone, n).toContain(n);
      expect(offres.routine, n).not.toContain(n);
    }
    expect(Object.keys(offres.enLecture)).toEqual(Object.keys(offres.parAgent));
    // Chaque spécialiste des quatre a été essayé.
    expect(Object.keys(offres.parAgent).length).toBe(SEULS.reduce((n, x) => n + AVANT[x].length, 0));
  });

  it("tout workflow livré qui lit une application porte la marque, et chacun lit en premier ; un workflow marqué lit d'abord une application, la boîte ou l'agenda du clone", () => {
    const lisants = [...WORKFLOWS.values()].filter((g) => litUneApplication(g));
    // S3 : la règle sur chaque workflow (test/invariants.ts, marqueDesLisants). Depuis W14, trois workflows au titulaire seul
    // ne lisent pas d'application d'abord : le rappel et le suivi des rendez-vous lisent l'agenda du clone (le suivi propose
    // ensuite une tâche du CRM), les pièces manquantes la boîte du clone.
    expect(() => verifierChacun(WORKFLOWS.values(), "marque des lisants", marqueDesLisants)).not.toThrow();
    for (const n of ["rappel-rendez-vous", "suivi-apres-rendez-vous", "pieces-manquantes"]) {
      const g = WORKFLOWS.get(n)!;
      expect([g.metadata.parLeTitulaire, litUneApplication(g)], n).toEqual([true, false]);
    }
    const noms = new Set(lisants.map((g) => g.id));
    // Ceux d'avant S3, tous encore lisants ; un workflow nouveau qui lit une application tient la même règle.
    for (const n of [
      ...SEULS, "synthese-demandes", "repondre-ticket", "relancer-prospect", "point-paiements", "point-mensuel", "revue-pipeline", "tableau-publicite-semaine", "tableau-visites-semaine", "resultats-campagnes", "point-avancement",
      // W7.
      "rapport-positions", "synthese-enquete",
      // W8.
      "candidatures-poste", "retour-commande", "point-ventes", "ruptures-stock",
      // W9.
      "alerte-budget-publicite", "trier-ticket", "commenter-ticket",
      // W10.
      "resume-pr", "resume-page",
      // W13.
      "rapport-table",
      // W14.
      "echeances-table", "ordre-du-jour", "retours-vers-backlog", "budget-reel",
    ])
      expect(noms, n).toContain(n);
  });

  it("la marque se relit au chargement : vraie ou absente, rien d'autre", () => {
    for (const v of [false, "oui", 1, null]) {
      const g = structuredClone(WORKFLOWS.get("relancer-impaye")!) as unknown as Json;
      g.metadata.parLeTitulaire = v;
      expect(() => verifier(g as never), String(v)).toThrow(/métadonnées invalides/);
    }
    const g = structuredClone(WORKFLOWS.get("relancer-impaye")!) as unknown as Json;
    g.metadata.parUnAgent = true;
    expect(() => verifier(g as never)).toThrow(/métadonnées invalides/);
  });
});

describe("la relance d'un impayé", () => {
  const ID = "relancer-impaye";
  const ENTREE = { facture: "1042", client: "Boulangerie Rive", courriel: "compta@boulangerie.example", sujet: "Facture 1042" };

  it("la liste des factures en retard part seule ; la rédaction ne reçoit que la facture tapée ; la relance est proposée à l'adresse tapée", async () => {
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: true, solde: 450, total: 900, echeance: "2026-11-30", devise: "CHF" })) } });
    const { jeton, titulaire } = await titulaireAvec("w6-impaye@exemple.fr", "quickbooks");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "QUICKBOOKS_QUERY_INVOICES", args: { status: "Overdue", max_results: 25 } }]);
    // L'extraction lit la liste entière, l'autre client compris.
    const [extraction] = await extractions();
    expect(extraction).toContain("7311");
    // La rédaction : la facture tapée, et rien de l'autre client.
    const [redaction] = await redactions();
    expect(redaction).toContain("solde: 450");
    expect(redaction).toContain("devise: CHF");
    expect(redaction).toContain("trouvee: true");
    // La date du jour, calculée par l'horloge de l'instance.
    expect(autourDAujourdhui()).toContain(redaction.match(/<today>(\d{4}-\d{2}-\d{2})<\/today>/)?.[1]);
    for (const autre of ["7311", "2077", "Nordique", "2026-10-15"]) expect(redaction, autre).not.toContain(autre);
    expect(redaction).not.toMatch(/_execution_message|Executed through the provider/);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect(props[0]).toMatchObject({ motif: "contenu", etat: "en_attente" });
    const mail = await entreeProposee(titulaire, props[0].id as number);
    expect(mail).toMatchObject({ a: "compta@boulangerie.example", sujet: "Facture 1042" });
    expect(mail.corps).toContain("450 CHF");
    expect(mail.corps).not.toMatch(/^Ne pas envoyer/);
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).length).toBe(1);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("une facture absente de la liste : « Ne pas envoyer : », sans montant ni date ; le workflow finit là, aucun mail proposé", async () => {
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: false, solde: 0, total: 0, echeance: "1970-01-01", devise: "XXX" })) } });
    const { titulaire } = await titulaireAvec("w6-impaye-absente@exemple.fr", "quickbooks");
    const r = await lancer(titulaire, ID, { ...ENTREE, facture: "9999" });
    // La raison, le texte de la rédaction, rendue avec l'issue.
    expect(r).toMatchObject({ etat: "finie" });
    expect(r.raison).toMatch(/^Ne pas envoyer : .*parmi les factures en retard/u);
    expect(r.raison).not.toMatch(/\d/);
    const [redaction] = await redactions();
    expect(redaction).toContain("trouvee: false");
    for (const autre of ["7311", "450", "900"]) expect(redaction, autre).not.toContain(`: ${autre}`);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await etat(titulaire, r.id)).toMatchObject({ etat: "finie" });
    // La trace le dit par son nom, sans texte.
    expect((await lignes(titulaire, "SELECT genre, nom, decision FROM etapes WHERE tache = ? AND genre = 'fin'", r.id))).toEqual([{ genre: "fin", nom: "ne_pas_envoyer", decision: "finie" }]);
    expect(await compteur(titulaire, "workflows_arretes_ne_pas_envoyer")).toBe(1);
    expect((await executions()).length).toBe(1);
  });

  it("une facture pas encore échue : « Ne pas envoyer : », sans montant ni date ; le workflow finit là, aucun mail proposé", async () => {
    const dans30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: true, solde: 450, total: 900, echeance: dans30, devise: "CHF" })) } });
    const { titulaire } = await titulaireAvec("w6-impaye-pas-echue@exemple.fr", "quickbooks");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "finie" });
    expect(r.raison).toMatch(/^Ne pas envoyer : .*pas encore échue/u);
    expect(r.raison).not.toMatch(/\d/);
    expect((await redactions())[0]).toContain(`echeance: ${dans30}`);
    expect(await propositions(titulaire, r.id)).toEqual([]);
  });

  it("lancée par le clone, la raison revient au modèle avec l'issue, et la suite de la demande compte comme après une lecture", async () => {
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: false, solde: 0, total: 0, echeance: "1970-01-01", devise: "XXX" })) } });
    const { titulaire } = await titulaireAvec("w6-impaye-clone@exemple.fr", "quickbooks");
    const demande = "Relance la facture 9999 de Boulangerie Rive à compta@boulangerie.example, sujet Facture 9999.";
    const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }], id: crypto.randomUUID() };
    const x = (await dans(titulaire, async (m) =>
      workflows.lanceur(m as unknown as VraiMagasin)!.executer(
        { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ID, entree: { ...ENTREE, facture: "9999", sujet: "Facture 9999" } } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
      ),
    )) as Json;
    expect(JSON.parse(x.contenu)).toMatchObject({ status: "started", outcome: "finished", reason: expect.stringMatching(/^Ne pas envoyer : /u) });
    expect(x.lu).toEqual({ aLu: true, aLuTiers: true });
  });

  it("dans la même demande, après cette raison : un mail attend l'accord comme après un contenu reçu, la mémoire est refusée ; au clone comme à un agent", async () => {
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: false, solde: 0, total: 0, echeance: "1970-01-01", devise: "XXX" })) } });
    const { jeton, titulaire } = await titulaireAvec("w6-impaye-suite@exemple.fr", "quickbooks");
    expect((await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
    await dejaFait(titulaire);
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: "finance-bookkeeper-controller" }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    const mail = ["envoyer_mail", { a: "julie@exemple.fr", sujet: "Point", corps: "Bonjour Julie, tout est en ordre." }];
    const note = ["retenir", { fait: "Vit à Lyon." }];
    const texte = `SUITE ${JSON.stringify([["lancer_workflow", { workflow: ID, entree: ENTREE }], mail, note])}`;
    // Le témoin : sans le workflow, le clone envoie seul et retient la note.
    const temoin = (await appel("/messages", jeton, { texte: `SUITE ${JSON.stringify([mail, note])}` })).corps as Json;
    expect(temoin.actions).toMatchObject([{ outil: "envoyer_mail", decision: "agir" }, { outil: "retenir", decision: "lu" }]);
    for (const chemin of ["/messages", "/agents/2/messages"]) {
      const r = (await appel(chemin, jeton, { texte })).corps as Json;
      expect(r.actions, chemin).toMatchObject([
        { outil: "lancer_workflow", decision: "agir" },
        { outil: "envoyer_mail", decision: "proposer" },
        { outil: "retenir", decision: "refuser" },
      ]);
    }
    const motifs = await dans(titulaire, async (m) => m.sql("SELECT motif FROM a_valider WHERE outil = 'envoyer_mail' ORDER BY id") as Json[]);
    expect(motifs).toEqual([{ motif: "contenu" }, { motif: "contenu" }]);
  });

  it("l'arrêt d'une rédaction se relit au chargement : de la liste fermée, sur une rédaction seulement", () => {
    const avec = (etape: string, arret: unknown) => {
      const g = structuredClone(WORKFLOWS.get("relancer-impaye")!) as unknown as Json;
      (g.graph as Json[]).find((e) => e.id === etape)!.arret = arret;
      return () => verifier(g as never);
    };
    expect(avec("relance", "ne_pas_envoyer")).not.toThrow();
    for (const v of ["Ne pas envoyer :", "envoyer", "", 1, true, null]) expect(avec("relance", v), String(v)).toThrow(/arrêt|étape agent invalide/);
    expect(avec("extrait", "ne_pas_envoyer")).toThrow(/étape agent invalide/);
  });

  it("« Tout valider pour ce workflow » n'envoie jamais la relance, même à un client connu ; son « oui » seul l'envoie", async () => {
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: true, solde: 450, total: 900, echeance: "2026-11-30", devise: "CHF" })) } });
    const { jeton, titulaire } = await titulaireAvec("w6-impaye-lot@exemple.fr", "quickbooks");
    // Le client confirmé dans le portrait : un destinataire connu, la proposition garde le motif « contenu ».
    await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)",
        await m.c("Boulangerie Rive", "personnes:nom"), await m.c(ENTREE.courriel, "personnes:courriel"), Date.now(),
      );
    });
    const r = await lancer(titulaire, ID, ENTREE);
    const [p] = await propositions(titulaire, r.id);
    expect(p).toMatchObject({ outil: "envoyer_mail", motif: "contenu", etat: "en_attente" });
    expect((await appel("/a-valider/workflow", jeton, { workflow: r.id, ids: [p.id] })).corps).toEqual({ valides: [], ecartes: [p.id] });
    expect((await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", p.id))[0]).toEqual({ etat: "en_attente" });
    expect(await compteur(titulaire, "validations_workflow")).toBe(0);
    await decider(jeton, titulaire, p.id as number, "oui");
    expect((await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", p.id))[0].etat).not.toBe("en_attente");
  });

  it("une extraction qui ne rend pas les cinq champs fait échouer le workflow : rien n'est rédigé ni proposé", async () => {
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: true, solde: 450 })) } });
    const { titulaire } = await titulaireAvec("w6-impaye-incomplet@exemple.fr", "quickbooks");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r.etat).toBe("echec");
    expect(await redactions()).toEqual([]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
  });

  it("sans comptabilité branchée, le workflow échoue avant toute lecture", async () => {
    const { titulaire } = await inscrire("w6-impaye-sans@exemple.fr");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_pont_aucune")).toBe(1);
    expect(await executions()).toEqual([]);
  });
});

describe("la relance d'un ticket", () => {
  it("les échanges du ticket tapé partent seuls ; la relance est proposée sur le même ticket", async () => {
    const { jeton, titulaire } = await titulaireAvec("w6-ticket@exemple.fr", "zendesk");
    const r = await lancer(titulaire, "relancer-ticket", { ticket: "1234" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "ZENDESK_GET_TICKET_COMMENTS", args: { ticket_id: 1234 } }]);
    const [redaction] = await redactions();
    expect(redaction).toContain("has not answered");
    expect(redaction).toContain("<ticket>");
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["t_c-zendesk__ZENDESK_REPLY_ZENDESK_TICKET"]);
    expect(await entreeProposee(titulaire, props[0].id as number)).toMatchObject({ ticket_id: 1234, public: true });
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).map((x) => x.outil)).toEqual(["ZENDESK_GET_TICKET_COMMENTS", "ZENDESK_REPLY_ZENDESK_TICKET"]);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });
});

describe("le résumé des canaux", () => {
  const ID = "resume-canaux";
  it("les messages d'hier partent seuls, par les constantes de la table ; le résumé va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w6-canaux@exemple.fr", "slack");
    const r = await lancer(titulaire, ID, { sujet: "Le résumé" });
    expect(await executions()).toEqual([{ outil: "SLACK_SEARCH_MESSAGES", args: { query: "during:yesterday", count: 25, sort: "timestamp", sort_dir: "desc" } }]);
    const [redaction] = await redactions();
    expect(redaction).toContain("La vitrine est livrée jeudi");
    expect(redaction).toContain("25 items or more");
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe("w6-canaux@exemple.fr");
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).length).toBe(1);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("par un appel direct sans le titulaire, par un agent en lecture seule ou avec des droits sans agent, l'application branchée : refusé, rien n'est lu", async () => {
    const { titulaire } = await titulaireAvec("w6-canaux-direct@exemple.fr", "slack");
    expect(await lancer(titulaire, ID, { sujet: "Le résumé" }, false)).toEqual({ refus: "titulaire" });
    for (const [agent, lecture] of [[1, false], [2, true]] as const) {
      const parUnAgent = await dans(titulaire, async (m) =>
        workflows.lancer(m as unknown as VraiMagasin, ID, { sujet: "Le résumé" }, { parLeTitulaire: true, agent, specialiste: "specialized-chief-of-staff", droits: { outils: ["envoyer_mail"], applications: ["slack"], lecture } }),
      );
      expect(parUnAgent, `agent ${agent}`).toEqual({ refus: "titulaire" });
    }
    expect(await executions()).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
  });
});

describe("les tâches d'un compte rendu", () => {
  const ID = "taches-compte-rendu";
  const taches = (n: number) => Array.from({ length: n }, (_, i) => ({ titre: `Tache ${i + 1}`, description: `Avant vendredi ${i + 1}` }));
  /** Le compte rendu collé par le titulaire, avec ce que l'extraction rendra. */
  const compteRendu = (n: number) => `Compte rendu du lundi.\nPrésents : l'équipe atelier.\n${extraitUri({ taches: taches(n) })}`;

  it("une tâche proposée par élément, dans l'équipe tapée ; « tout valider pour ce workflow » les écarte, chacune part à son « oui »", async () => {
    const { jeton, titulaire } = await titulaireAvec("w6-taches@exemple.fr", "linear");
    // L'équipe tapée sans ses tirets : rendue avec.
    const r = await lancer(titulaire, ID, { compte_rendu: compteRendu(2), equipe: UUID_EQUIPE.replaceAll("-", "") });
    expect(r).toMatchObject({ etat: "en_pause" });
    // Rien n'est lu ni ne part : les deux écritures attendent.
    expect(await executions()).toEqual([]);
    expect((await extractions())[0]).toContain("<minutes>Compte rendu du lundi.");
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["t_c-linear__LINEAR_CREATE_LINEAR_ISSUE", "t_c-linear__LINEAR_CREATE_LINEAR_ISSUE"]);
    for (const [i, p] of props.entries()) {
      expect(p, String(i)).toMatchObject({ etat: "en_attente" });
      expect(await entreeProposee(titulaire, p.id as number)).toEqual({ title: `Tache ${i + 1}`, description: `Avant vendredi ${i + 1}`, team_id: UUID_EQUIPE });
    }
    const ids = props.map((x) => x.id as number);
    expect((await appel("/a-valider/workflow", jeton, { workflow: r.id, ids })).corps).toEqual({ valides: [], ecartes: ids });
    expect(await executions()).toEqual([]);
    await decider(jeton, titulaire, ids[0], "oui");
    await decider(jeton, titulaire, ids[1], "oui");
    expect((await executions()).map((x) => [x.outil, x.args.team_id])).toEqual([
      ["LINEAR_CREATE_LINEAR_ISSUE", UUID_EQUIPE],
      ["LINEAR_CREATE_LINEAR_ISSUE", UUID_EQUIPE],
    ]);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("le compte rendu collé dans la demande compte comme tapé ; lancé par le clone, le workflow propose les tâches", async () => {
    const texte = compteRendu(1);
    const demande = `Crée les tâches de ce compte rendu dans l'équipe ${UUID_EQUIPE} :\n\n${texte}`;
    const schema = (WORKFLOWS.get(ID)! as unknown as Json).inputSchema.properties;
    expect(workflows.tapeTelQuel(texte, schema.compte_rendu, demande)).toBe(true);
    expect(workflows.tapeTelQuel(UUID_EQUIPE, schema.equipe, demande)).toBe(true);
    // Un texte qui n'est pas dans la demande ne compte pas.
    expect(workflows.tapeTelQuel(compteRendu(2), schema.compte_rendu, demande)).toBe(false);
    const { titulaire } = await titulaireAvec("w6-taches-colle@exemple.fr", "linear");
    const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }], id: crypto.randomUUID() };
    const x = await dans(titulaire, async (m) =>
      workflows.lanceur(m as unknown as VraiMagasin)!.executer(
        { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ID, entree: { compte_rendu: texte, equipe: UUID_EQUIPE } } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
      ),
    );
    expect(JSON.stringify(x)).not.toMatch(/refuser/);
    const [w] = (await lignes(titulaire, "SELECT id, etat FROM workflows")) as Json[];
    expect(w.etat).toBe("en_pause");
    expect((await propositions(titulaire, w.id)).map((p) => p.outil)).toEqual(["t_c-linear__LINEAR_CREATE_LINEAR_ISSUE"]);
  });

  it("une équipe qui n'est pas un UUID : refusée au lancement, avant toute proposition ; rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-taches-equipe@exemple.fr", "linear");
    for (const equipe of ["pas-un-uuid", "../teams", `${UUID_EQUIPE} `, "1234"])
      expect(await lancer(titulaire, ID, { compte_rendu: compteRendu(1), equipe }), equipe).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("une équipe que le titulaire n'a pas tapée telle quelle dans sa demande : refusée au lancement, rien n'est proposé", async () => {
    const { titulaire } = await titulaireAvec("w6-taches-non-tapee@exemple.fr", "linear");
    // Lancée par le clone : la demande ne cite pas l'équipe, le modèle l'a prise ailleurs (tapeTelQuel la laisse hors des champs tapés).
    const demande = `Crée les tâches de ce compte rendu :\n\n${compteRendu(1)}`;
    const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }], id: crypto.randomUUID() };
    const refuse = (await dans(titulaire, async (m) =>
      workflows.lanceur(m as unknown as VraiMagasin)!.executer(
        { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ID, entree: { compte_rendu: compteRendu(1), equipe: UUID_EQUIPE } } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
      ),
    )) as Json;
    expect(JSON.parse(refuse.contenu)).toMatchObject(REFUS_IDENTIFIANT);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    // Un appel direct, l'équipe hors des champs tapés : de même.
    const direct = await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, ID, { compte_rendu: compteRendu(1), equipe: UUID_EQUIPE }, { parLeTitulaire: true, tapes: ["compte_rendu"] }),
    );
    expect(direct).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("une équipe écrite exactement dans la demande, et seulement elle : raccourcie, d'une autre casse, prise dans un mot plus long ou réécrite avec ses tirets, l'étape échoue", async () => {
    const sansTirets = UUID_EQUIPE.replaceAll("-", "");
    // La fonction seule : la valeur exacte, entre deux bords qui ne sont pas d'un mot.
    expect(workflows.tapeExact(UUID_EQUIPE, `l'équipe ${UUID_EQUIPE}.`)).toBe(true);
    expect(workflows.tapeExact(LITIGE_TAPE, `(${LITIGE_TAPE})`)).toBe(true);
    expect(workflows.tapeExact(UUID_EQUIPE, UUID_EQUIPE)).toBe(true);
    for (const [v, demande] of [
      [UUID_EQUIPE.slice(0, 30), `l'équipe ${UUID_EQUIPE}`],
      [UUID_EQUIPE.toUpperCase(), `l'équipe ${UUID_EQUIPE}`],
      [sansTirets, `l'équipe ab${sansTirets}cd`],
      [sansTirets, `l'équipe ${sansTirets}0`],
      [sansTirets, `l'équipe x-${sansTirets}`],
      [LITIGE_TAPE.slice(0, 12), `le litige ${LITIGE_TAPE}`],
      [LITIGE_TAPE.toLowerCase(), `le litige ${LITIGE_TAPE}`],
      [UUID_EQUIPE, `l'équipe ${sansTirets}`],
      ["", "rien"],
    ] as const)
      expect(workflows.tapeExact(v, demande), `${v} dans ${demande}`).toBe(false);

    // Par le lanceur du clone : chaque forme fausse est refusée au lancement ; la valeur exacte le mène aux propositions.
    const { titulaire } = await titulaireAvec("w6-taches-exacte@exemple.fr", "linear");
    const parLeClone = (equipe: string, demande: string) => {
      const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: `${demande}\n\n${compteRendu(1)}` }] }], id: crypto.randomUUID() };
      return dans(titulaire, async (m) =>
        workflows.lanceur(m as unknown as VraiMagasin)!.executer(
          { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ID, entree: { compte_rendu: compteRendu(1), equipe } } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
        ),
      );
    };
    const derniere = async () => ((await lignes(titulaire, "SELECT id, etat FROM workflows ORDER BY cree_le DESC, rowid DESC LIMIT 1")) as Json[])[0];
    const fausses: [string, string][] = [
      [UUID_EQUIPE.toUpperCase(), `Crée les tâches dans l'équipe ${UUID_EQUIPE} :`],
      [`${sansTirets.slice(0, 32)}`, `Crée les tâches dans l'équipe ab${sansTirets}cd :`],
      // Tapée sans tirets, rendue avec par le modèle : le plus étroit, refusée.
      [UUID_EQUIPE, `Crée les tâches dans l'équipe ${sansTirets} :`],
    ];
    for (const [equipe, demande] of fausses) expect(JSON.parse(((await parLeClone(equipe, demande)) as Json).contenu), demande).toMatchObject(REFUS_IDENTIFIANT);
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(fausses.length);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    // Tapée sans tirets et rendue telle quelle : la valeur exacte passe, posée avec ses tirets.
    await parLeClone(sansTirets, `Crée les tâches dans l'équipe ${sansTirets} :`);
    const w = await derniere();
    expect(w.etat).toBe("en_pause");
    const [p] = await propositions(titulaire, w.id);
    expect((await entreeProposee(titulaire, p.id as number)).team_id).toBe(UUID_EQUIPE);
    expect(await executions()).toEqual([]);
  });

  // Vingt depuis le lot E du plan 29 (dix avant).
  it("vingt tâches au plus : vingt et une extraites font échouer le workflow, aucune n'est proposée ; vingt passent", async () => {
    const { titulaire } = await titulaireAvec("w6-taches-onze@exemple.fr", "linear");
    const r = await lancer(titulaire, ID, { compte_rendu: compteRendu(21), equipe: UUID_EQUIPE });
    expect(r.etat).toBe("echec");
    expect(await propositions(titulaire, r.id)).toEqual([]);
    const r20 = await lancer(titulaire, ID, { compte_rendu: compteRendu(20), equipe: UUID_EQUIPE });
    expect((await propositions(titulaire, r20.id)).length).toBe(20);
    expect(await executions()).toEqual([]);
  });
});

describe("le compte rendu d'une réunion", () => {
  const DU = "2026-12-15T00:00:00Z";
  const AU = "2026-12-15T23:59:59Z";
  const NOTES = "Décidé : la vitrine change de couleur.";

  it("par e-mail : l'agenda et les notes entre balises, le compte rendu proposé à l'adresse tapée", async () => {
    const { jeton, titulaire } = await inscrire("w6-cr@exemple.fr");
    await evenement(titulaire, "Réunion d'atelier", "2026-12-15T09:00:00Z", "2026-12-15T10:00:00Z");
    const r = await lancer(titulaire, "compte-rendu", { du: DU, au: AU, notes: NOTES, courriel: "equipe@atelier.example", sujet: "Compte rendu" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [redaction] = await redactions();
    expect(redaction).toContain(`<notes>${NOTES}</notes>`);
    expect(redaction).toMatch(/<calendar>\[.*2026-12-15T09:00:00Z.*\]<\/calendar>/);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect(await entreeProposee(titulaire, props[0].id as number)).toMatchObject({ a: "equipe@atelier.example", sujet: "Compte rendu" });
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
    expect(await executions()).toEqual([]);
  });

  const DOC = "compte-rendu-document";
  it("dans un document : la page proposée sous la page tapée, son titre tapé, son corps rédigé", async () => {
    const { jeton, titulaire } = await titulaireAvec("w6-cr-doc@exemple.fr", "notion");
    await evenement(titulaire, "Réunion d'atelier", "2026-12-15T09:00:00Z", "2026-12-15T10:00:00Z");
    const r = await lancer(titulaire, DOC, { du: DU, au: AU, notes: NOTES, page: UUID_PAGE, titre: "Compte rendu du 15 décembre" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([]);
    expect((await redactions())[0]).toContain("in Markdown");
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["t_c-notion__NOTION_CREATE_NOTION_PAGE"]);
    const e = await entreeProposee(titulaire, props[0].id as number);
    expect(e).toMatchObject({ parent_id: UUID_PAGE, title: "Compte rendu du 15 décembre" });
    expect(typeof e.markdown).toBe("string");
    expect(Object.keys(e).sort()).toEqual(["markdown", "parent_id", "title"]);
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).map((x) => [x.outil, x.args.parent_id])).toEqual([["NOTION_CREATE_NOTION_PAGE", UUID_PAGE]]);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("une page parente qui n'est pas un UUID : refusée au lancement, rien n'est proposé ni ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-cr-doc-page@exemple.fr", "notion");
    expect(await lancer(titulaire, DOC, { du: DU, au: AU, notes: NOTES, page: "https://www.notion.so/page", titre: "Compte rendu" })).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await executions()).toEqual([]);
  });
});

describe("la fiche avant un rendez-vous", () => {
  const FICHE = "fiche-avant-rendez-vous";
  const entree = { personne: "Julie", courriel: "julie@exemple.fr", du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", sujet: "Fiche : Julie" };

  it("lancée par le titulaire, la lecture du CRM part seule, la première, par l'adresse tapée ; la fiche va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w6-fiche@exemple.fr", "hubspot");
    // Le rendez-vous dans l'agenda d'exemple, un mail de Julie et un mail d'un autre dans la boîte d'exemple.
    await evenement(titulaire, "Rendez-vous avec Julie", "2026-12-15T14:00:00Z", "2026-12-15T15:00:00Z");
    await recu(titulaire, "Julie <julie@exemple.fr>", "Devis de la vitrine", "Je reviens vers vous pour le devis.");
    await recu(titulaire, "Autre <autre@ailleurs.example>", "Sujet témoin", "Message témoin.");
    const r = await lancer(titulaire, FICHE, entree);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA", args: { query: "julie@exemple.fr", ...RECHERCHE_HUBSPOT } }]);
    const [redaction] = await redactions();
    expect(redaction).toMatch(/<contact>.+<\/contact>/);
    // Le rendez-vous lu dans l'agenda et le mail de Julie arrivent à la rédaction, dans leurs balises ; le mail d'un autre non.
    expect(redaction).toMatch(/<calendar>[^]*Rendez-vous avec Julie[^]*<\/calendar>/);
    expect(redaction).toMatch(/<emails>[^]*Devis de la vitrine[^]*<\/emails>/);
    expect(redaction).not.toContain("Sujet témoin");
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe("w6-fiche@exemple.fr");
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
    expect((await executions()).length).toBe(1);
  });

  it("l'adresse que le titulaire n'a pas tapée : la lecture du CRM est proposée, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-fiche-dossier@exemple.fr", "hubspot");
    const r = await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, FICHE, entree, { parLeTitulaire: true, tapes: ["personne", "du", "au", "sujet"] }),
    ) as Json;
    expect(await executions()).toEqual([]);
    expect((await etat(titulaire, r.id)).etat).toBe("en_pause");
    expect((await propositions(titulaire, r.id)).map((x) => x.outil)).toEqual(["t_c-hubspot__HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA"]);
  });

  it("sans CRM branché, la fiche échoue avant de lire ; préparer un rendez-vous reste offert aux agents, la fiche au clone et à l'agent qui écrit dans son CRM", async () => {
    const { titulaire } = await inscrire("w6-fiche-sans@exemple.fr");
    const s = await lancer(titulaire, FICHE, entree);
    expect(s.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_pont_aucune")).toBe(1);
    expect(await redactions()).toEqual([]);
    const outils = ["chercher_mails", "voir_agenda", "envoyer_mail"];
    const offre = await dans(titulaire, async (m) => {
      const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
      const v = m as unknown as VraiMagasin;
      return {
        sansCrm: enumDe(workflows.lanceur(v, "sales-account-strategist", { outils, applications: [], lecture: false })),
        avecCrm: enumDe(workflows.lanceur(v, "sales-account-strategist", { outils, applications: ["hubspot"], lecture: false })),
        enLecture: enumDe(workflows.lanceur(v, "sales-account-strategist", { outils, applications: ["hubspot"], lecture: true })),
        clone: enumDe(workflows.lanceur(v)),
      };
    });
    expect(offre.sansCrm).toContain("preparer-rendez-vous");
    expect(offre.sansCrm).not.toContain(FICHE);
    // La fiche lit le CRM en premier (metadata.parLeTitulaire) : offerte à un agent qui a le CRM, sauf en lecture seule (lot A3.1).
    expect(offre.avecCrm).toEqual(expect.arrayContaining(["preparer-rendez-vous", FICHE]));
    expect(offre.enLecture).toContain("preparer-rendez-vous");
    expect(offre.enLecture).not.toContain(FICHE);
    expect(offre.clone).toContain(FICHE);
  });
});

describe("la réponse à un litige", () => {
  const ID = "repondre-litige";
  const MOTIF = "Le client dit ne pas avoir reçu la commande 512 ; elle a été livrée le 2 décembre, signée à la réception.";
  const entree = (x: Json = {}) => ({ litige: LITIGE_TAPE, motif: MOTIF, courriel: "client@boutique.example", ...x });

  it("aucune lecture du litige : les mails du client, le texte des preuves rédigé, la réponse proposée sans être soumise", async () => {
    const { jeton, titulaire } = await titulaireAvec("w6-litige@exemple.fr", "stripe");
    await recu(titulaire, "Client <client@boutique.example>", "Commande 512", "Bonjour, où en est ma commande ?");
    await recu(titulaire, "Autre <autre@ailleurs.example>", "Sujet témoin", "Message témoin.");
    const r = await lancer(titulaire, ID, entree());
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([]);
    const [redaction] = await redactions();
    expect(redaction).toContain(`<dispute>${LITIGE_TAPE}</dispute>`);
    expect(redaction).toContain("livrée le 2 décembre");
    expect(redaction).toContain("Commande 512");
    expect(redaction).not.toContain("Sujet témoin");
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["t_c-stripe__STRIPE_UPDATE_DISPUTE"]);
    expect(props[0]).toMatchObject({ etat: "en_attente" });
    const e = await entreeProposee(titulaire, props[0].id as number);
    expect(e).toMatchObject({ dispute: LITIGE_TAPE, submit: false });
    expect(typeof e.evidence.uncategorized_text).toBe("string");
    expect(Object.keys(e).sort()).toEqual(["dispute", "evidence", "submit"]);
    expect(Object.keys(e.evidence)).toEqual(["uncategorized_text"]);
    // « Tout valider pour ce workflow » l'écarte ; seul son « oui » la fait partir, toujours sans soumettre.
    expect((await appel("/a-valider/workflow", jeton, { workflow: r.id, ids: [props[0].id] })).corps).toEqual({ valides: [], ecartes: [props[0].id] });
    await decider(jeton, titulaire, props[0].id as number, "oui");
    const [depot] = await executions();
    expect(depot).toMatchObject({ outil: "STRIPE_UPDATE_DISPUTE", args: { dispute: LITIGE_TAPE, submit: false } });
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("« submit » vient de la table seule : une étape qui donnerait « submit: true » ne change rien, la réponse reste non soumise", async () => {
    const g = avecCorrespondance(ID, "depot-prepare", (c) => ({ ...c, submit: { const: true } }));
    g.id = "essai-litige";
    WORKFLOWS.set(g.id, verifier(g as never));
    try {
      const { jeton, titulaire } = await titulaireAvec("w6-litige-submit@exemple.fr", "stripe");
      const r = await lancer(titulaire, g.id, entree());
      const [p] = await propositions(titulaire, r.id);
      expect((await entreeProposee(titulaire, p.id as number)).submit).toBe(false);
      await decider(jeton, titulaire, p.id as number, "oui");
      expect((await executions()).map((x) => x.args.submit)).toEqual([false]);
    } finally {
      WORKFLOWS.delete(g.id);
    }
  });

  it("un identifiant de litige mal formé : refusé au lancement, avant toute proposition ; rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-litige-forme@exemple.fr", "stripe");
    for (const litige of ["ch_1QaZ2wSx3EdC", "dp_123", "dp_1QaZ2wSx3EdC/close", "du_../../x", "pas un litige"])
      expect(await lancer(titulaire, ID, entree({ litige })), litige).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("un litige que le titulaire n'a pas tapé tel quel dans sa demande : refusé au lancement ; tapé, la réponse est proposée", async () => {
    const { titulaire } = await titulaireAvec("w6-litige-tape@exemple.fr", "stripe");
    const parLeClone = (demande: string) => {
      const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }], id: crypto.randomUUID() };
      return dans(titulaire, async (m) =>
        workflows.lanceur(m as unknown as VraiMagasin)!.executer(
          { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ID, entree: entree() } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
        ),
      );
    };
    // Le modèle a pris le litige ailleurs (un mail lu plus tôt, son dossier) : la demande ne le cite pas.
    expect(JSON.parse(((await parLeClone(`Réponds au litige de client@boutique.example : ${MOTIF}`)) as Json).contenu)).toMatchObject(REFUS_IDENTIFIANT);
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(1);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    // Tapé dans la demande : la réponse est proposée.
    await parLeClone(`Réponds au litige ${LITIGE_TAPE} de client@boutique.example : ${MOTIF}`);
    const [avec] = (await lignes(titulaire, "SELECT id, etat FROM workflows")) as Json[];
    expect(avec.etat).toBe("en_pause");
    expect((await propositions(titulaire, avec.id)).map((p) => p.outil)).toEqual(["t_c-stripe__STRIPE_UPDATE_DISPUTE"]);
    expect(await executions()).toEqual([]);
  });
});

describe("les routines", () => {
  it("aucune routine ne se voit offrir un workflow de W6, ni ne le lance ; le titulaire les voit", async () => {
    const copies = W6.map((n) => ({ nom: n, specialiste: AVANT[n][0] as string, id: n }));
    const entrees: Record<string, Json> = {
      "relancer-impaye": { facture: "1042", client: "Boulangerie Rive", courriel: "compta@boulangerie.example", sujet: "Facture" },
      "relancer-ticket": { ticket: "1234" },
      "resume-canaux": { sujet: "Le résumé" },
      "taches-compte-rendu": { compte_rendu: "Compte rendu : refaire la vitrine.", equipe: UUID_EQUIPE },
      "compte-rendu": { du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", notes: "Notes", courriel: "equipe@atelier.example", sujet: "Compte rendu" },
      "compte-rendu-document": { du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", notes: "Notes", page: UUID_PAGE, titre: "Compte rendu" },
      "fiche-avant-rendez-vous": { personne: "Julie", courriel: "julie@exemple.fr", du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", sujet: "Fiche" },
      "repondre-litige": { litige: LITIGE_TAPE, motif: "Livrée.", courriel: "client@boutique.example" },
    };
    const { titulaire } = await inscrire("w6-routine@exemple.fr");
    const droits = { outils: ["chercher_mails", "voir_agenda", "envoyer_mail"], applications: ["quickbooks", "zendesk", "slack", "linear", "notion", "hubspot", "stripe"], lecture: false };
    const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
    const routine = { origine: "mission", cause: { genre: "routine" }, gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() };
    const r = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const offerts = [
        ...enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true })),
        ...copies.flatMap((c) => enumDe(workflows.lanceur(v, c.specialiste, droits, { sansLeTitulaire: true }))),
      ];
      const actions = [];
      for (const c of copies)
        actions.push(...(await workflows.lanceur(v)!.executer(
          { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: c.id, entree: entrees[c.nom] } }, routine as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
        )).actions);
      return { offerts, titulaire: enumDe(workflows.lanceur(v)), actions };
    });
    const ids = copies.map((c) => c.id);
    expect(r.offerts.filter((x) => ids.includes(x))).toEqual([]);
    for (const id of ids) expect(r.titulaire, id).toContain(id);
    expect(r.actions).toEqual(ids.map(() => ({ outil: "lancer_workflow", decision: "refuser", raison: "titulaire" })));
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 0 }]);
    expect(await executions()).toEqual([]);
  });
});
