// Les tâches orphelines (src/titulaire/orphelines.ts) : une instance qui s'arrête pendant une tâche (un déploiement, une panne
// de la plateforme) laisse sa ligne « en_cours », son crédit pris et la demande du titulaire hors de la conversation. Au
// réveil suivant, la tâche est close dans un état à part, son crédit rendu si rien n'est parti, ses sous-tâches avec elle,
// et la demande rejoint la conversation.
//
// Une instance ne se tue pas en plein travail dans les essais (son éviction attend la fin des requêtes) : l'état gardé au
// moment de l'arrêt est relevé pendant qu'un tour de modèle est retenu, puis remis tel quel une fois la tâche finie, et
// l'instance est évincée ; son réveil rejoue le constructeur.

import { env, evictDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { instanceDe } from "../src/porte/instances";
import { appel, dans, inscrire, type Magasin, toutDechiffre, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
const echangesApp = async (jeton: string, chemin = "/conversation") => ((await appel(chemin, jeton)).corps as Json[]).filter((x) => x.canal === "app").map((x) => [x.auteur, x.texte]);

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
function lancer(jeton: string, texte: string, chemin = "/messages"): Promise<{ statut: number; corps: Json }> {
  return SELF.fetch(`https://clone.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` }, body: JSON.stringify({ texte }) }).then(
    async (r) => ({ statut: r.status, corps: (await r.json()) as Json }),
  );
}

/** L'instance perd sa mémoire ; son prochain appel la réveille (le constructeur rejoue). */
const reveiller = async (titulaire: string) => {
  await evictDurableObject(await instanceDe(env, titulaire, "europe"));
  // Le premier passage : n'importe quelle lecture.
  await dans(titulaire, async () => undefined);
};

const TABLES = ["taches", "demandes_en_vol", "actions_en_vol", "echanges", "episodes", "a_valider", "etapes", "reprises"];
type Photo = { tables: Record<string, Json[]>; utilises: string | null };
/** Ce que l'instance garde à cet instant, pour les tables qu'une tâche écrit. */
const photographier = (titulaire: string): Promise<Photo> =>
  dans(titulaire, async (m) => ({
    tables: Object.fromEntries(TABLES.map((t) => [t, m.sql(`SELECT * FROM ${t}`)])),
    utilises: (m.sql("SELECT valeur FROM reglages WHERE cle = 'credits_utilises'")[0]?.valeur as string | undefined) ?? null,
  }));
/** Remettre cet état : celui d'une instance arrêtée à l'instant de la photo. */
const remettre = (titulaire: string, p: Photo) =>
  dans(titulaire, async (m) => {
    for (const t of TABLES) {
      m.sql(`DELETE FROM ${t}`);
      for (const l of p.tables[t]) {
        const cols = Object.keys(l);
        m.sql(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => l[c]));
      }
    }
    if (p.utilises === null) m.sql("DELETE FROM reglages WHERE cle = 'credits_utilises'");
    else m.sql("INSERT INTO reglages (cle, valeur) VALUES ('credits_utilises', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", p.utilises);
  });

/** Une tâche laissée « en_cours » par une instance arrêtée, écrite telle quelle. */
const orpheline = (m: Magasin, t: { id: string; credits?: number; agent?: number; parent?: string; trace?: string; le?: number }) =>
  m.sql(
    "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, agent, parent, trace) VALUES (?, 'titulaire', 'standard', 'en_cours', ?, ?, ?, ?, ?)",
    t.id, t.credits ?? 1, t.le ?? Date.now(), t.agent ?? 1, t.parent ?? null, t.trace ?? t.id,
  );
const pris = (m: Magasin, n: number) => m.sql("INSERT INTO reglages (cle, valeur) VALUES ('credits_utilises', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", String(n));
const episode = async (m: Magasin, tache: string, genre: string, resultat: string) =>
  m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', ?, ?, ?, ?)", tache, genre, await m.c("envoyer_mail {}", "episodes:resume"), resultat, Date.now());
const taches = (titulaire: string) => lignes(titulaire, "SELECT id, etat, credits FROM taches ORDER BY id");

beforeEach(async () => {
  await viderJournaux();
  await relacher();
});

describe("une instance arrêtée pendant une demande", () => {
  for (const chez of ["le clone", "un agent"] as const)
    it(`chez ${chez} : au réveil, la tâche est close « interrompue », son crédit rendu, la demande dans la conversation`, async () => {
      const { jeton, titulaire } = await inscrire(`orpheline-${chez === "le clone" ? "clone" : "agent"}@exemple.fr`);
      if (chez === "un agent") expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
      const envoi = chez === "le clone" ? "/messages" : "/agents/2/messages";
      const lecture = chez === "le clone" ? "/conversation" : "/agents/2/conversation";
      const agent = chez === "le clone" ? 1 : 2;
      const demande = "Bonjour, où en est le dossier zz-orpheline ?";
      const avant = await utilises(titulaire);

      await retenir("zz-orpheline");
      const p = lancer(jeton, demande, envoi);
      await attendreRetenue();
      // Pendant le tour : la tâche tourne, son crédit est pris, la demande attend à part, pas encore dans la conversation.
      const photo = await photographier(titulaire);
      expect(photo.tables.taches).toMatchObject([{ etat: "en_cours", credits: 1, agent: chez === "le clone" ? null : 2 }]);
      expect(photo.tables.demandes_en_vol).toMatchObject([{ tache: photo.tables.taches[0].id, agent, canal: "app" }]);
      expect(photo.tables.echanges.filter((e) => e.canal === "app")).toEqual([]);
      expect(Number(photo.utilises)).toBe(avant + 1);
      // Gardée chiffrée, lisible par le titulaire seul.
      expect((await toutDechiffre(titulaire)).demandes_en_vol).toContain(demande);
      expect(JSON.stringify(photo.tables.demandes_en_vol)).not.toContain("zz-orpheline");
      // Une tâche qui tourne vraiment n'est jamais close à tort : une lecture de plus pendant son tour ne change rien.
      expect((await appel(lecture, jeton)).statut).toBe(200);
      expect(await taches(titulaire)).toMatchObject([{ etat: "en_cours", credits: 1 }]);

      await relacher();
      expect((await p).statut).toBe(200);
      // Finie comme avant : la demande et la réponse ensemble, une seule fois ; plus rien n'attend à part.
      expect(await taches(titulaire)).toMatchObject([{ etat: "finie" }]);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM demandes_en_vol")).toEqual([{ n: 0 }]);
      expect((await echangesApp(jeton, lecture)).map((e) => e[0])).toEqual(["titulaire", "clone"]);

      // L'instance s'était arrêtée pendant le tour : son état d'alors, puis son réveil.
      await remettre(titulaire, photo);
      await reveiller(titulaire);
      expect(await lignes(titulaire, "SELECT etat, credits, fil_c FROM taches")).toEqual([{ etat: "interrompue", credits: 0, fil_c: null }]);
      expect(await utilises(titulaire)).toBe(avant);
      expect(await echangesApp(jeton, lecture)).toEqual([["titulaire", demande]]);
      expect(await lignes(titulaire, "SELECT auteur, fil, agent, tache FROM echanges WHERE canal = 'app'")).toEqual([{ auteur: "titulaire", fil: 0, agent, tache: photo.tables.taches[0].id }]);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM demandes_en_vol")).toEqual([{ n: 0 }]);
      expect(await lignes(titulaire, "SELECT genre, decision, agent FROM etapes WHERE genre = 'fin'")).toEqual([{ genre: "fin", decision: "interrompue", agent }]);
      expect(await compteur(titulaire, "taches_interrompues")).toBe(1);
      expect(await compteur(titulaire, "demandes_rattrapees")).toBe(1);

      // Un second réveil ne rejoue rien.
      await reveiller(titulaire);
      expect(await echangesApp(jeton, lecture)).toEqual([["titulaire", demande]]);
      expect(await utilises(titulaire)).toBe(avant);
      expect(await compteur(titulaire, "taches_interrompues")).toBe(1);
      // La file est libre : la demande suivante est servie.
      expect((await appel(envoi, jeton, { texte: "Bonjour." })).statut).toBe(200);
      expect((await echangesApp(jeton, lecture)).map((e) => e[0])).toEqual(["titulaire", "titulaire", "clone"]);
    });

  it("une demande dont l'agent a été supprimé depuis n'est pas rattrapée", async () => {
    const { titulaire } = await inscrire("orpheline-agent-supprime@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO demandes_en_vol (tache, agent, canal, texte_c, pieces, le) VALUES ('t-perdu', 7, 'app', ?, NULL, ?)", await m.c("Bonjour.", "demandes_en_vol:texte"), Date.now());
    });
    await reveiller(titulaire);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM demandes_en_vol")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echanges WHERE agent = 7")).toEqual([{ n: 0 }]);
  });
});

describe("le crédit d'une tâche interrompue", () => {
  it("une action partie, d'après le journal : la tâche est close, son crédit reste pris", async () => {
    const { titulaire } = await inscrire("orpheline-action@exemple.fr");
    await dans(titulaire, async (m) => {
      orpheline(m, { id: "t-action" });
      pris(m, 1);
      await episode(m, "t-action", "envoyer", "fait");
    });
    await reveiller(titulaire);
    expect(await taches(titulaire)).toEqual([{ id: "t-action", etat: "interrompue", credits: 1 }]);
    expect(await utilises(titulaire)).toBe(1);
  });

  it("une lecture seule n'est pas une action partie : le crédit est rendu", async () => {
    const { titulaire } = await inscrire("orpheline-lecture@exemple.fr");
    await dans(titulaire, async (m) => {
      orpheline(m, { id: "t-lecture" });
      pris(m, 1);
      await episode(m, "t-lecture", "lire", "fait");
    });
    await reveiller(titulaire);
    expect(await taches(titulaire)).toEqual([{ id: "t-lecture", etat: "interrompue", credits: 0 }]);
    expect(await utilises(titulaire)).toBe(0);
  });

  it("une action en vol à l'arrêt a pu se faire : écrite « incertain » au journal, le crédit reste pris", async () => {
    const { titulaire } = await inscrire("orpheline-en-vol@exemple.fr");
    await dans(titulaire, async (m) => {
      orpheline(m, { id: "t-vol" });
      pris(m, 1);
      m.sql("INSERT INTO actions_en_vol (tache, domaine, genre, resume_c, le) VALUES ('t-vol', 'mails', 'envoyer', ?, ?)", await m.c('envoyer_mail {"a":"julie@exemple.fr"}', "actions_en_vol:resume"), Date.now());
    });
    await reveiller(titulaire);
    expect(await taches(titulaire)).toEqual([{ id: "t-vol", etat: "interrompue", credits: 1 }]);
    expect(await utilises(titulaire)).toBe(1);
    expect(await lignes(titulaire, "SELECT tache, domaine, genre, resultat FROM episodes")).toEqual([{ tache: "t-vol", domaine: "mails", genre: "envoyer", resultat: "incertain" }]);
    expect((await toutDechiffre(titulaire)).episodes).toContain("julie@exemple.fr");
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM actions_en_vol")).toEqual([{ n: 0 }]);
    expect(await compteur(titulaire, "actions_incertaines_interruption")).toBe(1);
  });

  it("une proposition déposée avant l'arrêt reste à valider ; le crédit reste pris", async () => {
    const { jeton, titulaire } = await inscrire("orpheline-proposition@exemple.fr");
    const id = await dans(titulaire, async (m) => {
      orpheline(m, { id: "t-prop" });
      pris(m, 1);
      m.sql(
        "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le) VALUES ('t-prop', 'mails', 'envoyer', 'envoyer_mail', ?, 'r', ?, ?)",
        await m.c(JSON.stringify({ a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour." }), "a_valider:entree"), Date.now(), Date.now() + 3_600_000,
      );
      return m.dernier();
    });
    await reveiller(titulaire);
    expect(await taches(titulaire)).toEqual([{ id: "t-prop", etat: "interrompue", credits: 1 }]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider")).toEqual([{ etat: "en_attente" }]);
    // Elle se décide encore.
    expect((await appel(`/a-valider/${id}`, jeton, { decision: "non" })).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider")).toEqual([{ etat: "refuse" }]);
  });

  it("une tâche d'une période passée est close, sans toucher aux crédits de la période en cours", async () => {
    const { titulaire } = await inscrire("orpheline-ancienne@exemple.fr");
    await dans(titulaire, async (m) => {
      orpheline(m, { id: "t-ancienne", le: Date.now() - 90 * 86_400_000 });
      pris(m, 3);
      m.sql("INSERT INTO reglages (cle, valeur) VALUES ('periode_debut', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", String(Date.now() - 86_400_000));
    });
    await reveiller(titulaire);
    expect(await taches(titulaire)).toEqual([{ id: "t-ancienne", etat: "interrompue", credits: 1 }]);
    expect(await utilises(titulaire)).toBe(3);
  });
});

describe("ce qui tient à une tâche interrompue", () => {
  it("ses sous-tâches d'agent suivent : closes avec elle, leur crédit rendu si rien n'est parti ; une action de l'agent garde aussi celui du clone", async () => {
    const { titulaire } = await inscrire("orpheline-sous-taches@exemple.fr");
    await dans(titulaire, async (m) => {
      orpheline(m, { id: "a-clone" });
      orpheline(m, { id: "a-agent", agent: 2, parent: "a-clone", trace: "a-clone" });
      orpheline(m, { id: "b-clone" });
      orpheline(m, { id: "b-agent", agent: 2, parent: "b-clone", trace: "b-clone" });
      pris(m, 4);
      await episode(m, "b-agent", "envoyer", "fait");
    });
    await reveiller(titulaire);
    expect(await taches(titulaire)).toEqual([
      { id: "a-agent", etat: "interrompue", credits: 0 },
      { id: "a-clone", etat: "interrompue", credits: 0 },
      { id: "b-agent", etat: "interrompue", credits: 1 },
      { id: "b-clone", etat: "interrompue", credits: 1 },
    ]);
    expect(await utilises(titulaire)).toBe(2);
    expect(await compteur(titulaire, "taches_interrompues")).toBe(4);
  });

  it("un workflow ouvert garde sa tâche et ses étapes : son propre balayage s'en charge", async () => {
    const { titulaire } = await inscrire("orpheline-workflow@exemple.fr");
    await dans(titulaire, async (m) => {
      orpheline(m, { id: "w-ouvert", credits: 0 });
      orpheline(m, { id: "w-etape", credits: 0, agent: 2, parent: "w-ouvert", trace: "w-ouvert" });
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES ('w-ouvert', 'x', 0, 'en_pause', '', ?, ?)", Date.now(), Date.now());
      orpheline(m, { id: "w-clos", credits: 0 });
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES ('w-clos', 'x', 0, 'echec', '', ?, ?)", Date.now(), Date.now());
    });
    await reveiller(titulaire);
    expect(await taches(titulaire)).toEqual([
      { id: "w-clos", etat: "interrompue", credits: 0 },
      { id: "w-etape", etat: "en_cours", credits: 0 },
      { id: "w-ouvert", etat: "en_cours", credits: 0 },
    ]);
  });

  it("une reprise en route à l'arrêt est abandonnée ; celles qui attendent restent", async () => {
    const { titulaire } = await inscrire("orpheline-reprise@exemple.fr");
    await dans(titulaire, async (m) => {
      for (const [tache, etat] of [["r-route", "en_cours"], ["r-attend", "attend"], ["r-prete", "prete"]])
        m.sql("INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES (?, '', '', ?, ?, ?)", tache, etat, Date.now(), Date.now() + 3_600_000);
    });
    await reveiller(titulaire);
    expect(await lignes(titulaire, "SELECT tache, etat FROM reprises ORDER BY tache")).toEqual([
      { tache: "r-attend", etat: "attend" },
      { tache: "r-prete", etat: "prete" },
      { tache: "r-route", etat: "abandonnee" },
    ]);
    expect(await compteur(titulaire, "reprises_abandonnees_interruption")).toBe(1);
  });
});

describe("la marque d'une action en vol", () => {
  it("posée avant l'action, retirée après : une action faite seule ne laisse rien derrière elle", async () => {
    const t = await inscrire("orpheline-marque@exemple.fr");
    await dejaFait(t.titulaire);
    const u = new URL((await appel("/comptes/lien", t.jeton, { service: "gmail" })).corps.url);
    await appel("/comptes/retour", t.jeton, { code: "code-gmail", etat: u.searchParams.get("state") });
    const e = new URL((await appel("/comptes/lien", t.jeton, { service: "gmail", ecriture: true })).corps.url);
    expect((await appel("/comptes/retour", t.jeton, { code: "code-ecriture", etat: e.searchParams.get("state") })).statut).toBe(200);
    expect((await appel("/autonomie", t.jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
    await dans(t.titulaire, async (m) => m.sql("INSERT INTO reglages (cle, valeur) VALUES ('envois_autonomes', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'"));

    const r = (await appel("/messages", t.jeton, { texte: suite([["envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie, voici le devis." }]]) })).corps as Json;
    expect(r.actions).toMatchObject([{ outil: "envoyer_mail", decision: "agir" }]);
    expect(await lignes(t.titulaire, "SELECT resultat FROM episodes WHERE tache <> 'deja'")).toEqual([{ resultat: "fait" }]);
    // Une marque a été posée (le compteur de la table a avancé) et retirée.
    expect(await lignes(t.titulaire, "SELECT seq FROM sqlite_sequence WHERE name = 'actions_en_vol'")).toEqual([{ seq: 1 }]);
    expect(await lignes(t.titulaire, "SELECT COUNT(*) AS n FROM actions_en_vol")).toEqual([{ n: 0 }]);
  });
});

describe("l'appelant coupe la connexion pendant la tâche", () => {
  it("la tâche va au bout : finie, son crédit compté, la demande et la réponse dans la conversation", async () => {
    const { jeton, titulaire } = await inscrire("appelant-coupe@exemple.fr");
    const avant = await utilises(titulaire);
    await retenir("zz-coupure");
    const coupe = new AbortController();
    const p = SELF.fetch("https://clone.megga.ai/messages", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ texte: "Bonjour, où en est le dossier zz-coupure ?" }),
      signal: coupe.signal,
    }).then((r) => r.status, () => "coupée");
    await attendreRetenue();
    // La console abandonne après son délai (console/src/app/api/clone/messages/envoi.ts) : l'appelant n'écoute plus.
    coupe.abort();
    expect(await p).toBe("coupée");
    expect(await taches(titulaire)).toMatchObject([{ etat: "en_cours", credits: 1 }]);
    await relacher();
    // Le tour revient : la tâche finit sans personne au bout.
    for (let i = 0; i < 500 && (await taches(titulaire))[0].etat === "en_cours"; i++) await new Promise((r) => setTimeout(r, 10));
    expect(await taches(titulaire)).toMatchObject([{ etat: "finie", credits: 1 }]);
    expect(await utilises(titulaire)).toBe(avant + 1);
    expect((await echangesApp(jeton)).map((e) => e[0])).toEqual(["titulaire", "clone"]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM demandes_en_vol")).toEqual([{ n: 0 }]);
  });
});
