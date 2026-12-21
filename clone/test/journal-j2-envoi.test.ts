// Le lot J2 du Journal : l'envoi d'un mail tenu pendant que la confirmation de son annulation est ouverte (src/titulaire/mains.ts,
// tenir et lacher ; routes POST /journal/:id/tenir et /journal/:id/lacher). Tenu, il ne part pas avant son heure, une échéance
// d'avant ne fait rien ; chaque appel le tient une minute de plus, jamais au-delà de dix minutes après sa création ; lâché, il
// reprend ce qui restait de sa fenêtre ; une tenue qui n'est plus rappelée finit seule et le mail part.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as mains from "../src/titulaire/mains";
import { appel, dans, inscrire, journal, jouer, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const MINUTE = 60_000;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const outil = async (jeton: string, nom: string, entree: unknown) =>
  (((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[]).find((a) => a.outil === nom)!;

async function brancher(jeton: string, service: string, code: string, ecriture = false) {
  const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
}

/** Un mail validé, dans sa fenêtre : sa ligne du journal (l'épisode, que les routes prennent) et sa sortie. */
async function mailEnAttente(courriel: string) {
  const t = await inscrire(courriel);
  await brancher(t.jeton, "gmail", "code-gmail");
  await brancher(t.jeton, "gmail", "code-ecriture", true);
  const a = await outil(t.jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie" });
  const oui = (await appel(`/a-valider/${a.aValider}`, t.jeton, { decision: "oui" })).corps;
  expect(oui).toMatchObject({ etat: "valide", envoi: expect.any(Number) });
  const [s] = await lignes(t.titulaire, "SELECT id FROM sorties WHERE episode = ?", oui.envoi);
  await viderJournaux();
  return { ...t, episode: oui.envoi as number, sortie: s.id as number };
}

const sortie = async (titulaire: string, id: number) => (await lignes(titulaire, "SELECT etat, part_le, reste, essais, cree_le FROM sorties WHERE id = ?", id))[0];
const echeances = async (titulaire: string, id: number) =>
  (await lignes(titulaire, "SELECT quand FROM echeances WHERE genre = 'envoi' AND json_extract(donnees, '$.id') = ? ORDER BY quand", id)).map((e) => e.quand as number);
const tenir = (jeton: string, episode: number | string) => appel(`/journal/${episode}/tenir`, jeton, {});
const lacher = (jeton: string, episode: number | string) => appel(`/journal/${episode}/lacher`, jeton, {});
/** Les mails partis chez Gmail depuis le dernier vidage. */
const envois = async () => (await journal()).filter((x) => x.methode === "POST" && x.chemin.endsWith("/messages/send"));
/** L'alarme de l'instance, jouée tout de suite : seules les échéances dues partent. */
const alarme = async (titulaire: string) => runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
/** L'heure de la tenue passée, comme si la console ne la rappelait plus : son échéance due. */
const tenuePassee = (titulaire: string, id: number) =>
  lignes(titulaire, "UPDATE sorties SET part_le = ? WHERE id = ?", Date.now() - 1, id).then(() =>
    lignes(titulaire, "UPDATE echeances SET quand = 0 WHERE genre = 'envoi' AND json_extract(donnees, '$.id') = ?", id),
  );

const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
const relacher = () => retenue({ mot: null });
async function attendreRetenue(): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if (((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues >= 1) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("aucun envoi retenu");
}

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("tenir l'envoi pendant la confirmation (lot J2)", () => {
  it("tenir garde ce qui restait de la fenêtre et repousse le départ d'une minute ; lâcher le rend, depuis maintenant", async () => {
    const { jeton, titulaire, episode, sortie: id } = await mailEnAttente("j2-tenir@exemple.fr");
    const avant = await sortie(titulaire, id);
    expect(avant).toMatchObject({ etat: "en_attente", reste: null, essais: 0 });

    const t = await tenir(jeton, episode);
    expect(t).toEqual({ statut: 200, corps: { tenu: true, part: expect.any(String) } });
    const tenu = await sortie(titulaire, id);
    expect(tenu.part_le).toBe(new Date(t.corps.part).getTime());
    expect(tenu.reste).toBeGreaterThan(0);
    expect(tenu.reste).toBeLessThanOrEqual(avant.part_le - avant.cree_le);
    expect(tenu.part_le - Date.now()).toBeGreaterThan(MINUTE - 5_000);
    expect(tenu.part_le - Date.now()).toBeLessThanOrEqual(MINUTE);
    // Une seule échéance : celle de la tenue.
    expect(await echeances(titulaire, id)).toEqual([tenu.part_le]);

    // Rappelée : une minute de plus, le reste du premier appel gardé.
    const encore = await tenir(jeton, episode);
    expect(encore.statut).toBe(200);
    expect((await sortie(titulaire, id)).reste).toBe(tenu.reste);
    expect(await echeances(titulaire, id)).toHaveLength(1);

    const l = await lacher(jeton, episode);
    expect(l).toEqual({ statut: 200, corps: { lache: true, part: expect.any(String) } });
    const lache = await sortie(titulaire, id);
    // Lâché : reste à -1, et part_le respecté jusqu'au bout.
    expect(lache).toMatchObject({ etat: "en_attente", reste: -1, part_le: new Date(l.corps.part).getTime() });
    const restant = await dans(titulaire, async () => lache.part_le - Date.now());
    expect(restant).toBeLessThanOrEqual(tenu.reste);
    expect(restant).toBeGreaterThan(tenu.reste - 5_000);
    expect(await echeances(titulaire, id)).toEqual([lache.part_le]);
    // Lâcher un mail qui n'est pas tenu ne change rien.
    expect((await lacher(jeton, episode)).corps).toEqual({ lache: true, part: l.corps.part });
    expect(await sortie(titulaire, id)).toEqual(lache);

    // Une échéance de la tenue restée dans la file, arrivée après le lâcher : rien ne part avant l'heure rendue.
    await lignes(titulaire, "INSERT INTO echeances (genre, quand, donnees) VALUES ('envoi', 0, json_object('id', ?))", id);
    await alarme(titulaire);
    expect(await envois()).toEqual([]);
    expect(await sortie(titulaire, id)).toEqual(lache);
    // Tenu de nouveau après le lâcher : son reste se relit dans part_le.
    expect((await tenir(jeton, episode)).statut).toBe(200);
    expect((await sortie(titulaire, id)).reste).toBeLessThanOrEqual(tenu.reste);
    expect((await sortie(titulaire, id)).reste).toBeGreaterThanOrEqual(0);

    // Sa fenêtre passée, il part.
    await tenuePassee(titulaire, id);
    await alarme(titulaire);
    expect(await envois()).toHaveLength(1);
    expect(await sortie(titulaire, id)).toMatchObject({ etat: "parti", reste: null });
    expect((await tenir(jeton, episode)).statut).toBe(400);
  });

  it("une échéance d'avant la tenue ne fait rien ; la tenue plus rappelée finit à son heure et le mail part", async () => {
    const { jeton, titulaire, episode, sortie: id } = await mailEnAttente("j2-vieille-echeance@exemple.fr");
    expect((await tenir(jeton, episode)).statut).toBe(200);
    const tenu = await sortie(titulaire, id);
    // L'échéance de la fenêtre, déjà prise par une alarme avant la tenue : elle arrive quand même.
    await lignes(titulaire, "INSERT INTO echeances (genre, quand, donnees) VALUES ('envoi', 0, json_object('id', ?))", id);
    await alarme(titulaire);
    expect(await envois()).toEqual([]);
    expect(await sortie(titulaire, id)).toEqual(tenu);
    expect(await echeances(titulaire, id)).toEqual([tenu.part_le]);

    // Plus rappelée (la confirmation fermée sans réponse) : à son heure, la tenue finit et le mail part.
    await tenuePassee(titulaire, id);
    await alarme(titulaire);
    expect(await envois()).toHaveLength(1);
    expect(await sortie(titulaire, id)).toMatchObject({ etat: "parti", reste: null });
  });

  it("jamais au-delà de dix minutes après la création du mail : la tenue s'arrête à la borne, puis elle est refusée", async () => {
    const { jeton, titulaire, episode, sortie: id } = await mailEnAttente("j2-borne@exemple.fr");
    const cree = Date.now() - 10 * MINUTE + 30_000;
    await lignes(titulaire, "UPDATE sorties SET cree_le = ? WHERE id = ?", cree, id);
    expect((await tenir(jeton, episode)).statut).toBe(200);
    const tenu = await sortie(titulaire, id);
    expect(tenu.part_le).toBe(cree + 10 * MINUTE);
    // La borne passée : plus de tenue ; le mail garde son heure et partira à elle.
    await lignes(titulaire, "UPDATE sorties SET cree_le = ? WHERE id = ?", Date.now() - 10 * MINUTE - 1_000, id);
    expect(await tenir(jeton, episode)).toEqual({ statut: 400, corps: { erreur: "envoi introuvable ou déjà parti" } });
    expect((await sortie(titulaire, id)).part_le).toBe(tenu.part_le);
    await tenuePassee(titulaire, id);
    await alarme(titulaire);
    expect(await sortie(titulaire, id)).toMatchObject({ etat: "parti", reste: null });
  });

  it("annulé pendant la tenue : il ne part pas, sa tenue est oubliée", async () => {
    const { jeton, titulaire, episode, sortie: id } = await mailEnAttente("j2-annule@exemple.fr");
    expect((await tenir(jeton, episode)).statut).toBe(200);
    expect((await appel(`/journal/${episode}/annuler`, jeton, {})).corps).toEqual({ annule: true });
    expect(await sortie(titulaire, id)).toMatchObject({ etat: "annule", reste: null });
    await tenuePassee(titulaire, id);
    await alarme(titulaire);
    expect(await envois()).toEqual([]);
    expect((await sortie(titulaire, id)).etat).toBe("annule");
    expect((await tenir(jeton, episode)).statut).toBe(400);
    expect((await lacher(jeton, episode)).statut).toBe(400);
  });

  it("refusé après un premier essai d'envoi, et pendant l'envoi ; un chemin sans numéro n'est pas une route", async () => {
    const { jeton, titulaire, episode, sortie: id } = await mailEnAttente("j2-en-vol@exemple.fr");
    // Pendant l'envoi : le mail est chez Gmail, plus rien ne le tient.
    await retenue({ mot: null, envoi: true, remettre: true });
    const jeu = jouer(titulaire, "envoi");
    await attendreRetenue();
    expect(await tenir(jeton, episode)).toEqual({ statut: 400, corps: { erreur: "envoi introuvable ou déjà parti" } });
    expect((await sortie(titulaire, id)).reste).toBeNull();
    await relacher();
    await jeu;
    expect(await sortie(titulaire, id)).toMatchObject({ etat: "parti", reste: null });

    // Après un premier essai (une réponse perdue, une instance redémarrée) : il a pu partir, il suit son cours.
    const autre = await mailEnAttente("j2-essai@exemple.fr");
    await lignes(autre.titulaire, "UPDATE sorties SET essais = 1 WHERE id = ?", autre.sortie);
    expect((await tenir(autre.jeton, autre.episode)).statut).toBe(400);
    expect((await lacher(autre.jeton, autre.episode)).statut).toBe(400);
    expect((await sortie(autre.titulaire, autre.sortie)).reste).toBeNull();
    expect((await tenir(autre.jeton, "abc")).statut).toBe(404);
    expect((await tenir(autre.jeton, 999_999)).statut).toBe(400);
  });

  it("le rattrapage des envois perdus ne touche pas un mail tenu", async () => {
    const { jeton, titulaire, episode, sortie: id } = await mailEnAttente("j2-perdus@exemple.fr");
    expect((await tenir(jeton, episode)).statut).toBe(200);
    const tenu = await sortie(titulaire, id);
    const avant = await echeances(titulaire, id);
    await dans(titulaire, async (m) => mains.relancerPerdus(m as unknown as VraiMagasin));
    expect(await sortie(titulaire, id)).toEqual(tenu);
    expect(await echeances(titulaire, id)).toEqual(avant);
    expect(await envois()).toEqual([]);
  });
});
