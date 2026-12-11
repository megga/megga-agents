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
import { gesteDe, GestesInvalides, LITIGE, lireGeste, lireGestes, TEXTE_LIBRE_OUTIL, UUID, uuidAvecTirets } from "../commun/gestes";
import { copieDuClone, PARTAGES, reserveAuTitulaire, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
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
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui. */
const lancer = (titulaire: string, id: string, entree: unknown, parLeTitulaire = true) =>
  dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire, tapes: parLeTitulaire ? Object.keys(entree as Json) : [] })) as Promise<Json>;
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

const UUID_EQUIPE = "0b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6f";
const UUID_PAGE = "9f8e7d6c-5b4a-4321-8fed-cba987654321";
const W6 = ["relancer-impaye", "relancer-ticket", "resume-canaux", "taches-compte-rendu", "compte-rendu", "compte-rendu-document", "fiche-avant-rendez-vous", "repondre-litige"];
const LITIGE_TAPE = "dp_1QaZ2wSx3EdC";
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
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
      expect(Object.keys(x.entree.properties), n).toEqual([]);
      expect(Object.keys(x.applications), n).toEqual([app]);
      expect(x.applications[app].champs, n).toEqual({});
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

  it("les textes libres de W6 : un titre, une description, un corps en Markdown, le texte des preuves d'un litige", () => {
    for (const c of ["title", "description", "markdown", "uncategorized_text"]) expect(TEXTE_LIBRE_OUTIL, c).toContain(c);
  });

  it("la forme d'un litige : « du_ » ou « dp_ » puis 8 à 64 lettres ou chiffres, rien d'autre", () => {
    for (const v of [LITIGE_TAPE, "du_12345678", `dp_${"a".repeat(64)}`]) expect(LITIGE.test(v), v).toBe(true);
    for (const v of ["", "dp_1234567", `dp_${"a".repeat(65)}`, "ch_1QaZ2wSx3EdC", "DP_1QaZ2wSx3EdC", ` ${LITIGE_TAPE}`, `${LITIGE_TAPE}/close`, "dp_1QaZ2wSx-3EdC", "dp_../../x", "dp_1QaZ2wSx3EdＣ"])
      expect(LITIGE.test(v), v).toBe(false);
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
    for (const v of [UUID_EQUIPE, UUID_EQUIPE.toUpperCase(), UUID_EQUIPE.replaceAll("-", "")]) expect(UUID.test(v), v).toBe(true);
    for (const v of ["", "pas-un-uuid", `${UUID_EQUIPE}x`, ` ${UUID_EQUIPE}`, UUID_EQUIPE.slice(1), "0b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6g", "0b5c3f7e1d2a-4c6b-9e8f-1a2b3c4d5e6f", "../../teams", "０b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6f"])
      expect(UUID.test(v), v).toBe(false);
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
  it("chacun recopié sous ses spécialistes, réservé au titulaire ; le premier spécialiste porte la copie du clone", () => {
    for (const nom of W6) {
      const x = partage(nom);
      expect(x, nom).toBeDefined();
      for (const [i, s] of (x.specialistes as string[]).entries()) {
        const g = WORKFLOWS.get(`${s}.${nom}`)!;
        expect(g, `${s}.${nom}`).toBeDefined();
        expect(reserveAuTitulaire(g), g.id).toBe(true);
        expect(copieDuClone(g), g.id).toBe(i === 0);
      }
    }
    expect(partage("relancer-impaye").specialistes).toEqual(["finance-bookkeeper-controller", "accounts-payable-agent", "support-finance-tracker", "chief-financial-officer"]);
    expect(partage("repondre-litige").specialistes).toEqual(["finance-bookkeeper-controller", "support-finance-tracker", "chief-financial-officer", "retail-customer-returns"]);
    // La fiche avant un rendez-vous : des spécialistes de la famille CRM seulement.
    expect(partage("fiche-avant-rendez-vous").specialistes).toEqual(["sales-account-strategist", "customer-success-manager", "sales-engineer", "sales-outreach", "real-estate-buyer-seller"]);
    // Fixer un rendez-vous s'ouvre au recrutement et à l'intégration des nouveaux employés.
    expect(partage("fixer-rendez-vous").specialistes).toEqual(expect.arrayContaining(["recruitment-specialist", "hr-onboarding"]));
  });

  it("une seule lecture d'application par workflow, en premier ; les outils de MEGGA après", () => {
    const attendus: Record<string, string[]> = {
      "finance-bookkeeper-controller.relancer-impaye": ["geste_comptabilite__factures_en_retard", "clone_envoyer_mail"],
      "customer-service.relancer-ticket": ["geste_support_client__lire_ticket", "geste_support_client__repondre"],
      "specialized-chief-of-staff.resume-canaux": ["geste_messagerie_equipe__messages_veille", "clone_envoyer_mail"],
      "project-management-meeting-notes-specialist.taches-compte-rendu": ["geste_gestion_projet__creer_tache"],
      "project-management-meeting-notes-specialist.compte-rendu": ["clone_voir_agenda", "clone_envoyer_mail"],
      "project-management-meeting-notes-specialist.compte-rendu-document": ["clone_voir_agenda", "geste_documents_notes__creer_page"],
      "sales-account-strategist.fiche-avant-rendez-vous": ["geste_crm__chercher_contact", "clone_voir_agenda", "clone_chercher_mails", "clone_envoyer_mail"],
      // Aucune lecture du litige : les en-têtes des mails du client, puis la réponse proposée.
      "finance-bookkeeper-controller.repondre-litige": ["clone_chercher_mails", "geste_facturation_paiement__repondre_litige"],
      // Préparer un rendez-vous reste comme avant W6 : les seuls outils du clone.
      "specialized-chief-of-staff.preparer-rendez-vous": ["clone_voir_agenda", "clone_chercher_mails", "clone_envoyer_mail"],
    };
    for (const [id, outils] of Object.entries(attendus)) {
      expect(outilsDe(id), id).toEqual(outils);
      expect(gestesDe(id).filter((x) => x.geste.genre === "lire").length, id).toBeLessThanOrEqual(1);
    }
    expect(WORKFLOWS.get("specialized-chief-of-staff.preparer-rendez-vous")!.metadata.version).toBe(1);
    expect(gestesDe("finance-bookkeeper-controller.repondre-litige").map((x) => x.geste.genre)).toEqual(["engager"]);
  });

  it("la relance d'un impayé : la rédaction ne voit que l'extraction et l'entrée, jamais la liste lue", () => {
    const g = WORKFLOWS.get("finance-bookkeeper-controller.relancer-impaye")! as unknown as Json;
    const consigne = JSON.parse((g.graph as Json[]).find((e) => e.id === "consigne")!.mapConfig).prompt.template as string;
    expect(consigne).not.toContain("stepResults.retard");
    expect([...consigne.matchAll(/\$\{(\w+)\.([\w-]+)/g)].map((x) => `${x[1]}.${x[2]}`).sort()).toEqual(
      ["initData.client", "initData.facture", ...["devise", "echeance", "solde", "total", "trouvee"].map((c) => `stepResults.extrait`)].sort(),
    );
  });

  it("un identifiant ou une adresse tirés d'un contenu lu sont refusés au chargement", () => {
    // La page parente tirée de l'agenda lu, l'adresse de la relance tirée de la liste lue, le ticket tiré des échanges lus.
    const casses = [
      avecCorrespondance("project-management-meeting-notes-specialist.compte-rendu-document", "page-prepare", (c) => ({ ...c, page: { step: "agenda", path: "contenu" } })),
      avecCorrespondance("finance-bookkeeper-controller.relancer-impaye", "envoi-prepare", (c) => ({ ...c, a: { step: "retard", path: "contenu" } })),
      avecCorrespondance("customer-service.relancer-ticket", "reponse-prepare", (c) => ({ ...c, ticket: { step: "lecture", path: "contenu" } })),
      // Le litige tiré des mails lus, ou du texte rédigé.
      avecCorrespondance("finance-bookkeeper-controller.repondre-litige", "depot-prepare", (c) => ({ ...c, litige: { step: "echanges", path: "contenu" } })),
      avecCorrespondance("finance-bookkeeper-controller.repondre-litige", "depot-prepare", (c) => ({ ...c, litige: { step: "texte", path: "text" } })),
    ];
    for (const g of casses) expect(() => verifier(g as never), g.id).toThrow(/un contenu lu ne remplit pas/);
  });

  it("la boucle des tâches : dix au plus, comme la liste extraite ; une boucle plus courte que la liste est refusée", () => {
    const g = structuredClone(WORKFLOWS.get("project-management-meeting-notes-specialist.taches-compte-rendu")!) as unknown as Json;
    const boucle = (g.graph as Json[]).find((e) => e.type === "foreach")!;
    expect(boucle.max).toBe(10);
    boucle.max = 9;
    expect(() => verifier(g as never)).toThrow(/peut dépasser les 9 éléments/);
  });
});

describe("la relance d'un impayé", () => {
  const ID = "finance-bookkeeper-controller.relancer-impaye";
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
    for (const autre of ["7311", "2077", "Nordique", "2026-10-15"]) expect(redaction, autre).not.toContain(autre);
    expect(redaction).not.toMatch(/_execution_message|Executed through the provider/);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect(props[0]).toMatchObject({ motif: "contenu", etat: "en_attente" });
    expect(await entreeProposee(titulaire, props[0].id as number)).toMatchObject({ a: "compta@boulangerie.example", sujet: "Facture 1042" });
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).length).toBe(1);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("une facture absente de la liste : l'extraction le dit, la rédaction le sait, rien ne part sans le titulaire", async () => {
    await regler({ w3: { extraitFactures: encodeURIComponent(JSON.stringify({ trouvee: false, solde: 0, total: 0, echeance: "1970-01-01", devise: "XXX" })) } });
    const { titulaire } = await titulaireAvec("w6-impaye-absente@exemple.fr", "quickbooks");
    const r = await lancer(titulaire, ID, { ...ENTREE, facture: "9999" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [redaction] = await redactions();
    expect(redaction).toContain("trouvee: false");
    expect(redaction).toContain("write no reminder");
    for (const autre of ["7311", "450", "900"]) expect(redaction, autre).not.toContain(`: ${autre}`);
    expect((await propositions(titulaire, r.id)).map((x) => x.etat)).toEqual(["en_attente"]);
    expect((await executions()).length).toBe(1);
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
    const r = await lancer(titulaire, "customer-service.relancer-ticket", { ticket: "1234" });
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
  const ID = "specialized-chief-of-staff.resume-canaux";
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

  it("par un appel direct sans le titulaire, l'application branchée : la lecture est proposée, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-canaux-direct@exemple.fr", "slack");
    const r = await lancer(titulaire, ID, { sujet: "Le résumé" }, false);
    expect(await executions()).toEqual([]);
    expect(await etat(titulaire, r.id)).toEqual({ etat: "en_pause", etape: 1, attend: 1 });
    expect(await propositions(titulaire, r.id)).toEqual([{ id: 1, outil: "t_c-slack__SLACK_SEARCH_MESSAGES", motif: "routine", etat: "en_attente" }]);
  });
});

describe("les tâches d'un compte rendu", () => {
  const ID = "project-management-meeting-notes-specialist.taches-compte-rendu";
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

  it("une équipe qui n'est pas un UUID : le workflow échoue avant toute proposition, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-taches-equipe@exemple.fr", "linear");
    for (const equipe of ["pas-un-uuid", "../teams", `${UUID_EQUIPE} `, "1234"]) {
      const r = await lancer(titulaire, ID, { compte_rendu: compteRendu(1), equipe });
      expect((await etat(titulaire, r.id)).etat, equipe).toBe("echec");
      expect(await propositions(titulaire, r.id), equipe).toEqual([]);
    }
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(4);
    expect(await executions()).toEqual([]);
  });

  it("dix tâches au plus : onze extraites font échouer le workflow, aucune n'est proposée ; dix passent", async () => {
    const { titulaire } = await titulaireAvec("w6-taches-onze@exemple.fr", "linear");
    const r = await lancer(titulaire, ID, { compte_rendu: compteRendu(11), equipe: UUID_EQUIPE });
    expect(r.etat).toBe("echec");
    expect(await propositions(titulaire, r.id)).toEqual([]);
    const r10 = await lancer(titulaire, ID, { compte_rendu: compteRendu(10), equipe: UUID_EQUIPE });
    expect((await propositions(titulaire, r10.id)).length).toBe(10);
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
    const r = await lancer(titulaire, "project-management-meeting-notes-specialist.compte-rendu", { du: DU, au: AU, notes: NOTES, courriel: "equipe@atelier.example", sujet: "Compte rendu" });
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

  const DOC = "project-management-meeting-notes-specialist.compte-rendu-document";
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

  it("une page parente qui n'est pas un UUID : le workflow échoue, rien n'est proposé ni ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-cr-doc-page@exemple.fr", "notion");
    const r = await lancer(titulaire, DOC, { du: DU, au: AU, notes: NOTES, page: "https://www.notion.so/page", titre: "Compte rendu" });
    expect(r.etat).toBe("echec");
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(1);
    expect(await executions()).toEqual([]);
  });
});

describe("la fiche avant un rendez-vous", () => {
  const FICHE = "sales-account-strategist.fiche-avant-rendez-vous";
  const entree = { personne: "Julie", courriel: "julie@exemple.fr", du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", sujet: "Fiche : Julie" };

  it("lancée par le titulaire, la lecture du CRM part seule, la première, par l'adresse tapée ; la fiche va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w6-fiche@exemple.fr", "hubspot");
    const r = await lancer(titulaire, FICHE, entree);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA", args: { query: "julie@exemple.fr" } }]);
    expect((await redactions())[0]).toMatch(/<contact>.+<\/contact>/);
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

  it("sans CRM branché, la fiche échoue avant de lire ; préparer un rendez-vous reste offert aux agents sans CRM", async () => {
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
      };
    });
    expect(offre.sansCrm).toContain("sales-account-strategist.preparer-rendez-vous");
    expect(offre.sansCrm).not.toContain(FICHE);
    expect(offre.avecCrm).toEqual(expect.arrayContaining(["sales-account-strategist.preparer-rendez-vous", FICHE]));
  });
});

describe("la réponse à un litige", () => {
  const ID = "finance-bookkeeper-controller.repondre-litige";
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
    g.id = "finance-bookkeeper-controller.essai-litige";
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

  it("un identifiant de litige mal formé : le workflow échoue avant toute proposition, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w6-litige-forme@exemple.fr", "stripe");
    const formes = ["ch_1QaZ2wSx3EdC", "dp_123", "dp_1QaZ2wSx3EdC/close", "du_../../x", "pas un litige"];
    for (const litige of formes) {
      const r = await lancer(titulaire, ID, entree({ litige }));
      expect((await etat(titulaire, r.id)).etat, litige).toBe("echec");
      expect(await propositions(titulaire, r.id), litige).toEqual([]);
    }
    expect(await compteur(titulaire, "workflows_echecs_pont_entree")).toBe(formes.length);
    expect(await executions()).toEqual([]);
  });
});

describe("les routines", () => {
  it("aucune routine ne se voit offrir un workflow de W6, ni ne le lance ; le titulaire les voit", async () => {
    const copies = W6.map((n) => ({ nom: n, specialiste: partage(n).specialistes[0] as string, id: `${partage(n).specialistes[0]}.${n}` }));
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
