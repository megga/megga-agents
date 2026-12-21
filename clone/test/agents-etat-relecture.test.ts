// Les constats de la relecture de M1 (lot M1 de la barre, sixième passe) : une tâche d'un agent qui partait au moment où il
// passe au repos (une demande dont l'image se décrit, une routine, une tâche confiée, une proposition qui s'écrit, une reprise
// qui se fige) ne fait rien et s'arrête comme à l'arrêt (moteur.ts, instance.ts etatAgent, agents.ts demander) ; ses mails
// partis seuls attendent encore et sont annulés (arret.ts annulerEnvoisDe, mains.ts partirSeul), un « oui » d'avant suit son
// cours ; au « oui », sa proposition est relue contre ses droits d'aujourd'hui (workflows.ts, droitsAuOui) ; gelée, elle se lit
// sans échéance (validation.ts, echeanceVue), et une reprise tenue par son repos attend au Journal (journal.ts).
// À part de agents-etat.test.ts : chaque essai y fait naître un titulaire, et un fichier en fait naître 50 au plus
// (PLACES_GRATUITES, vitest.config.ts).

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { appel, dans, inscrire, jouer, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const etat = (jeton: string, id: number, corps: unknown) => appel(`/agents/${id}/etat`, jeton, corps, "PUT");
const instance = (titulaire: string) => instanceDe(env, titulaire, "europe");
const tours = async () => (await journal()).filter((x) => (x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")) && (JSON.parse(x.corps).tools ?? []).length > 0);

/** Un titulaire et un agent à spécialité libre (l'agent 2) ; `outils` : tous ceux du clone. */
async function avecAgent(courriel: string, prenom = "Margaux", outils = false) {
  const t = await inscrire(courriel);
  const r = await appel("/agents", t.jeton, { prenom, specialite: { libre: "Assistante administrative" }, ...(outils ? { outils: [...OUTILS_AGENT] } : {}) });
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
/** Une demande à un agent (au clone : 1) lancée sans l'attendre. */
const lancer = (jeton: string, agent: number, texte: string) =>
  SELF.fetch(`https://clone.megga.ai${agent === 1 ? "" : `/agents/${agent}`}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
    body: JSON.stringify({ texte }),
  }).then(async (r) => ({ statut: r.status, corps: (await r.json()) as Json }));

const PAUL = { a: "paul (at) ailleurs.fr", sujet: "Relance", corps: "Bonjour Paul." };
const Q1 = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
const choisir = (jeton: string, tache: unknown, option: unknown, rang: unknown) => appel("/taches/choisir", jeton, { tache, option, rang });
const racineDe = async (titulaire: string, agent: number) => (await lignes(titulaire, "SELECT id FROM taches WHERE agent = ? AND trace = id ORDER BY cree_le DESC LIMIT 1", agent))[0].id as string;

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("une tâche dont l'agent passe au repos pendant qu'elle se prépare ne fait rien (relecture de M1)", () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];

  for (const repos of [{ pause: true }, { archive: true }] as const)
    it(`${"pause" in repos ? "en pause" : "archivé"} pendant la description d'une image jointe : 409, la pièce retirée, aucune tâche ni tour ; sa question reste ouverte`, async () => {
      const enPause = "pause" in repos;
      const { jeton, titulaire, agent } = await avecAgent(`etat-prep-image-${enPause ? "pause" : "archive"}@exemple.fr`, "Margaux", true);
      expect((await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
      const question = await racineDe(titulaire, agent);
      await viderJournaux();
      await retenir("You describe one image for an assistant that cannot see it");
      const f = new FormData();
      f.append("texte", suite([["chercher_mails", { requete: "zz-prep-image" }]]));
      f.append("pieces", new File([Uint8Array.from([...PNG, ...new TextEncoder().encode("VISION: une photo zz-vue")])], "photo.png", { type: "image/png" }));
      const p = SELF.fetch(`https://clone.megga.ai/agents/${agent}/messages`, { method: "POST", headers: { authorization: `Bearer ${jeton}` }, body: f }).then(async (r) => ({ statut: r.status, corps: (await r.json()) as Json }));
      await attendreRetenue();
      expect((await etat(jeton, agent, repos)).statut).toBe(200);
      await relacher();
      expect(await p).toEqual({ statut: 409, corps: { erreur: enPause ? "agent en pause" : "agent archivé" } });
      // Aucun tour de cette demande (ni son texte, ni ce que la vision a dit de l'image) ; le journal du faux fournisseur
      // est commun aux essais, d'où la marque.
      expect((await tours()).filter((x) => x.corps.includes("zz-prep-image") || x.corps.includes("zz-vue"))).toEqual([]);
      expect(await lignes(titulaire, "SELECT id FROM taches WHERE agent = ?", agent)).toEqual([{ id: question }]);
      for (const table of ["documents", "documents_parts", "documents_lus", "a_valider"]) expect(await lignes(titulaire, `SELECT COUNT(*) AS n FROM ${table}`)).toEqual([{ n: 0 }]);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echanges WHERE agent = ? AND auteur = 'titulaire'", agent)).toEqual([{ n: 1 }]);
      expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", question)).toEqual([{ etat: "attend" }]);
      expect(await lignes(titulaire, "SELECT pause, archive_le IS NOT NULL AS archive FROM agents WHERE id = ?", agent)).toEqual([{ pause: enPause ? 1 : 0, archive: enPause ? 0 : 1 }]);
      // Repris, sa question se choisit.
      await etat(jeton, agent, enPause ? { pause: false } : { archive: false });
      expect((await choisir(jeton, question, 1, 0)).statut).toBe(200);
    });

  it("une tâche d'un agent au repos, par quelque chemin qu'elle arrive au moteur : arrêtée avant tout achat, son arrêt sur sa ligne, aucun tour", async () => {
    const { titulaire, agent } = await avecAgent("etat-prep-usage@exemple.fr", "Margaux", true);
    const id = crypto.randomUUID();
    const r = await runInDurableObject(await instance(titulaire), async (o) => {
      const m = (o as unknown as { m: VraiMagasin & { env: Record<string, unknown> } }).m;
      const vraiEnv = m.env;
      m.env = new Proxy(vraiEnv, { get: (x, k) => ({ PAIEMENT: "test", STRIPE_CLE: "rk_test_m1", PAIEMENT_TEST_TITULAIRES: titulaire } as Record<string | symbol, unknown>)[k] ?? x[k as string] });
      try {
        // Un abonné à l'usage sans crédits : la tâche, si elle partait, achèterait une tranche.
        m.poser("abo_mode", "test");
        m.poser("abo_etat", "actif");
        m.poser("abo_offre", "pro");
        m.poser("abo_paye", 1);
        m.poser("abo_client", "cus_m1");
        m.poser("usage_actif", 1);
        const j = m.jauge();
        m.poser("credits_utilises", j.utilises + j.reste);
        m.sql("UPDATE agents SET pause = 1 WHERE id = ?", agent);
        return await executerTache(m, { id, origine: "titulaire", gamme: "standard", cout: 1, systeme: "s", outils: OUTILS_CLONE, agent, nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: suite([["chercher_mails", { requete: "zz-prep-usage" }]]) }] }] });
      } finally {
        m.env = vraiEnv;
      }
    });
    expect(r).toMatchObject({ arretee: true, credits: 0, actions: [] });
    expect(r.attente).toBeUndefined();
    expect((await journal()).filter((x) => x.hote?.includes("stripe"))).toEqual([]);
    expect((await tours()).filter((x) => x.corps.includes("zz-prep-usage"))).toEqual([]);
    expect(await lignes(titulaire, "SELECT cle, valeur FROM reglages WHERE cle IN ('usage_credits', 'usage_montant') AND valeur NOT IN ('', '0')")).toEqual([]);
    const [t] = await lignes(titulaire, "SELECT agent, etat, arret_le, credits FROM taches WHERE id = ?", id);
    expect(t).toMatchObject({ agent, etat: "arretee", credits: 0 });
    expect(t.arret_le).toEqual(expect.any(Number));
  });

  it("une routine : la pause tombée après son saut, pendant son dossier, l'arrête avant le premier tour ; rien n'est payé", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-prep-routine@exemple.fr", "Margaux", true);
    const c = await appel("/routines", jeton, { agent, consigne: suite([["chercher_mails", { requete: "zz-prep-routine" }]]), frequence: { jour: "07:30" } });
    expect(c.statut).toBe(201);
    const id = c.corps.id as number;
    const credits = async () => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
    const avant = await credits();
    await vrai(titulaire, async (m) => {
      const lire = m.d.bind(m);
      m.d = async (x: string, ou: string) => {
        if (ou === "agents:prenom") m.sql("UPDATE agents SET pause = 1 WHERE id = ?", agent);
        return lire(x, ou);
      };
    });
    try {
      await dans(titulaire, async (m) => {
        const prevue = Date.now();
        m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
        m.sql("UPDATE routines SET prochaine = ? WHERE id = ?", prevue, id);
      });
      await runDurableObjectAlarm(await instance(titulaire));
    } finally {
      await vrai(titulaire, async (m) => {
        delete (m as { d?: unknown }).d;
      });
    }
    expect((await tours()).filter((x) => x.corps.includes("zz-prep-routine"))).toEqual([]);
    expect(await credits()).toBe(avant);
    const [r] = await lignes(titulaire, "SELECT dernier_etat, derniere_tache FROM routines WHERE id = ?", id);
    expect(r.dernier_etat).toBe("arretee");
    const [t] = await lignes(titulaire, "SELECT agent, etat, arret_le, credits FROM taches WHERE id = ?", r.derniere_tache);
    expect(t).toMatchObject({ agent, etat: "arretee", credits: 0 });
    expect(t.arret_le).toEqual(expect.any(Number));
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
  });

  it("une tâche confiée : la pause tombée pendant sa naissance l'arrête seule, avant son premier tour ; le clone reçoit « failed » et continue", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-prep-confiee@exemple.fr", "Margaux", true);
    const r = await runInDurableObject(await instance(titulaire), async (o) => {
      const inst = o as unknown as { m: VraiMagasin; message(t: string): Promise<Json>; etatAgent(id: number, c: Json): Promise<unknown> };
      const m = inst.m;
      const chiffrer = m.c.bind(m);
      let n = 0;
      let pause: Promise<unknown> | undefined;
      m.c = async (x: string, ou: string) => {
        // La cause de la tâche confiée, chiffrée pour sa ligne (la seconde, après celle de la demande du clone) : sa ligne
        // n'existe pas encore quand la pause tombe.
        if (ou === "taches:cause" && ++n === 2) pause = inst.etatAgent(agent, { pause: true });
        return chiffrer(x, ou);
      };
      try {
        const res = await inst.message(suite([["confier", { agent, demande: suite([["chercher_mails", { requete: "zz-prep" }]]) }], ["envoyer_mail", PAUL]]));
        await pause;
        return { res, vu: !!pause };
      } finally {
        delete (m as { c?: unknown }).c;
      }
    });
    expect(r.vu).toBe(true);
    expect(r.res.arretee).toBeFalsy();
    const taches = await lignes(titulaire, "SELECT id, agent, etat, arret_le, credits FROM taches ORDER BY cree_le");
    expect(taches).toMatchObject([{ agent: null, etat: "finie", arret_le: null }, { agent, etat: "arretee", credits: 0 }]);
    expect(taches[1].arret_le).toEqual(expect.any(Number));
    const corps = (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
    expect(corps.filter((c) => c.includes("handed to you by the user's clone"))).toEqual([]);
    expect(corps.some((c) => /status\W+failed/.test(c))).toBe(true);
    // Le clone a continué : sa proposition attend, et sa ligne du Journal ne se dit pas arrêtée.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider v JOIN taches t ON t.id = v.tache WHERE t.agent IS NULL")).toEqual([{ n: 1 }]);
    const page = (await appel("/journal/taches", jeton)).corps as Json;
    const ligne = ([...(page.en_cours ?? []), ...page.jours.flatMap((j: Json) => j.lignes)] as Json[]).find((l) => l.id === taches[0].id);
    expect(ligne).toBeDefined();
    expect(ligne!.etat).not.toBe("arretee");
  });

  for (const voie of ["par la route", "écrite seule"] as const)
    it(`une proposition chiffrée pendant que la pause se pose (${voie}) ne s'écrit pas ; la demande s'arrête`, async () => {
      const { titulaire, agent } = await avecAgent(`etat-prep-proposition-${voie === "par la route" ? "route" : "seule"}@exemple.fr`, "Margaux", true);
      const r = await runInDurableObject(await instance(titulaire), async (o) => {
        const inst = o as unknown as { m: VraiMagasin; messageAgent(id: number, t: string): Promise<Json>; etatAgent(id: number, c: Json): Promise<unknown> };
        const m = inst.m;
        const chiffrer = m.c.bind(m);
        let pause: Promise<unknown> | undefined;
        m.c = async (x: string, ou: string) => {
          const c = await chiffrer(x, ou);
          if (ou === "a_valider:entree" && !pause)
            pause = voie === "par la route" ? inst.etatAgent(agent, { pause: true }) : Promise.resolve(m.sql("UPDATE agents SET pause = 1 WHERE id = ?", agent));
          return c;
        };
        try {
          const res = await inst.messageAgent(agent, suite([["envoyer_mail", PAUL], "FIN"]));
          await pause;
          return { arretee: res.arretee, vu: !!pause };
        } finally {
          delete (m as { c?: unknown }).c;
        }
      });
      expect(r).toEqual({ arretee: true, vu: true });
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
      const [t] = await lignes(titulaire, "SELECT etat, arret_le FROM taches WHERE agent = ?", agent);
      expect(t.etat).toBe("arretee");
      expect(t.arret_le).toEqual(expect.any(Number));
    });
});

describe("la pause notée avant ses lectures (relecture de M1)", () => {
  it("une demande de l'agent qui fige sa reprise pendant que la pause relit les autres reprises est arrêtée, sans reprise ; sa proposition reste à valider, gelée", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-prep-figer-agent@exemple.fr", "Margaux", true);
    // Une reprise du clone qui attend une proposition de l'agent : la pause la relit (reprise.ts, gelerAttentes).
    expect((await lancer(jeton, 1, suite([["confier", { agent, demande: suite([["envoyer_mail", PAUL]]) }]]))).statut).toBe(200);
    const r = await runInDurableObject(await instance(titulaire), async (o) => {
      const inst = o as unknown as { m: VraiMagasin; messageAgent(id: number, t: string): Promise<Json>; etatAgent(id: number, c: Json): Promise<unknown> };
      const m = inst.m;
      const chiffrer = m.c.bind(m);
      const lire = m.d.bind(m);
      let ouvrir!: () => void;
      const porte = new Promise<void>((x) => (ouvrir = x));
      let pause: Promise<unknown> | undefined;
      let tache: string | undefined;
      m.c = async (x: string, ou: string) => {
        // Ce que la reprise de la demande attend, chiffré juste avant d'être écrit : la pause tombe pendant.
        if (ou.startsWith("reprises:attend:") && tache === undefined) {
          tache = ou.slice("reprises:attend:".length);
          pause = inst.etatAgent(agent, { pause: true });
        }
        return chiffrer(x, ou);
      };
      m.d = async (x: string, ou: string) => {
        // La reprise du clone, relue par la pause (dès son appel, avant même qu'il ne rende sa promesse) : retenue jusqu'à
        // la fin de la demande de l'agent.
        if (tache !== undefined && ou.startsWith("reprises:attend:") && ou !== `reprises:attend:${tache}`) await porte;
        return lire(x, ou);
      };
      try {
        const res = await inst.messageAgent(agent, suite([["envoyer_mail", { ...PAUL, sujet: "Deux" }]]));
        ouvrir();
        await pause;
        return { arretee: res.arretee, tache, vu: !!pause };
      } finally {
        delete (m as { c?: unknown }).c;
        delete (m as { d?: unknown }).d;
      }
    });
    expect(r).toMatchObject({ arretee: true, vu: true });
    const [t] = await lignes(titulaire, "SELECT etat, arret_le FROM taches WHERE id = ?", r.tache);
    expect(t.etat).toBe("arretee");
    expect(t.arret_le).toEqual(expect.any(Number));
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ? AND etat = 'attend'", r.tache)).toEqual([]);
    const [v] = await lignes(titulaire, "SELECT etat, expire_le FROM a_valider WHERE tache = ?", r.tache);
    expect(v.etat).toBe("en_attente");
    expect(v.expire_le).toBeGreaterThanOrEqual(Date.UTC(2200, 0, 1));
  });
});

describe("les mails d'un agent mis au repos (relecture de M1)", () => {
  const sorties = (titulaire: string) => lignes(titulaire, "SELECT etat FROM sorties WHERE genre = 'mail'");
  const envois = async () => (await journal()).filter((x) => x.chemin.includes("messages/send")).length;
  /** Gmail branché, en lecture et en écriture. */
  async function gmail(jeton: string) {
    const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail" })).corps.url);
    expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat: u.searchParams.get("state") })).statut).toBe(200);
    const e = new URL((await appel("/comptes/lien", jeton, { service: "gmail", ecriture: true })).corps.url);
    expect((await appel("/comptes/retour", jeton, { code: "code-ecriture", etat: e.searchParams.get("state") })).statut).toBe(200);
  }
  /** Un mail que l'agent envoie seul (l'adresse dite dans la demande, l'envoi en « agir », déjà fait une fois) : il attend dans sa fenêtre. */
  async function envoyeSeul(courriel: string) {
    const t = await avecAgent(courriel, "Margaux", true);
    await gmail(t.jeton);
    expect((await appel("/autonomie", t.jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
    await lignes(t.titulaire, "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('x', 'mails', 'envoyer', '', 'valide', 1)");
    await lignes(t.titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('envois_autonomes', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'");
    const r = await appel(`/agents/${t.agent}/messages`, t.jeton, { texte: suite([["envoyer_mail", { a: "julie@exemple.fr", sujet: "S", corps: "Bonjour Julie." }]]) });
    expect(r.statut).toBe(200);
    expect(await lignes(t.titulaire, "SELECT resultat FROM episodes WHERE tache <> 'x'")).toEqual([{ resultat: "fait" }]);
    expect(await sorties(t.titulaire)).toEqual([{ etat: "en_attente" }]);
    return t;
  }

  for (const repos of [{ pause: true }, { archive: true }] as const)
    it(`${"pause" in repos ? "en pause" : "archivé"} : son mail parti seul d'une demande finie, encore dans sa fenêtre, est annulé tout de suite ; rien ne part`, async () => {
      const { jeton, titulaire, agent } = await envoyeSeul(`etat-mail-seul-${"pause" in repos ? "pause" : "archive"}@exemple.fr`);
      expect((await etat(jeton, agent, repos)).statut).toBe(200);
      expect(await sorties(titulaire)).toEqual([{ etat: "annule" }]);
      await jouer(titulaire, "envoi");
      expect(await envois()).toBe(0);
      expect(await sorties(titulaire)).toEqual([{ etat: "annule" }]);
    });

  it("relu au départ : le mail parti seul d'un agent au repos ne part pas, même si rien ne l'a annulé avant", async () => {
    const { titulaire, agent } = await envoyeSeul("etat-mail-depart@exemple.fr");
    await lignes(titulaire, "UPDATE agents SET pause = 1 WHERE id = ?", agent);
    await jouer(titulaire, "envoi");
    expect(await envois()).toBe(0);
    expect(await sorties(titulaire)).toEqual([{ etat: "annule" }]);
  });

  it("un mail parti d'un « oui » du titulaire avant la pause suit son cours", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-mail-oui@exemple.fr", "Margaux", true);
    await gmail(jeton);
    const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["envoyer_mail", PAUL]]) })).corps as Json;
    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect(await sorties(titulaire)).toEqual([{ etat: "en_attente" }]);
    expect((await etat(jeton, agent, { pause: true })).statut).toBe(200);
    expect(await sorties(titulaire)).toEqual([{ etat: "en_attente" }]);
    await jouer(titulaire, "envoi");
    expect(await envois()).toBe(1);
  });

  it("son agent repris pendant que le « oui » se déchiffre : le « oui » tient, son mail attend son départ", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-oui-degel@exemple.fr", "Margaux", true);
    await gmail(jeton);
    const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["envoyer_mail", PAUL]]) })).corps as Json;
    const id = r.actions[0].aValider as number;
    await etat(jeton, agent, { pause: true });
    expect((await lignes(titulaire, "SELECT expire_le FROM a_valider WHERE id = ?", id))[0].expire_le).toBeGreaterThanOrEqual(Date.UTC(2200, 0, 1));
    const res = await runInDurableObject(await instance(titulaire), async (o) => {
      const inst = o as unknown as { m: VraiMagasin; trancher(id: number, d: "oui"): Promise<Json>; etatAgent(id: number, c: Json): Promise<unknown> };
      const m = inst.m;
      const lire = m.d.bind(m);
      let reprise: Promise<unknown> | undefined;
      m.d = async (x: string, ou: string) => {
        if (ou === "a_valider:entree" && !reprise) reprise = inst.etatAgent(agent, { pause: false });
        return lire(x, ou);
      };
      try {
        const t = await inst.trancher(id, "oui").then(
          (v) => ({ etat: v.etat as string }),
          (e: Error) => ({ erreur: e.message }),
        );
        await reprise;
        return { ...t, vu: !!reprise };
      } finally {
        delete (m as { d?: unknown }).d;
      }
    });
    expect(res).toMatchObject({ vu: true });
    expect(res).not.toHaveProperty("erreur");
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", id)).toEqual([{ etat: "valide" }]);
    expect(await sorties(titulaire)).toEqual([{ etat: "en_attente" }]);
  });
});

describe("au « oui », la proposition d'un agent est relue contre ses droits d'aujourd'hui (relecture de M1)", () => {
  for (const specialite of [{ libre: "Assistante administrative" }, { catalogue: "finance-bookkeeper-controller" }] as const)
    it(`${"libre" in specialite ? "spécialité libre" : "du catalogue"} : ses droits inchangés, le « oui » passe ; l'outil retiré de sa liste, rien ne part et la proposition est échue`, async () => {
      const { jeton, titulaire } = await inscrire(`etat-droits-${"libre" in specialite ? "libre" : "catalogue"}@exemple.fr`);
      const c = await appel("/agents", jeton, { prenom: "Margaux", specialite, outils: [...OUTILS_AGENT] });
      expect(c.statut).toBe(201);
      const agent = c.corps.id as number;
      const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["envoyer_mail", PAUL], ["envoyer_mail", { ...PAUL, sujet: "Deux" }]]) })).corps as Json;
      const [a, b] = (r.actions as Json[]).map((x) => x.aValider as number);
      expect((await appel(`/a-valider/${a}`, jeton, { decision: "oui" })).statut).toBe(200);
      const episodes = await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'valide'");
      // Il ne fait plus que lire.
      expect((await appel(`/agents/${agent}`, jeton, { outils: ["chercher_mails"] }, "PUT")).statut).toBe(200);
      const oui = await appel(`/a-valider/${b}`, jeton, { decision: "oui" });
      expect(oui.statut).not.toBe(200);
      expect(oui.corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await lignes(titulaire, "SELECT id, etat FROM a_valider ORDER BY id")).toEqual([{ id: a, etat: "valide" }, { id: b, etat: "expire" }]);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'valide'")).toEqual(episodes);
    });
});

describe("le Journal et les lectures d'un agent au repos (relecture de M1)", () => {
  it("une reprise prête tenue par la pause se lit en attente au Journal, pas en marche", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-journal-tenue@exemple.fr");
    expect((await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
    const tache = await racineDe(titulaire, agent);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
    await etat(jeton, agent, { pause: true });
    await jouer(titulaire, "reprise");
    expect(await lignes(titulaire, "SELECT etat FROM reprises WHERE tache = ?", tache)).toEqual([{ etat: "prete" }]);
    const page = (await appel("/journal/taches", jeton)).corps as Json;
    expect(((page.en_cours ?? []) as Json[]).find((l) => l.id === tache)).toMatchObject({ cours: "attend", attend: "validation" });
    // Repris, elle repart : la ligne marche.
    await etat(jeton, agent, { pause: false });
    const apres = (await appel("/journal/taches", jeton)).corps as Json;
    expect(((apres.en_cours ?? []) as Json[]).find((l) => l.id === tache)).toMatchObject({ cours: "marche" });
  });

  it("gelée, une proposition se lit sans échéance (À valider, l'export), comme la reprise qui l'attend ; reprise, elle la retrouve", async () => {
    const { jeton, titulaire, agent } = await avecAgent("etat-gel-lecture@exemple.fr", "Margaux", true);
    const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([["envoyer_mail", PAUL]]) })).corps as Json;
    const id = r.actions[0].aValider as number;
    const tache = await racineDe(titulaire, agent);
    await etat(jeton, agent, { pause: true });
    expect(((await appel("/a-valider", jeton)).corps as Json[]).find((v) => v.id === id)).toMatchObject({ expire: null });
    const exporte = (await appel("/export", jeton)).corps as Json;
    expect((exporte.a_valider as Json[]).find((v) => v.id === id)).toMatchObject({ expire: null });
    expect((exporte.reprises as Json[]).find((x) => x.tache === tache)).toMatchObject({ expire: null });
    await etat(jeton, agent, { pause: false });
    const apres = ((await appel("/a-valider", jeton)).corps as Json[]).find((v) => v.id === id);
    expect(Date.parse(apres?.expire)).toBeGreaterThan(Date.now());
    expect(Date.parse(apres?.expire)).toBeLessThan(Date.now() + 3 * 86_400_000);
  });
});
