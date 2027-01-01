// Le lot S9 du plan 29, les purges de nuit (choix de Julien du 14.12.2026) : 500 lignes au plus par table et par nuit ; les
// mesures de plus de treize mois déjà poussées ; les propositions closes 90 jours après la plus tardive de leur création et de
// leur échéance ; les sorties closes de plus de treize mois avec leur épisode ; les épisodes de plus de treize mois. Une ligne
// encore référencée reste ; le score d'apprentissage ne bouge pas.

import { beforeEach, describe, expect, it } from "vitest";
import { JOUR_MS, jourDe } from "../commun/mesures";
import * as apprentissage from "../src/titulaire/apprentissage";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { LOT_PURGE, purgerNuit } from "../src/titulaire/purges";
import { dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const MAINTENANT = Date.now();
const VIEUX = MAINTENANT - 401 * JOUR_MS;
const RECENT = MAINTENANT - 10 * JOUR_MS;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const nombre = async (titulaire: string, table: string, ou = "1") => (await lignes(titulaire, `SELECT COUNT(*) AS n FROM ${table} WHERE ${ou}`))[0].n as number;
const purger = (titulaire: string) => dans(titulaire, async (m) => purgerNuit(m as unknown as VraiMagasin, MAINTENANT));
const score = (titulaire: string) => dans(titulaire, async (m) => apprentissage.acquis(m as unknown as VraiMagasin));

async function episode(titulaire: string, le: number, resultat: string, tache: string | null = null): Promise<number> {
  return dans(titulaire, async (m) => {
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'envoyer', ?, ?, ?)", tache, await m.c("envoyer_mail {}", "episodes:resume"), resultat, le);
    return (m.sql("SELECT last_insert_rowid() AS id") as { id: number }[])[0].id;
  });
}
async function sortie(titulaire: string, ep: number | null, etat: string, cree_le: number): Promise<number> {
  return dans(titulaire, async (m) => {
    m.sql("INSERT INTO sorties (episode, genre, part_le, etat, cree_le) VALUES (?, 'mail', ?, ?, ?)", ep, cree_le, etat, cree_le);
    return (m.sql("SELECT last_insert_rowid() AS id") as { id: number }[])[0].id;
  });
}
async function proposition(titulaire: string, tache: string, etat: string, cree_le: number, expire_le = cree_le): Promise<number> {
  return dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, etat, cree_le, expire_le) VALUES (?, 'mails', 'envoyer', 'envoyer_mail', ?, 'essai', ?, ?, ?)",
      tache, await m.c("{}", "a_valider:entree"), etat, cree_le, expire_le,
    );
    return (m.sql("SELECT last_insert_rowid() AS id") as { id: number }[])[0].id;
  });
}
const workflowOuvert = (titulaire: string, id: string, attend: number | null = null) =>
  lignes(titulaire, "INSERT INTO workflows (id, workflow, etat, etat_c, attend, cree_le, maj_le) VALUES (?, 'a.b', 'en_pause', '', ?, ?, ?)", id, attend, VIEUX, VIEUX);

beforeEach(viderJournaux);

describe("les purges de nuit", () => {
  it("les lignes closes et anciennes partent ; les récentes et les référencées restent ; le score ne bouge pas", async () => {
    const { titulaire } = await inscrire("s9-purges@exemple.fr");
    // Les épisodes : un vieux validé, un vieux retouché, un vieux d'une tâche dont le workflow est en pause, un récent.
    const vieuxValide = await episode(titulaire, VIEUX, "valide");
    const vieuxRetouche = await episode(titulaire, VIEUX, "retouche");
    await workflowOuvert(titulaire, "wf-ouvert");
    const tenu = await episode(titulaire, VIEUX, "valide", "wf-ouvert");
    const recent = await episode(titulaire, RECENT, "valide");
    // Les sorties : une vieille partie avec son épisode, une vieille partie dont l'épisode a une autre sortie en attente,
    // une en attente (jamais purgée), une récente.
    const epParti = await episode(titulaire, VIEUX, "valide_lot");
    const partie = await sortie(titulaire, epParti, "parti", VIEUX);
    const epPartage = await episode(titulaire, VIEUX, "valide");
    const partieDuPartage = await sortie(titulaire, epPartage, "annule", VIEUX);
    await sortie(titulaire, epPartage, "en_attente", VIEUX);
    // Les identifiants croissent avec le temps : la vieille incertaine avant la récente.
    const incertaine = await sortie(titulaire, null, "incertain", VIEUX);
    await sortie(titulaire, null, "echec", RECENT);
    // Les propositions : une close de 91 jours, une close dont l'échéance est récente, une qu'un workflow attend, une en attente.
    const close = await proposition(titulaire, "t-libre", "valide", MAINTENANT - 91 * JOUR_MS);
    await proposition(titulaire, "t-libre", "expire", MAINTENANT - 200 * JOUR_MS, MAINTENANT - 30 * JOUR_MS);
    const attendue = await proposition(titulaire, "wf-attend", "valide", MAINTENANT - 200 * JOUR_MS);
    await workflowOuvert(titulaire, "wf-attend", attendue);
    await proposition(titulaire, "t-autre", "en_attente", MAINTENANT - 200 * JOUR_MS);
    // Une close d'une tâche fille, dont la tâche de départ a une reprise qui attend : tenue.
    await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, cree_le, trace, parent) VALUES ('t-fille', 'delegation', 'standard', 'finie', ?, 't-racine', 't-racine')", VIEUX);
    await lignes(titulaire, "INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES ('t-racine', '', '', 'attend', ?, ?)", VIEUX, MAINTENANT + JOUR_MS);
    const tenueParSaRacine = await proposition(titulaire, "t-fille", "valide", MAINTENANT - 200 * JOUR_MS);
    // Une close d'une tâche dont une autre proposition attend encore : tenue.
    const tenueParSaTache = await proposition(titulaire, "t-autre", "refuse", MAINTENANT - 200 * JOUR_MS);
    // Les mesures : une vieille poussée, une vieille pas encore poussée, une récente.
    const ancien = jourDe(VIEUX);
    await lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('mesures_poussees', ?)", String(ancien));
    await lignes(titulaire, "INSERT INTO mesures_gestes (jour, geste, application, version, issue, motif, n, duree_ms) VALUES (?, 'g', 'a', 1, 'ok', '', 1, 1), (?, 'g', 'a', 1, 'ok', '', 1, 1)", ancien, jourDe(RECENT));
    await lignes(titulaire, "INSERT INTO mesures_workflows (jour, workflow, specialiste, lanceur, issue, motif, n, credits, cout, duree_ms) VALUES (?, 'a.b', '', 'titulaire', 'finie', '', 1, 0, 0, 0), (?, 'a.b', '', 'titulaire', 'finie', '', 1, 0, 0, 0)", ancien, ancien + JOUR_MS);

    const avant = await score(titulaire);
    const n = await purger(titulaire);
    expect(await score(titulaire)).toEqual(avant);
    expect(n).toMatchObject({ mesures_gestes: 1, mesures_workflows: 1, a_valider: 1, sorties: 3, episodes_des_sorties: 1, episodes: 2 });

    const episodes = (await lignes(titulaire, "SELECT id FROM episodes ORDER BY id")).map((x) => x.id);
    expect(episodes).not.toContain(vieuxValide);
    expect(episodes).not.toContain(vieuxRetouche);
    expect(episodes).not.toContain(epParti);
    expect(episodes).toEqual(expect.arrayContaining([tenu, recent, epPartage]));
    const sorties = (await lignes(titulaire, "SELECT id, etat FROM sorties ORDER BY id")).map((x) => x.id);
    expect(sorties).not.toContain(partie);
    expect(sorties).not.toContain(partieDuPartage);
    expect(sorties).not.toContain(incertaine);
    expect(await nombre(titulaire, "sorties", "etat = 'en_attente'")).toBe(1);
    expect(await nombre(titulaire, "sorties", "etat = 'echec'")).toBe(1);
    const props = (await lignes(titulaire, "SELECT id FROM a_valider")).map((x) => x.id);
    expect(props).not.toContain(close);
    expect(props).toContain(attendue);
    expect(props).toContain(tenueParSaTache);
    expect(props).toContain(tenueParSaRacine);
    expect(props).toHaveLength(5);
    expect(await lignes(titulaire, "SELECT jour FROM mesures_gestes")).toEqual([{ jour: jourDe(RECENT) }]);
    expect(await lignes(titulaire, "SELECT jour FROM mesures_workflows")).toEqual([{ jour: ancien + JOUR_MS }]);
    // Une seconde nuit n'efface plus rien.
    expect(Object.values(await purger(titulaire)).every((x) => x === 0)).toBe(true);
  });

  it("au plus 500 lignes par table et par nuit ; le reste la nuit suivante, le score toujours le même", async () => {
    const { titulaire } = await inscrire("s9-purges-lot@exemple.fr");
    await dans(titulaire, async (m) => {
      const r = await m.c("envoyer_mail {}", "episodes:resume");
      for (let i = 0; i < LOT_PURGE + 20; i++) m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, ?, ?)", r, i % 2 ? "valide" : "retouche", VIEUX);
    });
    const avant = await score(titulaire);
    expect((await purger(titulaire)).episodes).toBe(LOT_PURGE);
    expect(await nombre(titulaire, "episodes")).toBe(20);
    expect(await score(titulaire)).toEqual(avant);
    expect((await purger(titulaire)).episodes).toBe(20);
    expect(await nombre(titulaire, "episodes")).toBe(0);
    expect(await score(titulaire)).toEqual(avant);
  });
});
