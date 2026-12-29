// Les durées de conservation que la page Confidentialité promet (choix de Julien du 22.12.2026) : la conversation gardée 30
// jours, un an ou toujours ; le fil d'une tâche et l'état figé de sa reprise vidés dès que rien ne les attend ; les tâches,
// l'activité et les en-têtes des mails à treize mois ; les purges passent chaque nuit, pour tous. Une ligne tenue par quelque
// chose d'ouvert ne s'efface jamais, jugée sur son état, pas sur son âge.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import * as abonnement from "../src/titulaire/abonnement";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { acquis, etat } from "../src/titulaire/apprentissage";
import { chercher } from "../src/titulaire/conversations";
import { purgerEntetes } from "../src/titulaire/entetes";
import { estGarde, gardeConversations, poserGardeConversations } from "../src/titulaire/garde";
import { conversation } from "../src/titulaire/lectures";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as mesures from "../src/titulaire/mesures";
import { GARDE, LOT_PURGE, purgerNuit } from "../src/titulaire/purges";
import * as reprise from "../src/titulaire/reprise";
import { appel, brancherBoite, dans, inscrire, jouer, toutDechiffre, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
const JOUR = 86_400_000;
const ENVOI = { a: "julie@exemple.fr", sujet: "Facture de novembre", corps: "Bonjour Julie, voici la facture." };
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const PROPOSER = ["envoyer_mail", ENVOI];

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const nombre = async (titulaire: string, table: string, ou = "1") => (await lignes(titulaire, `SELECT COUNT(*) AS n FROM ${table} WHERE ${ou}`))[0].n as number;
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const nuit = (titulaire: string) => vrai(titulaire, (m) => mesures.nuit(m));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const message = async (jeton: string, texte: string) => {
  const r = await appel("/messages", jeton, { texte });
  expect(r.statut).toBe(200);
  return r.corps as Json;
};
const derniere = async (titulaire: string) => (await lignes(titulaire, "SELECT id FROM taches WHERE agent IS NULL ORDER BY cree_le DESC, rowid DESC LIMIT 1"))[0].id as string;
const fil = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT fil_c IS NOT NULL AS n FROM taches WHERE id = ?", id))[0].n as number;
const creerAgent = async (jeton: string, prenom = "Margaux") => {
  const r = await appel("/agents", jeton, { prenom, specialite: { libre: "aide de bureau" }, outils: [...OUTILS_AGENT] });
  expect(r.statut).toBe(201);
  return r.corps.id as number;
};

/** Une tâche posée à la main, vieille de `age` jours. */
const tache = (titulaire: string, id: string, age: number, x: Json = {}) =>
  dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO taches (id, origine, gamme, etat, cree_le, agent, parent, trace, cause_c, fil_c, credits, cout, mission) VALUES (?, ?, 'standard', 'finie', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, x.origine ?? "titulaire", Date.now() - age * JOUR, x.agent ?? null, x.parent ?? null, x.trace ?? id,
      x.cause ? await m.c(JSON.stringify({ genre: "demande", texte: x.cause }), "taches:cause") : null,
      x.fil ? await m.c(JSON.stringify(x.fil), `taches:${id}`) : null, x.credits ?? 0, x.cout ?? 0, x.mission ?? null,
    );
  });
/** Des échanges posés à la main, vieux de `age` jours, avec leur vecteur. */
const echanges = (titulaire: string, n: number, age: number, x: Json = {}) =>
  dans(titulaire, async (m) => {
    const [texte, v] = [await m.c(x.texte ?? "Ancien message.", "echanges:texte"), await m.c("AAAA", "echanges:v")];
    for (let i = 0; i < n; i++)
      m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent, tache, v_c) VALUES (?, ?, ?, 0, ?, ?, ?, ?)", x.auteur ?? "titulaire", x.canal ?? "app", texte, Date.now() - age * JOUR, x.agent ?? 1, x.tache ?? null, v);
  });
/** Une reprise, un workflow ou une proposition, dans l'état dit, vieux de 500 jours. */
const VIEUX = () => Date.now() - 500 * JOUR;
const poserReprise = (titulaire: string, t: string, etat: string, expire = VIEUX()) =>
  dans(titulaire, async (m) =>
    void m.sql("INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES (?, ?, ?, ?, ?, ?)", t, await m.c("{}", `reprises:attend:${t}`), await m.c('{"demande":"Le texte figé"}', `reprises:etat:${t}`), etat, VIEUX(), expire),
  );
const poserWorkflow = (titulaire: string, t: string, etat: string, maj = VIEUX()) =>
  lignes(titulaire, "INSERT INTO workflows (id, workflow, etat, etat_c, cree_le, maj_le) VALUES (?, 'a.b', ?, '', ?, ?)", t, etat, VIEUX(), maj);
const poserProposition = (titulaire: string, t: string, outil = "envoyer_mail", entree: Json = ENVOI) =>
  dans(titulaire, async (m) =>
    void m.sql(
      "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, etat, cree_le, expire_le) VALUES (?, 'mails', 'envoyer', ?, ?, 'essai', 'en_attente', ?, ?)",
      t, outil, await m.c(JSON.stringify(entree), "a_valider:entree"), VIEUX(), Date.now() + JOUR,
    ),
  );

beforeEach(viderJournaux);

describe("la durée choisie pour la conversation", () => {
  const magasin = (r: Record<string, string> = {}) => ({ brut: (c: string) => r[c] ?? null, poser: (c: string, v: string) => void (r[c] = v) }) as unknown as VraiMagasin;
  const lire = (jeton: string | null) => SELF.fetch("https://clone.megga.ai/reglages/conversations", { headers: jeton ? { authorization: `Bearer ${jeton}` } : {} });
  const poser = (jeton: string | null, garde: unknown) =>
    SELF.fetch("https://clone.megga.ai/reglages/conversations", {
      method: "PUT", headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) }, body: JSON.stringify({ garde }),
    });

  it("un an tant que rien n'est posé ; une valeur inconnue est refusée et ne pose rien", () => {
    expect(gardeConversations(magasin())).toBe("1_an");
    expect(gardeConversations(magasin({ conversations_garde: "2_ans" }))).toBe("1_an");
    const r: Record<string, string> = {};
    for (const v of ["", "1 an", "30 jours", "TOUJOURS", null, undefined, 30, ["1_an"]]) {
      expect(estGarde(v)).toBe(false);
      expect(() => poserGardeConversations(magasin(r), v)).toThrow();
    }
    expect(r).toEqual({});
  });

  it("par la porte : lue et posée par la session du titulaire ; rien ne s'efface au choix, la nuit est posée si elle manque", async () => {
    const { jeton, titulaire } = await inscrire("durees-routes@exemple.fr");
    expect(await (await lire(jeton)).json()).toEqual({ garde: "1_an" });
    await echanges(titulaire, 3, 45);
    await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'mesures'");
    const r = await poser(jeton, "30_jours");
    expect([r.status, await r.json()]).toEqual([200, { garde: "30_jours" }]);
    expect(await nombre(titulaire, "echanges", "canal = 'app'")).toBe(3);
    expect(await nombre(titulaire, "echeances", "genre = 'mesures'")).toBe(1);
    for (const v of ["un_an", "", null, 30, ["1_an"]]) expect((await poser(jeton, v)).status).toBe(400);
    for (const j of [null, "mauvais"]) expect([(await lire(j)).status, (await poser(j, "toujours")).status]).toEqual([401, 401]);
    expect(await (await lire(jeton)).json()).toEqual({ garde: "30_jours" });
    expect(((await appel("/export", jeton)).corps as Json).reglages.conversations).toBe("30_jours");
    await jouer(titulaire, "mesures", 1);
    expect(await nombre(titulaire, "echanges", "canal = 'app'")).toBe(0);
  });
});

describe("la nuit efface la conversation au-delà de la durée choisie", () => {
  it.each([["30_jours", [1, 0, 0]], ["1_an", [1, 1, 0]], ["toujours", [1, 1, 1]]] as const)("« %s », pour le clone et pour chaque agent, le vecteur avec l'échange", async (garde, restent) => {
    const { jeton, titulaire } = await inscrire(`durees-${garde.replace("_", "-")}@exemple.fr`);
    const agent = await creerAgent(jeton);
    if (garde !== "1_an") await vrai(titulaire, async (m) => poserGardeConversations(m, garde));
    // Dans l'ordre du temps, comme l'instance les écrit.
    for (const [age, texte] of [[410, "trois"], [40, "deux"], [10, "un"]] as const) for (const a of [1, agent]) await echanges(titulaire, 1, age, { agent: a, texte });
    await nuit(titulaire);
    const n = restent.reduce<number>((x, y) => x + y, 0);
    for (const a of [1, agent]) expect((await lignes(titulaire, "SELECT COUNT(*) AS n, COUNT(v_c) AS v FROM echanges WHERE agent = ? AND canal = 'app'", a))[0]).toEqual({ n, v: n });
    const textes = (await toutDechiffre(titulaire)).echanges.split("\n");
    expect(["un", "deux", "trois"].map((t) => (textes.includes(t) ? 1 : 0))).toEqual([...restent]);
  });

  it("les lots sont relancés jusqu'au bout, dans la même nuit", async () => {
    const { titulaire } = await inscrire("durees-lots@exemple.fr");
    await echanges(titulaire, 2 * LOT_PURGE + 30, 400);
    await echanges(titulaire, 4, 5);
    await nuit(titulaire);
    expect(await nombre(titulaire, "echanges", "canal = 'app'")).toBe(4);
    expect(await compteur(titulaire, "purges_echanges")).toBe(2 * LOT_PURGE + 30);
  });

  it("le texte recopié pour le Journal se vide avec l'échange, sur la tâche confiée aussi ; la cause d'une autre origine et l'échange récent restent", async () => {
    const { titulaire } = await inscrire("durees-cause@exemple.fr");
    await vrai(titulaire, async (m) => poserGardeConversations(m, "30_jours"));
    await tache(titulaire, "vieille", 60, { cause: "Relance Paul Okapi" });
    await tache(titulaire, "vieille-fille", 60, { cause: "Relance Paul Okapi", trace: "vieille", parent: "vieille", agent: 2 });
    await tache(titulaire, "mission", 60, { cause: "La routine Wombat", origine: "mission" });
    await echanges(titulaire, 1, 60, { tache: "vieille" });
    await tache(titulaire, "recente", 20, { cause: "Relance récente" });
    await echanges(titulaire, 1, 20, { tache: "recente" });
    await nuit(titulaire);
    expect((await lignes(titulaire, "SELECT id FROM taches WHERE cause_c IS NOT NULL ORDER BY id")).map((x) => x.id)).toEqual(["mission", "recente"]);
    expect(JSON.stringify(await toutDechiffre(titulaire))).not.toContain("Okapi");
    // La ligne du Journal reste : elle suit les treize mois du Journal.
    expect(await nombre(titulaire, "taches", "id = 'vieille'")).toBe(1);
  });

  it("jamais l'échange d'une demande encore ouverte, si vieille soit-elle : reprise, workflow, proposition, sur elle ou sur ce qu'elle a confié", async () => {
    const { titulaire } = await inscrire("durees-tenus@exemple.fr");
    const tenues = ["r-attend", "r-prete", "r-en_cours", "w-en_cours", "w-en_pause", "w-prete", "v-attente", "fille-attente", "lance-prete"];
    for (const t of [...tenues, "libre"]) {
      await tache(titulaire, t, 390, { cause: `Demande ${t}` });
      await echanges(titulaire, 1, 390, { tache: t, texte: `Message ${t}` });
    }
    for (const e of ["attend", "prete", "en_cours"]) await poserReprise(titulaire, `r-${e}`, e, Date.now() + JOUR);
    for (const e of ["en_cours", "en_pause", "prete"]) await poserWorkflow(titulaire, `w-${e}`, e, Date.now());
    await poserProposition(titulaire, "v-attente");
    await tache(titulaire, "sa-fille", 390, { origine: "delegation", parent: "fille-attente", trace: "fille-attente", agent: 2 });
    await poserProposition(titulaire, "sa-fille");
    // Un workflow lancé par la demande : sa trace est la sienne, son parent la demande.
    await tache(titulaire, "son-workflow", 390, { origine: "workflow", parent: "lance-prete" });
    await poserWorkflow(titulaire, "son-workflow", "prete", Date.now());
    await vrai(titulaire, async (m) => purgerNuit(m));
    expect((await lignes(titulaire, "SELECT tache FROM echanges WHERE tache IS NOT NULL ORDER BY id")).map((x) => x.tache)).toEqual(tenues);
    expect((await lignes(titulaire, "SELECT id FROM taches WHERE cause_c IS NOT NULL ORDER BY rowid")).map((x) => x.id)).toEqual(tenues);
  });

  it("l'accueil a eu lieu : ses échanges effacés, il ne se rouvre pas, et sa tâche ne paraît pas au Journal", async () => {
    const { jeton, titulaire } = await inscrire("durees-accueil@exemple.fr");
    await appel("/accueil", jeton, { message: "Bonjour, je tiens une librairie." });
    await lignes(titulaire, "UPDATE echanges SET le = ?", Date.now() - 410 * JOUR);
    // Un accueil arrêté par le titulaire : sa tâche ferait une ligne.
    await lignes(titulaire, "UPDATE taches SET etat = 'arretee', arret_le = cree_le");
    const journalAvant = (await appel("/journal/taches", jeton)).corps as Json;
    await nuit(titulaire);
    expect(await nombre(titulaire, "echanges")).toBe(0);
    expect((await appel("/conversation", jeton)).corps).toEqual([]);
    const journalApres = (await appel("/journal/taches", jeton)).corps as Json;
    expect(journalApres.jours).toEqual(journalAvant.jours);
    expect(JSON.stringify(journalApres.jours)).not.toContain('"arretee"');
  });

  it("un clone dont seule la conversation dit l'accueil : ses échanges effacés, l'ouverture n'est pas écrite de nouveau", async () => {
    const { jeton, titulaire } = await inscrire("durees-accueil-ancien@exemple.fr");
    await appel("/conversation", jeton);
    expect(await nombre(titulaire, "echanges", "canal = 'accueil'")).toBe(1);
    await lignes(titulaire, "DELETE FROM reglages WHERE cle IN ('accueil_ouvert', 'accueil_termine', 'tache_accueil', 'construction')");
    await lignes(titulaire, "UPDATE echanges SET le = ?", Date.now() - 410 * JOUR);
    await nuit(titulaire);
    await appel("/conversation", jeton);
    expect(await nombre(titulaire, "echanges")).toBe(0);
  });
});

describe("ce que relit un message d'une longue conversation", () => {
  it("les échanges des sept derniers jours seulement, sans lire les plus vieux ; un échange mis de côté n'y entre pas", async () => {
    const { titulaire } = await inscrire("durees-relu@exemple.fr");
    await lignes(titulaire, "DELETE FROM echanges");
    await dans(titulaire, async (m) => {
      const poser = async (n: number, age: number, texte: string, x: Json = {}) => {
        const t = await m.c(texte, "echanges:texte");
        for (let i = 0; i < n; i++) m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, cherche, le, agent) VALUES ('titulaire', 'app', ?, ?, ?, ?, ?)", t, x.fil ?? 1, x.cherche ?? 1, Date.now() - age * JOUR, x.agent ?? 1);
      };
      await poser(3000, 30, "vieux");
      await poser(1, 6, "a");
      await poser(1, 5, "hors du fil", { fil: 0 });
      await poser(1, 5, "écarté", { cherche: 0 });
      await poser(1, 4, "à un autre", { agent: 2 });
      await poser(2, 1, "b");
    });
    const relire = (limite: number, avant?: number) =>
      vrai(titulaire, async (m) => {
        let lues = 0;
        const o = m as unknown as Json;
        o.sql = (q: string, ...p: never[]) => {
          const c = m.ctx.storage.sql.exec(q, ...p);
          const l = c.toArray();
          lues += c.rowsRead;
          return l;
        };
        try {
          return { textes: (await conversation(m, limite, avant, true)).map((x) => x.texte), lues };
        } finally {
          delete o.sql;
        }
      });
    const [{ id }] = await lignes(titulaire, "SELECT MAX(id) AS id FROM echanges");
    const r = await relire(12);
    expect(r.textes).toEqual(["a", "b", "b"]);
    expect(r.lues).toBeLessThan(60);
    expect((await relire(2)).textes).toEqual(["b", "b"]);
    expect((await relire(12, id)).textes).toEqual(["a", "b"]);
    // Rien de récent, ou rien de vieux : le même compte.
    await lignes(titulaire, "DELETE FROM echanges WHERE le < ?", Date.now() - 10 * JOUR);
    expect((await relire(12)).textes).toEqual(["a", "b", "b"]);
    await lignes(titulaire, "UPDATE echanges SET le = le - ?", 10 * JOUR);
    expect((await relire(12)).textes).toEqual([]);
  });
});

describe("le fil d'une tâche", () => {
  it("se vide à la fin d'une demande que rien ne reprend, et de la tâche confiée ; reste tant que la reprise attend, puis se vide avec elle", async () => {
    const { jeton, titulaire } = await inscrire("durees-fil@exemple.fr");
    const agent = await creerAgent(jeton);
    await message(jeton, "Bonjour.");
    expect(await fil(titulaire, await derniere(titulaire))).toBe(0);
    await message(jeton, suite([["confier", { agent, demande: "Bonjour." }]]));
    expect(await nombre(titulaire, "taches", "fil_c IS NOT NULL")).toBe(0);
    await appel(`/agents/${agent}/messages`, jeton, { texte: "Bonjour." });
    expect(await nombre(titulaire, "taches", "fil_c IS NOT NULL")).toBe(0);

    const r = await message(jeton, suite([PROPOSER]));
    const id = await derniere(titulaire);
    expect([await fil(titulaire, id), (await lignes(titulaire, "SELECT etat, etat_c <> '' AS plein FROM reprises"))[0]]).toEqual([1, { etat: "attend", plein: 1 }]);
    await nuit(titulaire);
    expect(await fil(titulaire, id)).toBe(1);
    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect(await fil(titulaire, id)).toBe(1);
    await jouer(titulaire, "reprise");
    // Faite : ni le fil, ni l'état figé ; ce qu'elle attendait reste (les cartes le lisent).
    expect(await fil(titulaire, id)).toBe(0);
    expect((await lignes(titulaire, "SELECT etat, etat_c, attend_c <> '' AS attend FROM reprises"))[0]).toEqual({ etat: "faite", etat_c: "", attend: 1 });
  });

  it("une reprise abandonnée, par tous ses chemins, vide son état et le fil de la demande", async () => {
    const chemins: [string, (m: VraiMagasin, t: string) => unknown][] = [
      ["abandonnée", (m, t) => reprise.abandonner(m, t, "essai")],
      ["arrêtée par le titulaire", (m, t) => reprise.abandonnerFigee(m, t)],
      ["restaurée", (m) => reprise.abandonnerPourRestauration(m)],
      ["échue, la nuit", (m) => (m.sql("UPDATE reprises SET expire_le = ? WHERE etat = 'attend'", Date.now() - 1), mesures.nuit(m))],
    ];
    const { jeton, titulaire } = await inscrire("durees-abandon@exemple.fr");
    for (const [nom, f] of chemins) {
      await message(jeton, suite([["envoyer_mail", { ...ENVOI, sujet: nom }]]));
      const id = await derniere(titulaire);
      expect(await fil(titulaire, id)).toBe(1);
      await vrai(titulaire, async (m) => void (await f(m, id)));
      expect({ nom, ...(await lignes(titulaire, "SELECT etat, etat_c FROM reprises WHERE tache = ?", id))[0] }).toEqual({ nom, etat: "abandonnee", etat_c: "" });
      if (nom === "restaurée") await nuit(titulaire);
      expect({ nom, fil: await fil(titulaire, id) }).toEqual({ nom, fil: 0 });
    }
  });

  it("la nuit rattrape le stock par lots, sauf ce qui est ouvert, jugé sur l'état et jamais sur l'âge", async () => {
    const { titulaire } = await inscrire("durees-stock@exemple.fr");
    const FIL = [{ role: "titulaire", blocs: [{ type: "texte", texte: "Paul Okapi" }] }];
    await dans(titulaire, async (m) => {
      for (let i = 0; i < LOT_PURGE + 25; i++) m.sql("INSERT INTO taches (id, origine, gamme, etat, cree_le, trace, fil_c) VALUES (?, 'titulaire', 'standard', 'finie', ?, ?, ?)", `s-${i}`, Date.now() - JOUR, `s-${i}`, await m.c("[]", `taches:s-${i}`));
    });
    // Un agent en pause tient sa reprise, ou son workflow, « prête » plusieurs jours : les échéances repoussées ou passées.
    const tenues = ["t-attend", "t-prete", "t-pause", "t-workflow", "t-fille", "t-lance"];
    for (const t of [...tenues, "t-en_cours", "t-faite"]) await tache(titulaire, t, 3, { fil: FIL });
    await poserReprise(titulaire, "t-attend", "attend", Date.now() + JOUR);
    await poserReprise(titulaire, "t-prete", "prete", Date.now() + 7 * JOUR);
    // En cours alors que rien ne tourne : morte avec l'instance qui la menait.
    await poserReprise(titulaire, "t-en_cours", "en_cours", Date.now() + JOUR);
    await poserReprise(titulaire, "t-faite", "faite", Date.now() - JOUR);
    await poserWorkflow(titulaire, "t-pause", "en_pause", Date.now());
    await poserWorkflow(titulaire, "t-workflow", "prete", Date.now());
    await tache(titulaire, "x-fille", 3, { origine: "delegation", parent: "t-fille", trace: "t-fille", agent: 2, fil: FIL });
    await poserReprise(titulaire, "x-fille", "prete", Date.now() + 7 * JOUR);
    await tache(titulaire, "x-lance", 3, { origine: "workflow", parent: "t-lance", fil: FIL });
    await poserWorkflow(titulaire, "x-lance", "prete", Date.now());
    await nuit(titulaire);
    expect((await lignes(titulaire, "SELECT id FROM taches WHERE fil_c IS NOT NULL ORDER BY rowid")).map((x) => x.id)).toEqual([...tenues, "x-fille", "x-lance"]);
    // L'état figé : de même. Celui de la reprise close, d'avant ce choix, est rattrapé.
    expect(await lignes(titulaire, "SELECT tache, etat FROM reprises WHERE etat_c = '' ORDER BY tache")).toEqual([{ tache: "t-en_cours", etat: "abandonnee" }, { tache: "t-faite", etat: "faite" }]);
    expect(await compteur(titulaire, "purges_fils")).toBe(LOT_PURGE + 27);
  });

  it("une reprise « en cours » que l'instance mène n'est pas prise pour une morte", async () => {
    const { titulaire } = await inscrire("durees-en-cours@exemple.fr");
    for (const t of ["menee", "morte"]) {
      await tache(titulaire, t, 1, { fil: [] });
      await poserReprise(titulaire, t, "en_cours", Date.now() + JOUR);
    }
    await vrai(titulaire, async (m) => {
      m.enCours = { debut: Date.now(), tache: "menee", agent: 1, genre: "reprise" };
      try {
        await mesures.nuit(m);
      } finally {
        m.enCours = undefined;
      }
    });
    expect(await lignes(titulaire, "SELECT r.tache, r.etat, r.etat_c <> '' AS plein, t.fil_c IS NOT NULL AS fil FROM reprises r JOIN taches t ON t.id = r.tache ORDER BY r.tache")).toEqual([
      { tache: "menee", etat: "en_cours", plein: 1, fil: 1 },
      { tache: "morte", etat: "abandonnee", plein: 0, fil: 0 },
    ]);
    expect(await compteur(titulaire, "reprises_abandonnees_mortes")).toBe(1);
  });

  it("l'accueil garde son fil de message en message, la nuit comprise, puis le perd à sa fin", async () => {
    const { jeton, titulaire } = await inscrire("durees-fil-accueil@exemple.fr");
    await appel("/accueil", jeton, { message: "Bonjour, je tiens une librairie." });
    const [{ valeur: id }] = await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'tache_accueil'");
    expect(await fil(titulaire, id)).toBe(1);
    await nuit(titulaire);
    expect(await fil(titulaire, id)).toBe(1);
    await lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('accueil_termine', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'");
    await nuit(titulaire);
    expect(await fil(titulaire, id)).toBe(0);
  });

  it("une demande d'avant le schéma 21 qui a confié à un agent : son fil vidé, la suppression de l'agent retire encore ses échanges de la recherche", async () => {
    const { jeton, titulaire } = await inscrire("durees-ancienne@exemple.fr");
    const agent = await creerAgent(jeton);
    await message(jeton, suite([["confier", { agent, demande: "Bonjour." }], PROPOSER]));
    const id = await derniere(titulaire);
    await lignes(titulaire, "DELETE FROM reprises");
    await lignes(titulaire, "UPDATE taches SET parent = NULL, trace = NULL");
    await lignes(titulaire, "DELETE FROM documents_lus");
    await dans(titulaire, async (m) => void m.sql("UPDATE echanges SET texte_c = ? WHERE tache = ? AND auteur = 'clone'", await m.c("Margaux dit : dossier Wombat.", "echanges:texte"), id));
    await nuit(titulaire);
    expect(await fil(titulaire, id)).toBe(0);
    expect(await lignes(titulaire, "SELECT tache, document, agent FROM documents_lus")).toEqual([{ tache: id, document: -agent, agent }]);
    const trouve = () => vrai(titulaire, async (m) => (await chercher(m, 1, "dossier Wombat")).map((x) => x.texte));
    expect(await trouve()).toContain("Margaux dit : dossier Wombat.");
    expect((await appel(`/agents/${agent}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await trouve()).toEqual([]);
    expect(await nombre(titulaire, "documents_lus")).toBe(0);
  });
});

describe("les durées que la page Confidentialité annonce", () => {
  const PAGE = Object.values(import.meta.glob("../../site/public/confidentialite/index.html", { eager: true, query: "?raw", import: "default" }))[0] as string;
  /** Les mois écrits sur la ligne du tableau de la section 8 qui porte ce titre. */
  const mois = (titre: string) => Number(PAGE.match(new RegExp(`<td>${titre}</td><td>(\\d+) mois</td>`))?.[1]);

  it("le code ne garde rien plus longtemps", () => {
    // Un mois compte au moins 30 jours, douze mois en font 365.
    const jours = (n: number) => 365 * Math.floor(n / 12) + 30 * (n % 12);
    const journal = jours(mois("Journal des actions, activité du compte"));
    for (const cle of ["sorties", "episodes", "taches", "activite", "entetes"] as const) expect(GARDE[cle] / JOUR, cle).toBeLessThanOrEqual(journal);
    expect(GARDE.mesures / JOUR).toBeLessThanOrEqual(jours(mois("Nombres techniques sans contenu")));
  });
});

describe("les tâches, l'activité et les connexions de plus de treize mois", () => {
  it("s'effacent avec ce qui n'existe que par elles ; le relevé depuis la naissance ne baisse pas", async () => {
    const { jeton, titulaire } = await inscrire("durees-taches@exemple.fr");
    await tache(titulaire, "vieille", 400, { credits: 1, cout: 900, cause: "Ancienne" });
    await tache(titulaire, "vieille-fille", 400, { origine: "delegation", parent: "vieille", trace: "vieille", agent: 2, cout: 300 });
    await tache(titulaire, "vieille-mission", 400, { origine: "mission", mission: 7, credits: 2, cout: 5000 });
    await tache(titulaire, "recente", 380, { credits: 1, cout: 100 });
    await tache(titulaire, "recente-mission", 5, { origine: "mission", mission: 7, credits: 1, cout: 50 });
    await poserReprise(titulaire, "vieille", "faite");
    await poserWorkflow(titulaire, "vieille-mission", "finie");
    await lignes(titulaire, "INSERT INTO routines_taches (routine, tache) VALUES (3, 'vieille-mission'), (3, 'recente-mission')");
    await lignes(titulaire, "INSERT INTO documents_lus (tache, document, agent) VALUES ('vieille-fille', 5, 2), ('recente', 5, 1)");
    for (const [t, age] of [["vieille", 400], ["recente", 380]] as const) await lignes(titulaire, "INSERT INTO etapes (trace, tache, genre, debut) VALUES (?, ?, 'tour', ?)", t, t, Date.now() - (age === 400 ? 400 : 5) * JOUR);
    for (const age of [400, 380]) {
      await lignes(titulaire, "INSERT INTO activite (le, genre) VALUES (?, 'connexion')", Date.now() - age * JOUR);
      await lignes(titulaire, "INSERT INTO connexions (le) VALUES (?)", Date.now() - age * JOUR);
    }
    const releve = async () => Object.fromEntries(Object.entries(await vrai(titulaire, async (m) => (await import("../src/titulaire/lectures")).releve(m))).filter(([c]) => /^(origine|mission)_|cout_par_credit/.test(c)));
    const avant = await releve();
    expect(Object.keys(avant).length).toBeGreaterThan(5);
    await nuit(titulaire);
    expect((await lignes(titulaire, "SELECT id FROM taches ORDER BY rowid")).map((x) => x.id)).toEqual(["recente", "recente-mission"]);
    expect(await releve()).toEqual(avant);
    expect(await nombre(titulaire, "reprises") + (await nombre(titulaire, "workflows"))).toBe(0);
    expect(await lignes(titulaire, "SELECT tache FROM routines_taches")).toEqual([{ tache: "recente-mission" }]);
    expect(await lignes(titulaire, "SELECT tache FROM documents_lus")).toEqual([{ tache: "recente" }]);
    expect(await lignes(titulaire, "SELECT trace FROM etapes")).toEqual([{ trace: "recente" }]);
    expect([await nombre(titulaire, "activite"), await nombre(titulaire, "connexions")]).toEqual([1, 1]);
    // Une seconde nuit ne compte rien deux fois.
    await nuit(titulaire);
    expect(await releve()).toEqual(avant);
    expect((await appel("/export", jeton)).statut).toBe(200);
  });

  it("restent quand quelque chose d'ouvert, un épisode ou une tâche fille gardée les tient", async () => {
    const { titulaire } = await inscrire("durees-taches-tenues@exemple.fr");
    const tenues = ["reprise", "workflow", "proposition", "episode", "racine"];
    for (const t of [...tenues, "libre"]) await tache(titulaire, t, 450);
    await poserReprise(titulaire, "reprise", "prete", Date.now() + JOUR);
    await poserWorkflow(titulaire, "workflow", "en_pause", Date.now());
    await poserProposition(titulaire, "proposition");
    await dans(titulaire, async (m) => void m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('episode', 'mails', 'envoyer', ?, 'fait', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now() - 380 * JOUR));
    await tache(titulaire, "fille-recente", 380, { origine: "delegation", parent: "racine", trace: "racine", agent: 2 });
    await vrai(titulaire, async (m) => purgerNuit(m));
    expect((await lignes(titulaire, "SELECT id FROM taches ORDER BY rowid")).map((x) => x.id)).toEqual([...tenues, "fille-recente"]);
  });

  it("une conversation gardée toujours : la tâche confiée effacée, supprimer l'agent retire encore l'échange de la recherche", async () => {
    const { jeton, titulaire } = await inscrire("durees-toujours-agent@exemple.fr");
    const agent = await creerAgent(jeton);
    await vrai(titulaire, async (m) => poserGardeConversations(m, "toujours"));
    await tache(titulaire, "demande", 450);
    await tache(titulaire, "confiee", 450, { origine: "delegation", parent: "demande", trace: "demande", agent });
    await echanges(titulaire, 1, 450, { tache: "demande", auteur: "clone", texte: "Margaux dit : dossier Wombat." });
    await nuit(titulaire);
    expect(await nombre(titulaire, "taches")).toBe(0);
    const trouve = () => vrai(titulaire, async (m) => (await chercher(m, 1, "dossier Wombat")).map((x) => x.texte));
    expect(await trouve()).toEqual(["Margaux dit : dossier Wombat."]);
    expect((await appel(`/agents/${agent}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await trouve()).toEqual([]);
    expect(await nombre(titulaire, "echanges", "canal = 'app'")).toBe(1);
  });
});

describe("les en-têtes des mails d'une boîte branchée", () => {
  /** Un mail rangé à la main : `age` et `cite` en jours. */
  const ranger = (titulaire: string, l: [string | null, number, Json?][]) =>
    dans(titulaire, async (m) => {
      for (const [externe, age, x = {}] of l)
        m.sql(
          "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu_par_ingestion, externe, source, attend, cite_le) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)",
          x.sens ?? "recu", await m.c("julie@exemple.fr", "mails:de"), await m.c("camille@exemple.fr", "mails:a"), await m.c("Devis", "mails:sujet"), Date.now() - age * JOUR, x.lu ?? 1, externe, x.source ?? "gmail_recus",
          x.attend ?? 0, x.cite === undefined ? null : Date.now() - x.cite * JOUR,
        );
    });
  const pleins = async (titulaire: string) => (await lignes(titulaire, "SELECT externe FROM mails WHERE sujet_c <> '' ORDER BY id")).map((x) => x.externe);
  const numero = async (titulaire: string, externe: string) => (await lignes(titulaire, "SELECT id FROM mails WHERE externe = ?", externe))[0].id as number;
  const cite = async (titulaire: string, externe: string) => (await lignes(titulaire, "SELECT cite_le FROM mails WHERE externe = ?", externe))[0].cite_le as number | null;
  const episode = (titulaire: string, outil: string, entree: Json, age: number) =>
    dans(titulaire, async (m) => void m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'agir', ?, 'fait', ?)", await m.c(`${outil} ${JSON.stringify(entree)}`, "episodes:resume"), Date.now() - age * JOUR));
  const mails = (titulaire: string, ou = "1") =>
    lignes(titulaire, `SELECT id, externe, sens, attend, de_c <> '' AS de, a_c <> '' AS a, sujet_c <> '' AS sujet FROM mails WHERE ${ou} ORDER BY id`);
  const lire = async (jeton: string, titulaire: string) => {
    await brancherBoite(jeton, "camille");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire, "source");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire, "source");
  };

  it("se vident avec le corps après l'extraction : tout d'un reçu que rien n'attend ; d'un envoyé, le destinataire reste", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes@exemple.fr");
    await lire(jeton, titulaire);
    const l = await mails(titulaire, "externe IS NOT NULL");
    const envoyes = l.filter((x) => x.sens === "envoye");
    const recus = l.filter((x) => x.sens === "recu");
    expect([envoyes.length, recus.length].every((n) => n > 0)).toBe(true);
    for (const x of envoyes) expect(x).toMatchObject({ de: 0, a: 1, sujet: 0 });
    for (const x of recus) expect(x).toMatchObject(x.attend ? { de: 1, a: 1, sujet: 1 } : { de: 0, a: 0, sujet: 0 });
    expect(recus.some((x) => !x.attend)).toBe(true);
    // L'export ne montre que ce qui reste ; un mail vidé n'y est pas une ligne vide.
    const exp = (await appel("/export", jeton)).corps as Json;
    expect(exp.mails).toHaveLength(l.filter((x) => x.a || x.de || x.sujet).length);
  });

  it("d'un reçu qu'une action a visé avant l'extraction, ils restent ; seulement retrouvé ou lu, non ; un outil qui le retrouve les remplit", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-cites@exemple.fr");
    await brancherBoite(jeton, "camille");
    // Un outil lit la boîte : ses mails sont rangés avec leurs en-têtes, puis la source les reprend et les extrait.
    await message(jeton, suite([["chercher_mails", {}]]));
    const trouves = (await mails(titulaire, "source = 'outil'")).map((x) => x.id);
    expect(trouves.length).toBeGreaterThan(2);
    // La facture n'attend pas de réponse, comme le mail visé une fois lu par le titulaire.
    const facture = await numero(titulaire, "b-camille-r9");
    const vise = trouves.find((id) => id !== facture);
    await message(jeton, suite([["lire_mail", { id: facture }], ["archiver_mail", { id: vise }]]));
    expect(await nombre(titulaire, "mails", "cite_le IS NOT NULL")).toBe(1);
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire, "source");
    const apres = async (id: number) => (await mails(titulaire, `lu_par_ingestion = 1 AND id = ${id}`))[0];
    expect(await apres(facture)).toMatchObject({ de: 0, a: 0, sujet: 0, attend: 0 });
    await lignes(titulaire, "UPDATE mails SET attend = 0");
    await nuit(titulaire);
    expect((await mails(titulaire, "source = 'gmail_recus' AND sujet_c <> ''")).map((x) => x.id)).toEqual([vise]);

    // Vidés, puis retrouvés par un outil : remplis de nouveau, sous le même numéro ; et vidés de nouveau la nuit, sauf celui
    // de la proposition qui attend.
    await lignes(titulaire, "UPDATE mails SET de_c = '', a_c = '', sujet_c = '', cite_le = NULL");
    await message(jeton, suite([["chercher_mails", {}]]));
    const revenus = await mails(titulaire, "sujet_c <> ''");
    expect(revenus.map((x) => x.id)).toEqual(trouves);
    for (const x of revenus) expect(x).toMatchObject({ de: 1, a: 1, sujet: 1 });
    await nuit(titulaire);
    expect((await mails(titulaire, "sujet_c <> ''")).map((x) => x.id)).toEqual([vise]);
  });

  it("vidé, puis repris par une source : l'extraction lit ses en-têtes, et un mail cité les garde après elle", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-repris@exemple.fr");
    await brancherBoite(jeton, "camille");
    await message(jeton, suite([["chercher_mails", {}]]));
    await lignes(titulaire, "UPDATE mails SET de_c = '', a_c = '', sujet_c = '' WHERE source = 'outil'");
    const repris = (await mails(titulaire, "source = 'outil'")).map((x) => x.id);
    await lignes(titulaire, "UPDATE mails SET cite_le = ? WHERE id = ?", Date.now(), repris[0]);
    // Un lot : la page est lue, l'extraction attend le suivant.
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire, "source", 1);
    const lus = await mails(titulaire, "source = 'gmail_recus' AND lu_par_ingestion = 0");
    expect(lus.map((x) => x.id)).toEqual(expect.arrayContaining(repris));
    for (const x of lus) expect(x).toMatchObject({ de: 1, a: 1, sujet: 1 });
    await jouer(titulaire, "source");
    expect(await nombre(titulaire, "mails", "source = 'gmail_recus' AND lu_par_ingestion = 0")).toBe(0);
    for (const x of await mails(titulaire, "source = 'gmail_recus'")) expect(x).toMatchObject(x.id === repris[0] || x.attend ? { de: 1, a: 1, sujet: 1 } : { de: 0, a: 0, sujet: 0 });
  });

  it("vidé, puis repris par le premier service : le brouillon montre l'expéditeur et l'objet", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-premier@exemple.fr");
    await brancherBoite(jeton, "camille");
    await message(jeton, suite([["chercher_mails", {}]]));
    await lignes(titulaire, "UPDATE mails SET de_c = '', a_c = '', sujet_c = '', source = 'gmail_recus', lu_par_ingestion = 1 WHERE source = 'outil'");
    const avant = await nombre(titulaire, "mails");
    expect((await appel("/brouillons", jeton, {})).statut).toBe(200);
    const l = (await appel("/brouillons", jeton)).corps as Json[];
    expect(l.length).toBeGreaterThan(0);
    for (const b of l) expect(b).toMatchObject({ de: expect.stringContaining("@"), sujet: expect.stringMatching(/^Question \d+$/) });
    // Sous le même numéro : aucun mail de plus.
    expect(await nombre(titulaire, "mails")).toBe(avant);
  });

  it("l'arrêt d'une source suit la même règle", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-arret@exemple.fr");
    await brancherBoite(jeton, "camille");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire, "source", 1);
    expect(await nombre(titulaire, "mails", "lu_par_ingestion = 0 AND sujet_c <> ''")).toBeGreaterThan(0);
    expect((await appel("/sources/arreter", jeton, { genre: "gmail_recus" })).statut).toBe(200);
    expect(await nombre(titulaire, "mails", "externe IS NOT NULL AND (de_c <> '' OR a_c <> '' OR sujet_c <> '')")).toBe(0);
    expect(await nombre(titulaire, "mails", "externe IS NOT NULL")).toBeGreaterThan(0);
  });

  it("la boîte débranchée pendant la lecture d'une source : le corps de ce qui n'est pas extrait s'efface, ses en-têtes aussi", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-debranche@exemple.fr");
    await brancherBoite(jeton, "camille");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire, "source", 1);
    const corps = () => dans(titulaire, async (m) => Promise.all(m.sql("SELECT corps_c FROM mails WHERE source = 'gmail_recus'").map((x) => m.d(x.corps_c, "mails:corps"))));
    expect((await corps()).filter(Boolean).length).toBeGreaterThan(0);
    expect((await appel("/comptes/google", jeton, undefined, "DELETE")).statut).toBe(200);
    expect((await corps()).filter(Boolean)).toEqual([]);
    expect(await nombre(titulaire, "mails", "source = 'gmail_recus' AND (lu_par_ingestion = 0 OR sujet_c <> '')")).toBe(0);
  });

  describe("le numéro d'un mail effacé ne ressert jamais", () => {
    const max = async (titulaire: string) => (await lignes(titulaire, "SELECT MAX(id) AS n FROM mails"))[0].n as number;
    const lus = (jeton: string) => appel("/journal", jeton).then((r) => (r.corps as Json[]).filter((x) => x.apercu?.outil === "archiver_mail").map((x) => x.apercu.mail));

    it("la boîte débranchée, une autre branchée : ses mails ont d'autres numéros, et le Journal ne nomme pas l'un d'eux", async () => {
      const { jeton, titulaire } = await inscrire("durees-numero-debranche@exemple.fr");
      await brancherBoite(jeton, "camille");
      await message(jeton, suite([["chercher_mails", {}]]));
      const dernier = await max(titulaire);
      // Une action faite seule : rien n'est figé dans sa ligne, seulement le numéro.
      await episode(titulaire, "archiver_mail", { id: dernier }, 1);
      expect(await lus(jeton)).toEqual([{ de: expect.anything(), sujet: expect.any(String) }]);
      for (const boite of ["clone", "lena"]) {
        const avant = await max(titulaire);
        expect((await appel("/comptes/google", jeton, undefined, "DELETE")).statut).toBe(200);
        await brancherBoite(jeton, boite);
        await message(jeton, suite([["chercher_mails", {}]]));
        const neufs = (await mails(titulaire, "source = 'outil'")).map((x) => x.id as number);
        expect(neufs.length).toBeGreaterThan(0);
        expect(Math.min(...neufs)).toBeGreaterThan(avant);
        expect(await lus(jeton)).toEqual([null]);
      }
      // Une seule ligne vide tient le numéro : ni dans l'export, ni dans la boîte du clone.
      expect(await nombre(titulaire, "mails", "source = 'efface'")).toBe(1);
      expect(((await appel("/export", jeton)).corps as Json).mails.every((x: Json) => x.de || x.sujet)).toBe(true);
    });

    it.each([["la source seule", [["a", 3], ["b", 2]]], ["avec les mails du premier service, plus récents", [["a", 3], ["b", 2, { source: "premier_service" }]]]] as [string, [string, number, Json?][]][])("une source effacée, %s", async (_nom, l) => {
      const { jeton, titulaire } = await inscrire(`durees-numero-source-${l[1].length}@exemple.fr`);
      await brancherBoite(jeton, "camille");
      await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
      await ranger(titulaire, l);
      const dernier = await numero(titulaire, "b");
      expect(await max(titulaire)).toBe(dernier);
      expect((await appel("/sources/arreter", jeton, { genre: "gmail_recus", effacer: true })).statut).toBe(200);
      expect(await nombre(titulaire, "mails", "externe IS NOT NULL")).toBe(0);
      await ranger(titulaire, [["neuf", 1]]);
      expect(await numero(titulaire, "neuf")).toBeGreaterThan(dernier);
    });

    it("un numéro repris avant ce code : ni la carte, ni le Journal ne montrent l'autre mail, et il n'est pas cité", async () => {
      const { jeton, titulaire } = await inscrire("durees-numero-repris@exemple.fr");
      await ranger(titulaire, [["autre", 20]]);
      await tache(titulaire, "t", 0);
      const id = await numero(titulaire, "autre");
      const cas: [string, Json, string][] = [["archiver_mail", { id, gmail: "parti" }, "mail"], ["etiqueter_mail", { id, etiquette: "Devis", gmail: "parti" }, "mail"], ["envoyer_mail", { ...ENVOI, en_reponse_a: id, gmail_reponse: "parti" }, "reponseA"]];
      for (const [outil, entree] of cas) await poserProposition(titulaire, "t", outil, entree);
      await nuit(titulaire);
      const attente = (await appel("/a-valider", jeton)).corps as Json[];
      expect(attente).toHaveLength(3);
      for (const [outil, , champ] of cas) expect(attente.find((x) => x.apercu.outil === outil)?.apercu[champ], outil).toBeNull();
      await lignes(titulaire, "UPDATE mails SET de_c = ?, sujet_c = ?", ...(await dans(titulaire, async (m) => [await m.c("banque@exemple.fr", "mails:de"), await m.c("Un autre mail", "mails:sujet")])));
      for (const x of attente) expect((await appel(`/a-valider/${x.id}`, jeton, { decision: "non" })).statut).toBe(200);
      const journal = (await appel("/journal", jeton)).corps as Json[];
      for (const [outil, , champ] of cas) expect(journal.find((x) => x.apercu.outil === outil)?.apercu[champ], outil).toBeNull();
      const taches = JSON.stringify((await appel("/journal/taches", jeton)).corps);
      expect([taches.includes("etiqueter_mail"), taches.includes("Un autre mail")]).toEqual([true, false]);
      expect(await cite(titulaire, "autre")).toBeNull();
      // Le même mail, lui, se montre : l'identifiant figé est le sien.
      await poserProposition(titulaire, "t", "archiver_mail", { id, gmail: "autre" });
      expect(((await appel("/a-valider", jeton)).corps as Json[])[0].apercu.mail).toMatchObject({ sujet: "Un autre mail" });
    });
  });

  it("une entrée mal formée, écrite avant le contrôle des types : la nuit passe, le « non » aussi, et le Journal s'ouvre", async () => {
    const { jeton, titulaire } = await inscrire("durees-entree-mal-formee@exemple.fr");
    await ranger(titulaire, [["recu", 20]]);
    await tache(titulaire, "t", 0);
    // Un objet que Number() ne sait pas lire, et qui lève.
    const objet = { valueOf: 1, toString: 1 };
    const cas: [string, Json][] = [["archiver_mail", { id: objet }], ["etiqueter_mail", { id: [objet], etiquette: "Devis" }], ["envoyer_mail", { ...ENVOI, en_reponse_a: objet }], ["modifier_evenement", { id: objet, titre: "Point" }]];
    for (const [outil, entree] of cas) {
      await poserProposition(titulaire, "t", outil, entree);
      await episode(titulaire, outil, entree, 5);
    }
    await expect(vrai(titulaire, (m) => purgerEntetes(m).then(() => "vidé", (x: Error) => x.message))).resolves.toBe("vidé");
    expect(await pleins(titulaire)).toEqual([]);
    const attente = await appel("/a-valider", jeton);
    // La carte montre le reste de l'action, et aucun mail.
    expect((attente.corps as Json[]).map((x) => x.apercu).sort((a, b) => a.outil.localeCompare(b.outil))).toMatchObject([
      { outil: "archiver_mail", mail: null }, { outil: "envoyer_mail", corps: ENVOI.corps, reponseA: null }, { outil: "etiqueter_mail", etiquette: "Devis", mail: null }, { outil: "modifier_evenement", titre: "Point", evenement: null },
    ]);
    for (const x of attente.corps as Json[]) expect((await appel(`/a-valider/${x.id}`, jeton, { decision: "non" })).statut, x.apercu.outil).toBe(200);
    expect([await nombre(titulaire, "episodes", "resultat = 'refuse'"), await nombre(titulaire, "lecons", "resultat = 'refuse'")]).toEqual([4, 4]);
    for (const chemin of ["/journal", "/journal/taches"]) expect((await appel(chemin, jeton)).statut, chemin).toBe(200);
  });

  it("refusée ou échue, une proposition cite son mail à la date de sa ligne au Journal, qui ne perd pas sa cible une nuit avant elle", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-close@exemple.fr");
    await ranger(titulaire, [["refuse", 500, { cite: 3 }], ["echue", 500, { cite: 3 }], ["repondu", 500, { cite: 3 }]]);
    await poserProposition(titulaire, "t", "archiver_mail", { id: await numero(titulaire, "refuse"), gmail: "refuse" });
    await poserProposition(titulaire, "t", "etiqueter_mail", { id: await numero(titulaire, "echue"), etiquette: "Devis", gmail: "echue" });
    await poserProposition(titulaire, "t", "envoyer_mail", { ...ENVOI, en_reponse_a: await numero(titulaire, "repondu"), gmail_reponse: "repondu" });
    const [refusee, ...echues] = await lignes(titulaire, "SELECT id FROM a_valider ORDER BY id");
    expect((await appel(`/a-valider/${refusee.id}`, jeton, { decision: "non" })).statut).toBe(200);
    const { expirer } = await import("../src/titulaire/validation");
    for (const x of echues) expect(await vrai(titulaire, (m) => expirer(m, x.id))).toBe(true);
    const les = (await lignes(titulaire, "SELECT le FROM episodes ORDER BY id")).map((x) => x.le);
    expect(les).toHaveLength(3);
    expect([await cite(titulaire, "refuse"), await cite(titulaire, "echue"), await cite(titulaire, "repondu")]).toEqual(les);
  });

  it("la nuit, à treize mois : ce qui reste d'un message, et le titre d'un événement passé ; la ligne et son identifiant restent", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-nuit@exemple.fr");
    // Les treize mois courent depuis la plus tardive de la date du message et de sa dernière citation.
    await ranger(titulaire, [
      ["vieux", 400], ["vieux-envoye", 400, { sens: "envoye" }], ["vieux-attend", 400, { attend: 1 }], ["vieux-outil", 500, { source: "outil", lu: 0, cite: 400 }],
      ["recent", 380, { cite: 380 }], ["vieux-cite-hier", 500, { cite: 1 }], ["vieux-outil-cite-hier", 500, { source: "outil", lu: 0, cite: 1 }],
      ["vieux-a-extraire", 400, { lu: 0 }], ["vieux-propose", 400], ["vieux-brouillon", 400], ["vieux-garde", 400], [null, 400, { source: null }],
    ]);
    await dans(titulaire, async (m) => {
      for (const [x, etat] of [["vieux-brouillon", "propose"], ["vieux-garde", "garde"], ["vieux", "ecarte"]])
        m.sql("INSERT INTO brouillons (mail, texte_c, etat, cree_le, maj_le) VALUES ((SELECT id FROM mails WHERE externe = ?), ?, ?, 0, 0)", x, await m.c("Bonjour.", "brouillons:texte"), etat);
      const evenement = async (externe: string | null, debut: string, fin: string, age: number) =>
        m.sql("INSERT INTO evenements (titre_c, debut, fin, avec_c, cree_le, externe) VALUES (?, ?, ?, ?, ?, ?)", await m.c("Rendez-vous", "evenements:titre"), debut, fin, await m.c('["julie@exemple.fr"]', "evenements:avec"), Date.now() - age * JOUR, externe);
      const le = (age: number) => new Date(Date.now() - age * JOUR).toISOString();
      await evenement("ev-vieux", le(401), le(400), 410);
      await evenement("ev-vieux-jour", le(402).slice(0, 10), le(401).slice(0, 10), 410);
      await evenement("ev-a-venir", le(-10), le(-9), 410);
      await evenement("ev-fini-hier", le(500), le(1), 410);
      await evenement(null, le(401), le(400), 410);
      await evenement("ev-entre-tard", le(900), le(899), 30);
    });
    const [{ id }] = await lignes(titulaire, "SELECT id FROM mails WHERE externe = 'vieux-propose'");
    await poserProposition(titulaire, "t-propose", "archiver_mail", { id });
    await nuit(titulaire);
    const l = await mails(titulaire);
    expect(l).toHaveLength(12);
    const restent = l.filter((x) => x.de && x.a && x.sujet).map((x) => x.externe);
    expect(restent).toEqual(["recent", "vieux-cite-hier", "vieux-outil-cite-hier", "vieux-a-extraire", "vieux-propose", "vieux-brouillon", "vieux-garde", null]);
    expect(l.filter((x) => !x.de && !x.a && !x.sujet && !x.attend)).toHaveLength(4);
    expect((await lignes(titulaire, "SELECT externe FROM evenements WHERE titre_c <> '' AND avec_c IS NOT NULL ORDER BY id")).map((x) => x.externe)).toEqual(["ev-a-venir", "ev-fini-hier", null, "ev-entre-tard"]);
    expect(await nombre(titulaire, "evenements")).toBe(6);
    // Un vide ne s'affiche pas comme une ligne cassée.
    const exp = (await appel("/export", jeton)).corps as Json;
    expect([exp.mails.length, exp.agenda.length]).toEqual([8, 4]);
    expect(((await appel("/brouillons", jeton)).corps as Json[]).map((b) => [b.etat, b.sujet])).toEqual([["propose", "Devis"], ["garde", "Devis"]]);
    // Une proposition illisible : rien ne se vide, et l'erreur se dit.
    await lignes(titulaire, "UPDATE a_valider SET entree_c = 'abîmée'");
    await lignes(titulaire, "UPDATE mails SET le = 0, cite_le = 0 WHERE externe = 'recent'");
    await expect(vrai(titulaire, (m) => purgerEntetes(m).then(() => "vidé", () => "refus"))).resolves.toBe("refus");
    expect(await nombre(titulaire, "mails", "externe = 'recent' AND sujet_c <> ''")).toBe(1);
  });

  it("une action faite hier sur un mail de 500 jours garde sa cible au Journal ; une proposition close aussi", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-cible@exemple.fr");
    await ranger(titulaire, [["archive", 500, { cite: 500 }], ["refuse", 500, { cite: 500 }]]);
    await lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('entetes_releve', 'fait')");
    // La proposition attend une nuit, puis se ferme ; l'action, elle, cite le mail au moment où elle vise (mains.viser).
    await poserProposition(titulaire, "t", "archiver_mail", { id: await numero(titulaire, "refuse") });
    await vrai(titulaire, async (m) => (await import("../src/titulaire/mains")).viser(m, "archiver_mail", { id: await numero(titulaire, "archive") }, false));
    await episode(titulaire, "archiver_mail", { id: await numero(titulaire, "archive") }, 1);
    await nuit(titulaire);
    const [{ id }] = await lignes(titulaire, "SELECT id FROM a_valider");
    expect((await appel(`/a-valider/${id}`, jeton, { decision: "non" })).statut).toBe(200);
    await nuit(titulaire);
    expect(await pleins(titulaire)).toEqual(["archive", "refuse"]);
    expect(((await appel("/journal", jeton)).corps as Json[]).map((x) => x.apercu.mail?.sujet)).toEqual(["Devis", "Devis"]);
  });

  it("le brouillon cite son mail : gardé après l'extraction, vidé la nuit qui suit s'il est écarté, sauf si une action l'a cité", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-brouillon@exemple.fr");
    await lire(jeton, titulaire);
    expect((await appel("/brouillons", jeton, {})).statut).toBe(200);
    const vus = async () => (await appel("/brouillons", jeton)).corps as Json[];
    const l = await vus();
    expect(l.length).toBeGreaterThan(1);
    const deBrouillon = "id IN (SELECT mail FROM brouillons)";
    expect(await nombre(titulaire, "mails", `${deBrouillon} AND cite_le IS NULL`)).toBe(0);
    // Repris par une source (le premier service avait lu la boîte avant elle) : l'extraction ne les vide pas.
    await lignes(titulaire, `UPDATE mails SET source = 'premier_service' WHERE ${deBrouillon}`);
    await lignes(titulaire, "UPDATE sources SET etat = 'finie'");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire, "source");
    expect(await nombre(titulaire, "mails", `${deBrouillon} AND source = 'gmail_recus' AND lu_par_ingestion = 1 AND sujet_c <> ''`)).toBe(l.length);
    // Le premier et le second écartés ; une action a visé le second depuis.
    const [a, b] = await lignes(titulaire, "SELECT id, mail FROM brouillons ORDER BY id LIMIT 2");
    await vrai(titulaire, async (m) => (await import("../src/titulaire/entetes")).citer(m, b.mail, Date.now() + 1000));
    for (const x of [a, b]) expect((await appel(`/brouillons/${x.id}`, jeton, { etat: "ecarte" })).statut).toBe(200);
    await nuit(titulaire);
    expect(await nombre(titulaire, "mails", `${deBrouillon} AND sujet_c = ''`)).toBe(1);
    expect((await mails(titulaire, `id = ${a.mail}`))[0]).toMatchObject({ de: 0, a: 0, sujet: 0 });
    expect((await vus()).every((x) => x.sujet)).toBe(true);
  });

  it("le titre d'un événement vidé ne fait pas bouger le score d'apprentissage", async () => {
    const { titulaire } = await inscrire("durees-score@exemple.fr");
    await dans(titulaire, async (m) => {
      const le = new Date(Date.now() - 420 * JOUR).toISOString();
      for (let i = 0; i < 10; i++) m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le, externe) VALUES (?, ?, ?, ?, ?)", await m.c("Point", "evenements:titre"), le, le, Date.now() - 420 * JOUR, `ev-${i}`);
    });
    const score = () => vrai(titulaire, async (m) => ({ evenements: acquis(m).evenements, score: (await etat(m)).score }));
    const avant = await score();
    expect(avant.evenements).toBe(10);
    await nuit(titulaire);
    expect(await nombre(titulaire, "evenements", "titre_c = ''")).toBe(10);
    expect(await score()).toEqual(avant);
  });

  it("le stock : la nuit vide ce que l'extraction aurait vidé, par lots relancés ; jamais ce que le Journal, une proposition ou un brouillon montre", async () => {
    const { jeton, titulaire } = await inscrire("durees-entetes-stock@exemple.fr");
    await ranger(titulaire, [
      ["recu", 20], ["envoye", 20, { sens: "envoye" }], ["attend", 20, { attend: 1 }], ["a-extraire", 20, { lu: 0 }], ["cite", 20, { cite: 2 }], ["journal", 500], ["repondu", 500],
      ["propose", 20], ["brouillon", 20], ["garde", 20], ["ecarte", 20], [null, 20, { source: null }],
    ]);
    await ranger(titulaire, Array.from({ length: LOT_PURGE + 10 }, (_, i) => [`lot-${i}`, 30] as [string, number]));
    await dans(titulaire, async (m) => {
      for (const [x, etat] of [["brouillon", "propose"], ["garde", "garde"], ["ecarte", "ecarte"]])
        m.sql("INSERT INTO brouillons (mail, texte_c, etat, cree_le, maj_le) VALUES ((SELECT id FROM mails WHERE externe = ?), ?, ?, 0, 0)", x, await m.c("Bonjour.", "brouillons:texte"), etat);
    });
    await poserProposition(titulaire, "t", "envoyer_mail", { ...ENVOI, en_reponse_a: await numero(titulaire, "propose") });
    await episode(titulaire, "archiver_mail", { id: await numero(titulaire, "journal") }, 5);
    await episode(titulaire, "envoyer_mail", { ...ENVOI, en_reponse_a: String(await numero(titulaire, "repondu")) }, 380);
    // Cité depuis par une autre action : la date de celle-ci ne recule pas la sienne.
    await episode(titulaire, "etiqueter_mail", { id: await numero(titulaire, "cite"), etiquette: "Devis" }, 5);
    // Ni un épisode plus vieux que le Journal, ni celui d'un autre outil, ne cite.
    await episode(titulaire, "archiver_mail", { id: await numero(titulaire, "recu") }, 400);
    await episode(titulaire, "autre_outil", { id: await numero(titulaire, "recu") }, 5);
    await nuit(titulaire);
    expect(await pleins(titulaire)).toEqual(["attend", "a-extraire", "cite", "journal", "repondu", "propose", "brouillon", "garde", null]);
    // Comme à l'extraction : l'adresse de celui à qui le titulaire a écrit reste.
    expect((await mails(titulaire, "externe = 'envoye'"))[0]).toMatchObject({ de: 0, a: 1, sujet: 0 });
    expect((await mails(titulaire, "externe = 'recu'"))[0]).toMatchObject({ de: 0, a: 0, sujet: 0 });
    expect(await compteur(titulaire, "purges_entetes_mails")).toBe(LOT_PURGE + 13);
    // À la date de l'action, jamais à celle de la nuit.
    const age = async (x: string) => Math.round((Date.now() - Number(await cite(titulaire, x))) / JOUR);
    expect([await age("journal"), await age("repondu"), await age("propose"), await age("cite"), await cite(titulaire, "recu")]).toEqual([5, 380, 0, 2, null]);
    expect(((await appel("/journal", jeton)).corps as Json[]).some((x) => x.apercu?.outil === "archiver_mail" && x.apercu.mail?.sujet === "Devis")).toBe(true);
    // Une seule fois : un épisode illisible ensuite n'arrête plus rien.
    await lignes(titulaire, "UPDATE episodes SET resume_c = 'abîmé'");
    await ranger(titulaire, [["apres", 20]]);
    await nuit(titulaire);
    expect(await pleins(titulaire)).not.toContain("apres");
    expect(await compteur(titulaire, "entetes_releve_illisibles")).toBe(0);
  });

  it("le relevé lit tout le Journal, au-delà d'un lot ; un mail étiqueté, sans rien d'autre, est cité", async () => {
    const { titulaire } = await inscrire("durees-entetes-releve-lots@exemple.fr");
    await ranger(titulaire, [["archive", 500], ["etiquete", 500], ["libre", 500]]);
    await episode(titulaire, "archiver_mail", { id: await numero(titulaire, "archive") }, 9);
    await dans(titulaire, async (m) => {
      const resume = await m.c("envoyer_mail {}", "episodes:resume");
      for (let i = 0; i < LOT_PURGE + 5; i++) m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'fait', ?)", resume, Date.now() - 8 * JOUR);
    });
    await episode(titulaire, "etiqueter_mail", { id: await numero(titulaire, "etiquete"), etiquette: "Devis" }, 7);
    await nuit(titulaire);
    expect(await pleins(titulaire)).toEqual(["archive", "etiquete"]);
    const age = async (x: string) => Math.round((Date.now() - Number(await cite(titulaire, x))) / JOUR);
    expect([await age("archive"), await age("etiquete")]).toEqual([9, 7]);
  });

  it("le relevé : un épisode illisible arrête la nuit, recommencée la suivante, et n'en bloque que six ; sans clé, aucune ne compte", async () => {
    const { titulaire } = await inscrire("durees-entetes-releve@exemple.fr");
    await ranger(titulaire, [["vise", 20], ["libre", 20]]);
    await episode(titulaire, "archiver_mail", { id: await numero(titulaire, "libre") }, 400);
    await episode(titulaire, "archiver_mail", { id: await numero(titulaire, "vise") }, 5);
    const [{ id, resume_c }] = await lignes(titulaire, "SELECT id, resume_c FROM episodes ORDER BY id DESC LIMIT 1");
    const releve = async () => (await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'entetes_releve'"))[0]?.valeur ?? null;
    const passer = () => vrai(titulaire, (m) => purgerEntetes(m).then(() => "vidé", () => "arrêtée"));
    // La clé absente : ni la nuit ni l'épisode n'y sont pour rien.
    await vrai(titulaire, async (m) => {
      const c = m.c;
      (m as unknown as Json).c = () => Promise.reject(new Error("clé de zone absente"));
      try {
        await expect(purgerEntetes(m)).rejects.toThrow("clé de zone absente");
      } finally {
        m.c = c;
      }
    });
    expect([await releve(), await pleins(titulaire)]).toEqual([null, ["vise", "libre"]]);
    await lignes(titulaire, "UPDATE episodes SET resume_c = 'abîmé' WHERE id = ?", id);
    expect([await passer(), await passer(), await releve(), await pleins(titulaire)]).toEqual(["arrêtée", "arrêtée", "2", ["vise", "libre"]]);
    // Réparé : le relevé reprend du début, et le Journal garde sa cible.
    await lignes(titulaire, "UPDATE episodes SET resume_c = ? WHERE id = ?", resume_c, id);
    expect([await passer(), await releve(), await pleins(titulaire)]).toEqual(["vidé", "fait", ["vise"]]);
    // Jamais réparé : la septième nuit passe outre.
    await lignes(titulaire, "UPDATE episodes SET resume_c = 'abîmé' WHERE id = ?", id);
    await lignes(titulaire, "DELETE FROM reglages WHERE cle = 'entetes_releve'");
    await ranger(titulaire, [["libre-aussi", 20]]);
    const issues: string[] = [];
    for (let i = 0; i < 7; i++) issues.push(await passer());
    expect(issues).toEqual([...Array(6).fill("arrêtée"), "vidé"]);
    expect([await releve(), await pleins(titulaire)]).toEqual(["fait", ["vise"]]);
  });

  it("la migration 36 : un mail d'un outil, ou pas encore extrait, ou du premier service, tient pour cité à sa date ; celui d'un brouillon, à la sienne ; les autres jamais", async () => {
    const { titulaire } = await inscrire("durees-entetes-migration@exemple.fr");
    await ranger(titulaire, [["outil", 300, { source: "outil", lu: 0 }], ["a-extraire", 10, { lu: 0 }], ["extrait", 10], ["brouillon", 10], ["ecarte", 10], [null, 10, { source: null, lu: 0 }],
      ["premier", 10, { source: "premier_service" }], ["premier-brouillon", 10, { source: "premier_service" }], ["premier-ecarte", 10, { source: "premier_service" }]]);
    const cree = Date.now() - 5 * JOUR;
    await dans(titulaire, async (m) => {
      for (const [x, etat] of [["brouillon", "garde"], ["ecarte", "ecarte"], ["premier-brouillon", "propose"], ["premier-ecarte", "ecarte"]])
        m.sql("INSERT INTO brouillons (mail, texte_c, etat, cree_le, maj_le) VALUES ((SELECT id FROM mails WHERE externe = ?), ?, ?, ?, 0)", x, await m.c("Bonjour.", "brouillons:texte"), etat, cree);
    });
    // Une instance de la version 35, réveillée par la nouvelle ; puis une pas encore née, reconnue à la colonne qui manque.
    const reveiller = async (nee: boolean) =>
      runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
        const { m } = o as unknown as { m: VraiMagasin };
        m.sql("ALTER TABLE mails DROP COLUMN cite_le");
        if (nee) m.poser("schema", 35);
        else m.sql("DELETE FROM reglages WHERE cle = 'schema'");
        (o as unknown as { migrer(): void }).migrer();
        return m.reglage("schema");
      });
    expect(await reveiller(true)).toBe("40");
    const l = await lignes(titulaire, "SELECT externe, cite_le, le FROM mails ORDER BY id");
    expect(l.map((x) => [x.externe, x.cite_le === x.le ? "sa date" : x.cite_le === cree ? "son brouillon" : x.cite_le])).toEqual([
      ["outil", "sa date"], ["a-extraire", "sa date"], ["extrait", null], ["brouillon", "son brouillon"], ["ecarte", null], [null, null],
      ["premier", "sa date"], ["premier-brouillon", "son brouillon"], ["premier-ecarte", "sa date"],
    ]);
    expect(await reveiller(false)).toBeNull();
    expect(await lignes(titulaire, "SELECT externe, cite_le, le FROM mails ORDER BY id")).toEqual(l);
  });
});

describe("les purges de la nuit passent pour tous", () => {
  const vieillesTraces = async (titulaire: string) => {
    await lignes(titulaire, "INSERT INTO etapes (trace, tache, genre, debut) VALUES ('t', 't', 'tour', ?)", Date.now() - 31 * JOUR);
    await poserReprise(titulaire, "t", "faite", Date.now() - 31 * JOUR);
    await poserWorkflow(titulaire, "w", "finie", Date.now() - 31 * JOUR);
  };
  const reste = async (titulaire: string) => [await nombre(titulaire, "etapes"), await nombre(titulaire, "reprises"), await nombre(titulaire, "workflows")];

  it.each([["sans aucune source", null], ["coupé par MEGGA", "coupe_megga"], ["en attente d'un paiement", "attente"]])("un titulaire %s : les traces, les reprises et les workflows clos de 30 jours s'effacent", async (nom, cas) => {
    const { titulaire } = await inscrire(`durees-tous-${cas ?? "libre"}@exemple.fr`);
    await vieillesTraces(titulaire);
    if (cas === "coupe_megga") await lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('coupe_megga', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'");
    // Le paiement ouvert pour ce titulaire, sans abonnement : le clone attend (comme reprise-c.test.ts).
    if (cas === "attente")
      await vrai(titulaire, async (m) => {
        const o = m as unknown as { env: Record<string, unknown> };
        o.env = new Proxy(o.env, { get: (x, k) => ({ PAIEMENT: "test", STRIPE_CLE: "rk_test_durees", PAIEMENT_TEST_TITULAIRES: titulaire } as Record<string | symbol, unknown>)[k] ?? x[k as string] });
        expect(abonnement.arrete(m)).toBe(true);
      });
    expect(await nombre(titulaire, "echeances", "genre = 'consolidation'")).toBe(0);
    await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'mesures'");
    // Une alarme quelconque pose la nuit si elle manque ; la nuit fait le reste.
    await dans(titulaire, async (m) => void m.sql("INSERT INTO echeances (genre, quand, donnees) VALUES ('expiration', 0, '{}')"));
    const stub = await instanceDe(env, titulaire, "europe");
    await vrai(titulaire, async (m) => m.ctx.storage.setAlarm(Date.now() + 60_000));
    await runDurableObjectAlarm(stub);
    expect({ nom, nuit: await nombre(titulaire, "echeances", "genre = 'mesures'") }).toEqual({ nom, nuit: 1 });
    await jouer(titulaire, "mesures", 1);
    expect(await reste(titulaire)).toEqual([0, 0, 0]);
  });

  it("une purge en panne n'empêche ni les autres, ni la nuit suivante", async () => {
    const { titulaire } = await inscrire("durees-panne@exemple.fr");
    await vieillesTraces(titulaire);
    await echanges(titulaire, 2, 400);
    // Les épisodes et l'activité ne se lisent plus : leurs purges tombent, pas celles d'à côté.
    await lignes(titulaire, "ALTER TABLE episodes RENAME TO episodes_perdus");
    await lignes(titulaire, "ALTER TABLE activite RENAME TO activite_perdue");
    await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'mesures'");
    await lignes(titulaire, "INSERT INTO connexions (le) VALUES (0)");
    await nuit(titulaire);
    expect(await compteur(titulaire, "purges_en_panne")).toBeGreaterThan(0);
    expect(await reste(titulaire)).toEqual([0, 0, 0]);
    expect(await nombre(titulaire, "echanges", "canal = 'app'")).toBe(0);
    expect(await nombre(titulaire, "echeances", "genre = 'mesures'")).toBe(1);
  });
});
