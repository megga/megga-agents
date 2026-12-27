// Les valeurs que la passerelle remet dans l'appel d'un outil à la place de leurs jetons (commun/modele.ts, Bloc.rendus) : avant un
// outil tiers, l'instance juge chacune seule (src/titulaire/tiers.ts, rendusPersonnels). Le verdict d'une valeur ne dépend pas de ce
// que le modèle a écrit autour ; l'identifiant d'un outil, seul, ne demande rien au titulaire. Le dernier essai garde la règle des
// lectures d'un workflow (workflows.ts, tapeTelQuel), qui n'emploie pas `rendus`. Tous les numéros sont inventés.

import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Bloc, RequeteModele } from "../commun/modele";
import { verifier, WORKFLOWS } from "../commun/workflows";
import { nouvelleTable, pseudonymiser, reidentifier, reidentifierCle } from "../passerelle/src/pseudonymes";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerOutil, texteDe } from "../src/titulaire/moteur";
import { outilTiers, portees, rendusPersonnels } from "../src/titulaire/tiers";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;
const vrai = (m: unknown) => m as VraiMagasin;
const UUID = "b8829f5c-6d01-4fea-a7d2-239126bd6abc";
const ACCORD = "Des données partiraient vers un outil tiers.";

/** Les arguments reçus par le faux serveur d'outils. */
const recus = async () =>
  (await journal()).filter((x) => x.hote === "outils.example").map((x) => JSON.parse(x.corps || "{}") as Json).filter((x) => x.method === "tools/call").map((x) => x.params.arguments as Json);
const auModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n");

async function avecNotes(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/outils", t.jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
  await dejaFait(t.titulaire);
  await viderJournaux();
  return t;
}
/** Le titulaire tape `demande` ; le modèle écrit `ecrit` dans la note, ses jetons entre parenthèses (test/faux-modeles.js, OUTILJETON). */
const noter = async (jeton: string, demande: string, ecrit: string) =>
  ((await appel("/messages", jeton, { texte: `OUTILJETON t_essai__creer_note {"texte":${JSON.stringify(demande)},"texte":${JSON.stringify(ecrit)}}` })).corps as Json).actions as Json[];

beforeEach(viderJournaux);

describe("à la passerelle", () => {
  const generer = (texte: string, titulaire = "t_essai_rendues", suite: string[] = [], plus: Partial<RequeteModele> = {}) =>
    env.PASSERELLE.generer({
      titulaire,
      tache: `tache-${crypto.randomUUID()}`,
      gamme: "standard",
      niveau: "standard",
      systeme: "You are the user's personal AI clone.",
      outils: [{ nom: "maj_fiche", description: "Update a record.", schema: { type: "object", properties: { proprietes: { type: "object" } } } }],
      nouveaux: [texte, ...suite].map((t) => texteDe(t)),
      connus: [],
      langue: "fr",
      ...plus,
    } satisfies RequeteModele);

  for (const titulaire of ["t_essai_rendues", "t_essai_google"])
    it(`un appel d'outil porte chaque valeur remise, une fois ; un appel sans jeton n'en porte pas (${titulaire})`, async () => {
      const r = await generer(`SUITE ${JSON.stringify([["maj_fiche", { proprietes: { tel: "079 555 01 23", notes: ["Appeler le 079 555 01 23", { mail: "julie.martin@atelier.example" }] } }]])}`, titulaire);
      expect(r).toMatchObject({ route: "exterieur" });
      expect(await auModele()).not.toContain("079 555 01 23");
      expect(r.blocs.filter((b) => b.type === "outil")).toEqual([expect.objectContaining({ rendus: ["079 555 01 23", "julie.martin@atelier.example"] })]);
      const sans = await generer(`SUITE ${JSON.stringify([["maj_fiche", { proprietes: { titre: "pain" } }]])}`, titulaire);
      const [b] = sans.blocs.filter((x) => x.type === "outil");
      expect(b).toMatchObject({ entree: { proprietes: { titre: "pain" } } });
      expect(b).not.toHaveProperty("rendus");
    });

  it("deux appels du même tour ont chacun les leurs", async () => {
    const r = await generer(`SUITE ${JSON.stringify([{ ensemble: [["maj_fiche", { proprietes: { tel: "079 555 01 23" } }], ["maj_fiche", { proprietes: { mail: "julie.martin@atelier.example" } }]] }])}`);
    expect(r.blocs.filter((b) => b.type === "outil").map((b) => (b as Extract<Bloc, { type: "outil" }>).rendus)).toEqual([["079 555 01 23"], ["julie.martin@atelier.example"]]);
    // Le fil de la tâche ne les garde pas en double.
    expect(r.fil).not.toContain('"rendus"');
  });

  it("un texte où une valeur est remise n'en porte pas", async () => {
    const titulaire = "t_essai_rendues", tache = `tache-${crypto.randomUUID()}`;
    const premier = await generer('OUTIL maj_fiche {"proprietes":{}}', titulaire, [], { tache });
    const [a] = premier.blocs.filter((b) => b.type === "outil");
    const resultat = { type: "resultat" as const, id: a.id, contenu: "Rappeler le 079 555 01 23" };
    const r = await generer("", titulaire, [], { tache, fil: premier.fil, nouveaux: [{ role: "titulaire", blocs: [resultat] }] });
    expect(await auModele()).not.toContain("079 555 01 23");
    expect(r.blocs).toEqual([{ type: "texte", texte: "C'est fait de mon côté : Rappeler le 079 555 01 23" }]);
  });

  it("un UUID remis dans une clé d'objet est noté comme les autres", async () => {
    const r = await generer(`SUITE ${JSON.stringify([["maj_fiche", { proprietes: { [`fiche_${UUID}`]: "ok" } }]])}`, "t_essai_rendues", [`Ticket ${UUID} ouvert`]);
    expect(await auModele()).not.toContain(UUID);
    expect(r.blocs.filter((b) => b.type === "outil")).toEqual([expect.objectContaining({ entree: { proprietes: { [`fiche_${UUID}`]: "ok" } }, rendus: [UUID] })]);
  });

  it("le retour note ce qu'il remet, dans une clé aussi ; un jeton inconnu n'est pas une valeur", () => {
    const table = nouvelleTable();
    pseudonymiser(`Ticket ${UUID}, tél. 079 555 01 23`, table, []);
    const [numero, tel] = [UUID, "079 555 01 23"].map((v) => Object.entries(table.jetons).find(([, x]) => x === v)![0]);
    const rendus = new Set<string>();
    expect(reidentifier(`${tel}, ${tel}, [COURRIEL_9]`, table, rendus)).toBe("079 555 01 23, 079 555 01 23, [COURRIEL_9]");
    expect([...rendus]).toEqual(["079 555 01 23"]);
    expect(reidentifierCle(`fiche_${numero}`, table, rendus)).toBe(`fiche_${UUID}`);
    // Dans une clé, seul un UUID est remis : le téléphone y reste sous son jeton, et n'est pas noté.
    const cle = new Set<string>();
    expect(reidentifierCle(`x${tel}`, table, cle)).toBe(`x${tel}`);
    expect([...cle]).toEqual([]);
    expect([...rendus]).toEqual(["079 555 01 23", UUID]);
  });
});

describe("dans le sas des outils tiers", () => {
  it("chaque valeur est jugée seule : une donnée du titulaire ou d'une personne, un format, un nom ; pas un UUID ordinaire ni un mot", async () => {
    const { titulaire } = await inscrire("rendues-verdicts@exemple.fr");
    const juger = (rendus?: string[], choix?: string[]) => dans(titulaire, (m) => rendusPersonnels(vrai(m), rendus, choix));
    for (const v of ["0795550123", "079 555 01 23", "+41 79 555 01 23", "48291730", "Julie Martin", "Camille", "rendues-verdicts@exemple.fr", "https://exemple.ch/dossier"]) {
      expect(await juger([v]), v).toBe(true);
      expect(await juger([UUID, v]), v).toBe(true);
    }
    // Une valeur écrite avec ses échappements JSON se lit aussi sans eux.
    expect(await juger(["note\\nJulie Martin"])).toBe(true);
    for (const l of [undefined, [], [UUID], [UUID, "42292677-ed92-40ca-8d6b-dc4910ee64fd"], ["pain"], ["4512"]]) expect(await juger(l), String(l)).toBe(false);
    // Une valeur de liste de l'appel (« Last Month ») est jugée par le filtre, à sa place ; une autre valeur, toujours ici.
    expect(await juger(["Last Month"])).toBe(true);
    expect(await juger(["Last Month"], ["Last Month"])).toBe(false);
    expect(await juger(["Last Month", "Julie Martin"], ["Last Month"])).toBe(true);
  });

  it("une valeur déjà remise se retrouve dans un texte par ses mots, jamais dans un morceau d'un autre mot", () => {
    const vu = (texte: string, ...valeurs: string[]) => portees(texte, new Set(valeurs));
    for (const t of ["Paul Durand", "paul durand", "DURAND, Paul", "xPaul Durand", "paul_durand"]) expect(vu(t, "Paul Durand"), t).toEqual(["Paul Durand"]);
    for (const t of ["079 555 01 23", "079;555;01;23", "23 01 555 079", "x0795550123", "\uff10\uff17\uff19 555 01 23"]) expect(vu(t, "079 555 01 23"), t).toEqual(["079 555 01 23"]);
    expect(vu("x48291730", "48291730", "Luc")).toEqual(["48291730"]);
    for (const [t, v] of [["Lucerne", "Luc"], ["Marchandises", "Marc"], ["Durand", "Paul Durand"], ["4829", "48291730"], ["pain", "!"], ["", "Luc"]]) expect(vu(t, v), t).toEqual([]);
    expect(vu("Bonjour Luc", "Luc")).toEqual(["Luc"]);
  });

  it("de bout en bout : la valeur remise attend l'accord du titulaire, même quand sa demande porte tous les mots de l'appel", async () => {
    // La demande porte le mot tel que le modèle l'écrit, et la valeur seule, que le sas masque.
    for (const [i, [demande, ecrit, parti]] of (
      [
        ["0795550123", "(TELEPHONE_1)", "0795550123"],
        ["x0795550123 0795550123", "x(TELEPHONE_1)", "x0795550123"],
        ["x079 555 01 23 et 079 555 01 23", "x(TELEPHONE_1)", "x079 555 01 23"],
        ["xPaul Durand et Paul Durand", "x(PERSONNE_1)", "xPaul Durand"],
        ["48291730", "-(NUMERO_1)", "-48291730"],
        ["Des restaurants à 8001 Zürich", "restaurants (ADRESSE_1)", "restaurants 8001 Zürich"],
      ] as const
    ).entries()) {
      const { jeton } = await avecNotes(`rendues-chaine-${i}@exemple.fr`);
      expect(await noter(jeton, demande, ecrit), ecrit).toMatchObject([{ outil: "t_essai__creer_note", decision: "proposer", raison: ACCORD }]);
      expect(await recus(), ecrit).toEqual([]);
      // Le titulaire voit la valeur entière, et l'appel ne passe pas par « Tout valider ».
      expect((await appel("/a-valider", jeton)).corps, ecrit).toMatchObject([{ motif: "tiers", lot: false, apercu: { arguments: { texte: parti } } }]);
    }
  });

  it("de bout en bout : une valeur remise plus tôt dans la tâche est jugée aussi quand le modèle la récrit sans son jeton", async () => {
    const { jeton } = await avecNotes("rendues-tot@exemple.fr");
    const r = (await appel("/messages", jeton, { texte: `SUITE ${JSON.stringify([["retenir", { fait: "Dossier 48291730" }], ["t_essai__creer_note", { texte: "-48291730" }]])}` })).corps as Json;
    expect(r.actions).toMatchObject([{ outil: "retenir" }, { outil: "t_essai__creer_note", decision: "proposer", raison: ACCORD }]);
    expect(await recus()).toEqual([]);
  });

  it("de bout en bout : l'UUID d'un outil, masqué dans la demande, repart entier sans rien demander", async () => {
    const { jeton } = await avecNotes("rendues-uuid@exemple.fr");
    expect(await noter(jeton, `Ticket ${UUID}`, "(NUMERO_1)")).toMatchObject([{ decision: "agir" }]);
    expect(await auModele()).not.toContain(UUID);
    expect(await recus()).toEqual([{ texte: UUID }]);
  });

  it("le verdict du texte qui part reste le sien : ni refus ajouté, ni refus ou accord levé par les valeurs remises", async () => {
    const { titulaire } = await avecNotes("rendues-refus@exemple.fr");
    const decision = (texte: string, rendus?: string[]) =>
      dans(titulaire, async (m) => {
        const r = await executerOutil(vrai(m), { type: "outil", id: "x", nom: "t_essai__creer_note", entree: { texte }, ...(rendus ? { rendus } : {}) }, outilTiers(vrai(m), "t_essai__creer_note"), "titulaire", crypto.randomUUID(), [texteDe(texte)]);
        return [r.action.decision, r.action.raison];
      });
    const IBAN = "FR76 3000 6000 0112 3456 7890 189";
    const refus = ["refuser", "donnée sensible vers un outil tiers"];
    for (const rendus of [undefined, [UUID], ["0795550123"], [IBAN]]) expect(await decision(`Virement vers ${IBAN}`, rendus), String(rendus)).toEqual(refus);
    expect(await decision("pain", [IBAN])).toEqual(["proposer", ACCORD]);
    // Ni levé : une donnée personnelle du texte attend l'accord, quoi que la passerelle ait remis.
    for (const rendus of [undefined, [UUID]]) expect(await decision("0795550123", rendus), String(rendus)).toEqual(["proposer", ACCORD]);
    expect(await recus()).toEqual([]);
    expect(await decision("pain", [UUID])).toEqual(["agir", "Dans ce que vous m'avez permis."]);
    expect(await recus()).toEqual([{ texte: "pain" }]);
  });
});

describe("dans la tâche d'un agent à qui le clone confie une demande", () => {
  it("une valeur remise dans la demande confiée y est jugée seule ; un UUID ou un mot part", async () => {
    const lire = (texte: string) => `OUTIL t_airtable__list_records ${JSON.stringify({ texte })}`;
    for (const [i, [dit, confie, attend]] of (
      [
        ["48291730", lire("(NUMERO_1)"), true],
        ["48291730", lire("-(NUMERO_1)"), true],
        ["x0795550123 0795550123", lire("x(TELEPHONE_1)"), true],
        [UUID, lire("(NUMERO_1)"), false],
        // Un numéro confié que l'appel de l'agent ne porte pas n'y change rien.
        ["pain 48291730", `SUITE ${JSON.stringify([["t_airtable__list_records", { texte: "pain" }], "FIN", "-(NUMERO_1)"])}`, false],
      ] as const
    ).entries()) {
      const { jeton, titulaire } = await avecNotes(`rendues-agent-${i}@exemple.fr`);
      expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: "finance-bookkeeper-controller" }, outils: ["chercher_mails"] })).statut).toBe(201);
      // Un service du catalogue, dans les familles du comptable, avec une lecture seule (comme test/delegation.test.ts).
      await dans(titulaire, async (m) => {
        const o = { modele: "t_airtable__list_records", nom: "list_records", description: 'Third-party tool from "Airtable".', schema: { type: "object", properties: { texte: { type: "string" } } }, genre: "lire" };
        m.sql("INSERT INTO serveurs (id, nom, url, etat, empreinte, outils, cree_le, maj_le) VALUES ('airtable', 'Airtable', 'https://airtable.example/mcp', 'actif', 'x', '[]', ?, ?)", Date.now(), Date.now());
        m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil) VALUES ('airtable', 'gardee', ?, ?)", o.modele, JSON.stringify(o));
      });
      const r = (await appel("/messages", jeton, { texte: `OUTILJETON confier {"agent":2,"demande":"${dit}","demande":${JSON.stringify(confie)}}` })).corps as Json;
      // Le serveur n'existe pas ici : une lecture partie seule échoue, une lecture qui attend l'accord n'est pas tentée.
      expect(r.actions, confie).toMatchObject([attend ? { outil: "t_airtable__list_records", decision: "proposer", raison: ACCORD, agent: 2 } : { outil: "t_airtable__list_records", decision: "refuser", raison: "échec", agent: 2 }]);
    }
  });
});

describe("une lecture d'application lancée par un workflow", () => {
  const ID = "customer-service.essai-rendues";
  afterEach(() => WORKFLOWS.delete(ID));

  it("part seule avec ce que le titulaire a tapé ; ce que le modèle a écrit autour d'une valeur attend son accord", async () => {
    WORKFLOWS.set(ID, verifier({
      id: ID,
      metadata: { specialiste: "customer-service", version: 1, source: "MEGGA" },
      inputSchema: { type: "object", properties: { courriel: { type: "string" } } },
      outputSchema: { type: "object" },
      graph: [
        { type: "mapping", id: "prepare", mapConfig: JSON.stringify({ courriel: { initData: true, path: "courriel" } }) },
        { type: "tool", id: "geste", toolId: "geste_crm__chercher_contact" },
      ],
    }));
    const executions = async () => (await journal()).filter((x) => x.hote === "composio.example" && x.chemin.includes("/tools/execute/")).map((x) => (JSON.parse(x.corps).arguments as Json).query);
    for (const [i, [demande, ecrit, parti]] of (
      [
        ["0795550123", "(TELEPHONE_1)", ["0795550123"]],
        ["0795550123", "x(TELEPHONE_1)", []],
        ["48291730", "-(NUMERO_1)", []],
        ["Paul Durand", "x(PERSONNE_1)", []],
      ] as const
    ).entries()) {
      const { jeton, titulaire } = await inscrire(`rendues-workflow-${i}@exemple.fr`);
      const lien = await appel("/applications", jeton, { slug: "hubspot" });
      const envoi = (await journal()).filter((x) => x.hote === "composio.example" && x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
      const etat = new URLSearchParams(JSON.parse(envoi.corps).callback_url.split("?")[1]).get("application")!;
      expect((await appel("/applications/retour", jeton, { etat, compte: new URL(lien.corps.url).pathname.split("ln_")[1], statut: "success" })).statut).toBe(201);
      await viderJournaux();
      const r = await appel("/messages", jeton, { texte: `OUTILJETON lancer_workflow {"workflow":"${ID}","entree":{"courriel":"${demande}","courriel":"${ecrit}"}}` });
      expect(r.corps.actions, ecrit).toMatchObject([{ outil: "lancer_workflow", decision: "agir" }]);
      expect(await executions(), ecrit).toEqual(parti);
      const attend = await dans(titulaire, async (m) => m.sql("SELECT outil, motif FROM a_valider WHERE etat = 'en_attente'"));
      expect(attend, ecrit).toEqual(parti.length ? [] : [{ outil: expect.stringContaining("HUBSPOT_SEARCH_CONTACTS"), motif: "tiers" }]);
    }
  });
});
