// Le point de reprise par étape (lot 2 de solidité, orphelines.ts, noterPoint) : après chaque tour d'une tâche du clone, son
// fil et l'état de sa boucle, chiffrés, publiés d'un bloc ; retirés à la fin de la tâche. Au réveil, une orpheline dont le
// point est publié et rien n'a bougé depuis est comptée « reprenable », jamais reprise ; puis close comme avant.

import { env, evictDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { noterPoint } from "../src/titulaire/orphelines";
import { FIL_MAX } from "../src/titulaire/reprise";
import { dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));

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
const lancer = (jeton: string, texte: string) =>
  SELF.fetch("https://clone.megga.ai/messages", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` }, body: JSON.stringify({ texte }) }).then(
    async (r) => ({ statut: r.status, corps: (await r.json()) as Json }),
  );

/**
 * Une demande en deux tours d'outils, tenue au second : l'appel du premier tour, écrit tel quel (sans échappement) dans la
 * requête du second, n'est dans aucune autre.
 */
async function auSecondTour(jeton: string, mot: string) {
  await retenir(`"requete":"${mot}"`);
  const p = lancer(jeton, suite([["chercher_mails", { requete: mot }], ["chercher_mails", { requete: `${mot}-b` }]]));
  await attendreRetenue();
  // Dans une boîte : rendue telle quelle, une promesse attendue l'attendrait.
  return { p };
}

const TABLES = ["taches", "demandes_en_vol", "actions_en_vol", "echanges", "episodes", "a_valider", "points_reprise", "envois"];
const photographier = (titulaire: string) => dans(titulaire, async (m) => Object.fromEntries(TABLES.map((t) => [t, m.sql(`SELECT * FROM ${t}`)])) as Record<string, Json[]>);
const remettre = (titulaire: string, p: Record<string, Json[]>) =>
  dans(titulaire, async (m) => {
    for (const t of TABLES) {
      m.sql(`DELETE FROM ${t}`);
      for (const l of p[t]) {
        const cols = Object.keys(l);
        m.sql(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => l[c]));
      }
    }
  });
const reveiller = async (titulaire: string) => {
  await evictDurableObject(await instanceDe(env, titulaire, "europe"));
  await dans(titulaire, async () => undefined);
};

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("le point de reprise d'une tâche du clone", () => {
  it("après chaque tour : publié, chiffré, un seul par tâche ; retiré à la fin", async () => {
    const { jeton, titulaire } = await inscrire("point-tour@exemple.fr");
    const { p } = await auSecondTour(jeton, "zz-point-tour");
    const points = await lignes(titulaire, "SELECT * FROM points_reprise");
    const [tache] = await lignes(titulaire, "SELECT id FROM taches WHERE parent IS NULL");
    expect(points).toMatchObject([{ tache: tache.id, rang: 1, publie: 1 }]);
    // Rien en clair ; le fil sous la clé de taches.fil_c, l'état sous la sienne.
    expect(JSON.stringify(points)).not.toContain("zz-point-tour");
    const lu = await vrai(titulaire, async (m) => ({
      fil: await m.d(points[0].fil_c as string, `taches:${tache.id}`),
      etat: JSON.parse(await m.d(points[0].etat_c as string, `points_reprise:${tache.id}:1`)) as Json,
    }));
    expect(lu.fil).toContain("zz-point-tour");
    expect(lu.etat).toMatchObject({ tours: 1, credits: 1, paye: true, lu: { aLu: true } });
    expect(JSON.stringify(lu.etat.nouveaux)).toContain("resultat");
    await relacher();
    expect((await p).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM points_reprise")).toEqual([{ n: 0 }]);
  });

  it("au réveil : une orpheline au point publié, rien n'ayant bougé depuis, comptée reprenable ; puis close, son point retiré", async () => {
    const { jeton, titulaire } = await inscrire("point-reveil@exemple.fr");
    const { p } = await auSecondTour(jeton, "zz-point-reveil");
    const photo = await photographier(titulaire);
    expect(photo.points_reprise).toHaveLength(1);
    await relacher();
    await p;
    await remettre(titulaire, photo);
    await reveiller(titulaire);
    expect(await compteur(titulaire, "orphelines_reprenables")).toBe(1);
    expect(await compteur(titulaire, "orphelines_point_depasse")).toBe(0);
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE parent IS NULL")).toEqual([{ etat: "interrompue" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM points_reprise")).toEqual([{ n: 0 }]);
    // Jamais reprise : aucune tâche de plus, aucun tour de plus.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches")).toEqual([{ n: 1 }]);
  });

  it("au réveil : une action en vol depuis le point, il ne vaut plus", async () => {
    const { jeton, titulaire } = await inscrire("point-en-vol@exemple.fr");
    const { p } = await auSecondTour(jeton, "zz-point-vol");
    const photo = await photographier(titulaire);
    await relacher();
    await p;
    await remettre(titulaire, photo);
    await vrai(titulaire, async (m) => {
      m.sql("INSERT INTO actions_en_vol (tache, domaine, genre, resume_c, le) VALUES (?, 'mails', 'envoyer', ?, ?)", photo.taches[0].id, await m.c("envoyer_mail {}", "actions_en_vol:resume"), Date.now());
    });
    await reveiller(titulaire);
    expect(await compteur(titulaire, "orphelines_reprenables")).toBe(0);
    expect(await compteur(titulaire, "orphelines_point_depasse")).toBe(1);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM points_reprise")).toEqual([{ n: 0 }]);
  });

  it("un fil qui ne serait pas gardé (un mail de Gmail lu), ou trop long : le point d'avant est retiré, aucun n'est écrit", async () => {
    const { titulaire } = await inscrire("point-garde@exemple.fr");
    await vrai(titulaire, async (m) => {
      await noterPoint(m, { tache: "t-garde", rang: 1, fil: "[]", garder: true, etat: { tours: 1 } });
      expect(m.sql("SELECT rang, publie FROM points_reprise")).toEqual([{ rang: 1, publie: 1 }]);
      await noterPoint(m, { tache: "t-garde", rang: 2, fil: "[]", garder: true, etat: { tours: 2 } });
      expect(m.sql("SELECT rang, publie FROM points_reprise")).toEqual([{ rang: 2, publie: 1 }]);
      await noterPoint(m, { tache: "t-garde", rang: 3, fil: "[]", garder: false, etat: { tours: 3 } });
      expect(m.sql("SELECT COUNT(*) AS n FROM points_reprise")).toEqual([{ n: 0 }]);
      await noterPoint(m, { tache: "t-garde", rang: 4, fil: "[]", garder: true, etat: { tours: 4 } });
      await noterPoint(m, { tache: "t-garde", rang: 5, fil: "x".repeat(FIL_MAX + 1), garder: true, etat: { tours: 5 } });
      expect(m.sql("SELECT COUNT(*) AS n FROM points_reprise")).toEqual([{ n: 0 }]);
    });
  });
});
