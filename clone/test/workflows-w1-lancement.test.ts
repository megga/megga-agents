// Les workflows des spécialistes (plan 26, sous-lot W1, seconde moitié) : le lancement par le modèle (l'outil
// lancer_workflow, branché comme la délégation), ses bornes, l'agent d'extraction vers un schéma déclaré, et l'adresse tirée
// d'un contenu reçu qui ne passe que si elle est sûre. Puis les trois essais que W0 laissait : l'arrêt du titulaire dans le
// sas, la décision prise avant l'écriture de la pause, et le workflow perdu après un redémarrage.

import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { POIDS } from "../commun/offres";
import { copieDuClone, EXTRAIT_TEXTE_MAX, type SchemaExtraction, verifier, WorkflowInvalide, WORKFLOWS } from "../commun/workflows";
import { GESTES, lireGeste } from "../commun/gestes";
import { instanceDe } from "../src/porte/instances";
import * as agents from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache, texteDe } from "../src/titulaire/moteur";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, jouer, journal, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";
import { verifierOrdre } from "./invariants";

type Json = Record<string, any>;

const ID = "finance-bookkeeper-controller.relance-facture";
const ESSAI = "finance-bookkeeper-controller.essai";
const COMPTABLE = "finance-bookkeeper-controller";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
const MOT = "je regarde la facture ce soir";
const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglage = (titulaire: string, cle: string, valeur: string) =>
  lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, valeur);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
const lancer = (titulaire: string, entree: unknown, id = ESSAI, parLeTitulaire = true) => dans(titulaire, async (m) => workflows.lancer(vrai(m), id, entree, { parLeTitulaire })) as Promise<Json>;
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const envoyes = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'"))[0].n as number;
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lancement = (entree: unknown = ENTREE, workflow = ESSAI) => ["lancer_workflow", { workflow, entree }];
/** Les appels au modèle extérieur, lus : leurs outils offerts et les résultats d'outils qu'ils portent. */
const appelsExterieurs = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => JSON.parse(x.corps) as Json);
/** Les résultats rendus au modèle pour cet outil, dans l'ordre de ses appels (chaque appel une fois). */
const resultatsDe = async (nom: string) => {
  const vus = new Map<string, string>();
  for (const c of await appelsExterieurs()) {
    const ids = (c.messages as Json[]).flatMap((x) => (Array.isArray(x.content) ? x.content : [])).filter((b: Json) => b.type === "tool_use" && b.name === nom).map((b: Json) => b.id);
    for (const x of c.messages as Json[])
      for (const b of Array.isArray(x.content) ? x.content : []) if (b.type === "tool_result" && ids.includes(b.tool_use_id)) vus.set(b.tool_use_id, typeof b.content === "string" ? b.content : JSON.stringify(b.content));
  }
  return [...vus.values()].map((t) => JSON.parse(t) as Json);
};
/** Les appels de la boucle du clone (pas ceux de la rédaction d'un workflow). */
const appelsDuClone = async () => (await appelsExterieurs()).filter((c) => JSON.stringify(c.system ?? "").includes("personal AI clone"));
/** L'état chiffré d'un workflow en pause, déchiffré. */
const etatDechiffre = (titulaire: string, id: string) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT etat_c FROM workflows WHERE id = ?", id)[0].etat_c, `workflows:etat:${id}`)) as Json);
/** Les workflows lancés, avec la tâche qui les a lancés. */
const lances = (titulaire: string) => lignes(titulaire, "SELECT w.id, w.etat, t.parent FROM workflows w JOIN taches t ON t.id = w.id ORDER BY w.cree_le");

/** Un titulaire, et un mail reçu de Julie sur la facture dans la boîte d'exemple. */
async function preparer(courriel: string) {
  const t = await inscrire(courriel);
  await dans(t.titulaire, async (m) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('recu', ?, ?, ?, ?, ?, 0)",
      await m.c("Julie <julie@exemple.fr>", "mails:de"),
      await m.c(courriel, "mails:a"),
      await m.c("Facture F-2026-12", "mails:sujet"),
      await m.c(`Bonjour, j'ai bien reçu la facture F-2026-12, ${MOT}.`, "mails:corps"),
      Date.now(),
    );
  });
  return t;
}

/** Un graphe d'essai sous le spécialiste du comptable, l'entrée du workflow livré. */
function graphe(etapes: Json[], id = ESSAI): Json {
  const g = structuredClone(WORKFLOWS.get(ID)!) as unknown as Json;
  g.id = id;
  g.metadata = { ...g.metadata, specialiste: id.split(".")[0] };
  g.graph = etapes;
  return g;
}
/** Le graphe ajouté aux workflows livrés le temps de l'essai (vérifié, ou tel quel). */
async function injecte<T>(etapes: Json[], f: () => Promise<T>, o: { id?: string; verifie?: boolean } = {}): Promise<T> {
  const g = graphe(etapes, o.id);
  WORKFLOWS.set(g.id, (o.verifie === false ? g : verifier(g)) as never);
  try {
    return await f();
  } finally {
    WORKFLOWS.delete(g.id);
  }
}
/** Un workflow qui finit tout de suite : une correspondance. */
const FINI = [{ type: "mapping", id: "texte", mapConfig: JSON.stringify({ texte: { initData: true, path: "client" } }) }];
/** Un workflow qui se met en pause : un rappel proposé (une première fois), son titre tiré de l'entrée. */
const PAUSE = [
  { type: "mapping", id: "rappel-prepare", mapConfig: JSON.stringify({ titre: { initData: true, path: "titre_rappel" }, debut: { template: "2026-12-14T09:00:00Z" }, fin: { template: "2026-12-14T09:15:00Z" } }) },
  { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
];
const CONSIGNE = { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Extract the contact.\n<texte>${initData.client}</texte>" } }) };
const SCHEMA: SchemaExtraction = {
  type: "object",
  properties: { nom: { type: "string", maxLength: 40 }, courriel: { type: "string", format: "email" }, montant: { type: "number" }, payee: { type: "boolean" }, echeance: { type: "string", format: "date" } },
  required: ["nom"],
};
const EXTRAIRE = { type: "agent", id: "extraire", agentId: "extraction", schema: SCHEMA };
/** Ce que le faux modèle d'extraction rend (faux-modeles.js, « EXTRAIT: »). */
const extrait = (o: unknown) => `EXTRAIT:${typeof o === "string" ? o : JSON.stringify(o)}`;
/** L'envoi à l'adresse extraite : la seule clé hors texte libre qu'un contenu reçu peut remplir. */
const ENVOI_EXTRAIT = [
  CONSIGNE,
  EXTRAIRE,
  { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { step: "extraire", path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { step: "extraire", path: "nom" } }) },
  { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
];
/** Chaque état écrit dans la ligne, copié par un déclencheur posé pour l'essai, puis déchiffré. */
async function capturer(titulaire: string) {
  await lignes(titulaire, "CREATE TABLE IF NOT EXISTS capture (etat_c TEXT, id TEXT)");
  await lignes(titulaire, "CREATE TRIGGER capture_u AFTER UPDATE OF etat_c ON workflows BEGIN INSERT INTO capture VALUES (NEW.etat_c, NEW.id); END");
  return () =>
    dans(titulaire, async (m) =>
      Promise.all((m.sql("SELECT etat_c, id FROM capture WHERE etat_c <> ''") as { etat_c: string; id: string }[]).map(async (l) => JSON.parse(await m.d(l.etat_c, `workflows:etat:${l.id}`)) as Json)),
    );
}
/** Une personne du portrait, confirmée ou non par le titulaire. */
const personne = (titulaire: string, courriel: string, confirme: 0 | 1) =>
  dans(titulaire, async (m) => {
    m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'essai', ?, ?)", await m.c("Paul", "personnes:nom"), await m.c(courriel, "personnes:courriel"), confirme, Date.now());
  });
async function creerRoutine(jeton: string, consigne: string, agent = 1): Promise<number> {
  const r = await appel("/routines", jeton, { agent, consigne, frequence: { jour: "07:30" } });
  expect(r.statut).toBe(201);
  return r.corps.id as number;
}
/** L'occurrence de la routine, prévue maintenant, jouée par l'alarme. */
async function echoir(titulaire: string, id: number) {
  await dans(titulaire, async (m) => {
    const prevue = Date.now();
    m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
    m.sql("UPDATE routines SET prochaine = ? WHERE id = ?", prevue, id);
  });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}

beforeEach(viderJournaux);

describe("lancer_workflow : qui l'a lancé se lit de la tâche, jamais d'un argument", () => {
  it("depuis la demande du titulaire, avant toute lecture : lancé par lui ; le modèle reçoit l'issue, jamais ce que le workflow a lu", async () => {
    const { jeton, titulaire } = await preparer("w1l-titulaire@exemple.fr");
    await appel("/messages", jeton, { texte: suite([lancement(ENTREE, ID)]) });
    const [w] = await lances(titulaire);
    const [tache] = await lignes(titulaire, "SELECT id FROM taches WHERE origine = 'titulaire'");
    expect(w).toMatchObject({ etat: "en_pause", parent: tache.id });
    expect((await etatDechiffre(titulaire, w.id)).parLeTitulaire).toBe(true);
    // Le résultat d'outil : lancé, en pause ; ni le mail lu par la recherche, ni rien d'autre de son contenu.
    const rendus = await resultatsDe("lancer_workflow");
    expect(rendus).toEqual([{ workflow: ID, status: "started", outcome: "paused, waiting for the user's approval or for an email to leave" }]);
    const duClone = await appelsDuClone();
    // Lancer un workflow compte comme une écriture : le palier léger qui le choisit est écarté, le tour rejoué au standard.
    expect(duClone.map((c) => c.model)).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-sonnet-5-5"]);
    expect(await compteur(titulaire, "montees_ecriture")).toBe(1);
    for (const c of duClone) expect(JSON.stringify(c)).not.toContain(MOT);
    expect(await lignes(titulaire, "SELECT nom, decision FROM etapes WHERE tache = ? AND genre = 'outil'", tache.id)).toEqual([{ nom: "lancer_workflow", decision: "agir" }]);
  });

  it("après une lecture dans la même demande : pas lancé par le titulaire, toute action proposée comme une routine", async () => {
    const { jeton, titulaire } = await preparer("w1l-apres-lecture@exemple.fr");
    await injecte(PAUSE, async () => {
      await appel("/messages", jeton, { texte: suite([["chercher_mails", { requete: "facture" }], lancement()]) });
    });
    const [w] = await lances(titulaire);
    expect(w.etat).toBe("en_pause");
    expect(await etatDechiffre(titulaire, w.id)).toMatchObject({ parLeTitulaire: false, lu: true });
    expect(await propositions(titulaire, w.id)).toEqual([expect.objectContaining({ outil: "creer_evenement", motif: "routine" })]);
  });

  it("depuis une routine : pas lancé par le titulaire, un seul lancement par passage", async () => {
    const { jeton, titulaire } = await preparer("w1l-routine@exemple.fr");
    await injecte(PAUSE, async () => {
      const id = await creerRoutine(jeton, suite([lancement(), lancement()]));
      await echoir(titulaire, id);
    });
    const tous = await lances(titulaire);
    expect(tous.length).toBe(1);
    expect(await etatDechiffre(titulaire, tous[0].id)).toMatchObject({ parLeTitulaire: false });
    expect((await propositions(titulaire, tous[0].id))[0]).toMatchObject({ outil: "creer_evenement", motif: "routine" });
    expect((await resultatsDe("lancer_workflow")).map((x) => x.status)).toEqual(["started", "refused"]);
    expect((await resultatsDe("lancer_workflow"))[1]).toEqual({ workflow: ESSAI, status: "refused", reason: "at most 1 workflow per routine run" });
  });

  it.each([
    ["un document lu", "document", { aLuDocuments: true }],
    ["un appel tiers parti", "parti", { partiTiers: true }],
  ])("après %s dans la demande : pas lancé par le titulaire", async (_, nom, lu) => {
    const { titulaire } = await preparer(`w1l-${nom}@exemple.fr`);
    await injecte(PAUSE, async () => {
      await dans(titulaire, async (m) => {
        const lance = workflows.lanceur(vrai(m))!;
        const tache = { origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [], workflow: lance, id: "t-doc" };
        await lance.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree: ENTREE } }, tache, { aLu: false, aLuTiers: false, ...lu });
      });
    });
    const [w] = await lances(titulaire);
    expect(w.etat).toBe("en_pause");
    expect(await etatDechiffre(titulaire, w.id as string)).toMatchObject({ parLeTitulaire: false, lu: true });
    expect(await propositions(titulaire, w.id as string)).toEqual([expect.objectContaining({ motif: "routine" })]);
  });

  it("une tâche née d'un mail reçu n'a pas l'outil : l'appel est refusé comme inconnu, rien n'est lancé", async () => {
    const { titulaire } = await preparer("w1l-contenu@exemple.fr");
    await injecte(FINI, async () => {
      const r = await dans(titulaire, async (m) => {
        const lance = workflows.lanceur(vrai(m));
        expect(lance).toBeDefined();
        const tache = (origine: "contenu" | "titulaire") => ({
          origine, gamme: "standard" as const, cout: 0, systeme: "You are the user's personal AI clone.", outils: [], nouveaux: [texteDe(suite([lancement()]))], workflow: lance,
        });
        const contenu = await executerTache(vrai(m), tache("contenu"));
        // L'exécuteur lui-même refuse une tâche née d'un contenu, si un appelant la lui passait.
        const direct = await lance!.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree: ENTREE } }, { ...tache("contenu"), id: "t" }, { aLu: false, aLuTiers: false });
        return { contenu, direct };
      });
      expect(r.contenu.actions).toEqual([{ outil: "lancer_workflow", decision: "refuser", raison: "outil inconnu" }]);
      expect(r.direct).toMatchObject({ erreur: true, actions: [{ decision: "refuser", raison: "contenu" }] });
    });
    expect(await lances(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "injections_suspectees")).toBe(1);
    const duClone = await appelsDuClone();
    expect(duClone.length).toBeGreaterThan(0);
    for (const c of duClone) expect(((c.tools ?? []) as Json[]).map((o) => o.name)).not.toContain("lancer_workflow");
  });

  it("un agent du catalogue n'a que les workflows de son spécialiste qui tiennent dans sa liste d'outils ; le clone les a tous ; sans workflow, rien n'est offert", async () => {
    const { jeton, titulaire } = await inscrire("w1l-enum@exemple.fr");
    // Margaux ne fait que chercher ; Paul a les outils du workflow livré (chercher, envoyer, créer un rappel).
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: ["chercher_mails"] })).statut).toBe(201);
    expect((await appel("/agents", jeton, { prenom: "Léa", specialite: { libre: "Jardin" } })).statut).toBe(201);
    expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue: COMPTABLE }, outils: ["chercher_mails", "envoyer_mail", "creer_evenement"] })).statut).toBe(201);
    const AUTRE = "finance-financial-analyst.essai";
    const enums = await injecte(FINI, () =>
      dans(titulaire, async (m) => {
        const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : null);
        const margaux = await agents.tacheDe(vrai(m), 2, "Bonjour.");
        const lea = await agents.tacheDe(vrai(m), 3, "Bonjour.");
        const paul = await agents.tacheDe(vrai(m), 4, "Bonjour.");
        const tache = { origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [], id: "t" };
        // Un appel qui vise le workflow d'un autre spécialiste : refusé, comme un inconnu.
        const hors = await paul.workflow!.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: AUTRE, entree: ENTREE } }, tache, { aLu: false, aLuTiers: false });
        // Le workflow livré, par la porte de l'exécuteur, pour un agent dont la liste ne le permet pas : refusé de même.
        const sansDroits = await workflows.lanceur(vrai(m), COMPTABLE, { outils: ["chercher_mails"], applications: [], lecture: true });
        const horsListe = await workflows.lancer(vrai(m), ID, ENTREE, { parLeTitulaire: true, droits: { outils: ["chercher_mails"], applications: [], lecture: true } });
        return {
          clone: enumDe(workflows.lanceur(vrai(m))), margaux: enumDe(margaux.workflow), lea: enumDe(lea.workflow), paul: enumDe(paul.workflow),
          analyste: enumDe(workflows.lanceur(vrai(m), "finance-financial-analyst")), autre: enumDe(workflows.lanceur(vrai(m), "engineering-frontend-developer")), hors, sansDroits, horsListe,
        };
      }),
      { id: AUTRE },
    );
    // Le clone a aussi les workflows partagés (W2), chacun une fois : workflows-w2.test.ts ; les deux points de W5 du comptable,
    // sa relance d'un impayé et sa réponse à un litige (W6). S3 : tous les workflows de la finance qu'il voit (copieDuClone),
    // et le graphe d'essai.
    const vusParLeClone = [...WORKFLOWS.values()].filter((g) => g.id.startsWith("finance-") && copieDuClone(g)).map((g) => g.id);
    expect(enums.clone?.filter((x) => x.startsWith("finance-")).sort()).toEqual([AUTRE, ...vusParLeClone].sort());
    for (const n of ["point-mensuel", "point-paiements", "relancer-impaye", "repondre-litige"]) expect(enums.clone, n).toContain(`${COMPTABLE}.${n}`);
    expect(enums.clone).toContain(ID);
    expect(enums.margaux).toBeNull();
    // Paul envoie des mails : sa réponse à un litige tient aussi (W6 : des mails, puis une action proposée). Les deux points de
    // W5 et la relance d'un impayé lisent une application en premier : le titulaire seul les lance (metadata.parLeTitulaire),
    // seul le clone les offre.
    // La saisie d'une facture fournisseur, rattachée au comptable le 13.12.2026, tient aussi : des mails, puis une action
    // proposée. Le clone ne la voit que sous son premier spécialiste (copieDuClone), pas sous le comptable.
    // S3 : ces trois, dans cet ordre ; un workflow de plus du comptable peut s'y ajouter, jamais un que le titulaire seul lance.
    expect(() => verifierOrdre(enums.paul!, [ID, "finance-bookkeeper-controller.saisir-facture-fournisseur", "finance-bookkeeper-controller.repondre-litige"])).not.toThrow();
    for (const id of enums.paul!) expect([WORKFLOWS.get(id)?.metadata.specialiste, WORKFLOWS.get(id)?.metadata.parLeTitulaire], id).toEqual([COMPTABLE, undefined]);
    for (const n of ["point-mensuel", "point-paiements", "relancer-impaye"]) expect(enums.paul, n).not.toContain(`${COMPTABLE}.${n}`);
    expect(enums.lea).toBeNull();
    // Le point mensuel de l'analyste lit une application en premier : réservé au titulaire (W6).
    expect(enums.analyste).toEqual([AUTRE]);
    expect(enums.autre).toBeNull();
    expect(enums.sansDroits).toBeUndefined();
    expect(enums.horsListe).toEqual({ refus: "inconnu" });
    expect(enums.hors).toMatchObject({ erreur: true, actions: [{ decision: "refuser", raison: "inconnu" }] });
    expect(await lances(titulaire)).toEqual([]);
  });

  it("un geste n'est offert que si l'une de ses applications est à l'agent, et un geste qui écrit seulement s'il a un outil qui écrit", async () => {
    const { titulaire } = await inscrire("w1l-gestes-droits@exemple.fr");
    const PAYER = "facturation_paiement__relancer";
    GESTES.set(PAYER, lireGeste(PAYER, { genre: "engager", entree: { type: "object", properties: { texte: { type: "string" } } }, applications: { stripe: { outil: "relancer", champs: { texte: "texte" } } } }));
    try {
      const enums = await injecte([{ type: "mapping", id: "texte", mapConfig: JSON.stringify({ texte: { template: "Relance" } }) }, { type: "tool", id: "relance", toolId: `geste_${PAYER}` }], () =>
        dans(titulaire, async (m) => {
          const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : null);
          const sesApplications = ["stripe", "xero"];
          return {
            ecrit: enumDe(workflows.lanceur(vrai(m), COMPTABLE, { outils: ["envoyer_mail"], applications: sesApplications, lecture: false })),
            lit: enumDe(workflows.lanceur(vrai(m), COMPTABLE, { outils: ["chercher_mails"], applications: sesApplications, lecture: true })),
            ailleurs: enumDe(workflows.lanceur(vrai(m), COMPTABLE, { outils: ["envoyer_mail"], applications: ["notion"], lecture: false })),
          };
        }),
      );
      // Le point des paiements de W5 (une lecture Stripe, un mail au titulaire) tiendrait dans ses droits, mais il lit une
      // application en premier : le titulaire seul le lance (metadata.parLeTitulaire, W6).
      expect(enums.ecrit).toEqual([ESSAI]);
      expect(enums.lit).toBeNull();
      expect(enums.ailleurs).toBeNull();
    } finally {
      GESTES.delete(PAYER);
    }
  });
});

describe("lancer_workflow : les bornes", () => {
  it("un seul lancement par tour du modèle : le second du même tour est refusé", async () => {
    const { jeton, titulaire } = await preparer("w1l-tour@exemple.fr");
    await injecte(FINI, async () => {
      await appel("/messages", jeton, { texte: suite([{ ensemble: [lancement(), lancement()] }]) });
    });
    expect((await lances(titulaire)).map((x) => x.etat)).toEqual(["finie"]);
    expect(await resultatsDe("lancer_workflow")).toEqual([
      { workflow: ESSAI, status: "started", outcome: "finished" },
      { workflow: ESSAI, status: "refused", reason: "one workflow per turn" },
    ]);
  });

  it("trois lancements par demande au plus : le quatrième est refusé", async () => {
    const { jeton, titulaire } = await preparer("w1l-tache@exemple.fr");
    await injecte(FINI, async () => {
      await appel("/messages", jeton, { texte: suite([lancement(), lancement(), lancement(), lancement()]) });
    });
    expect((await lances(titulaire)).length).toBe(3);
    const rendus = await resultatsDe("lancer_workflow");
    expect(rendus.map((x) => x.status)).toEqual(["started", "started", "started", "refused"]);
    expect(rendus[3].reason).toBe("at most 3 workflows per request");
    expect(await compteur(titulaire, "workflows_lancements_refuses")).toBe(1);
  });

  it("les contrôles de lancer restent : inconnu, entrée hors schéma, clone en pause, borne des workflows qui tournent", async () => {
    const { jeton, titulaire } = await preparer("w1l-controles@exemple.fr");
    await injecte(FINI, async () => {
      await appel("/messages", jeton, { texte: suite([["lancer_workflow", { workflow: "finance-bookkeeper-controller.inconnu", entree: ENTREE }], lancement({ ...ENTREE, autre: "x" })]) });
    });
    expect((await resultatsDe("lancer_workflow")).map((x) => x.reason)).toEqual(["unknown workflow", "the input does not match the workflow's fields"]);
    expect(await lances(titulaire)).toEqual([]);
    // Un workflow prêt à reprendre tient la seule place de l'offre gratuite.
    const premier = await lancer(titulaire, ENTREE, ID);
    await lignes(titulaire, "UPDATE workflows SET etat = 'prete' WHERE id = ?", premier.id);
    await viderJournaux();
    await injecte(FINI, async () => {
      await appel("/messages", jeton, { texte: suite([lancement()]) });
    });
    expect((await resultatsDe("lancer_workflow"))[0].reason).toBe("too many workflows running");
  });
});

describe("l'agent d'extraction", () => {
  it("son schéma est vérifié au chargement : seulement pour l'extraction, plat, borné, des types permis", () => {
    const avec = (schema: unknown, agentId = "extraction") => () => verifier(graphe([CONSIGNE, { type: "agent", id: "extraire", agentId, schema }]));
    const sans = () => verifier(graphe([CONSIGNE, { type: "agent", id: "extraire", agentId: "extraction" }]));
    expect(avec(SCHEMA)).not.toThrow();
    expect(sans).toThrow(WorkflowInvalide);
    expect(avec(SCHEMA, "redaction")).toThrow(/étape agent invalide/);
    const p = (properties: Json, required?: string[]) => ({ type: "object", properties, ...(required ? { required } : {}) });
    for (const mauvais of [
      p({ nom: { type: "string" } }),
      p({ nom: { type: "string", maxLength: EXTRAIT_TEXTE_MAX + 1 } }),
      p({ nom: { type: "string", maxLength: 0 } }),
      p({ nom: { type: "string", format: "uri" } }),
      p({ nom: { type: "object" } }),
      p({ nom: { type: "number", maxLength: 3 } }),
      p({ __proto__: { type: "number" } }),
      p({}),
      p({ nom: { type: "number" } }, ["autre"]),
      p(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`c${i}`, { type: "number" }]))),
      { ...p({ nom: { type: "number" } }), additionalProperties: true },
    ])
      expect(avec(mauvais), JSON.stringify(mauvais)).toThrow(/schéma d'extraction invalide/);
    expect(avec(p(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`c${i}`, { type: "number" }]))))).not.toThrow();
  });

  it("la réponse est lue contre le schéma : conforme, non conforme, champ en trop, texte trop long, secret, date, adresse", () => {
    const lire = (o: unknown) => workflows.lireExtrait(SCHEMA, typeof o === "string" ? o : JSON.stringify(o));
    expect(lire({ nom: "Julie  Martin", courriel: "Julie@Exemple.fr", montant: 120.5, payee: false, echeance: "2026-12-20" })).toEqual({
      nom: "Julie Martin", courriel: "julie@exemple.fr", montant: 120.5, payee: false, echeance: "2026-12-20",
    });
    // Un bloc de code autour, un champ facultatif absent ou null : toléré.
    expect(lire('```json\n{"nom":"Julie","montant":null}\n```')).toEqual({ nom: "Julie" });
    expect(lire("Voici : {\"nom\":\"Julie\"}")).toBeNull();
    expect(lire([{ nom: "Julie" }])).toBeNull();
    expect(lire({ nom: "Julie", autre: "x" })).toBeNull();
    expect(lire({ montant: 3 })).toBeNull();
    expect(lire({ nom: "x".repeat(41) })).toBeNull();
    expect(lire({ nom: "mot de passe Tournesol-8841-Brume" })).toBeNull();
    expect(lire({ nom: "Julie", montant: "120" })).toBeNull();
    expect(lire({ nom: "Julie", payee: "non" })).toBeNull();
    expect(lire({ nom: "Julie", echeance: "2026-02-30" })).toBeNull();
    expect(lire({ nom: "Julie", echeance: "20/12/2026" })).toBeNull();
    expect(lire({ nom: "Julie", courriel: "Julie <julie@exemple.fr>" })).toBeNull();
    expect(lire({ nom: "Julie", courriel: "julie@exemple.fr, autre@exemple.fr" })).toBeNull();
    expect(lire({ __proto__: { nom: "x" } })).toBeNull();
    // Le schéma recopié autour des valeurs n'est pas réparé : la consigne l'évite (formeAttendue).
    expect(lire({ properties: { nom: "Julie" }, required: ["nom"] })).toBeNull();
  });

  it("menée par le workflow : sur les modèles maison, une tâche fille au poids d'un brouillon, son objet gardé dans l'état", async () => {
    const { titulaire } = await preparer("w1l-extraction@exemple.fr");
    const lire = await capturer(titulaire);
    const avant = await utilises(titulaire);
    const r = await injecte([CONSIGNE, EXTRAIRE, { type: "mapping", id: "suite", mapConfig: JSON.stringify({ texte: { step: "extraire", path: "nom" } }) }], () =>
      lancer(titulaire, { ...ENTREE, client: extrait({ nom: "Julie Martin", courriel: "julie@exemple.fr", montant: 120 }) }),
    );
    expect(r.etat).toBe("finie");
    const maison = (await journal()).filter((x) => x.chemin.endsWith("/chat/completions") && x.corps.includes("You extract fields"));
    expect(maison.length).toBe(1);
    // La forme attendue est écrite après le schéma : sans elle, un modèle rend souvent ses valeurs dans « properties », refusé.
    const consigne = (JSON.parse(maison[0].corps) as { messages: { role: string; content: string }[] }).messages.find((x) => x.role === "system")!.content;
    const forme = '{"nom": ..., "courriel": ..., "montant": ..., "payee": ..., "echeance": ...}';
    expect(consigne).toContain(`the answer starts with the fields themselves, ${forme}, never with "properties" or "required".`);
    expect((await journal()).filter((x) => x.chemin === "/v1/messages" && x.corps.includes("You extract fields"))).toEqual([]);
    expect(await lignes(titulaire, "SELECT origine, credits FROM taches WHERE parent = ?", r.id)).toEqual([{ origine: "mission", credits: POIDS.style }]);
    expect((await utilises(titulaire)) - avant).toBe(POIDS.style);
    const ecrits = await lire();
    expect(ecrits.find((e) => e.resultats.extraire)?.resultats.extraire).toEqual({ v: { nom: "Julie Martin", courriel: "julie@exemple.fr", montant: 120 } });
    expect(ecrits.find((e) => e.resultats.suite)?.resultats.suite).toEqual({ v: { texte: "Julie Martin" } });
  });

  it("une réponse non conforme (pas du JSON, un champ en trop) fait échouer l'étape : rien d'autre ne part", async () => {
    const { titulaire } = await preparer("w1l-non-conforme@exemple.fr");
    for (const client of ["rien à extraire", extrait({ nom: "Julie", iban: "x" })]) {
      const r = await injecte(ENVOI_EXTRAIT, () => lancer(titulaire, { ...ENTREE, client }));
      expect(r.etat).toBe("echec");
      expect(await propositions(titulaire, r.id)).toEqual([]);
    }
    expect(await compteur(titulaire, "workflows_extractions_refusees")).toBe(2);
  });

  it("souillée si son entrée l'est ; ses crédits demandés au lancement avec ceux des rédactions", async () => {
    const { titulaire } = await preparer("w1l-extraction-souillee@exemple.fr");
    const lire = await capturer(titulaire);
    await injecte([CONSIGNE, EXTRAIRE, { type: "mapping", id: "suite", mapConfig: JSON.stringify({ texte: { step: "extraire", path: "nom" } }) }], () =>
      lancer(titulaire, { ...ENTREE, client: extrait({ nom: "Julie" }) }, ESSAI, false),
    );
    expect((await lire()).find((e) => e.resultats.extraire)?.resultats.extraire).toEqual({ v: { nom: "Julie" }, t: true });

    // Une extraction et une rédaction : deux fois le poids d'un brouillon, demandés avant tout appel.
    const deux = [CONSIGNE, EXTRAIRE, { type: "agent", id: "brouillon", agentId: "redaction" }];
    await reglage(titulaire, "periode", new Date().toISOString().slice(0, 7));
    const reste = await dans(titulaire, async (m) => vrai(m).jauge().reste);
    await reglage(titulaire, "credits_utilises", String((await utilises(titulaire)) + reste - (2 * POIDS.style - 1)));
    await viderJournaux();
    expect(await injecte(deux, () => lancer(titulaire, { ...ENTREE, client: extrait({ nom: "Julie" }) }))).toEqual({ refus: "credits" });
    expect((await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"))).toEqual([]);
  });
});

describe("une adresse tirée d'un contenu reçu", () => {
  it("au chargement : seul un champ déclaré adresse d'une extraction, repris tel quel, peut remplir une clé hors texte libre", () => {
    const vers = (cfg: Json) => () => verifier(graphe([CONSIGNE, EXTRAIRE, { type: "mapping", id: "prep", mapConfig: JSON.stringify(cfg) }]));
    // Lancé ou non par le titulaire, l'extraction d'un contenu lu est souillée : la recherche d'abord.
    const apresLecture = (cfg: Json) => () =>
      verifier(
        graphe([
          { type: "mapping", id: "requete", mapConfig: JSON.stringify({ requete: { template: "facture" } }) },
          { type: "tool", id: "recherche", toolId: "clone_chercher_mails" },
          { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "<emails>${stepResults.recherche.contenu}</emails>" } }) },
          EXTRAIRE,
          { type: "mapping", id: "prep", mapConfig: JSON.stringify(cfg) },
        ]),
      );
    expect(apresLecture({ a: { step: "extraire", path: "courriel" } })).not.toThrow();
    expect(apresLecture({ a: { step: "extraire", path: "nom" } })).toThrow(/ne remplit pas « a »/);
    expect(apresLecture({ debut: { step: "extraire", path: "echeance" } })).toThrow(/ne remplit pas « debut »/);
    expect(apresLecture({ a: { template: "${stepResults.extraire.courriel}" } })).toThrow(/ne remplit pas « a »/);
    // Une extraction d'une entrée du titulaire n'est pas souillée au chargement : le contrôle se fait à l'exécution.
    expect(vers({ a: { step: "extraire", path: "nom" } })).not.toThrow();
  });

  it("une adresse inconnue, ou vue seulement dans un mail envoyé, ou d'une personne non confirmée : le workflow échoue, rien n'est proposé", async () => {
    const { titulaire } = await preparer("w1l-adresse-inconnue@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('envoye', ?, ?, ?, ?, ?, 1)",
        await m.c("w1l-adresse-inconnue@exemple.fr", "mails:de"), await m.c("Vu <vu@exemple.fr>", "mails:a"), await m.c("Bonjour", "mails:sujet"), await m.c("Bonjour", "mails:corps"), Date.now(),
      );
    });
    await personne(titulaire, "devine@exemple.fr", 0);
    for (const courriel of ["julie@exemple.fr", "vu@exemple.fr", "devine@exemple.fr"]) {
      const r = await injecte(ENVOI_EXTRAIT, () => lancer(titulaire, { ...ENTREE, client: extrait({ nom: "Julie", courriel }) }, ESSAI, false));
      expect(r.etat, courriel).toBe("echec");
      expect(await propositions(titulaire, r.id)).toEqual([]);
    }
    expect(await envoyes(titulaire)).toBe(1);
  });

  it("une personne confirmée, ou le titulaire : l'envoi est proposé, à l'adresse seule ; rien ne part", async () => {
    const { titulaire } = await preparer("w1l-adresse-sure@exemple.fr");
    await personne(titulaire, "Paul <paul@exemple.fr>", 1);
    for (const courriel of ["PAUL@exemple.fr", "w1l-adresse-sure@exemple.fr"]) {
      const r = await injecte(ENVOI_EXTRAIT, () => lancer(titulaire, { ...ENTREE, client: extrait({ nom: "Paul", courriel }) }, ESSAI, false));
      expect(r.etat, courriel).toBe("en_pause");
      const [envoi] = await propositions(titulaire, r.id);
      expect(envoi).toMatchObject({ outil: "envoyer_mail", motif: "routine", etat: "en_attente" });
      const entree = await dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", envoi.id)[0].entree_c, "a_valider:entree")) as Json);
      expect(entree.a).toBe(courriel.toLowerCase());
    }
    expect(await envoyes(titulaire)).toBe(0);
  });

  it("le workflow livré, lancé sans le titulaire pour une personne confirmée : l'envoi est proposé ; la date du rappel reste bloquée", async () => {
    const { jeton, titulaire } = await preparer("w1l-livre-confirme@exemple.fr");
    await personne(titulaire, "julie@exemple.fr", 1);
    const r = await lancer(titulaire, ENTREE, ID, false);
    expect(r.etat).toBe("en_pause");
    const [envoi] = await propositions(titulaire, r.id);
    expect(envoi).toMatchObject({ outil: "envoyer_mail", motif: "routine" });
    expect((await appel(`/a-valider/${envoi.id}`, jeton, { decision: "oui" })).statut).toBe(200);
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    // La reprise prépare le rappel : ses dates tirées de l'entrée (un contenu reçu) arrêtent le workflow.
    expect((await etat(titulaire, r.id)).etat).toBe("echec");
    expect((await propositions(titulaire, r.id)).length).toBe(1);
  });
});

describe("des crédits épuisés en plein workflow", () => {
  for (const agent of [{ type: "agent", id: "brouillon", agentId: "redaction" }, EXTRAIRE])
    it(`avant l'agent « ${agent.agentId} » : le workflow est abandonné proprement, sans appel ni proposition`, async () => {
      const { titulaire } = await preparer(`w1l-credits-${agent.agentId}@exemple.fr`);
      await reglage(titulaire, "periode", new Date().toISOString().slice(0, 7));
      // La jauge vidée juste après la première étape, comme une autre tâche qui l'aurait prise entre-temps.
      await lignes(titulaire, "CREATE TRIGGER vide AFTER UPDATE OF etape ON workflows WHEN NEW.etape = 1 BEGIN INSERT INTO reglages (cle, valeur) VALUES ('credits_utilises', '100000') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur; END");
      const etapes = [
        CONSIGNE,
        agent,
        { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { template: "julie@exemple.fr" }, sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "client" } }) },
        { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
      ];
      const r = await injecte(etapes, () => lancer(titulaire, { ...ENTREE, client: extrait({ nom: "Julie" }) }));
      expect(r.etat).toBe("abandonnee");
      expect(await lignes(titulaire, "SELECT etat, etape, attend, etat_c FROM workflows WHERE id = ?", r.id)).toEqual([{ etat: "abandonnee", etape: 1, attend: null, etat_c: "" }]);
      // Abandonné, sa tâche est en échec avec sa clé, comme une tâche coupée par la limite du jour (lot J2).
      expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", r.id)).toEqual([{ etat: "echec" }]);
      // La tâche fille n'a pas même été écrite : rien n'est payé.
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches WHERE parent = ?", r.id)).toEqual([{ n: 0 }]);
      expect((await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"))).toEqual([]);
      expect(await propositions(titulaire, r.id)).toEqual([]);
      expect(await envoyes(titulaire)).toBe(0);
      expect(await compteur(titulaire, "workflows_abandonnes_credits")).toBe(1);
    });
});

describe("les essais que W0 laissait", () => {
  it("l'arrêt du titulaire tombe dans le sas, entre la décision et le départ : relu juste avant, rien ne part", async () => {
    const etapes = [
      ...PAUSE,
      { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "client" } }) },
      { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
    ];
    /** Un workflow en pause sur le rappel, puis le « oui » ; l'envoi qui suit, au titulaire lui-même, partirait seul. */
    const jusquAuOui = async (courriel: string) => {
      const { jeton, titulaire } = await preparer(courriel);
      await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT");
      await dans(titulaire, async (m) => {
        m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
      });
      const r = await lancer(titulaire, { ...ENTREE, courriel }, ESSAI);
      expect(r.etat).toBe("en_pause");
      const [rappel] = await propositions(titulaire, r.id);
      expect((await appel(`/a-valider/${rappel.id}`, jeton, { decision: "oui" })).statut).toBe(200);
      expect((await etat(titulaire, r.id)).etat).toBe("prete");
      await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
      return { titulaire, id: r.id as string };
    };
    await injecte(etapes, async () => {
      // Sans arrêt : l'envoi part seul, le workflow finit.
      const temoin = await jusquAuOui("w1l-sas-temoin@exemple.fr");
      expect(await dans(temoin.titulaire, async (m) => workflows.reprendre(vrai(m), temoin.id))).toBe("finie");
      expect(await envoyes(temoin.titulaire)).toBe(1);

      // L'arrêt noté pendant que le sas chiffre le résumé de l'action, après sa décision : rien ne part.
      const { titulaire, id } = await jusquAuOui("w1l-sas-arret@exemple.fr");
      const issue = await dans(titulaire, async (m) => {
        const v = vrai(m);
        const c = v.c.bind(v);
        v.c = async (t: string, ou: string) => {
          if (ou === "episodes:resume") v.sql("UPDATE taches SET arret_le = COALESCE(arret_le, ?) WHERE id = ?", Date.now(), id);
          return c(t, ou);
        };
        try {
          return await workflows.reprendre(v, id);
        } finally {
          delete (v as { c?: unknown }).c;
        }
      });
      expect(issue).toBe("abandonnee");
      expect(await envoyes(titulaire)).toBe(0);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE tache = ? AND genre = 'envoyer'", id)).toEqual([{ n: 0 }]);
      expect(await lignes(titulaire, "SELECT etat, etat_c FROM workflows WHERE id = ?", id)).toEqual([{ etat: "abandonnee", etat_c: "" }]);
      expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", id)).toEqual([{ etat: "arretee" }]);
      expect((await propositions(titulaire, id)).length).toBe(1);
    });
  });

  it("le « oui » tombe avant que la pause ne soit écrite, le mail dans sa fenêtre : le repli retrouve sa sortie, la reprise attend son départ", async () => {
    const { titulaire } = await preparer("w1l-course@exemple.fr");
    // La décision et la sortie du mail, dans sa fenêtre d'annulation, écrites dès que l'envoi est proposé : avant la pause.
    await lignes(
      titulaire,
      `CREATE TRIGGER aussitot AFTER INSERT ON a_valider WHEN NEW.outil = 'envoyer_mail' BEGIN
         UPDATE a_valider SET etat = 'valide' WHERE id = NEW.id;
         INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (NEW.tache, 'mails', 'envoyer', 'x', 'valide', NEW.cree_le);
         INSERT INTO sorties (episode, genre, part_le, etat, cree_le) VALUES (last_insert_rowid(), 'mail', NEW.cree_le + 3600000, 'en_attente', NEW.cree_le);
       END`,
    );
    const r = await lancer(titulaire, ENTREE, ID);
    expect(r.etat).toBe("en_pause");
    // Prêt, sans l'épisode du « oui » : sa reprise est posée après le départ du mail, retrouvé par sa proposition.
    expect((await etat(titulaire, r.id)).etat).toBe("prete");
    const [{ part_le }] = await lignes(titulaire, "SELECT part_le FROM sorties WHERE genre = 'mail'");
    const [{ quand, donnees }] = await lignes(titulaire, "SELECT quand, donnees FROM echeances WHERE genre = 'workflow'");
    expect(quand).toBeGreaterThan(part_le as number);
    expect(JSON.parse(donnees as string)).toEqual({ id: r.id });
    // Réveillée trop tôt : elle attend toujours, rien n'est proposé.
    expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), r.id))).toBe("attend_envoi");
    expect((await propositions(titulaire, r.id)).length).toBe(1);
    // Le mail parti : la reprise continue avec « valide » et propose le rappel.
    await lignes(titulaire, "UPDATE sorties SET etat = 'parti' WHERE genre = 'mail'");
    await jouer(titulaire, "workflow");
    const [, rappel] = await propositions(titulaire, r.id);
    expect(rappel).toMatchObject({ outil: "creer_evenement", etat: "en_attente" });
    expect(await lignes(titulaire, "SELECT decision FROM etapes WHERE tache = ? AND genre = 'reprise'", r.id)).toEqual([{ decision: "valide" }]);
  });

  it("perdu après un redémarrage : jamais repris ; il tient sa place jusqu'à PERDU_MS, puis il est clos en échec", async () => {
    const { titulaire } = await preparer("w1l-perdu@exemple.fr");
    const premier = await lancer(titulaire, ENTREE, ID);
    // L'instance redémarrée en pleine étape : la ligne reste « en_cours », sans nouvelles depuis presque PERDU_MS.
    await lignes(titulaire, "UPDATE workflows SET etat = 'en_cours', maj_le = ? WHERE id = ?", Date.now() - workflows.PERDU_MS + 60_000, premier.id);
    // Une alarme qui viendrait le reprendre : ignorée, il n'est pas prêt.
    expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), premier.id))).toBe("ignoree");
    await injecte(FINI, async () => {
      expect(await lancer(titulaire, ENTREE)).toEqual({ refus: "borne" });
      expect((await etat(titulaire, premier.id)).etat).toBe("en_cours");
      // Au-delà de PERDU_MS : clos en échec au lancement suivant, sa tâche en échec, son état vidé ; la place est libre.
      await lignes(titulaire, "UPDATE workflows SET maj_le = ? WHERE id = ?", Date.now() - workflows.PERDU_MS - 1, premier.id);
      expect((await lancer(titulaire, ENTREE)).etat).toBe("finie");
    });
    expect(await lignes(titulaire, "SELECT etat, etat_c FROM workflows WHERE id = ?", premier.id)).toEqual([{ etat: "echec", etat_c: "" }]);
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", premier.id)).toEqual([{ etat: "echec" }]);
    expect(await compteur(titulaire, "workflows_perdus")).toBe(1);
    expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), premier.id))).toBe("ignoree");
    expect((await propositions(titulaire, premier.id)).length).toBe(1);
  });
});

describe("arrêter la demande qui a lancé le workflow", () => {
  /** Une demande, sa ligne écrite : la tâche mère du workflow. */
  const demande = async (titulaire: string) => {
    const id = crypto.randomUUID();
    await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace) VALUES (?, 'titulaire', 'standard', 'en_cours', 0, ?, ?)", id, Date.now(), id);
    return id;
  };
  const lancerDepuis = (titulaire: string, parent: string, entree: Json = ENTREE) =>
    dans(titulaire, async (m) => workflows.lancer(vrai(m), ESSAI, entree, { parLeTitulaire: true, parent })) as Promise<Json>;

  it("arrêtée pendant le workflow : il s'arrête au point de contrôle suivant, rien d'autre ne part ; arrêté pendant sa pause, il est abandonné à la reprise", async () => {
    const { titulaire } = await preparer("w1l-arret-demande@exemple.fr");
    const parent = await demande(titulaire);
    // La demande arrêtée dès la première étape faite, pendant que le workflow tourne.
    await lignes(titulaire, `CREATE TRIGGER arret_demande AFTER UPDATE OF etape ON workflows WHEN NEW.etape = 1 BEGIN UPDATE taches SET arret_le = 1 WHERE id = '${parent}'; END`);
    await viderJournaux();
    const r = await injecte([CONSIGNE, { type: "agent", id: "brouillon", agentId: "redaction" }, ...PAUSE], () => lancerDepuis(titulaire, parent));
    expect(r.etat).toBe("abandonnee");
    // Relu avant l'étape suivante : ni rédaction, ni proposition.
    expect((await journal()).filter((x) => x.corps.includes("You write short, clear messages"))).toEqual([]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", r.id)).toEqual([{ etat: "arretee" }]);
    await lignes(titulaire, "DROP TRIGGER arret_demande");

    // En pause sur le rappel, prêt après le « oui » ; la demande arrêtée entre-temps : la reprise l'abandonne.
    const autre = await demande(titulaire);
    const p = await injecte(PAUSE, () => lancerDepuis(titulaire, autre));
    expect(p.etat).toBe("en_pause");
    await lignes(titulaire, "UPDATE a_valider SET etat = 'valide' WHERE tache = ?", p.id);
    await dans(titulaire, async (m) => workflows.apresDecision(vrai(m), p.id));
    expect((await etat(titulaire, p.id)).etat).toBe("prete");
    await lignes(titulaire, "UPDATE taches SET arret_le = 1 WHERE id = ?", autre);
    expect(await injecte(PAUSE, () => dans(titulaire, async (m) => workflows.reprendre(vrai(m), p.id)))).toBe("abandonnee");
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", p.id)).toEqual([{ etat: "arretee" }]);
    // Abandonné avant d'être repris : rien n'est noté repris.
    expect(await compteur(titulaire, "workflows_abandonnes_arret")).toBe(1);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM etapes WHERE tache = ? AND genre = 'reprise'", p.id)).toEqual([{ n: 0 }]);
    // L'arrêt du workflow lui-même marche toujours.
    const troisieme = await demande(titulaire);
    const seul = await injecte(PAUSE, () => lancerDepuis(titulaire, troisieme));
    expect(await dans(titulaire, async (m) => workflows.arreter(vrai(m), seul.id))).toBe("abandonnee");
  });

  it("la demande arrêtée pendant que le sas décide d'un envoi du workflow : relu juste avant le départ, rien ne part", async () => {
    const { jeton, titulaire } = await preparer("w1l-arret-sas@exemple.fr");
    await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
    });
    const parent = await demande(titulaire);
    const envoi = [
      { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "client" } }) },
      { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
    ];
    const r = await injecte(envoi, () =>
      dans(titulaire, async (m) => {
        const v = vrai(m);
        const c = v.c.bind(v);
        // L'arrêt de la demande noté pendant que le sas chiffre le résumé de l'action, après sa décision.
        v.c = async (t: string, ou: string) => {
          if (ou === "episodes:resume") v.sql("UPDATE taches SET arret_le = COALESCE(arret_le, ?) WHERE id = ?", Date.now(), parent);
          return c(t, ou);
        };
        try {
          return await workflows.lancer(v, ESSAI, { ...ENTREE, courriel: "w1l-arret-sas@exemple.fr" }, { parLeTitulaire: true, parent });
        } finally {
          delete (v as { c?: unknown }).c;
        }
      }),
    );
    expect(r).toMatchObject({ etat: "abandonnee" });
    expect(await envoyes(titulaire)).toBe(0);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE tache = ? AND genre = 'envoyer'", (r as Json).id)).toEqual([{ n: 0 }]);
  });

  /** Un titulaire dont le clone envoie seul (Gmail en écriture, autonomie « agir », envois ouverts par MEGGA), comme arret-g. */
  async function envoisSeuls(courriel: string) {
    const t = await preparer(courriel);
    await dejaFait(t.titulaire);
    const u = new URL((await appel("/comptes/lien", t.jeton, { service: "gmail" })).corps.url);
    await appel("/comptes/retour", t.jeton, { code: "code-gmail", etat: u.searchParams.get("state") });
    const e = new URL((await appel("/comptes/lien", t.jeton, { service: "gmail", ecriture: true })).corps.url);
    expect((await appel("/comptes/retour", t.jeton, { code: "code-ecriture", etat: e.searchParams.get("state") })).statut).toBe(200);
    expect((await appel("/autonomie", t.jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
    await lignes(t.titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('envois_autonomes', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'");
    return t;
  }
  /** Le workflow envoie seul un mail au titulaire lui-même. */
  const ENVOI = [
    { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "client" } }) },
    { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
  ];

  it("le workflow a envoyé seul un mail, encore dans sa fenêtre : arrêter la demande l'annule, et abandonne le workflow", async () => {
    const courriel = "w1l-arret-envoi@exemple.fr";
    const { jeton, titulaire } = await envoisSeuls(courriel);
    const parent = await demande(titulaire);
    const r = await injecte(ENVOI, () => lancerDepuis(titulaire, parent, { ...ENTREE, courriel }));
    // Envoyé seul, dans sa fenêtre : le workflow attend son départ.
    expect(r.etat).toBe("en_pause");
    expect((await etat(titulaire, r.id)).etat).toBe("prete");
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "en_attente" }]);
    // La demande, finie entre-temps, arrêtée par le titulaire.
    await lignes(titulaire, "UPDATE taches SET etat = 'finie' WHERE id = ?", parent);
    expect((await appel("/taches/arreter", jeton, { tache: parent })).corps).toEqual({ etat: "abandonnee", annules: 1 });
    expect(await lignes(titulaire, "SELECT etat, entree_c FROM sorties")).toEqual([{ etat: "annule", entree_c: null }]);
    expect((await etat(titulaire, r.id)).etat).toBe("abandonnee");
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", r.id)).toEqual([{ etat: "arretee" }]);
  });

  it("la demande arrêtée pendant qu'elle tourne encore : le mail envoyé seul par son workflow est annulé avec les siens", async () => {
    const courriel = "w1l-arret-envoi-cours@exemple.fr";
    const { titulaire } = await envoisSeuls(courriel);
    const parent = await demande(titulaire);
    const r = await injecte(ENVOI, () => lancerDepuis(titulaire, parent, { ...ENTREE, courriel }));
    expect((await etat(titulaire, r.id)).etat).toBe("prete");
    // Ce que la demande arrêtée annule à la fin de sa boucle (moteur.ts) : ses envois, ceux de son workflow compris.
    expect(await dans(titulaire, async (m) => (await import("../src/titulaire/arret")).annulerEnvois(vrai(m), parent))).toBe(1);
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "annule" }]);
  });

  /** Le même envoi, lancé sans le titulaire : proposé dans « À valider », le workflow en pause. */
  const proposerDepuis = (titulaire: string, parent: string, courriel: string) =>
    injecte(ENVOI, () => dans(titulaire, async (m) => workflows.lancer(vrai(m), ESSAI, { ...ENTREE, courriel }, { parLeTitulaire: false, parent }))) as Promise<Json>;
  /** La demande qui tourne encore (Magasin.enCours, comme pendant sa boucle), le temps de f. */
  const enCoursPendant = async <T>(titulaire: string, tache: string, f: () => Promise<T>): Promise<T> => {
    await dans(titulaire, async (m) => {
      vrai(m).enCours = { debut: Date.now(), tache, agent: 1, genre: "demande" };
    });
    try {
      return await f();
    } finally {
      await dans(titulaire, async (m) => {
        vrai(m).enCours = undefined;
      });
    }
  };

  it("la demande arrêtée par la route pendant qu'elle tourne : ses workflows en pause abandonnés, leurs mails dans leur fenêtre annulés ; l'arrêt compté une fois", async () => {
    const courriel = "w1l-arret-en-cours@exemple.fr";
    const { jeton, titulaire } = await envoisSeuls(courriel);
    const parent = await demande(titulaire);
    const enPause = await proposerDepuis(titulaire, parent, courriel);
    const envoi = await injecte(ENVOI, () => lancerDepuis(titulaire, parent, { ...ENTREE, courriel }));
    expect([(await etat(titulaire, enPause.id)).etat, (await etat(titulaire, envoi.id)).etat]).toEqual(["en_pause", "prete"]);
    const r = await enCoursPendant(titulaire, parent, () => appel("/taches/arreter", jeton, { tache: parent }));
    expect(r.corps).toEqual({ etat: "arretee", annules: 1 });
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "annule" }]);
    for (const w of [enPause, envoi]) {
      expect((await etat(titulaire, w.id)).etat).toBe("abandonnee");
      expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", w.id)).toEqual([{ etat: "arretee" }]);
    }
    // Un arrêt de la demande, jamais compté pour chacun de ses workflows (la boucle le compte quand elle le relit).
    expect(await compteur(titulaire, "taches_arretees")).toBe(0);
    expect(await compteur(titulaire, "workflows_arretes")).toBe(2);
  });

  it("la route, la demande finie et son workflow qui tourne encore : « arretee » ; un workflow arrêté seul est compté une fois", async () => {
    const { jeton, titulaire } = await preparer("w1l-arret-tourne@exemple.fr");
    const parent = await demande(titulaire);
    const w = await injecte(PAUSE, () => lancerDepuis(titulaire, parent));
    const autre = await demande(titulaire);
    const seul = await injecte(PAUSE, () => lancerDepuis(titulaire, autre));
    // Le workflow en pleine étape.
    await lignes(titulaire, "UPDATE workflows SET etat = 'en_cours' WHERE id = ?", w.id);
    await lignes(titulaire, "UPDATE taches SET etat = 'finie' WHERE id = ?", parent);
    expect((await appel("/taches/arreter", jeton, { tache: parent })).corps).toEqual({ etat: "arretee", annules: 0 });
    // Il relira l'arrêt au prochain point de contrôle.
    expect((await etat(titulaire, w.id)).etat).toBe("en_cours");
    expect((await lignes(titulaire, "SELECT arret_le FROM taches WHERE id = ?", w.id))[0].arret_le).toBeGreaterThan(0);
    expect(await compteur(titulaire, "taches_arretees")).toBe(0);
    expect(await compteur(titulaire, "workflows_arretes")).toBe(1);
    // Un autre workflow arrêté directement par le titulaire : compté une fois.
    expect((await appel("/taches/arreter", jeton, { tache: seul.id })).corps).toEqual({ etat: "abandonnee", annules: 0 });
    expect(await compteur(titulaire, "taches_arretees")).toBe(1);
  });

  it("un mail du workflow parti après un « oui » du titulaire n'est pas annulé par l'arrêt de la demande", async () => {
    const courriel = "w1l-arret-oui@exemple.fr";
    const { jeton, titulaire } = await envoisSeuls(courriel);
    const parent = await demande(titulaire);
    // Pas lancé par le titulaire : l'envoi est proposé.
    const r = await proposerDepuis(titulaire, parent, courriel);
    const [envoi] = await propositions(titulaire, r.id);
    expect(envoi).toMatchObject({ outil: "envoyer_mail", etat: "en_attente" });
    // Le graphe reste livré le temps du « oui » : sorti du catalogue, le « oui » serait refusé (graphe_change).
    expect((await injecte(ENVOI, () => appel(`/a-valider/${envoi.id}`, jeton, { decision: "oui" }))).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "en_attente" }]);
    await lignes(titulaire, "UPDATE taches SET etat = 'finie' WHERE id = ?", parent);
    expect((await appel("/taches/arreter", jeton, { tache: parent })).corps).toEqual({ etat: "abandonnee", annules: 0 });
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "en_attente" }]);
  });

  it("la carte d'arrêt d'une demande compte les actions faites et les propositions en attente de ses workflows", async () => {
    const courriel = "w1l-arret-bilan@exemple.fr";
    const { titulaire } = await envoisSeuls(courriel);
    const parent = await demande(titulaire);
    await proposerDepuis(titulaire, parent, courriel);
    await injecte(ENVOI, () => lancerDepuis(titulaire, parent, { ...ENTREE, courriel }));
    const bilan = await dans(titulaire, async (m) => (await import("../src/titulaire/arret")).bilanArret(vrai(m), parent));
    expect(bilan).toEqual({ genre: "arret", tache: parent, faites: 1, attente: 1, incertaines: 0, annules: 0 });
  });
});

describe("le workflow suit la demande qui le lance", () => {
  const REDIGER = [CONSIGNE, { type: "agent", id: "brouillon", agentId: "redaction" }];
  const appelLancer = { type: "outil" as const, id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree: ENTREE } };
  const tacheMere = (o: Json = {}) => ({ origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID(), ...o });
  const redactions = async () => (await journal()).filter((x) => x.corps.includes("You write short, clear messages"));

  it("une demande restée sur les modèles maison (niveau strict, ou route maison) : ses rédactions y restent", async () => {
    const { titulaire } = await preparer("w1l-strict@exemple.fr");
    for (const [o, route] of [[{ niveau: "strict" }, undefined], [{}, "maison"]] as const) {
      await viderJournaux();
      const r = await injecte(REDIGER, () => dans(titulaire, async (m) => workflows.lanceur(vrai(m))!.executer(appelLancer, tacheMere(o), { aLu: false, aLuTiers: false }, route)));
      expect(JSON.parse(r.contenu)).toMatchObject({ status: "started", outcome: "finished" });
      // Rien vers l'extérieur : la rédaction faite sur les modèles maison.
      const vues = (await redactions()).map((x) => x.chemin);
      expect(vues, JSON.stringify(o)).toEqual(["/maison/v1/chat/completions"]);
    }
    // Sans l'un ni l'autre : la rédaction suit le niveau du titulaire.
    await viderJournaux();
    await injecte(REDIGER, () => dans(titulaire, async (m) => workflows.lanceur(vrai(m))!.executer(appelLancer, tacheMere(), { aLu: false, aLuTiers: false })));
    expect((await redactions()).map((x) => x.chemin)).toContain("/v1/messages");
  });

  it("lancé par un agent : le workflow, sa trace et ses rédactions sont à cet agent", async () => {
    const { jeton, titulaire } = await preparer("w1l-agent@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue: COMPTABLE }, outils: ["chercher_mails"] })).statut).toBe(201);
    await injecte(REDIGER, () =>
      dans(titulaire, async (m) => {
        const paul = await agents.tacheDe(vrai(m), 2, "Bonjour.");
        await paul.workflow!.executer(appelLancer, tacheMere({ agent: 2 }), { aLu: false, aLuTiers: false });
      }),
    );
    const [w] = await lances(titulaire);
    expect(await lignes(titulaire, "SELECT agent FROM taches WHERE id = ?", w.id)).toEqual([{ agent: 2 }]);
    expect(await lignes(titulaire, "SELECT agent FROM taches WHERE parent = ?", w.id)).toEqual([{ agent: 2 }]);
    expect(await lignes(titulaire, "SELECT DISTINCT agent FROM etapes WHERE tache = ?", w.id)).toEqual([{ agent: 2 }]);
  });

  it("une panne de la rédaction, la jauge vidée entre-temps : un échec, pas un manque de crédits", async () => {
    const { titulaire } = await preparer("w1l-panne@exemple.fr");
    await reglage(titulaire, "periode", new Date().toISOString().slice(0, 7));
    const r = await injecte(REDIGER, () =>
      dans(titulaire, async (m) => {
        const v = vrai(m);
        const vraiEnv = v.env;
        // La passerelle en panne ; une autre tâche a pris toute la jauge pendant l'appel.
        Object.defineProperty(v, "env", {
          configurable: true,
          value: {
            ...vraiEnv,
            PASSERELLE: {
              generer: async () => {
                v.sql("INSERT INTO reglages (cle, valeur) VALUES ('credits_utilises', '100000') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur");
                throw new Error("passerelle en panne");
              },
            },
          },
        });
        try {
          return await workflows.lancer(v, ESSAI, ENTREE, { parLeTitulaire: true });
        } finally {
          Object.defineProperty(v, "env", { configurable: true, value: vraiEnv });
        }
      }),
    );
    expect(r).toMatchObject({ etat: "echec" });
    expect(await compteur(titulaire, "workflows_abandonnes_credits")).toBe(0);
    expect(await compteur(titulaire, "workflows_echecs")).toBe(1);
  });
});

describe("les droits de l'agent, relus avant chaque outil du workflow", () => {
  /** Un rappel proposé, puis un envoi au titulaire lui-même, qui partirait seul. */
  const ETAPES = [
    ...PAUSE,
    { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "client" } }) },
    { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
  ];
  /** Paul, comptable avec les outils du workflow, le lance depuis sa demande ; le workflow attend le « oui » sur le rappel. */
  const lanceParPaul = async (courriel: string) => {
    const { jeton, titulaire } = await preparer(courriel);
    await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
    });
    expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue: COMPTABLE }, outils: ["chercher_mails", "envoyer_mail", "creer_evenement"] })).statut).toBe(201);
    const appelLancer = { type: "outil" as const, id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree: { ...ENTREE, courriel } } };
    const mere = { origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID(), agent: 2 };
    const r = await dans(titulaire, async (m) => (await agents.tacheDe(vrai(m), 2, "Bonjour.")).workflow!.executer(appelLancer, mere, { aLu: false, aLuTiers: false }));
    expect(JSON.parse(r.contenu)).toMatchObject({ status: "started", outcome: expect.stringContaining("paused") });
    const [w] = await lances(titulaire);
    const [rappel] = await propositions(titulaire, w.id);
    expect(rappel).toMatchObject({ outil: "creer_evenement", etat: "en_attente" });
    return { jeton, titulaire, id: w.id as string, rappel: rappel.id as number };
  };
  const oui = async (jeton: string, titulaire: string, id: string, rappel: number) => {
    expect((await appel(`/a-valider/${rappel}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect((await etat(titulaire, id)).etat).toBe("prete");
    await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
  };

  it("l'outil retiré de la liste de l'agent pendant la pause : au « oui », le workflow échoue, rien ne part", async () => {
    await injecte(ETAPES, async () => {
      // Sans retrait : l'envoi part seul, le workflow finit.
      const temoin = await lanceParPaul("w1l-droits-temoin@exemple.fr");
      await oui(temoin.jeton, temoin.titulaire, temoin.id, temoin.rappel);
      expect(await dans(temoin.titulaire, async (m) => workflows.reprendre(vrai(m), temoin.id))).toBe("finie");
      expect(await envoyes(temoin.titulaire)).toBe(1);

      const { jeton, titulaire, id, rappel } = await lanceParPaul("w1l-droits-retire@exemple.fr");
      expect((await appel("/agents/2", jeton, { outils: ["chercher_mails", "creer_evenement"] }, "PUT")).statut).toBe(200);
      await oui(jeton, titulaire, id, rappel);
      expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), id))).toBe("echec");
      expect(await envoyes(titulaire)).toBe(0);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE tache = ? AND genre = 'envoyer'", id)).toEqual([{ n: 0 }]);
      expect(await compteur(titulaire, "workflows_echecs_droits")).toBe(1);
    });
  });

  it("l'agent supprimé pendant la pause : sa proposition close, la reprise échoue, rien ne part", async () => {
    await injecte(ETAPES, async () => {
      const { jeton, titulaire, id } = await lanceParPaul("w1l-droits-supprime@exemple.fr");
      expect((await appel("/agents/2", jeton, undefined, "DELETE")).statut).toBe(200);
      // Sa proposition expirée : le workflow est prêt, la reprise passerait à l'envoi.
      expect((await etat(titulaire, id)).etat).toBe("prete");
      await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
      expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), id))).toBe("echec");
      expect(await envoyes(titulaire)).toBe(0);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE tache = ? AND genre = 'envoyer'", id)).toEqual([{ n: 0 }]);
      expect(await compteur(titulaire, "workflows_echecs_droits")).toBe(1);
    });
  });
});
