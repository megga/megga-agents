// G1 : les faux noms du filtre. Les règles des noms propres prenaient des valeurs fixes pour des personnes : une période
// QuickBooks (« Last Month ») ne partait pas seule, un canal Analytics (« Organic Search ») arrivait masqué au modèle.
// Une valeur n'en est exemptée que si elle est, entière, une valeur d'une liste déclarée : au départ, l'énumération que le
// schéma de l'outil appelé déclare à sa place même ; à l'arrivée, la liste fermée des groupes de canaux d'Analytics. Une
// valeur connue, un format, un nom glissé au même endroit restent masqués. Les applications sont celles du faux
// fournisseur (test/faux-modeles.js) : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fuite, nouvelleTable, pseudonymiser, pseudonymiserLu, VALEURS_FIXES } from "../passerelle/src/pseudonymes";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { choixDe, filtre, texteArguments } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
/** Les exécutions d'outils parties chez le faux fournisseur : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.hote === "composio.example" && x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Ce que le modèle a reçu, requête par requête. */
const auModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps);
const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[];

/** Brancher une application du faux fournisseur : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.hote === "composio.example" && x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  const retour = await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" });
  expect(retour.statut, slug).toBe(201);
  await viderJournaux();
}
/** Le nom que le modèle donne à un outil d'une application branchée. */
const nomModele = (titulaire: string, outilServeur: string) =>
  dans(titulaire, async (m) => (m.sql("SELECT modele FROM serveur_outils WHERE modele LIKE ? LIMIT 1", `t%${outilServeur}`)[0] as Json)?.modele as string);

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("le sas : une valeur fixe n'est pas un nom, le reste est masqué comme avant", () => {
  const fixes = new Set(["Last Month", "This Month"]);
  const masques = (t: string, f?: ReadonlySet<string>, connus: Parameters<typeof pseudonymiser>[2] = [], table = nouvelleTable()) =>
    pseudonymiser(t, table, connus, false, f).masques;

  it("une valeur fixe entière, ou plusieurs une par ligne, passe ; sans la liste, elle reste masquée", () => {
    expect(masques("Last Month")).toBe(1);
    expect(masques("Last Month", fixes)).toBe(0);
    expect(masques("date_macro\nLast Month\nperiodes\nLast Month\nThis Month", fixes)).toBe(0);
    expect(masques("Organic Search")).toBe(1);
    expect(masques("Organic Search", VALEURS_FIXES)).toBe(0);
  });

  it("un vrai nom glissé au même endroit, à côté ou dans la valeur reste masqué", () => {
    expect(masques("Julie Martin", fixes)).toBe(1);
    expect(masques("date_macro\nJulie Martin", fixes)).toBe(1);
    expect(masques("Last Month\nJulie Martin", fixes)).toBe(1);
    expect(masques("Last Month Julie", fixes)).toBe(1);
    expect(masques("Julie Last Month", fixes)).toBe(1);
    expect(masques("Organic Search Martin", VALEURS_FIXES)).toBe(1);
  });

  it("une valeur fixe de l'arrivée : en clair où qu'elle soit, jamais dans la table ; collée à un nom, masquée avec lui", () => {
    const table = nouvelleTable();
    const r = pseudonymiser('{"rows":[{"value":"Organic Search"}],"note":"Top channel was Organic Search this week"}', table, [], false, VALEURS_FIXES);
    expect(r.masques).toBe(0);
    expect(table.jetons).toEqual({});
    expect(fuite(r.texte, table, [])).toBeNull();
    // Un tour suivant de la même tâche : toujours en clair.
    expect(masques("Et Organic Search le mois dernier ?", VALEURS_FIXES, [], table)).toBe(0);
    expect(masques("Organic Search Martin", VALEURS_FIXES, [], table)).toBe(1);
    expect(masques("Organic  Search Martin", VALEURS_FIXES)).toBe(1);
    expect(masques("Organic\tSearch", VALEURS_FIXES)).toBe(1);
  });

  it("une formule de politesse écrite en capitales n'est pas un nom ; le nom qui la suit reste masqué", () => {
    for (const t of ["ouverture: Guten Tag, cloture: Freundliche Grüsse", "Liebe Grüße", "Kind Regards", "Distinti Saluti", "Gentile Signora", "Bonjour Madame", "Dear Sir or Madam"])
      expect(masques(t, VALEURS_FIXES), t).toBe(0);
    for (const t of ["Bonjour Madame Rochat", "Gentile Signora Rossi", "Kind Regards, Paul Martin", "Guten Tag Frau Keller", "Liebe Grüsse Anna"])
      expect(pseudonymiser(t, nouvelleTable(), [], false, VALEURS_FIXES).texte, t).not.toMatch(/Rochat|Rossi|Paul|Martin|Keller|Anna/);
  });

  it("un nom de famille qui est aussi un mot courant reste masqué après un titre", () => {
    for (const t of ["Madame Avril", "Monsieur Mars a payé", "Bonjour Madame Belle,", "Gentile Signora Bonne", "Dear Sir Mars", "Contrat de Signore Bien", "Madame Avril Rochat", "Monsieur\nMars"])
      for (const lu of [t, JSON.stringify({ corps: t, n: 1 })])
        expect(pseudonymiserLu(lu, nouvelleTable(), [], false, VALEURS_FIXES).texte, lu).not.toMatch(/Avril|Mars|Belle|Bonne|Bien|Rochat/);
    for (const t of ["Bonjour Madame", "Bonjour Madame, merci", "Cher Monsieur, Voici la facture"]) expect(masques(t, VALEURS_FIXES), t).toBe(0);
  });

  it("deux titres de suite : le nom qui les suit reste masqué, en texte comme en JSON", () => {
    for (const t of ["Bonjour Madame\nMonsieur ROCHAT", "Bonjour Madame\n\nMadame ROCHAT vous a répondu.", "Monsieur Madame ROCHAT Paul", "Madame\nMonsieur Claire ROCHAT", "Bonjour Madame Signore", "Bonjour Mesdames Signore"])
      for (const lu of [t, JSON.stringify({ corps: t, n: 1 })])
        expect(pseudonymiserLu(lu, nouvelleTable(), [], false, VALEURS_FIXES).texte, lu).not.toMatch(/ROCHAT|Paul|Claire|Signore/);
  });

  it("un nom après un titre ou un mot qui l'annonce, une valeur connue, un format : masqués même dans la liste", () => {
    const aussi = new Set([...fixes, "Claire Bernard", "Martin Dupont", "Rive SARL", "julie.martin@atelier.fr"]);
    expect(masques("Mr. Last Month", aussi)).toBe(1);
    expect(masques("Monsieur Martin Dupont", aussi)).toBe(1);
    expect(masques("Claire Bernard", aussi, [{ genre: "personne", valeur: "Claire Bernard" }])).toBe(1);
    expect(masques("Rive SARL", aussi)).toBe(1);
    expect(masques("julie.martin@atelier.fr", aussi)).toBe(1);
  });

  it("une valeur déjà masquée ailleurs dans la tâche l'est partout, même fixe", () => {
    const table = nouvelleTable();
    expect(masques("Rendez-vous avec Last Month demain", undefined, [], table)).toBe(1);
    expect(masques("Last Month", fixes, [], table)).toBe(1);
  });
});

describe("le départ : l'énumération du schéma de l'outil appelé, à sa place", () => {
  const schema = {
    type: "object",
    properties: {
      date_macro: { type: "string", enum: ["Today", "This Month", "Last Month"] },
      start_date: { type: "string" },
      prenom: { type: "string", enum: ["Camille"] },
      contact: { type: "string", enum: ["Paul Durand", "Claire Bernard"] },
      note: { type: "string" },
      periodes: { type: "array", items: { type: "string", enum: ["This Month", "Last Month"] } },
      filtre: { type: "object", properties: { periode: { type: "string", enum: ["Last Month"] } } },
      fin: { type: "string", enum: ["Last Fiscal Year", "Day"] },
      mots: { type: "array", items: { type: "string", enum: ["Day", "Week"] } },
    },
  };

  it("choixDe : les seules valeurs que l'énumération déclare à leur place, faites des mots de liste de MEGGA", () => {
    expect(choixDe({ date_macro: "Last Month", start_date: "This Month" }, schema)).toEqual({ reste: { date_macro: null, start_date: "This Month" }, valeurs: ["Last Month"] });
    expect(choixDe({ periodes: ["This Month", "Julie Martin"], filtre: { periode: "Last Month", autre: "This Month" } }, schema)).toEqual({
      reste: { periodes: [null, "Julie Martin"], filtre: { periode: null, autre: "This Month" } },
      valeurs: ["This Month", "Last Month"],
    });
    expect(choixDe({ inconnu: "Last Month", date_macro: "Julie Martin" }, schema).valeurs).toEqual([]);
    expect(choixDe({ fin: "Last Fiscal Year" }, schema).valeurs).toEqual(["Last Fiscal Year"]);
    // Un nom qu'un serveur a mis dans son énumération n'est jamais un choix : il reste à sa place, jugé comme avant.
    expect(choixDe({ contact: "Paul Durand", prenom: "Camille" }, schema).valeurs).toEqual([]);
  });

  it("le filtre : la période passe ; un nom au même endroit, ailleurs, dans l'énumération ou une valeur connue attendent l'accord", async () => {
    const { titulaire } = await inscrire("g1-filtre@exemple.fr");
    const verdicts = await dans(titulaire, async (m) => {
      const f = (e: Json) => {
        const c = choixDe(e, schema);
        return filtre(m as unknown as VraiMagasin, texteArguments(e), { reste: texteArguments(c.reste), valeurs: c.valeurs });
      };
      return {
        periode: await f({ date_macro: "Last Month" }),
        liste: await f({ periodes: ["This Month", "Last Month"], filtre: { periode: "Last Month" } }),
        horsListe: await f({ date_macro: "Julie Martin" }),
        autrePlace: await f({ start_date: "Last Month" }),
        aCote: await f({ date_macro: "Last Month", start_date: "Julie Martin" }),
        dansLaListe: await f({ periodes: ["Last Month", "Julie Martin"] }),
        memeValeurAilleurs: await f({ date_macro: "Last Month", start_date: '"Last Month"' }),
        nomDeServeur: await f({ contact: "Paul Durand" }),
        nomDeServeurRecopie: await f({ contact: "Paul Durand", note: 'rdv avec "Paul Durand" demain' }),
        connu: await f({ prenom: "Camille" }),
        exercice: await f({ fin: "Last Fiscal Year" }),
        nomCoupe: await f({ mots: ["Doris", "Day"] }),
        titreCoupe: await f({ mots: ["Mr", "Day"] }),
        secret: await f({ date_macro: "Last Month", start_date: "mot de passe Tournesol-8841-Brume" }),
        sansSchema: await filtre(m as unknown as VraiMagasin, texteArguments({ date_macro: "Last Month" })),
      };
    });
    expect(verdicts).toEqual({
      periode: "libre",
      liste: "libre",
      horsListe: "personnel",
      autrePlace: "personnel",
      aCote: "personnel",
      dansLaListe: "personnel",
      memeValeurAilleurs: "personnel",
      nomDeServeur: "personnel",
      nomDeServeurRecopie: "personnel",
      connu: "personnel",
      exercice: "libre",
      nomCoupe: "personnel",
      titreCoupe: "personnel",
      secret: "refus",
      sansSchema: "personnel",
    });
  });

  it("une période QuickBooks part seule ; un nom glissé à côté attend l'accord, rien ne part", async () => {
    const { jeton, titulaire } = await inscrire("g1-quickbooks@exemple.fr");
    await brancher(jeton, "quickbooks");
    const nom = await nomModele(titulaire, "QUICKBOOKS_GET_PROFIT_AND_LOSS_REPORT");
    const [seule] = await outil(jeton, nom, { date_macro: "Last Month" });
    expect(seule).toMatchObject({ outil: nom, decision: "lu" });
    expect(await executions()).toEqual([{ outil: "QUICKBOOKS_GET_PROFIT_AND_LOSS_REPORT", args: { date_macro: "Last Month" } }]);
    await viderJournaux();
    const [glisse] = await outil(jeton, nom, { date_macro: "Last Month", start_date: "Julie Martin" });
    expect(glisse).toMatchObject({ outil: nom, decision: "proposer" });
    expect(await executions()).toEqual([]);
  });
});

describe("l'arrivée : un canal Analytics arrive au modèle tel quel, un nom à sa place reste masqué", () => {
  const VISITES = "support-analytics-reporter.tableau-visites-semaine";
  const lancer = (titulaire: string, entree: Json) =>
    dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, VISITES, entree, { parLeTitulaire: true, tapes: Object.keys(entree) })) as Promise<Json>;

  it("« Organic Search » en clair dans la consigne ; « Julie Martin », venu au même endroit, masqué", async () => {
    await regler({ w3: { canalNomme: true } });
    const { jeton, titulaire } = await inscrire("g1-analytics@exemple.fr");
    await brancher(jeton, "google_analytics");
    await lancer(titulaire, { sujet: "Le point", propriete: "123456" });
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await executions()).map((x) => x.outil)).toEqual(["GOOGLE_ANALYTICS_RUN_REPORT"]);
    const recu = (await auModele()).join("\n");
    expect(recu).toContain("1520");
    expect(recu).toContain("Organic Search");
    expect(recu).not.toContain("Julie Martin");
    // Le corps de la requête est du JSON : le rapport, cité dans le texte, y est échappé.
    expect(recu).toContain('{\\"value\\":\\"[PERSONNE_1]\\"}');
  });
});
