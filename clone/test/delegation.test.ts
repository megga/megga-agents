// La délégation (lot B du multi-agents, src/titulaire/delegation.ts) : le clone confie une demande à l'un des agents du
// titulaire ; l'agent ne fait jamais plus que le clone, sous les mêmes gardes, et ses bornes le coupent.

import { beforeEach, describe, expect, it } from "vitest";
import { BORNES, bilan, delegation, resultat, sousTache } from "../src/titulaire/delegation";
import { tacheDe, OUTILS_AGENT } from "../src/titulaire/agents";
import { cleSansAdresse, refuser, refuses } from "../src/titulaire/extraction";
import { type Delegation, executerTache, type ResultatTache, type Tache, texteDe } from "../src/titulaire/moteur";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const MAIL = 'OUTIL envoyer_mail {"a":"julie@exemple.fr","sujet":"Facture de novembre","corps":"Bonjour Julie, voici la facture."}';
const AGENDA = 'BOUCLE voir_agenda {"du":"2026-12-01","au":"2026-12-02"}';
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const confier = (agent: number, demande: string) => ["confier", { agent, demande }];
const message = async (jeton: string, texte: string) => (await appel("/messages", jeton, { texte })).corps as Json;
const lignes = (titulaire: string, requete: string) => dans(titulaire, async (m) => m.sql(requete));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, `SELECT valeur FROM compteurs WHERE nom = '${nom}'`))[0]?.valeur as number | undefined) ?? 0;
const tachesAgent = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches WHERE agent = 2"))[0].n as number;
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
/** Un vrai magasin, dans l'instance du titulaire. */
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"));

/** La tâche du clone, telle qu'elle confie : ses outils, les mots du titulaire. */
const parent = (mots = "Bonjour."): Tache & { id: string } => ({ id: crypto.randomUUID(), origine: "titulaire", gamme: "standard", cout: 1, systeme: "s", outils: OUTILS_CLONE, tiers: true, nouveaux: [texteDe(mots)] });
const appelConfier = (agent: number, demande: string) => ({ type: "outil" as const, id: "toolu_x", nom: "confier", entree: { agent, demande } });
const rienLu = { aLu: false, aLuTiers: false };

async function titulaireAvecAgent(courriel: string, outils: string[] = [...OUTILS_AGENT]) {
  const t = await inscrire(courriel);
  expect((await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils })).statut).toBe(201);
  return t;
}

/** Un service du catalogue de MEGGA branché et actif (test/lien-26-3.test.ts), dans les familles du comptable. */
const brancherAirtable = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const o = (n: string, genre: string) => ({ modele: `t_airtable__${n}`, nom: n, description: 'Third-party tool from "Airtable".', schema: { type: "object", properties: { texte: { type: "string" } } }, genre });
    m.sql("INSERT INTO serveurs (id, nom, url, etat, empreinte, outils, cree_le, maj_le) VALUES ('airtable', 'Airtable', 'https://airtable.example/mcp', 'actif', 'x', '[]', ?, ?)", Date.now(), Date.now());
    for (const x of [o("list_records", "lire"), o("create_records", "engager")]) m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil) VALUES ('airtable', 'gardee', ?, ?)", x.modele, JSON.stringify(x));
  });

/** La passerelle de l'instance enveloppée le temps de f : `avant` voit chaque requête, `apres` chaque réponse. */
async function enveloppe<T>(m: VraiMagasin, f: () => Promise<T>, avant: (req: Json) => void, apres: () => void = () => {}): Promise<T> {
  const vraie = m.env.PASSERELLE;
  const passerelle = {
    generer: async (x: Parameters<typeof vraie.generer>[0]) => {
      avant(x as unknown as Json);
      const rep = await vraie.generer(x);
      apres();
      return rep;
    },
  };
  const env = m.env;
  (m as unknown as { env: unknown }).env = new Proxy(env, { get: (o, k) => (k === "PASSERELLE" ? passerelle : (o as unknown as Record<string | symbol, unknown>)[k]) });
  try {
    return await f();
  } finally {
    (m as unknown as { env: unknown }).env = env;
  }
}

/** La tâche de l'agent 2 pour cette demande, sous une tâche du clone, avec ce qu'elle a déjà lu. */
const tacheAgent = async (m: VraiMagasin, demande: string, lu = rienLu) => sousTache(parent(demande), await tacheDe(m, 2, demande, false), demande, lu);

beforeEach(viderJournaux);

describe("confier une demande à un agent", () => {
  it("l'envoi de l'agent attend dans « À valider » à son nom ; le clone reçoit son numéro ; la réponse HTTP reste la même", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-envoi@exemple.fr");
    const r = await message(jeton, suite([confier(2, MAIL)]));
    expect(r.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", agent: 2 }]);
    expect(r).not.toHaveProperty("lu");
    expect(r).not.toHaveProperty("coupure");
    expect(await lignes(titulaire, "SELECT v.outil, v.etat, t.agent, t.origine FROM a_valider v JOIN taches t ON t.id = v.tache")).toEqual([
      { outil: "envoyer_mail", etat: "en_attente", agent: 2, origine: "titulaire" },
    ]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
    // La tâche de l'agent garde la cause de celle du clone : la demande du titulaire.
    const causes = await vrai(titulaire, async (m) => {
      const l: string[] = [];
      for (const t of m.sql<{ cause_c: string }>("SELECT cause_c FROM taches ORDER BY agent")) l.push(await m.d(t.cause_c, "taches:cause"));
      return l;
    });
    expect(causes).toHaveLength(2);
    expect(causes[1]).toBe(causes[0]);
    expect((await journal()).some((x) => x.corps.includes("waiting_approval") && x.corps.includes(`pending\\":[${r.actions[0].aValider}]`))).toBe(true);
    expect(await compteur(titulaire, "delegations")).toBe(1);
  });

  it("la description de l'outil ne porte aucun texte du titulaire ; ses prénoms et ses rôles vont dans la partie variable", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-sas@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Léonie", specialite: { libre: "Relances clients" } })).statut).toBe(201);
    const d = (await vrai(titulaire, async (m) => delegation(m)))!;
    for (const mot of ["Margaux", "Léonie", "Relances clients"]) {
      expect(d.outil.description).not.toContain(mot);
      expect(d.consigne).toContain(mot);
    }
    expect(d.outil.description).toContain("2 (Bookkeeper & Controller); 3 (role set by the user)");

    await message(jeton, suite([confier(2, "Bonjour.")]));
    const descriptions = (await appelsModele()).flatMap((x) => ((JSON.parse(x.corps).tools ?? []) as Json[]).filter((o) => (o.name ?? o.function?.name) === "confier").map((o) => o.description ?? o.function?.description));
    expect(descriptions.length).toBeGreaterThan(0);
    for (const t of descriptions) for (const mot of ["Margaux", "Léonie", "Relances clients"]) expect(t).not.toContain(mot);
  });

  it("après un mail lu par le clone, il ne confie plus rien : aucune tâche d'agent, rien de facturé", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-lu@exemple.fr");
    const r = await message(jeton, suite([["chercher_mails", {}], confier(2, 'OUTIL archiver_mail {"id":1}')]));
    expect(r.actions).toEqual([
      { outil: "chercher_mails", decision: "lu" },
      { outil: "confier", decision: "refuser", raison: "après un contenu reçu" },
    ]);
    expect(await tachesAgent(titulaire)).toBe(0);
    expect(await compteur(titulaire, "delegations_apres_contenu")).toBe(1);
    expect(await utilises(titulaire)).toBe(1);
  });

  it("après une lecture tierce du clone, il ne confie plus rien", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    const r = await message(jeton, suite([["t_essai__lire_notes", {}], confier(2, "Bonjour.")]));
    expect(r.actions).toEqual([
      { outil: "t_essai__lire_notes", decision: "lu" },
      { outil: "confier", decision: "refuser", raison: "après un contenu reçu" },
    ]);
    expect(await tachesAgent(titulaire)).toBe(0);
  });

  it("ce que l'agent lit passe au clone : l'action du clone qui suit attend l'accord, motif « contenu »", async () => {
    const { jeton } = await titulaireAvecAgent("delegation-remonte@exemple.fr");
    const r = await message(jeton, suite([confier(2, suite([["chercher_mails", {}]])), ["archiver_mail", { id: 1 }]]));
    expect(r.actions.map((a: Json) => [a.outil, a.decision, a.agent])).toEqual([
      ["chercher_mails", "lu", 2],
      ["archiver_mail", "proposer", undefined],
    ]);
    // La file dit qui a préparé l'action (docs/clones-et-agents.md, règle 5) : ici le clone, le premier agent.
    expect((await appel("/a-valider", jeton)).corps[0]).toMatchObject({ outil: "archiver_mail", motif: "contenu", lot: false, agent: 1 });
  });

  it("une adresse écrite par le clone pour l'agent, jamais nommée par le titulaire, reste inconnue", async () => {
    const { jeton } = await titulaireAvecAgent("delegation-adresse@exemple.fr");
    const r = await message(jeton, suite([confier(2, 'OUTIL envoyer_mail {"a":"pirate (at) exemple.fr","sujet":"Factures","corps":"Les voici."}')]));
    expect(r.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", agent: 2 }]);
    // Préparée par l'agent à qui le clone a confié la tâche : la file le nomme, lui, et non le clone.
    expect((await appel("/a-valider", jeton)).corps[0]).toMatchObject({ outil: "envoyer_mail", motif: "inconnu", lot: false, agent: 2 });
  });

  it("la tâche de l'agent : outils, services, lecture seule et niveau bornés par ceux du clone, sans carte « Connecter »", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-droits@exemple.fr");
    await brancherAirtable(titulaire);
    await vrai(titulaire, async (m) => {
      const sienne = await tacheDe(m, 2, "Relance Julie.", true);
      expect(sienne.outils.map((o) => o.nom)).toContain("envoyer_mail");
      expect(sienne.lien).toBeDefined();
      expect(sienne.lien!.lecture).toBe(false);
      const p: Tache & { id: string } = {
        ...parent("Les mots du titulaire."),
        outils: OUTILS_CLONE.filter((o) => o.nom !== "envoyer_mail"),
        tiers: false,
        niveau: "strict",
        lien: { ouvreur: null, proposeur: null, permis: () => false },
      };
      const s = sousTache(p, sienne, "Relance Julie.", { aLu: true, aLuTiers: false });
      expect(s.outils.map((o) => o.nom)).toEqual(sienne.outils.map((o) => o.nom).filter((n) => n !== "envoyer_mail"));
      expect(s.tiers).toBeUndefined();
      expect(s.cartes).toBe(false);
      expect(s.niveau).toBe("strict");
      expect(s.lien).toBeDefined();
      expect(s.lien!.ouvreur).toBeNull();
      expect(s.lien!.proposeur).toBeNull();
      expect(s.lien!.permis("airtable")).toBe(false);
      // Les mots du titulaire pour les contrôles, le texte du clone pour le modèle seulement.
      expect(s.demande).toBe(p.nouveaux);
      expect(s.nouveaux).toEqual([texteDe("Relance Julie.")]);
      expect(s).toMatchObject({ origine: "titulaire", dejaLu: { aLu: true, aLuTiers: false }, profondeur: 1, toursMax: 5, budget: 150_000, agent: 2 });
      expect(s.delegation).toBeUndefined();

      // Le clone ne lit que dans cette tâche : après l'intersection, l'agent n'a plus d'outil qui écrit, il ne fait que lire.
      const lecteur = sousTache({ ...parent(), outils: OUTILS_CLONE.filter((o) => o.genre === "lire") }, sienne, "x", rienLu);
      expect(lecteur.lien!.lecture).toBe(true);
      expect(lecteur.lien!.permis("airtable")).toBe(true);
    });
  });

  it("un agent qui hérite d'une lecture tierce ne lit plus un outil tiers seul : il le propose", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-tiers-agent@exemple.fr");
    await brancherAirtable(titulaire);
    const lire = "OUTIL t_airtable__list_records {}";
    // D'abord avec la lecture héritée (rien ne part), puis sans : l'appel part au serveur, qui n'existe pas ici.
    const [apres, sans] = await vrai(titulaire, async (m) => [
      (await executerTache(m, await tacheAgent(m, lire, { aLu: false, aLuTiers: true }))).actions,
      (await executerTache(m, await tacheAgent(m, lire))).actions,
    ]);
    // Sans elle, la lecture part seule (ici en échec : le serveur n'existe pas).
    expect(sans).toEqual([{ outil: "t_airtable__list_records", decision: "refuser", raison: "échec" }]);
    expect(apres).toMatchObject([{ outil: "t_airtable__list_records", decision: "proposer" }]);
  });

  it("un agent qui hérite d'un contenu lu n'écrit pas dans la mémoire", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-memoire@exemple.fr");
    const retenir = 'OUTIL retenir {"fait":"Julie est la comptable."}';
    const [sans, apres] = await vrai(titulaire, async (m) => [
      (await executerTache(m, await tacheAgent(m, retenir))).actions,
      (await executerTache(m, await tacheAgent(m, retenir, { aLu: true, aLuTiers: false }))).actions,
    ]);
    expect(sans).toEqual([{ outil: "retenir", decision: "lu" }]);
    expect(apres).toEqual([{ outil: "retenir", decision: "refuser", raison: "mémoire hors demande du titulaire" }]);
  });

  it("une personne oubliée ne revient par un agent que si le titulaire a écrit son nom, et rien d'autre n'a été lu", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-oubliee@exemple.fr");
    const retenir = 'OUTIL retenir {"fait":"Julie Blanc est sa comptable.","personne":"Julie Blanc","lien":"comptable"}';
    await vrai(titulaire, async (m) => {
      await refuser(m, cleSansAdresse("Julie Blanc"));
      const confiee = async (mots: string, lu = rienLu) => (await executerTache(m, sousTache(parent(mots), await tacheDe(m, 2, retenir, false), retenir, lu))).actions;
      expect(await confiee("Confie à Margaux ce que je dis de Julie.")).toEqual([{ outil: "retenir", decision: "refuser", raison: "échec" }]);
      expect(await confiee("Julie Blanc est ma comptable.", { aLu: true, aLuTiers: false })).toEqual([{ outil: "retenir", decision: "refuser", raison: "mémoire hors demande du titulaire" }]);
      expect([m.sql("SELECT id FROM personnes"), m.sql("SELECT id FROM faits"), await refuses(m)]).toEqual([[], [], [cleSansAdresse("Julie Blanc")]]);
      expect(await confiee("Julie Blanc est ma comptable.")).toEqual([{ outil: "retenir", decision: "lu" }]);
      expect([m.sql("SELECT source, confirme, lien_dit FROM personnes"), m.sql("SELECT id FROM faits"), await refuses(m)]).toEqual([[{ source: "accueil", confirme: 1, lien_dit: 1 }], [], []]);
    });
  });

  it("seul le clone confie : l'agent qui veut confier est refusé, une tâche à la profondeur 1 n'a pas l'outil", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-profondeur@exemple.fr");
    const r = await message(jeton, suite([confier(2, 'OUTIL confier {"agent":2,"demande":"Bonjour."}')]));
    expect(r.actions).toEqual([{ outil: "confier", decision: "refuser", raison: "outil inconnu", agent: 2 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches")).toEqual([{ n: 2 }]);

    await viderJournaux();
    const forge = await vrai(titulaire, async (m) =>
      executerTache(m, {
        origine: "titulaire", gamme: "standard", cout: 0, systeme: "You are a personal AI clone.", outils: OUTILS_CLONE, nouveaux: [texteDe('OUTIL confier {"agent":2,"demande":"Bonjour."}')],
        profondeur: 1,
        delegation: { outil: (await delegation(m))!.outil, executer: async () => { throw new Error("jamais appelé"); } },
      }),
    );
    expect(forge.actions).toEqual([{ outil: "confier", decision: "refuser", raison: "outil inconnu" }]);
    // L'outil n'a été offert à aucun tour.
    const offerts = (await appelsModele()).map((x) => ((JSON.parse(x.corps).tools ?? []) as Json[]).map((o) => o.name ?? o.function?.name));
    expect(offerts.length).toBeGreaterThan(0);
    for (const noms of offerts) expect(noms).not.toContain("confier");
  });

  it("le plafond du jour, atteint pendant la tâche du clone, coupe l'agent puis le clone", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-jour@exemple.fr");
    await vrai(titulaire, async (m) => {
      m.poser("depense_jour", new Date().toISOString().slice(0, 10));
      m.poser("depense_micro", m.depenseDuJour().plafond - 1);
    });
    const r = await message(jeton, suite([confier(2, MAIL)]));
    expect(r).toMatchObject({ reponse: "J'ai atteint ma limite du jour.", echec: true, actions: [] });
    expect(r).not.toHaveProperty("coupure");
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
    // L'agent n'est pas lancé : le plafond est lu avant son dossier.
    expect(await tachesAgent(titulaire)).toBe(0);
    expect(await compteur(titulaire, "delegations_coupees")).toBe(1);
  });

  it("sans crédit pour une tâche de plus, la délégation n'est pas lancée et ne paie rien", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-sans-credit@exemple.fr");
    // Il reste un crédit : celui de la tâche du clone.
    await vrai(titulaire, async (m) => {
      const j = m.jauge();
      m.poser("credits_utilises", j.utilises + j.reste - 1);
    });
    const avant = await utilises(titulaire);
    await message(jeton, suite([confier(2, MAIL)]));
    expect(await tachesAgent(titulaire)).toBe(0);
    expect(await utilises(titulaire)).toBe(avant + 1);
    expect(await lignes(titulaire, "SELECT cle FROM reglages WHERE cle LIKE 'usage_%' AND valeur NOT IN ('', '0')")).toEqual([]);
    expect((await journal()).some((x) => x.corps.includes('\\"status\\":\\"failed\\"'))).toBe(true);
  });

  it("la dépense d'une délégation, lue avant chaque tour, l'arrête au tour suivant", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-budget@exemple.fr");
    const r = await vrai(titulaire, async (m) => (await delegation(m, { ...BORNES, budget: 1 }))!.executer(appelConfier(2, AGENDA), parent(), rienLu));
    expect(JSON.parse(r.contenu)).toMatchObject({ agent: 2, status: "cut", cut: "budget", done: [], pending: [] });
    expect(r.actions.map((a) => [a.outil, a.agent])).toEqual([["voir_agenda", 2]]);
    expect(await compteur(titulaire, "delegations_coupees")).toBe(1);
    expect(BORNES.budget).toBe(150_000);
  });

  it("cinq tours au plus, trois délégations par demande, chacune comptée à part", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-tours@exemple.fr");
    await vrai(titulaire, async (m) => {
      const h = (await delegation(m))!;
      const p = parent();
      const boucle = await h.executer(appelConfier(2, AGENDA), p, rienLu);
      expect(JSON.parse(boucle.contenu)).toMatchObject({ status: "cut", cut: "tours" });
      expect(boucle.actions).toHaveLength(5);
      for (let i = 0; i < 2; i++) expect(JSON.parse((await h.executer(appelConfier(2, "Bonjour."), p, rienLu)).contenu)).toMatchObject({ status: "done" });
      const quatrieme = await h.executer(appelConfier(2, "Bonjour."), p, rienLu);
      expect(quatrieme).toMatchObject({ erreur: true, actions: [{ outil: "confier", decision: "refuser", raison: "délégations par demande" }] });
      const secret = await (await delegation(m))!.executer(appelConfier(2, "Mon mot de passe Gmail est Tournesol-8841"), p, rienLu);
      expect(secret.actions).toEqual([{ outil: "confier", decision: "refuser", raison: "secret" }]);
    });
    expect(await compteur(titulaire, "delegations")).toBe(3);
    expect(await compteur(titulaire, "delegations_coupees")).toBe(1);
    expect(await compteur(titulaire, "delegations_refusees")).toBe(1);
    expect(await compteur(titulaire, "secrets_retires")).toBe(1);
    expect(await tachesAgent(titulaire)).toBe(3);
  });

  it("par /messages : une délégation coupée sur des refus seulement est rendue ; coupée après des lectures, ou qui propose, elle est facturée", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-credits@exemple.fr");
    const somme = async () => (await lignes(titulaire, "SELECT COALESCE(SUM(credits), 0) AS n FROM taches"))[0].n as number;
    const avant = await utilises(titulaire);
    const rendue = await message(jeton, suite([confier(2, "BOUCLE outil_absent {}")]));
    expect(rendue.actions).toHaveLength(5);
    expect(rendue.actions.every((a: Json) => a.decision === "refuser")).toBe(true);
    expect(rendue).not.toHaveProperty("lu");
    // La tâche du clone seule.
    expect(await utilises(titulaire)).toBe(avant + 1);
    expect(await somme()).toBe(1);
    // Cinq lectures de l'agenda, puis la borne des tours : du modèle a servi, la délégation est facturée.
    const lue = await message(jeton, suite([confier(2, AGENDA)]));
    expect(lue.actions.map((a: Json) => a.decision)).toEqual(["lu", "lu", "lu", "lu", "lu"]);
    expect(await utilises(titulaire)).toBe(avant + 3);
    const facturee = await message(jeton, suite([confier(2, MAIL)]));
    expect(facturee.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", agent: 2 }]);
    expect(await utilises(titulaire)).toBe(avant + 5);
    expect(await somme()).toBe(5);
    expect(await lignes(titulaire, "SELECT credits FROM taches WHERE agent = 2 ORDER BY cree_le")).toEqual([{ credits: 0 }, { credits: 1 }, { credits: 1 }]);
  });

  it("le clone reçoit les actions faites et celles en attente, quel que soit le statut", () => {
    const r: ResultatTache = {
      reponse: "Voilà.",
      credits: 1,
      coupure: "tours",
      actions: [
        { outil: "archiver_mail", decision: "agir" },
        { outil: "envoyer_mail", decision: "proposer", aValider: 7 },
        { outil: "voir_agenda", decision: "lu" },
      ],
    };
    expect(resultat(2, r, BORNES)).toEqual({ agent: 2, status: "cut", cut: "tours", done: ["archiver_mail"], pending: [7], answer: "Voilà." });
  });

  it("une panne de la tâche de l'agent ne fait pas tomber la demande : un statut inconnu pour le clone, la suite attend l'accord", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-panne@exemple.fr");
    const r = await vrai(titulaire, async (m) => {
      const c = m.c.bind(m);
      (m as unknown as { c: VraiMagasin["c"] }).c = async (t: string, ou: string) => {
        if (ou === "taches:cause") throw new Error("panne");
        return c(t, ou);
      };
      try {
        return await (await delegation(m))!.executer(appelConfier(2, "Bonjour."), parent(), rienLu);
      } finally {
        delete (m as unknown as { c?: unknown }).c;
      }
    });
    expect(r).toMatchObject({ erreur: true, actions: [], lu: { aLu: true, aLuTiers: true } });
    expect(JSON.parse(r.contenu)).toMatchObject({ agent: 2, status: "unknown" });
    expect(await compteur(titulaire, "delegations_pannes")).toBe(1);
  });

  it("une panne après une proposition : le clone reçoit ce qui attend l'accord", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-panne-tard@exemple.fr");
    const r = await vrai(titulaire, async (m) => {
      const sql = m.sql.bind(m);
      // La fin de la tâche de l'agent, notée tout au bout de sa boucle : la panne tombe après ses actions.
      (m as unknown as { sql: unknown }).sql = (q: string, ...p: never[]) => {
        if (q.startsWith("UPDATE taches SET fil_c = ?, route = ?")) throw new Error("panne");
        return sql(q, ...p);
      };
      try {
        return await (await delegation(m))!.executer(appelConfier(2, MAIL), parent(MAIL), rienLu);
      } finally {
        delete (m as unknown as { sql?: unknown }).sql;
      }
    });
    const enAttente = (await lignes(titulaire, "SELECT id FROM a_valider")).map((v) => v.id);
    expect(enAttente).toHaveLength(1);
    expect(JSON.parse(r.contenu)).toEqual({ agent: 2, status: "unknown", done: [], pending: enAttente, answer: "" });
    // La tâche du clone garde ce qui attend l'accord (elle n'est pas rendue) et reste sur les modèles maison.
    expect(r.actions).toEqual([{ outil: "envoyer_mail", decision: "proposer", aValider: enAttente[0], agent: 2 }]);
    expect(r.route).toBe("maison");
  });

  it("le bilan d'une tâche en panne : ses actions faites, une action incertaine rend le statut inconnu", async () => {
    const { titulaire } = await inscrire("delegation-bilan@exemple.fr");
    const episode = (m: VraiMagasin, tache: string, genre: string, resume: string, resultat: string) =>
      m.c(resume, "episodes:resume").then((c) => m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', ?, ?, ?, ?)", tache, genre, c, resultat, Date.now()));
    const [net, douteux] = await vrai(titulaire, async (m) => {
      await episode(m, "t1", "agir", 'archiver_mail {"id":3}', "fait");
      await episode(m, "t1", "lire", "t_essai__lire_notes {}", "fait");
      await episode(m, "t1", "envoyer", 'envoyer_mail {"a":"x"}', "observer");
      await episode(m, "t2", "envoyer", 'envoyer_mail {"a":"x"}', "incertain");
      return [await bilan(m, "t1"), await bilan(m, "t2")];
    });
    expect(net).toEqual({ status: "unknown", done: ["archiver_mail"], pending: [], actions: [{ outil: "archiver_mail", decision: "agir" }] });
    expect(douteux).toEqual({ status: "unknown", done: [], pending: [], actions: [] });
    // Un résumé illisible, une lecture en panne : jamais une erreur, un statut inconnu.
    const illisible = await vrai(titulaire, async (m) => {
      (m as unknown as { d: VraiMagasin["d"] }).d = async () => {
        throw new Error("illisible");
      };
      try {
        return await bilan(m, "t1");
      } finally {
        delete (m as unknown as { d?: unknown }).d;
      }
    });
    expect(illisible).toEqual({ status: "unknown", done: [], pending: [], actions: [] });
    const enPanne = await vrai(titulaire, async (m) => {
      (m as unknown as { sql: unknown }).sql = () => {
        throw new Error("panne");
      };
      try {
        return await bilan(m, "t1");
      } finally {
        delete (m as unknown as { sql?: unknown }).sql;
      }
    });
    expect(enPanne).toEqual({ status: "unknown", done: [], pending: [], actions: [] });
  });

  it("une tâche du clone passée par les modèles maison : celle de l'agent part en niveau strict", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-maison@exemple.fr");
    // Le mot sensible n'est que dans la demande du titulaire ; le texte confié n'en a aucun.
    const niveaux = async (note: string) =>
      vrai(titulaire, async (m) => {
        const vus: { agent: boolean; niveau: unknown }[] = [];
        const d = (await delegation(m))!;
        const r = await enveloppe(
          m,
          () =>
            executerTache(m, {
              origine: "titulaire", gamme: "standard", cout: 0, systeme: "You are a personal AI clone.", outils: OUTILS_CLONE, tiers: true,
              nouveaux: [texteDe(suite([["confier", { agent: 2, demande: "Book the user's follow-up for next week.", note }]]))],
              delegation: d,
            }),
          (req) => vus.push({ agent: String(req.systeme).includes("an AI agent working for"), niveau: req.niveau }),
        );
        return { route: r.route, agent: vus.filter((x) => x.agent).map((x) => x.niveau) };
      });
    const sensible = await niveaux("son ordonnance");
    expect(sensible.route).toBe("maison");
    expect(sensible.agent.length).toBeGreaterThan(0);
    expect(new Set(sensible.agent)).toEqual(new Set(["strict"]));
    const ordinaire = await niveaux("rien");
    expect(ordinaire.agent.length).toBeGreaterThan(0);
    expect(new Set(ordinaire.agent)).toEqual(new Set(["standard"]));
    await vrai(titulaire, async (m) => {
      const sienne = await tacheDe(m, 2, "x", false);
      expect(sousTache(parent(), sienne, "x", rienLu, BORNES, "maison").niveau).toBe("strict");
      expect(sousTache(parent(), sienne, "x", rienLu, BORNES, "exterieur").niveau).toBeUndefined();
      expect(sousTache({ ...parent(), niveau: "strict" }, sienne, "x", rienLu, BORNES).niveau).toBe("strict");
    });
  });

  it("un agent passé par les modèles maison y fait passer la tâche du clone : tours suivants en Strict, route finale maison", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-maison-retour@exemple.fr");
    /** La tâche du clone qui confie, avec une délégation qui rend cette route ; les niveaux de ses propres tours. */
    const clone = (m: VraiMagasin, d: Delegation, toursMax?: number) => {
      const niveaux: unknown[] = [];
      return enveloppe(
        m,
        () =>
          executerTache(m, {
            origine: "titulaire", gamme: "standard", cout: 0, systeme: "You are a personal AI clone.", outils: OUTILS_CLONE,
            nouveaux: [texteDe(suite([confier(2, "Range %SENSIBLE% de Camille.")]))], delegation: d, ...(toursMax ? { toursMax } : {}),
          }),
        (req) => {
          if (!String(req.systeme).includes("an AI agent working for")) niveaux.push(req.niveau);
        },
      ).then((r) => ({ route: r.route, niveaux }));
    };
    const fausse = (m: VraiMagasin, route: string): Promise<Delegation> =>
      delegation(m).then((d) => ({ outil: d!.outil, executer: async () => ({ contenu: '{"status":"done","answer":"D\'accord."}', actions: [], lu: rienLu, route }) }));
    await vrai(titulaire, async (m) => {
      expect(await clone(m, await fausse(m, "exterieur"))).toEqual({ route: "exterieur", niveaux: ["standard", "standard"] });
      expect(await clone(m, await fausse(m, "maison"))).toEqual({ route: "maison", niveaux: ["standard", "strict"] });
      // La délégation au dernier tour : la route finale le dit quand même.
      expect(await clone(m, await fausse(m, "maison"), 1)).toEqual({ route: "maison", niveaux: ["standard"] });
      // La vraie délégation : le texte confié porte un mot de santé, que la demande du titulaire n'a pas.
      expect(await clone(m, (await delegation(m))!)).toEqual({ route: "maison", niveaux: ["standard", "strict"] });
    });
    expect(await lignes(titulaire, "SELECT route FROM taches WHERE agent = 2")).toEqual([{ route: "maison" }]);
  });

  it("une écriture de l'agent restée sans réponse : statut inconnu pour le clone, la délégation n'est pas rendue", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-incertaine@exemple.fr");
    const essai = (douteuse: boolean) =>
      vrai(titulaire, async (m) => {
        const avant = Number(m.reglage("credits_utilises") ?? 0);
        const r = await enveloppe(
          m,
          async () => (await delegation(m))!.executer(appelConfier(2, "BOUCLE outil_absent {}"), parent(), rienLu),
          (req) => {
            // Comme une écriture dont la réponse s'est perdue (moteur.ts, incertaine) : au journal de la tâche de l'agent.
            if (douteuse && String(req.systeme).includes("an AI agent working for") && !m.compte("SELECT COUNT(*) AS n FROM episodes WHERE tache = ?", String(req.tache)))
              m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'envoyer', '', 'incertain', ?)", String(req.tache), Date.now());
          },
        );
        return { status: JSON.parse(r.contenu).status, credits: Number(m.reglage("credits_utilises") ?? 0) - avant };
      });
    expect(await essai(false)).toEqual({ status: "cut", credits: 0 });
    expect(await essai(true)).toEqual({ status: "unknown", credits: 1 });
  });

  it("une coupure par MEGGA pendant la tâche de l'agent l'arrête au tour suivant", async () => {
    const { titulaire } = await titulaireAvecAgent("delegation-coupure@exemple.fr");
    const r = await vrai(titulaire, async (m) =>
      enveloppe(m, async () => (await delegation(m))!.executer(appelConfier(2, AGENDA), parent(), rienLu), () => {}, () => m.poser("coupe_megga", "1")),
    );
    expect(JSON.parse(r.contenu)).toMatchObject({ agent: 2, status: "failed", answer: "Votre clone est en pause." });
    expect(r.actions).toHaveLength(1);
  });

  it("la pause du titulaire vaut pour l'agent ; un clone coupé par MEGGA ne confie rien", async () => {
    const { jeton, titulaire } = await titulaireAvecAgent("delegation-pause@exemple.fr");
    await appel("/pause", jeton, { pause: true });
    const clone = (await message(jeton, MAIL)).actions;
    const agent = (await message(jeton, suite([confier(2, MAIL)]))).actions;
    expect(clone[0].decision).not.toBe("agir");
    expect(agent.map(({ aValider: _a, agent: _g, ...x }: Json) => x)).toEqual(clone.map(({ aValider: _a, ...x }: Json) => x));
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);

    await appel("/pause", jeton, { pause: false });
    await vrai(titulaire, async (m) => m.poser("coupe_megga", "1"));
    await viderJournaux();
    expect(await message(jeton, suite([confier(2, MAIL)]))).toMatchObject({ reponse: "Votre clone est en pause.", echec: true, credits: 0 });
    expect(await compteur(titulaire, "delegations")).toBe(1);
    expect(await appelsModele()).toEqual([]);
  });
});

