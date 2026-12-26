// Les délais courent pendant la pause d'un agent (lot M1 de la barre, choix de Julien du 22.12.2026) : une proposition échoit
// 48 heures après sa naissance, son agent actif, en pause ou archivé (validation.ts, instance.ts) ; la reprise qui l'attend
// garde son échéance, le maximum de ce qu'elle attend (reprise.ts, figer) ; une reprise prête que la pause tient est abandonnée
// sept jours après (agents.ts, tenir ; les workflows : agents-etat-workflows.test.ts). Un message refusé avant le premier appel
// du modèle ne lève pas la pause (moteur.ts, boucle).

import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as reprise from "../src/titulaire/reprise";
import { expirerEchues, LOT_APRES } from "../src/titulaire/validation";
import { appel, dans, inscrire, jouer, journal, passer, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const HEURE = 3600_000;
const JOUR = 24 * HEURE;
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const etat = (jeton: string, id: number, corps: unknown) => appel(`/agents/${id}/etat`, jeton, corps, "PUT");
/** L'alarme de l'instance, avec ce qui est dû. */
const alarme = async (titulaire: string) => runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
/** La purge de la nuit (la consolidation la lance). */
const nuit = (titulaire: string) => vrai(titulaire, async (m) => reprise.purger(m));
const tours = async () => (await journal()).filter((x) => (x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")) && (JSON.parse(x.corps).tools ?? []).length > 0);

/** Un titulaire et un agent à spécialité libre (l'agent 2), avec tous les outils du clone. */
async function avecAgent(courriel: string) {
  const t = await inscrire(courriel);
  const r = await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { libre: "Assistante administrative" }, outils: [...OUTILS_AGENT] });
  expect(r.statut).toBe(201);
  return { ...t, agent: r.corps.id as number };
}

/** La retenue du faux fournisseur (test/faux-modeles.js) : les requêtes de modèle qui portent tous ces mots attendent. */
const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
const retenir = (...mots: string[]) => retenue({ mots, remettre: true });
const relacher = () => retenue({ mot: null });
async function attendreRetenue(): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if (((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues >= 1) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("aucune requête retenue");
}
/** Une demande au clone lancée sans l'attendre. */
const lancer = (jeton: string, texte: string) =>
  SELF.fetch("https://clone.megga.ai/messages", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
    body: JSON.stringify({ texte }),
  }).then(async (r) => ({ statut: r.status, corps: (await r.json()) as Json }));

const mail = (sujet: string) => ["envoyer_mail", { a: "paul (at) ailleurs.fr", sujet, corps: "Bonjour Paul." }];
const Q1 = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
const proposition = async (titulaire: string, id: number) => (await lignes(titulaire, "SELECT etat, cree_le, expire_le FROM a_valider WHERE id = ?", id))[0];
const oui = (jeton: string, id: number) => appel(`/a-valider/${id}`, jeton, { decision: "oui" });
/** L'état et l'échéance de la reprise de la demande du clone (ou de cet agent). */
const repriseDe = async (titulaire: string, agent: number | null = null) =>
  (await lignes(titulaire, "SELECT r.tache, r.etat, r.expire_le FROM reprises r JOIN taches t ON t.id = r.tache WHERE t.agent IS ? AND t.trace = t.id", agent))[0];

const REPOS = [
  ["en pause", { pause: true }, { pause: false }],
  ["archivé", { archive: true }, { archive: false }],
] as const;

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("une proposition échoit 48 heures après sa naissance, son agent au repos ou non", () => {
  /** Un agent et le mail qu'il propose : la proposition, et la reprise de sa demande, qui l'attend. */
  async function propose(courriel: string) {
    const t = await avecAgent(courriel);
    const r = (await appel(`/agents/${t.agent}/messages`, t.jeton, { texte: suite([mail("Relance")]) })).corps as Json;
    const id = r.actions[0].aValider as number;
    const v = await proposition(t.titulaire, id);
    expect(v.expire_le - v.cree_le).toBe(48 * HEURE);
    return { ...t, id, expire: v.expire_le as number };
  }
  const echeance = (titulaire: string, id: number) => lignes(titulaire, "SELECT quand FROM echeances WHERE genre = 'expiration' AND json_extract(donnees, '$.id') = ?", id);

  for (const [nom, repos, reprendre] of REPOS)
    for (const voie of ["son alarme", "expirerEchues"] as const)
      it(`l'agent ${nom}, par ${voie} : à 47 heures elle attend, à 49 elle est échue et au journal ; repris, le « oui » ne passe pas`, async () => {
        const { jeton, titulaire, agent, id } = await propose(`delai-48-${nom === "archivé" ? "archive" : "pause"}-${voie === "son alarme" ? "alarme" : "echues"}@exemple.fr`);
        await etat(jeton, agent, repos);
        const passe = async () => (voie === "son alarme" ? alarme(titulaire) : vrai(titulaire, (m) => expirerEchues(m)));
        await passer(titulaire, 47 * HEURE);
        await passe();
        expect((await proposition(titulaire, id)).etat).toBe("en_attente");
        await passer(titulaire, 2 * HEURE);
        await passe();
        expect((await proposition(titulaire, id)).etat).toBe("expire");
        expect(((await appel("/journal", jeton)).corps as Json[]).map((e) => e.resultat)).toEqual(["expire"]);
        await etat(jeton, agent, reprendre);
        expect(await oui(jeton, id)).toMatchObject({ statut: 400, corps: { erreur: "proposition introuvable ou déjà traitée" } });
        expect((await proposition(titulaire, id)).etat).toBe("expire");
        expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
      });

  it("échue pendant la pause, sans que l'alarme soit passée : l'agent repris, le « oui » la dit déjà expirée", async () => {
    const { jeton, titulaire, agent, id } = await propose("delai-48-sans-alarme@exemple.fr");
    await etat(jeton, agent, { pause: true });
    await passer(titulaire, 49 * HEURE);
    await etat(jeton, agent, { pause: false });
    expect(await oui(jeton, id)).toMatchObject({ statut: 400, corps: { erreur: "proposition déjà expirée" } });
    expect((await proposition(titulaire, id)).etat).toBe("expire");
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
  });

  for (const [nom, repos, reprendre] of REPOS)
    it(`l'agent ${nom} puis repris avant 48 heures : la même échéance qu'au départ, pour elle et pour la reprise qui l'attend ; le « oui » passe et la relance`, async () => {
      const { jeton, titulaire, agent, id, expire } = await propose(`delai-reprise-${nom === "archivé" ? "archive" : "pause"}@exemple.fr`);
      const meme = async (passe: number) => {
        expect(await proposition(titulaire, id)).toMatchObject({ etat: "en_attente", expire_le: expire - passe });
        expect(await echeance(titulaire, id)).toEqual([{ quand: expire - passe }]);
        expect(await repriseDe(titulaire, agent)).toMatchObject({ etat: "attend", expire_le: expire - passe });
        const lue = ((await appel("/a-valider", jeton)).corps as Json[]).find((v) => v.id === id);
        expect(lue?.expire).toBe(new Date(expire - passe).toISOString());
      };
      await meme(0);
      await etat(jeton, agent, repos);
      await meme(0);
      await passer(titulaire, 40 * HEURE);
      await nuit(titulaire);
      await etat(jeton, agent, reprendre);
      await meme(40 * HEURE);
      expect((await oui(jeton, id)).statut).toBe(200);
      expect((await proposition(titulaire, id)).etat).toBe("valide");
      expect((await repriseDe(titulaire, agent)).etat).toBe("prete");
      await alarme(titulaire);
      expect((await repriseDe(titulaire, agent)).etat).toBe("faite");
    });
});

describe("la reprise du clone qui attend sa proposition et celle d'un agent mis en pause", () => {
  // La première proposition naît cinq heures avant l'autre : l'une échoit, l'autre est encore valable.
  for (const premiere of ["de l'agent", "du clone"] as const)
    it(`la proposition ${premiere} échue pendant la pause, l'autre encore valable : la nuit n'abandonne pas la reprise, et le « oui » la relance`, async () => {
      const agentDAbord = premiere === "de l'agent";
      const { jeton, titulaire, agent } = await avecAgent(`delai-mixte-${agentDAbord ? "agent" : "clone"}@exemple.fr`);
      const confier = ["confier", { agent, demande: suite([mail("Devis de Paul")]) }];
      // Cinq heures passent entre les deux propositions (le tour qui suit la première est retenu).
      await retenir("zz-mixte", agentDAbord ? 'waiting_approval\\"' : "Not done yet: waiting in the user");
      const p = lancer(jeton, suite(agentDAbord ? [confier, mail("zz-mixte")] : [mail("zz-mixte"), confier]));
      await attendreRetenue();
      await passer(titulaire, 5 * HEURE);
      await relacher();
      expect((await p).statut).toBe(200);
      const props = await lignes(titulaire, "SELECT v.id, t.agent, v.expire_le FROM a_valider v JOIN taches t ON t.id = v.tache ORDER BY v.id");
      expect(props.map((x) => x.agent)).toEqual(agentDAbord ? [agent, null] : [null, agent]);
      const [vieille, jeune] = props;
      expect(jeune.expire_le - vieille.expire_le).toBeGreaterThanOrEqual(5 * HEURE);
      // Figée : la dernière des deux échéances.
      expect(await repriseDe(titulaire)).toMatchObject({ etat: "attend", expire_le: jeune.expire_le });

      await passer(titulaire, 10 * HEURE);
      await etat(jeton, agent, { pause: true });
      expect((await repriseDe(titulaire)).expire_le).toBe(jeune.expire_le - 10 * HEURE);
      // Cinquante heures après la première, quarante-cinq après l'autre.
      await passer(titulaire, 35 * HEURE);
      await alarme(titulaire);
      await nuit(titulaire);
      expect((await proposition(titulaire, vieille.id)).etat).toBe("expire");
      expect((await proposition(titulaire, jeune.id)).etat).toBe("en_attente");
      expect((await repriseDe(titulaire)).etat).toBe("attend");
      await etat(jeton, agent, { pause: false });
      await passer(titulaire, 2 * HEURE);
      await nuit(titulaire);
      expect(await repriseDe(titulaire)).toMatchObject({ etat: "attend", expire_le: jeune.expire_le - 47 * HEURE });
      expect((await oui(jeton, jeune.id)).statut).toBe(200);
      expect((await repriseDe(titulaire)).etat).toBe("prete");
      await alarme(titulaire);
      expect((await repriseDe(titulaire)).etat).toBe("faite");
    });

  it("les deux échues pendant la pause : la reprise est abandonnée, rien ne repart à la reprise de l'agent", async () => {
    const { jeton, titulaire, agent } = await avecAgent("delai-mixte-echues@exemple.fr");
    expect((await lancer(jeton, suite([["confier", { agent, demande: suite([mail("Devis de Paul")]) }], mail("Du clone")]))).statut).toBe(200);
    expect((await repriseDe(titulaire)).etat).toBe("attend");
    await etat(jeton, agent, { pause: true });
    await viderJournaux();
    await passer(titulaire, 49 * HEURE);
    await alarme(titulaire);
    expect(await lignes(titulaire, "SELECT DISTINCT etat FROM a_valider")).toEqual([{ etat: "expire" }]);
    expect((await repriseDe(titulaire)).etat).toBe("abandonnee");
    await etat(jeton, agent, { pause: false });
    await alarme(titulaire);
    expect((await repriseDe(titulaire)).etat).toBe("abandonnee");
    expect(await tours()).toEqual([]);
  });
});

describe("une reprise prête tenue par la pause de son agent : sept jours au plus", () => {
  const tenues = (titulaire: string) => lignes(titulaire, "SELECT quand, json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'reprise'");
  /** Une question choisie, puis l'agent mis au repos avant l'alarme, qui tient la reprise. */
  async function tenue(courriel: string, repos: Json = { pause: true }) {
    const t = await avecAgent(courriel);
    expect((await appel(`/agents/${t.agent}/messages`, t.jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
    const { tache } = await repriseDe(t.titulaire, t.agent);
    expect((await appel("/taches/choisir", t.jeton, { tache, option: 1, rang: 0 })).statut).toBe(200);
    await etat(t.jeton, t.agent, repos);
    await viderJournaux();
    await alarme(t.titulaire);
    // La ligne et l'échéance disent la même fin.
    const [e] = await tenues(t.titulaire);
    expect(e.repos).toBe(t.agent);
    expect(e.quand).toBeGreaterThan(Date.now() + 7 * JOUR - 60_000);
    expect(await repriseDe(t.titulaire, t.agent)).toMatchObject({ etat: "prete", expire_le: e.quand });
    return { ...t, tache: tache as string, fin: e.quand as number };
  }

  for (const [nom, repos, reprendre] of REPOS)
    it(`l'agent ${nom} : six jours après, la nuit passée, elle attend toujours ; repris, elle repart`, async () => {
      const { jeton, titulaire, agent, fin } = await tenue(`delai-six-${nom === "archivé" ? "archive" : "pause"}@exemple.fr`, repos);
      await passer(titulaire, 6 * JOUR);
      await alarme(titulaire);
      await nuit(titulaire);
      expect(await tenues(titulaire)).toEqual([{ quand: fin - 6 * JOUR, repos: agent }]);
      expect((await repriseDe(titulaire, agent)).etat).toBe("prete");
      expect(await tours()).toEqual([]);
      await etat(jeton, agent, reprendre);
      await alarme(titulaire);
      expect((await repriseDe(titulaire, agent)).etat).toBe("faite");
      expect(await tours()).not.toEqual([]);
    });

  for (const [i, voie] of ["la nuit passée", "ni la nuit ni l'alarme passées", "l'alarme de la fin de sa tenue passée"].entries())
    it(`huit jours après, ${voie} : abandonnée ; repris, elle ne repart pas, rien ne part`, async () => {
      const { jeton, titulaire, agent } = await tenue(`delai-huit-${i}@exemple.fr`);
      await passer(titulaire, 8 * JOUR);
      if (voie === "la nuit passée") await nuit(titulaire);
      else if (voie.startsWith("l'alarme")) await alarme(titulaire);
      expect((await repriseDe(titulaire, agent)).etat).toBe(voie.startsWith("ni") ? "prete" : "abandonnee");
      await etat(jeton, agent, { pause: false });
      await alarme(titulaire);
      expect((await repriseDe(titulaire, agent)).etat).toBe("abandonnee");
      expect(await tours()).toEqual([]);
      expect(await tenues(titulaire)).toEqual([]);
    });

  it("l'alarme de la fin de sa tenue, l'agent encore en pause : abandonnée, jamais tenue de nouveau, aucune échéance ne reste", async () => {
    const { titulaire, agent } = await tenue("delai-fin@exemple.fr");
    await passer(titulaire, 7 * JOUR);
    await alarme(titulaire);
    expect((await repriseDe(titulaire, agent)).etat).toBe("abandonnee");
    expect(await tenues(titulaire)).toEqual([]);
  });

  it("repris juste avant la fin de sa tenue, la file occupée : la nuit ne l'abandonne pas, elle repart", async () => {
    const { jeton, titulaire, agent } = await tenue("delai-juste@exemple.fr");
    await passer(titulaire, 7 * JOUR - HEURE);
    await etat(jeton, agent, { pause: false });
    await passer(titulaire, 2 * HEURE);
    await nuit(titulaire);
    await alarme(titulaire);
    expect((await repriseDe(titulaire, agent)).etat).toBe("faite");
  });

  it("une pause retombée avant l'alarme : tenue de nouveau à son passage, puis elle repart", async () => {
    const { jeton, titulaire, agent } = await tenue("delai-retombee@exemple.fr");
    await passer(titulaire, 3 * JOUR);
    await etat(jeton, agent, { pause: false });
    await etat(jeton, agent, { pause: true });
    await alarme(titulaire);
    const [e, ...autres] = await tenues(titulaire);
    expect(autres).toEqual([]);
    expect(e.repos).toBe(agent);
    expect(await repriseDe(titulaire, agent)).toMatchObject({ etat: "prete", expire_le: e.quand });
    expect(await tours()).toEqual([]);
    await etat(jeton, agent, { pause: false });
    await alarme(titulaire);
    expect((await repriseDe(titulaire, agent)).etat).toBe("faite");
  });

  /** Ce qui refuse un message avant son premier appel du modèle, la réponse que le titulaire lit, et ce qui le lève. */
  const REFUS: [string, string, Json, (titulaire: string) => Promise<unknown>, (titulaire: string) => Promise<unknown>][] = [
    [
      "le clone coupé par MEGGA", "coupe", { reponse: "Votre clone est en pause.", actions: [], credits: 0, echec: true },
      (t) => lignes(t, "INSERT INTO reglages (cle, valeur) VALUES ('coupe_megga', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'"),
      (t) => lignes(t, "DELETE FROM reglages WHERE cle = 'coupe_megga'"),
    ],
    [
      "la limite du jour atteinte", "jour", { reponse: "J'ai atteint ma limite du jour.", actions: [], credits: 0, echec: true },
      (t) => vrai(t, async (m) => m.depenser(m.depenseDuJour().plafond)),
      (t) => vrai(t, async (m) => m.poser("depense_micro", 0)),
    ],
    [
      "la jauge du mois vide", "jauge",
      { reponse: "Votre jauge de crédits du mois est vide. Vous pouvez recharger 100 crédits, ou passer à l'offre supérieure.", actions: [], credits: 0, echec: true },
      (t) => vrai(t, async (m) => m.poser("credits_utilises", m.jauge().utilises + m.jauge().reste)),
      (t) => vrai(t, async (m) => m.poser("credits_utilises", 0)),
    ],
  ];
  for (const [nom, cle, corps, poser, lever] of REFUS)
    it(`${nom} : le message a sa réponse, l'agent reste en pause et sa reprise tenue ; le message suivant la lève`, async () => {
      const { jeton, titulaire, agent, fin } = await tenue(`delai-refus-${cle}@exemple.fr`);
      await poser(titulaire);
      const r = await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." });
      expect(r.statut).toBe(200);
      expect(r.corps).toEqual(expect.objectContaining(corps));
      expect(await lignes(titulaire, "SELECT pause FROM agents WHERE id = ?", agent)).toEqual([{ pause: 1 }]);
      expect(await tenues(titulaire)).toEqual([{ quand: fin, repos: agent }]);
      expect(await tours()).toEqual([]);
      await lever(titulaire);
      expect((await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." })).statut).toBe(200);
      expect(await lignes(titulaire, "SELECT pause FROM agents WHERE id = ?", agent)).toEqual([{ pause: 0 }]);
      expect((await tenues(titulaire)).map((x) => x.repos)).toEqual([null]);
      expect(await tours()).toHaveLength(1);
    });
});

describe("un message qui lève la pause", () => {
  it("l'agent archivé pendant que sa pause se lève : la demande est arrêtée, aucun appel du modèle", async () => {
    const { jeton, titulaire, agent } = await avecAgent("delai-lever-archive@exemple.fr");
    await etat(jeton, agent, { pause: true });
    await lignes(titulaire, `CREATE TRIGGER archive_agent AFTER UPDATE OF pause ON agents WHEN NEW.pause = 0 BEGIN UPDATE agents SET archive_le = 1 WHERE id = ${agent}; END`);
    const r = await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." });
    expect(r).toMatchObject({ statut: 200, corps: { arretee: true, credits: 0 } });
    expect(await tours()).toEqual([]);
  });
});

describe("À valider : la proposition d'un agent au repos ne se valide pas en lot", () => {
  it("lot vrai quand son agent travaille, faux en pause et archivé, comme la validation en lot l'écarte ; repris, vrai de nouveau", async () => {
    const courriel = "delai-lot@exemple.fr";
    const { jeton, titulaire, agent } = await avecAgent(courriel);
    // Assez de « oui » simples pour que les envois se valident en lot (validation.ts, sur).
    await dans(titulaire, async (m) => {
      for (let i = 0; i < LOT_APRES; i++) m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', 'mails', 'envoyer', ?, 'valide', 1)", await m.c("x {}", "episodes:resume"));
    });
    const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["envoyer_mail", { a: courriel, sujet: "Bilan", corps: "Le bilan." }]]) })).corps as Json;
    const id = r.actions[0].aValider as number;
    const lot = async () => ((await appel("/a-valider", jeton)).corps as Json[]).map((v) => [v.id, v.lot]);
    expect(await lot()).toEqual([[id, true]]);
    for (const [, repos, reprendre] of REPOS) {
      await etat(jeton, agent, repos);
      expect(await lot()).toEqual([[id, false]]);
      expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "envoyer", ids: [id] })).corps).toEqual({ valides: [], ecartes: [id] });
      await etat(jeton, agent, reprendre);
      expect(await lot()).toEqual([[id, true]]);
    }
  });
});
