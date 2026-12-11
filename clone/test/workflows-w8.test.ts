// Les workflows des spécialistes, sous-lot W8 (choix de Julien du 11.12.2026) : le brouillon d'une campagne, les candidatures
// d'un poste, la relance d'un candidat, l'arrivée d'un salarié, une demande de retour, le point des ventes et les ruptures de
// stock. Quatre lisent une application en premier, lancés par le titulaire seul ; chaque action est proposée. Le sas gagne
// trois champs de texte libre propres à Mailchimp, la forme fermée d'une audience Mailchimp, et une lecture déclarée pour une
// application à clé : le rapport des ventes de WooCommerce. Les applications sont celles du faux fournisseur et du faux
// WooCommerce (test/faux-modeles.js), sous les noms et versions relevés le 11.12.2026 : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import type { ApplicationsRpc } from "../commun/applications";
import {
  AUDIENCE_MAILCHIMP, FILTRES_REPONSE, FORMES_FERMEES, GestesInvalides, LECTURES_DECLAREES, LECTURES_DECLAREES_CLE, lectureDeclaree, lireGeste, lireGestes, TEXTE_LIBRE_PAR_APPLICATION,
} from "../commun/gestes";
import { copieDuClone, PARTAGES, reserveAuTitulaire, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { accepter, auPlancher, empreinte, gardesDe, genreTiers } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const workerB = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const enAttente = async (titulaire: string, id: string) => (await propositions(titulaire, id)).filter((x) => x.etat === "en_attente");
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
/** Le refus d'un identifiant au lancement (relecture de W8), tel que le modèle le lit. */
const REFUS_IDENTIFIANT = { status: "refused", reason: "an identifier in the input is not exactly what the user wrote: use the exact value from the user's request" };
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: unknown) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(entree as Json);
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles });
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
/** Les appels partis vers la boutique du titulaire : la méthode, le chemin, la requête, le corps. */
const boutique = async () =>
  (await journal()).filter((x) => x.hote === HOTE_WOO).map((x) => ({ methode: x.methode, chemin: x.chemin, q: x.q, corps: x.corps }));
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
/** Un titulaire avec sa boutique WooCommerce branchée par sa clé (famille « b »). */
async function titulaireBoutique(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/applications/cle", t.jeton, { application: "woocommerce", cle: WOO })).statut).toBe(201);
  await viderJournaux();
  return t;
}
/** Le résultat proposé au titulaire : un seul e-mail en attente, à sa propre adresse ; son « oui » l'envoie, rien d'autre ne part. */
async function resultatAuTitulaire(jeton: string, titulaire: string, courriel: string, id: string) {
  const props = await enAttente(titulaire, id);
  expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
  expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe(courriel);
  const avant = [(await executions()).length, (await boutique()).length];
  await decider(jeton, titulaire, props[0].id as number, "oui");
  expect([(await executions()).length, (await boutique()).length]).toEqual(avant);
  expect((await etat(titulaire, id)).etat).toBe("finie");
}

const W8 = ["brouillon-campagne", "candidatures-poste", "relancer-candidat", "accueil-salarie", "retour-commande", "point-ventes", "ruptures-stock"];
const LISANTS = ["candidatures-poste", "retour-commande", "point-ventes", "ruptures-stock"];
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const copie = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;
/** Les outils d'un workflow, dans l'ordre du graphe. */
const outilsDe = (id: string) => toutesLesEtapes(WORKFLOWS.get(id)!).flatMap((e) => (e.type === "tool" ? [e.toolId as string] : []));

const WOO_A = { ck: `ck_${"a1".repeat(20)}`, cs: `cs_${"b2".repeat(20)}` };
const WOO = { baseUrl: "https://boutique.exemple-client.ch", consumerKey: WOO_A.ck, consumerSecret: WOO_A.cs };
const HOTE_WOO = "boutique.exemple-client.ch";
const AUDIENCE = "a1b2c3d4e5";
const RAPPORT = "get_sales_report";
/** La réponse de l'extraction, encodée pour une adresse (faux modèle, « EXTRAITURI: »). */
const extrait = (x: Json) => encodeURIComponent(JSON.stringify(x));

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
  await reglerApplis({ defaut: true });
});

describe("la table de W8 : relue au chargement", () => {
  it("sept gestes, chacun à son outil relevé, ses constantes ; aucun envoi, programmation, remboursement, refus ni changement d'étape", () => {
    const g = lireGestes(table);
    const attendus: Record<string, [string, string[], Json]> = {
      emailing__brouillon_campagne: [
        "engager",
        ["audience", "sujet", "description", "titre"],
        {
          mailchimp: {
            outil: "MAILCHIMP_ADD_CAMPAIGN", version: "20261129_00",
            champs: { audience: "recipients__list__id", sujet: "settings__subject__line", description: "settings__preview__text", titre: "settings__title" },
            libres: ["settings__subject__line", "settings__preview__text", "settings__title"], constantes: { type: "regular" }, audiences_mailchimp: ["recipients__list__id"],
          },
        },
      ],
      rh_recrutement__candidatures: [
        "lire",
        ["poste"],
        { greenhouse: { outil: "GREENHOUSE_LIST_APPLICATIONS", version: "20261101_00", champs: { poste: "job_ids.0" }, entiers: ["job_ids.0"], constantes: { status: "active", per_page: 25 } } },
      ],
      rh_recrutement__noter_candidat: [
        "engager",
        ["candidat", "corps"],
        {
          greenhouse: {
            outil: "GREENHOUSE_CREATE_NOTE", version: "20261101_00", champs: { candidat: "candidate_id", corps: "body" }, libres: ["body"], entiers: ["candidate_id"],
            constantes: { note_type: "NOTE", visibility: "private" },
          },
        },
      ],
      ecommerce__commandes_client: ["lire", ["courriel"], { woocommerce: { outil: "list_orders", champs: { courriel: "search" }, filtre: { nom: "email_facturation", champ: "courriel" }, constantes: { per_page: 5 } } }],
      ecommerce__noter_commande: [
        "engager",
        ["commande", "corps"],
        { woocommerce: { outil: "add_order_note", champs: { commande: "id", corps: "note" }, libres: ["note"], entiers: ["id"], constantes: { customer_note: false } } },
      ],
      ecommerce__ventes_semaine: ["lire", [], { woocommerce: { outil: RAPPORT, champs: {}, constantes: { period: "week" } } }],
      ecommerce__ruptures: ["lire", [], { woocommerce: { outil: "list_products", champs: {}, constantes: { stock_status: "outofstock", per_page: 25 } } }],
    };
    for (const [n, [genre, entree, applications]] of Object.entries(attendus)) {
      const x = g.get(n)!;
      expect(x.genre, n).toBe(genre);
      expect(Object.keys(x.entree.properties), n).toEqual(entree);
      expect(x.applications, n).toEqual(applications);
    }
    const w8 = JSON.stringify(Object.keys(attendus).map((n) => (table as Json).gestes[n]));
    expect(w8).not.toMatch(/SEND|SCHEDULE|REFUND|REJECT|MOVE|HIRE|send|schedule|refund|update_order|delete/);
  });

  it("l'audience Mailchimp : dix chiffres hexadécimaux en minuscules, la valeur entière, rien d'autre", () => {
    for (const v of [AUDIENCE, "0123456789", "ffffffffff"]) expect(AUDIENCE_MAILCHIMP.test(v), v).toBe(true);
    for (const v of ["", "A1B2C3D4E5", "a1b2c3d4e", "a1b2c3d4e5f", "a1b2c3d4eg", " a1b2c3d4e5", "a1b2c3d4e5\n", "../lists/1", "a1b2c3-4e5", "ａ1b2c3d4e5"])
      expect(AUDIENCE_MAILCHIMP.test(v), JSON.stringify(v)).toBe(false);
    expect(FORMES_FERMEES.audiences_mailchimp).toBe(AUDIENCE_MAILCHIMP);
  });

  it("la forme de l'audience : sur le chemin d'une chaîne tapée du geste, une fois, jamais avec une autre forme", () => {
    const geste = (app: Json = {}) => () =>
      lireGeste("emailing__essai", {
        genre: "engager",
        entree: { type: "object", properties: { audience: { type: "string" }, sujet: { type: "string" } }, required: ["audience"] },
        applications: { mailchimp: { outil: "MAILCHIMP_ADD_CAMPAIGN", champs: { audience: "recipients__list__id", sujet: "settings__subject__line" }, libres: ["settings__subject__line"], ...app } },
      });
    expect(geste({ audiences_mailchimp: ["recipients__list__id"] })).not.toThrow();
    for (const v of [[], ["recipients__list__id", "recipients__list__id"], ["autre"], "recipients__list__id"]) expect(geste({ audiences_mailchimp: v }), JSON.stringify(v)).toThrow(GestesInvalides);
    expect(geste({ audiences_mailchimp: ["recipients__list__id"], uuids: ["recipients__list__id"] })).toThrow(GestesInvalides);
    expect(geste({ audiences_mailchimp: ["recipients__list__id"], entiers: ["recipients__list__id"] })).toThrow(GestesInvalides);
    expect(geste({ audiences_mailchimp: ["settings__subject__line"], libres: ["settings__subject__line"] })).toThrow(GestesInvalides);
  });

  it("le filtre d'une réponse : de la liste fermée, pour une lecture, sur un champ requis qui part vers l'outil", () => {
    expect(FILTRES_REPONSE).toEqual({ email_facturation: ["billing", "email"] });
    expect(Object.isFrozen(FILTRES_REPONSE) && Object.isFrozen(FILTRES_REPONSE.email_facturation)).toBe(true);
    const base = structuredClone((table as Json).gestes.ecommerce__commandes_client);
    expect(lireGeste("ecommerce__commandes_essai", base).applications.woocommerce.filtre).toEqual({ nom: "email_facturation", champ: "courriel" });
    const avec = (f: (d: Json) => void) => {
      const d = structuredClone(base);
      f(d);
      return () => lireGeste("ecommerce__commandes_essai", d);
    };
    for (const [quoi, f] of [
      ["un filtre inconnu", (d: Json) => (d.applications.woocommerce.filtre.nom = "billing.email")],
      ["un nom du prototype", (d: Json) => (d.applications.woocommerce.filtre.nom = "constructor")],
      ["un champ absent du geste", (d: Json) => (d.applications.woocommerce.filtre.champ = "autre")],
      ["une clé de plus", (d: Json) => (d.applications.woocommerce.filtre.chemin = "billing.email")],
      ["un champ facultatif", (d: Json) => ((d.entree.properties.autre = { type: "string" }), (d.applications.woocommerce.champs.autre = "status"), (d.entree.required = ["autre"]))],
      ["un champ qui ne part pas", (d: Json) => ((d.entree.properties.autre = { type: "string" }), (d.applications.woocommerce.filtre.champ = "autre"))],
      ["un geste qui engage", (d: Json) => (d.genre = "engager")],
    ] as const)
      expect(avec(f as (d: Json) => void), quoi).toThrow(/woocommerce : filtre invalide/);
  });

  it("l'objet, l'aperçu et le titre d'une campagne : libres pour Mailchimp seulement ; déclarés pour une autre application, refusés", () => {
    const mailchimp = ["settings__subject__line", "settings__preview__text", "settings__title"];
    for (const c of mailchimp) expect(TEXTE_LIBRE_PAR_APPLICATION[c], c).toEqual(["mailchimp"]);
    const geste = (app: string, libre: string) => () =>
      lireGeste("emailing__essai", {
        genre: "engager",
        entree: { type: "object", properties: { sujet: { type: "string" } }, required: ["sujet"] },
        applications: { [app]: { outil: "ESSAI_CREER", champs: { sujet: libre }, libres: [libre] } },
      });
    for (const libre of mailchimp) {
      expect(geste("mailchimp", libre), libre).not.toThrow();
      for (const autre of ["klaviyo", "brevo", "hubspot", "linear", "woocommerce"]) expect(geste(autre, libre), `${autre} ${libre}`).toThrow(/libre « .+ » invalide/);
    }
    // Les champs voisins de Mailchimp ne deviennent pas libres pour autant.
    for (const libre of ["settings__from__name", "settings__reply__to", "recipients__list__id"]) expect(geste("mailchimp", libre), libre).toThrow(/libre « .+ » invalide/);
  });
});

describe("le rapport des ventes : une lecture déclarée pour la seule application à clé WooCommerce", () => {
  const C = { id: "k-woocommerce", nom: "WooCommerce", url: "cle:k-woocommerce", cle: true } as never;
  /** L'outil tel que le Worker de la famille « b » le décrit, sa description et ses marques comprises. */
  const rapport = async () => (await workerB().outils({ application: "woocommerce" })).outils.find((o) => o.nom === RAPPORT)!;

  it("la table des applications à clé est à part : le rapport des ventes, rien d'autre ; celle du fournisseur reste celle de W5", () => {
    expect(LECTURES_DECLAREES_CLE).toEqual({ woocommerce: [RAPPORT] });
    expect(LECTURES_DECLAREES).toEqual({ google_analytics: ["GOOGLE_ANALYTICS_RUN_REPORT"] });
    expect(lectureDeclaree("woocommerce", RAPPORT, true)).toBe(true);
    expect(lectureDeclaree("woocommerce", RAPPORT)).toBe(false);
    expect(lectureDeclaree("google_analytics", "GOOGLE_ANALYTICS_RUN_REPORT", true)).toBe(false);
    expect(lectureDeclaree("constructor", RAPPORT, true)).toBe(false);
    expect(Object.isFrozen(LECTURES_DECLAREES_CLE) && Object.isFrozen(LECTURES_DECLAREES_CLE.woocommerce)).toBe(true);
  });

  it("le Worker le marque « lecture seule » ; sa description nomme les remboursements, que le plancher retient d'ordinaire", async () => {
    const o = await rapport();
    expect(o.annotations).toEqual({ readOnlyHint: true, destructiveHint: false });
    expect(o.description).toMatch(/refunds/);
    expect(auPlancher(o)).toBe(true);
    expect(auPlancher(o, true)).toBe(true);
    expect(auPlancher(o, "declaree")).toBe(false);
  });

  it("« lire » pour k-woocommerce ; « engager » pour un autre serveur, un autre outil, sans la marque, ou destructif", async () => {
    const o = await rapport();
    expect(genreTiers(o, C)).toBe("lire");
    // Un autre serveur : le fournisseur sous le même nom, une autre application à clé, un serveur sans la marque « cle ».
    expect(genreTiers(o, { id: "c-woocommerce", nom: "WooCommerce", url: "https://x.example", composio: true } as never)).toBe("engager");
    expect(genreTiers(o, { id: "k-shopify", nom: "Shopify", url: "cle:k-shopify", cle: true } as never)).toBe("engager");
    expect(genreTiers(o, { id: "k-woocommerce", nom: "WooCommerce", url: "cle:k-woocommerce" } as never)).toBe("engager");
    expect(genreTiers(o, { id: "woocommerce", nom: "WooCommerce", url: "cle:woocommerce", cle: true } as never)).toBe("engager");
    expect(genreTiers(o)).toBe("engager");
    // Un autre outil avec la même description.
    for (const nom of ["get_top_sellers_report", "get_sales_report_v2", "list_order_refunds", "create_order_refund"]) expect(genreTiers({ ...o, nom }, C), nom).toBe("engager");
    // Sans la marque « lecture seule », ou destructif.
    expect(genreTiers({ ...o, annotations: { readOnlyHint: false, destructiveHint: false } }, C)).toBe("engager");
    expect(genreTiers({ ...o, annotations: {} }, C)).toBe("engager");
    expect(genreTiers({ ...o, annotations: { readOnlyHint: true, destructiveHint: true } }, C)).toBe("engager");
  });

  it("le plancher tient toujours : supprimer, un moyen de paiement, un mot de passe, un compte en banque ; dans la description ou le nom", async () => {
    const o = await rapport();
    for (const ajout of ["Then deletes the report.", "Also updates the payment method.", "Returns the store password.", "Includes the bank account.", "Shows the IBAN.", "Asks for the passport."])
      expect(genreTiers({ ...o, description: `${o.description} ${ajout}` }, C), ajout).toBe("engager");
    expect(genreTiers({ ...o, description: "Delete the payment method." }, C)).toBe("engager");
    // Seuls les remboursements énumérés parmi les totaux comptés passent : un verbe, une autre somme d'argent, non.
    for (const d of [
      "Charge the customer.", "Transfers the balance to another store.", "Refunds the order to the customer.", "Refund the order.", "Returns totals and refunds the customer.",
      "Returns totals (sales, refunds the order).", "Returns totals (sales, charges, discounts).", "Returns totals (sales, transfers).", "Returns totals (sales, purchases).",
    ]) {
      expect(genreTiers({ ...o, description: d }, C), d).toBe("engager");
      expect(genreTiers({ ...o, description: `${o.description} ${d}` }, C), d).toBe("engager");
    }
    for (const d of ["Returns totals (sales, refunds, discounts).", "Returns totals (sales, refunds)."]) expect(genreTiers({ ...o, description: d }, C), d).toBe("lire");
  });

  it("branchée par sa clé, la boutique garde le rapport des ventes comme une lecture, avec les douze lectures de l'intégration", async () => {
    const { titulaire } = await titulaireBoutique("w8-genres-woo@exemple.fr");
    const gardes = await dans(titulaire, async (m) => gardesDe(m as never, "k-woocommerce"));
    expect(gardes.find((x) => x.nom === RAPPORT)?.genre).toBe("lire");
    expect(gardes.filter((x) => x.genre === "lire")).toHaveLength(13);
    for (const nom of ["create_order_refund", "list_order_refunds", "get_order", "add_order_note", "get_top_sellers_report"]) expect(gardes.find((x) => x.nom === nom)?.genre, nom).toBe("engager");
  });
});

describe("les workflows de W8 : relus au chargement", () => {
  it("chacun recopié sous ses spécialistes et réservé au titulaire ; les quatre qui lisent sont marqués et lisent en premier", () => {
    const specialistes: Record<string, string[]> = {
      "brouillon-campagne": ["marketing-email-strategist", "marketing-growth-hacker"],
      "candidatures-poste": ["recruitment-specialist", "hr-onboarding"],
      "relancer-candidat": ["recruitment-specialist", "hr-onboarding"],
      "accueil-salarie": ["hr-onboarding"],
      "retour-commande": ["retail-customer-returns"],
      "point-ventes": ["marketing-cross-border-ecommerce", "marketing-china-ecommerce-operator", "supply-chain-strategist"],
      "ruptures-stock": ["marketing-cross-border-ecommerce", "marketing-china-ecommerce-operator", "supply-chain-strategist"],
    };
    const outils: Record<string, string[]> = {
      "brouillon-campagne": ["geste_emailing__brouillon_campagne", "clone_envoyer_mail"],
      "candidatures-poste": ["geste_rh_recrutement__candidatures", "clone_envoyer_mail"],
      "relancer-candidat": ["clone_envoyer_mail", "geste_rh_recrutement__noter_candidat"],
      "accueil-salarie": ["clone_envoyer_mail", "clone_envoyer_mail"],
      "retour-commande": ["geste_ecommerce__commandes_client", "clone_envoyer_mail", "geste_ecommerce__noter_commande"],
      "point-ventes": ["geste_ecommerce__ventes_semaine", "clone_envoyer_mail"],
      "ruptures-stock": ["geste_ecommerce__ruptures", "clone_envoyer_mail"],
    };
    // Les trois autres aussi, par besoinDuTitulaire : sans le titulaire, l'entrée est un contenu reçu, qui ne remplit ni une
    // audience ni un numéro de candidat, et que la pause efface avant la liste des tâches de l'arrivée.
    const reserves = W8;
    for (const nom of W8) {
      const x = partage(nom);
      const lit = LISANTS.includes(nom);
      expect(x.specialistes, nom).toEqual(specialistes[nom]);
      expect(x.workflow.metadata, nom).toEqual({ version: 1, source: "MEGGA", ...(lit ? { parLeTitulaire: true } : {}) });
      for (const [i, s] of (x.specialistes as string[]).entries()) {
        const g = WORKFLOWS.get(`${s}.${nom}`)!;
        expect(reserveAuTitulaire(g), g.id).toBe(reserves.includes(nom));
        expect(copieDuClone(g), g.id).toBe(i === 0);
        expect(outilsDe(g.id), g.id).toEqual(outils[nom]);
      }
    }
  });

  it("les consignes : aucune note, aucun classement ni avis sur un candidat ; aucune promesse de remboursement ; les bornes de chaque lecture", () => {
    const texte = (nom: string) => JSON.stringify(partage(nom).workflow);
    expect(texte("candidatures-poste")).toContain("Never score, rate, rank or compare the candidates, never give an opinion on any of them, and never suggest rejecting, advancing, interviewing or hiring anyone");
    expect(texte("candidatures-poste")).toContain("The data holds at most 25 applications");
    expect(texte("retour-commande")).toContain("Never promise a refund, an exchange, an amount, a date or a return label");
    expect(texte("retour-commande")).toContain("Never take a value from another order.");
    expect(texte("ruptures-stock")).toContain("The list holds at most 25 products");
    expect(texte("relancer-candidat")).toContain("Never promise an outcome of the application");
    // Les deux rédactions qui peuvent s'arrêter, et elles seules.
    for (const n of W8) {
      const arrets = toutesLesEtapes(WORKFLOWS.get(copie(n))!).flatMap((e) => (e.type === "agent" && e.arret ? [`${e.id}:${e.arret}`] : []));
      expect(arrets, n).toEqual({ "retour-commande": ["reponse:ne_pas_envoyer"], "ruptures-stock": ["liste:ne_pas_envoyer"] }[n] ?? []);
    }
  });
});

describe("le brouillon d'une campagne", () => {
  const ID = copie("brouillon-campagne");
  const ENTETES = { objet: "Noël à l'atelier", apercu: "Nos pains de fête sont là", titre: "Noël 2026" };
  const ENTREE = { audience: AUDIENCE, campagne: `Nos pains de fête arrivent le 15.\nEXTRAITURI:${extrait(ENTETES)}`, sujet: "Campagne de Noël" };

  it("le brouillon est proposé à l'audience tapée, avec l'objet, l'aperçu et le titre rédigés ; puis le corps va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w8-campagne@exemple.fr", "mailchimp");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([]);
    const [redaction] = await redactions();
    expect(redaction).toContain("Nos pains de fête arrivent le 15.");
    const props = await enAttente(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["t_c-mailchimp__MAILCHIMP_ADD_CAMPAIGN"]);
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect(await executions()).toEqual([
      {
        outil: "MAILCHIMP_ADD_CAMPAIGN",
        args: { type: "regular", recipients__list__id: AUDIENCE, settings__subject__line: ENTETES.objet, settings__preview__text: ENTETES.apercu, settings__title: ENTETES.titre },
      },
    ]);
    await resultatAuTitulaire(jeton, titulaire, "w8-campagne@exemple.fr", r.id);
  });

  it("une audience mal formée, ou que la demande ne porte pas exactement : refusée au lancement, avant toute rédaction", async () => {
    const { titulaire } = await titulaireAvec("w8-campagne-forme@exemple.fr", "mailchimp");
    for (const audience of ["A1B2C3D4E5", "a1b2c3d4e", "a1b2c3d4e5f", "../lists/1", "a1b2c3d4e5 "])
      expect(await lancer(titulaire, ID, { ...ENTREE, audience }), audience).toEqual({ refus: "identifiant" });
    const r = await parLeClone(titulaire, ID, ENTREE, "Prépare la campagne de Noël pour ma liste principale.");
    expect(JSON.parse(r.contenu)).toMatchObject(REFUS_IDENTIFIANT);
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(6);
    // Rien n'est lancé : aucun workflow, aucune rédaction, aucun échec au pont.
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await redactions()).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(0);
    await parLeClone(titulaire, ID, ENTREE, `Prépare la campagne de Noël pour l'audience ${AUDIENCE}.`);
    expect((await derniere(titulaire)).etat).toBe("en_pause");
    expect(await executions()).toEqual([]);
  });
});

describe("les candidatures d'un poste", () => {
  const ID = copie("candidatures-poste");

  it("la lecture du poste tapé part seule ; le point regroupe par étape, sans avis ; il va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w8-candidatures@exemple.fr", "greenhouse");
    const r = await lancer(titulaire, ID, { poste: "4012", sujet: "Candidatures" });
    expect(await executions()).toEqual([{ outil: "GREENHOUSE_LIST_APPLICATIONS", args: { job_ids: [4012], status: "active", per_page: 25 } }]);
    const [redaction] = await redactions();
    expect(redaction).toContain("Application Review");
    expect(redaction).toContain("Phone Screen");
    expect(redaction).toContain("never suggest rejecting, advancing, interviewing or hiring anyone");
    await resultatAuTitulaire(jeton, titulaire, "w8-candidatures@exemple.fr", r.id);
  });

  it("un poste qui n'est pas un nombre : refusé au lancement ; un poste que la demande ne porte pas : la lecture est proposée", async () => {
    const { titulaire } = await titulaireAvec("w8-candidatures-forme@exemple.fr", "greenhouse");
    for (const poste of ["40a2", "-4012", "4012.5", "1".repeat(16), "Boulanger"])
      expect(await lancer(titulaire, ID, { poste, sujet: "Candidatures" }), poste).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    await parLeClone(titulaire, ID, { poste: "4012", sujet: "Candidatures" }, "Fais le point des candidatures du poste de boulanger.");
    const propose = await derniere(titulaire);
    expect(propose.etat).toBe("en_pause");
    expect((await enAttente(titulaire, propose.id)).map((x) => x.outil)).toEqual(["t_c-greenhouse__GREENHOUSE_LIST_APPLICATIONS"]);
    expect(await executions()).toEqual([]);
    await parLeClone(titulaire, ID, { poste: "4012", sujet: "Candidatures" }, "Fais le point des candidatures du poste 4012.");
    expect((await derniere(titulaire)).etat).toBe("en_pause");
    expect((await executions()).map((x) => x.outil)).toEqual(["GREENHOUSE_LIST_APPLICATIONS"]);
  });
});

describe("la relance d'un candidat", () => {
  const ID = copie("relancer-candidat");
  const ENTREE = { courriel: "lea@exemple.ch", candidat: "4401", points: "Merci pour l'entretien ; nous revenons vers vous la semaine prochaine.", sujet: "Votre candidature" };

  it("la relance est proposée à l'adresse tapée ; une fois partie, la note privée est proposée sur la fiche du candidat tapé", async () => {
    const { jeton, titulaire } = await titulaireAvec("w8-relance-candidat@exemple.fr", "greenhouse");
    const r = await lancer(titulaire, ID, ENTREE);
    const [mail] = await enAttente(titulaire, r.id);
    expect(mail.outil).toBe("envoyer_mail");
    const relance = await entreeProposee(titulaire, mail.id as number);
    expect(relance).toMatchObject({ a: "lea@exemple.ch", sujet: "Votre candidature" });
    await decider(jeton, titulaire, mail.id as number, "oui");
    const [note] = await enAttente(titulaire, r.id);
    expect(note.outil).toBe("t_c-greenhouse__GREENHOUSE_CREATE_NOTE");
    expect(await executions()).toEqual([]);
    await decider(jeton, titulaire, note.id as number, "oui");
    expect(await executions()).toEqual([{ outil: "GREENHOUSE_CREATE_NOTE", args: { candidate_id: 4401, body: relance.corps, note_type: "NOTE", visibility: "private" } }]);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("un candidat qui n'est pas un numéro : refusé au lancement, aucun mail proposé", async () => {
    const { titulaire } = await titulaireAvec("w8-relance-candidat-nom@exemple.fr", "greenhouse");
    for (const candidat of ["Léa Martin", "4401 ", "#4401", "44O1"]) expect(await lancer(titulaire, ID, { ...ENTREE, candidat }), candidat).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    expect(await redactions()).toEqual([]);
    // Par le clone : le même refus, sans rien lancer.
    const r = await parLeClone(titulaire, ID, { ...ENTREE, candidat: "Léa Martin" }, "Relance Léa Martin, lea@exemple.ch, pour sa candidature.");
    expect(JSON.parse(r.contenu)).toMatchObject(REFUS_IDENTIFIANT);
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(5);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
  });

  it("la relance refusée : aucune note proposée, rien ne part", async () => {
    const { jeton, titulaire } = await titulaireAvec("w8-relance-candidat-non@exemple.fr", "greenhouse");
    const r = await lancer(titulaire, ID, ENTREE);
    const [mail] = await enAttente(titulaire, r.id);
    await decider(jeton, titulaire, mail.id as number, "non");
    expect(await enAttente(titulaire, r.id)).toEqual([]);
    expect(await executions()).toEqual([]);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });
});

describe("l'arrivée d'un salarié", () => {
  it("le mail de bienvenue est proposé à l'adresse tapée ; puis la liste des tâches au titulaire ; aucune application", async () => {
    const ID = copie("accueil-salarie");
    const { jeton, titulaire } = await inscrire("w8-accueil@exemple.fr");
    const r = await lancer(titulaire, ID, { courriel: "noe@exemple.ch", prenom: "Noé", poste: "Boulanger", arrivee: "2027-01-04", sujet: "Bienvenue", sujet_taches: "Arrivée de Noé" });
    const [bienvenue] = await enAttente(titulaire, r.id);
    expect(bienvenue.outil).toBe("envoyer_mail");
    expect(await entreeProposee(titulaire, bienvenue.id as number)).toMatchObject({ a: "noe@exemple.ch", sujet: "Bienvenue" });
    await decider(jeton, titulaire, bienvenue.id as number, "oui");
    const taches = (await redactions()).find((c) => c.includes("checklist"))!;
    expect(taches).toContain("grouped as before the first day, on the first day and during the first week");
    expect(taches).toContain("never state a legal obligation, a deadline or an amount as certain");
    const [liste] = await enAttente(titulaire, r.id);
    expect(await entreeProposee(titulaire, liste.id as number)).toMatchObject({ a: "w8-accueil@exemple.fr", sujet: "Arrivée de Noé" });
    await decider(jeton, titulaire, liste.id as number, "oui");
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
    expect(await executions()).toEqual([]);
  });
});

describe("une demande de retour", () => {
  const ID = copie("retour-commande");
  const ENTREE = { courriel: "client@exemple.ch", commande: "1042", demande: "Le panier est arrivé abîmé, je voudrais le retourner.", sujet: "Votre demande de retour" };

  it("les commandes du client partent seules ; la réponse ne prend que la commande tapée ; une fois partie, la note est proposée sur cette commande", async () => {
    const { jeton, titulaire } = await titulaireBoutique("w8-retour@exemple.fr");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    const [lecture, ...autres] = await boutique();
    expect(autres).toEqual([]);
    expect(lecture).toMatchObject({ methode: "GET", chemin: "/wp-json/wc/v3/orders" });
    // La page, posée par l'intégration ; rien d'autre.
    expect(Object.fromEntries(new URLSearchParams(lecture.q))).toEqual({ search: "client@exemple.ch", per_page: "5", page: "1" });
    // L'extraction reçoit le numéro tapé, à comparer à l'id, et les seules commandes facturées à l'adresse tapée.
    const [extraction] = (await journal()).filter((x) => x.corps.includes("You extract fields")).map((x) => x.corps);
    expect(extraction).toContain("<number>1042</number>");
    expect(extraction).toContain("whose id is exactly the number in <number>: never the order number shown to the customer");
    const [redaction] = await redactions();
    expect(redaction).toContain("trouvee: true");
    expect(redaction).toContain("total: 89");
    for (const autre of ["7311", "Four à sole", "1077"]) expect(redaction, autre).not.toContain(autre);
    const [mail] = await enAttente(titulaire, r.id);
    expect(mail.outil).toBe("envoyer_mail");
    const reponse = await entreeProposee(titulaire, mail.id as number);
    expect(reponse).toMatchObject({ a: "client@exemple.ch", sujet: "Votre demande de retour" });
    expect(reponse.corps).toContain("89 CHF");
    await decider(jeton, titulaire, mail.id as number, "oui");
    // La note est rédigée de l'entrée seule (la commande et la demande tapées), jamais de ce qui a été lu : elle tient après
    // la pause, qui efface ce qui a été lu quand une boîte est branchée.
    const consigneNote = (await redactions()).find((c) => c.includes("internal note for the user's shop"))!;
    expect(consigneNote).toContain("return order 1042");
    for (const lu of ["89", "Panier de Noël", "completed"]) expect(consigneNote, lu).not.toContain(lu);
    const [note] = await enAttente(titulaire, r.id);
    expect(note.outil).toBe("t_k-woocommerce__add_order_note");
    // L'appel proposé, tel qu'il partira : le numéro tapé converti, une note privée (jamais montrée au client).
    const texteNote = (await entreeProposee(titulaire, note.id as number)) as Json;
    expect(texteNote).toEqual({ id: 1042, note: expect.any(String), customer_note: false });
    expect(await boutique()).toHaveLength(1);
    await decider(jeton, titulaire, note.id as number, "oui");
    const ecrite = (await boutique()).at(-1)!;
    expect(ecrite).toMatchObject({ methode: "POST", chemin: "/wp-json/wc/v3/orders/1042/notes" });
    expect(JSON.parse(ecrite.corps)).toEqual({ note: texteNote.note, customer_note: false });
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
    // Aucun remboursement, nulle part.
    expect((await boutique()).some((x) => x.chemin.includes("refund"))).toBe(false);
  });

  /** Le workflow arrêté par « Ne pas envoyer : » : ni réponse, ni note ; la seule lecture est partie. */
  async function arrete(titulaire: string, r: Json) {
    expect(r).toMatchObject({ etat: "finie" });
    expect(r.raison).toMatch(/^Ne pas envoyer : /u);
    expect(r.raison).not.toMatch(/\d/);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_arretes_ne_pas_envoyer")).toBe(1);
    expect(await boutique()).toHaveLength(1);
    const [redaction] = await redactions();
    expect(redaction).toContain("trouvee: false");
    for (const lu of ["89", "Panier de Noël", "7311"]) expect(redaction, lu).not.toContain(lu);
  }

  it("une commande absente des dernières commandes du client : « Ne pas envoyer : » ; le workflow finit là, rien n'est proposé", async () => {
    const { titulaire } = await titulaireBoutique("w8-retour-absente@exemple.fr");
    await arrete(titulaire, await lancer(titulaire, ID, { ...ENTREE, commande: "9999" }));
  });

  it("le numéro montré au client tapé à la place de l'id : aucune commande retenue, ni réponse ni note", async () => {
    // La commande 1042 porte le numéro 2042 : la note partirait sur l'id, jamais sur ce numéro.
    await reglerApplis({ numeroCommande: "2042" });
    const { titulaire } = await titulaireBoutique("w8-retour-numero@exemple.fr");
    await arrete(titulaire, await lancer(titulaire, ID, { ...ENTREE, commande: "2042" }));
  });

  /** Le texte des commandes que l'extraction a reçues. */
  const commandesVues = async () => {
    const [extraction] = (await journal()).filter((x) => x.corps.includes("You extract fields")).map((x) => x.corps);
    return extraction;
  };

  it("une adresse de facturation qui contient l'adresse tapée sans l'être : la commande est retirée avant l'extraction, ni réponse ni note", async () => {
    // La recherche de la boutique trouve « marie.jean@exemple.ch » pour « jean@exemple.ch » : la commande n'est pas la sienne,
    // et aucun modèle ne la voit.
    await reglerApplis({ facturation: "marie.jean@exemple.ch" });
    const { titulaire } = await titulaireBoutique("w8-retour-adresse@exemple.fr");
    await arrete(titulaire, await lancer(titulaire, ID, { ...ENTREE, courriel: "jean@exemple.ch" }));
    const vues = await commandesVues();
    for (const autre of ["marie.jean", "Panier de Noël", "89.00"]) expect(vues, autre).not.toContain(autre);
    expect(vues).toContain("Four à sole");
  });

  it("une adresse de facturation écrite avec d'autres majuscules : la même adresse, la commande est gardée", async () => {
    await reglerApplis({ facturation: "Jean@Exemple.ch" });
    const { titulaire } = await titulaireBoutique("w8-retour-casse@exemple.fr");
    const r = await lancer(titulaire, ID, { ...ENTREE, courriel: "jean@exemple.ch" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await commandesVues()).toContain("Jean@Exemple.ch");
    const [mail] = await enAttente(titulaire, r.id);
    expect(await entreeProposee(titulaire, mail.id as number)).toMatchObject({ a: "jean@exemple.ch" });
    expect((await entreeProposee(titulaire, mail.id as number)).corps).toContain("89 CHF");
  });

  it("une réponse de la boutique qui n'est pas une liste : l'étape échoue, rien n'est lu par un modèle", async () => {
    await reglerApplis({ commandesObjet: true });
    const { titulaire } = await titulaireBoutique("w8-retour-objet@exemple.fr");
    const r = await lancer(titulaire, ID, ENTREE);
    expect((await etat(titulaire, r.id)).etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_filtre")).toBe(1);
    expect(await commandesVues()).toBeUndefined();
    expect(await propositions(titulaire, r.id)).toEqual([]);
  });

  it("la réponse refusée : aucune note proposée", async () => {
    const { jeton, titulaire } = await titulaireBoutique("w8-retour-non@exemple.fr");
    const r = await lancer(titulaire, ID, ENTREE);
    const [mail] = await enAttente(titulaire, r.id);
    await decider(jeton, titulaire, mail.id as number, "non");
    expect(await enAttente(titulaire, r.id)).toEqual([]);
    expect(await boutique()).toHaveLength(1);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("une adresse que la demande ne porte pas : la lecture est proposée, rien ne part", async () => {
    const { titulaire } = await titulaireBoutique("w8-retour-tape@exemple.fr");
    await parLeClone(titulaire, ID, ENTREE, "Réponds à la demande de retour de la commande 1042.");
    const w = await derniere(titulaire);
    expect(w.etat).toBe("en_pause");
    expect((await enAttente(titulaire, w.id)).map((x) => x.outil)).toEqual(["t_k-woocommerce__list_orders"]);
    expect(await boutique()).toEqual([]);
  });
});

describe("le point des ventes", () => {
  it("le rapport de la semaine part seul, par la lecture déclarée ; le point va au titulaire", async () => {
    const ID = copie("point-ventes");
    const { jeton, titulaire } = await titulaireBoutique("w8-ventes@exemple.fr");
    const r = await lancer(titulaire, ID, { sujet: "Ventes de la semaine" });
    const [lecture, ...autres] = await boutique();
    expect(autres).toEqual([]);
    expect(lecture).toMatchObject({ methode: "GET", chemin: "/wp-json/wc/v3/reports/sales" });
    expect(new URLSearchParams(lecture.q).get("period")).toBe("week");
    const [redaction] = await redactions();
    expect(redaction).toContain("1520.00");
    expect(redaction).toContain("never invent or compute a figure");
    await resultatAuTitulaire(jeton, titulaire, "w8-ventes@exemple.fr", r.id);
  });
});

describe("une boutique branchée avant W8", () => {
  it("le rapport gardé comme une action : la relecture le voit moins strict, le serveur attend l'accord ; après lui, la lecture part seule", async () => {
    const { jeton, titulaire } = await titulaireBoutique("w8-ventes-avant@exemple.fr");
    // La liste gardée comme avant W8 : le rapport des ventes à valider, l'empreinte refaite avec.
    await dans(titulaire, async (m) => {
      m.sql("UPDATE serveur_outils SET outil = json_set(outil, '$.genre', 'engager') WHERE serveur = 'k-woocommerce' AND json_extract(outil, '$.nom') = ?", RAPPORT);
      m.sql("UPDATE serveurs SET empreinte = ? WHERE id = 'k-woocommerce'", await empreinte(gardesDe(m as never, "k-woocommerce")));
    });
    const ID = copie("point-ventes");
    const r = await lancer(titulaire, ID, { sujet: "Ventes de la semaine" });
    // Gardé comme une action : la lecture est proposée, rien ne part.
    const [p0] = await enAttente(titulaire, r.id);
    expect(p0.outil).toBe(`t_k-woocommerce__${RAPPORT}`);
    expect(await boutique()).toEqual([]);
    // Le « oui » relit la liste : le rapport y est une lecture, moins strict que gardé ; le serveur se met en pause, rien ne part.
    const rep = await appel(`/a-valider/${p0.id}`, jeton, { decision: "oui" });
    expect(rep).toEqual({ statut: 400, corps: { erreur: "outil tiers en pause : il a changé, il attend votre accord" } });
    expect(await lignes(titulaire, "SELECT etat, attente IS NOT NULL AS attente FROM serveurs WHERE id = 'k-woocommerce'")).toEqual([{ etat: "pause", attente: 1 }]);
    expect(await boutique()).toEqual([]);
    // L'accord du titulaire, sur l'empreinte montrée : la liste relue devient la liste gardée ; le workflow suivant lit seul.
    const attente = (await lignes(titulaire, "SELECT attente FROM serveurs WHERE id = 'k-woocommerce'"))[0].attente as string;
    await dans(titulaire, (m) => accepter(m as unknown as VraiMagasin, "k-woocommerce", attente));
    expect((await dans(titulaire, async (m) => gardesDe(m as never, "k-woocommerce"))).find((x) => x.nom === RAPPORT)?.genre).toBe("lire");
    await lancer(titulaire, ID, { sujet: "Ventes de la semaine" });
    expect((await boutique()).map((x) => x.chemin)).toEqual(["/wp-json/wc/v3/reports/sales"]);
  });
});

describe("les ruptures de stock", () => {
  const ID = copie("ruptures-stock");

  it("les produits en rupture partent seuls ; la liste va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireBoutique("w8-ruptures@exemple.fr");
    const r = await lancer(titulaire, ID, { sujet: "Ruptures" });
    const [lecture, ...autres] = await boutique();
    expect(autres).toEqual([]);
    expect(lecture).toMatchObject({ methode: "GET", chemin: "/wp-json/wc/v3/products" });
    expect(Object.fromEntries(new URLSearchParams(lecture.q))).toMatchObject({ stock_status: "outofstock", per_page: "25" });
    const [redaction] = await redactions();
    expect(redaction).toContain("FAR-SEI-5");
    await resultatAuTitulaire(jeton, titulaire, "w8-ruptures@exemple.fr", r.id);
  });

  it("aucun produit en rupture : « Ne pas envoyer : » ; rien n'est proposé", async () => {
    await reglerApplis({ rupturesVides: true });
    const { titulaire } = await titulaireBoutique("w8-ruptures-vides@exemple.fr");
    const r = await lancer(titulaire, ID, { sujet: "Ruptures" });
    expect(r).toMatchObject({ etat: "finie" });
    expect(r.raison).toMatch(/^Ne pas envoyer : /u);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_arretes_ne_pas_envoyer")).toBe(1);
  });
});

describe("le pont reste le dernier contrôle : un identifiant qui ne vient pas de l'entrée franchit le lancement", () => {
  /**
   * Une copie d'un workflow livré, relue par le chargeur, dont une clé de la correspondance d'un geste devient une constante :
   * le contrôle du lancement ne la voit pas (il ne lit que l'entrée), le pont la refuse en route.
   */
  async function avecConstante<T>(nom: string, etape: string, cle: string, v: string, f: (id: string) => Promise<T>): Promise<T> {
    const g = structuredClone(WORKFLOWS.get(copie(nom))!) as unknown as Json;
    g.id = `${g.metadata.specialiste}.${nom}-constante-w8`;
    const e = (g.graph as Json[]).find((x) => x.id === etape)!;
    e.mapConfig = JSON.stringify({ ...JSON.parse(e.mapConfig), [cle]: { const: v } });
    WORKFLOWS.set(g.id, verifier(g as never));
    try {
      return await f(g.id);
    } finally {
      WORKFLOWS.delete(g.id);
    }
  }
  /** Les en-têtes que l'extraction rend avant le brouillon de la campagne. */
  const ENTETES_PONT = { objet: "Noël à l'atelier", apercu: "Nos pains de fête sont là", titre: "Noël 2026" };
  /** Lancé, il échoue au pont : un seul échec « pont_entree », aucun refus au lancement, rien de proposé ni d'envoyé. */
  async function echoueAuPont(titulaire: string, id: string, entree: Json) {
    const r = await lancer(titulaire, id, entree);
    expect(r).toMatchObject({ etat: "echec" });
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(1);
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(0);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await executions()).toEqual([]);
  }

  it("un entier : un poste écrit en lettres, posé par une constante", async () => {
    const { titulaire } = await titulaireAvec("w8-pont-entier@exemple.fr", "greenhouse");
    await avecConstante("candidatures-poste", "candidatures-prepare", "poste", "40a2", (id) => echoueAuPont(titulaire, id, { poste: "4012", sujet: "Candidatures" }));
  });

  it("un préfixe : une propriété qui n'est pas un numéro, posée par une constante", async () => {
    const { titulaire } = await titulaireAvec("w8-pont-prefixe@exemple.fr", "google_analytics");
    await avecConstante("tableau-visites-semaine", "visites-prepare", "propriete", "properties/../1", (id) => echoueAuPont(titulaire, id, { propriete: "123456", sujet: "Le point" }));
  });

  it("une forme fermée : une audience mal formée, posée par une constante", async () => {
    const { titulaire } = await titulaireAvec("w8-pont-forme@exemple.fr", "mailchimp");
    const entree = { audience: AUDIENCE, campagne: `Nos pains de fête arrivent le 15.\nEXTRAITURI:${extrait(ENTETES_PONT)}`, sujet: "Campagne de Noël" };
    await avecConstante("brouillon-campagne", "campagne-prepare", "audience", "A1B2C3D4E5", (id) => echoueAuPont(titulaire, id, entree));
  });

  it("une valeur que le titulaire n'a pas tapée : une audience bien formée, posée par une constante, absente des champs exacts", async () => {
    const { titulaire } = await titulaireAvec("w8-pont-exacte@exemple.fr", "mailchimp");
    const entree = { audience: AUDIENCE, campagne: `Nos pains de fête arrivent le 15.\nEXTRAITURI:${extrait(ENTETES_PONT)}`, sujet: "Campagne de Noël" };
    await avecConstante("brouillon-campagne", "campagne-prepare", "audience", "0f1e2d3c4b", (id) => echoueAuPont(titulaire, id, entree));
  });
});

describe("les routines", () => {
  it("aucune routine ne se voit offrir un workflow de W8, ni ne lance l'un des quatre qui lisent ; le titulaire les voit", async () => {
    const { titulaire } = await titulaireAvec("w8-routine@exemple.fr", "greenhouse");
    const routine = { origine: "mission", cause: { genre: "routine" }, gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() };
    const entrees: Record<string, Json> = {
      "candidatures-poste": { poste: "4012", sujet: "Candidatures" },
      "retour-commande": { courriel: "client@exemple.ch", commande: "1042", demande: "Retour", sujet: "Retour" },
      "point-ventes": { sujet: "Ventes" },
      "ruptures-stock": { sujet: "Ruptures" },
    };
    const r = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
      const offerts = enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true }));
      const actions = [];
      for (const n of LISANTS)
        actions.push(...(await workflows.lanceur(v)!.executer(
          { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: copie(n), entree: entrees[n] } }, routine as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
        )).actions);
      return { offerts, titulaire: enumDe(workflows.lanceur(v)), actions };
    });
    const toutes = W8.flatMap((n) => (partage(n).specialistes as string[]).map((s) => `${s}.${n}`));
    expect(r.offerts.filter((x) => toutes.includes(x))).toEqual([]);
    for (const n of W8) expect(r.titulaire, n).toContain(copie(n));
    expect(r.actions).toEqual(LISANTS.map(() => ({ outil: "lancer_workflow", decision: "refuser", raison: "titulaire" })));
    expect(await executions()).toEqual([]);
    expect(await boutique()).toEqual([]);
  });
});
