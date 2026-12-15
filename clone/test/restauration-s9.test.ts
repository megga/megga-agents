// Le lot S9 du plan 29, ce que ferme un retour à un instant donné appliqué (choix de Julien du 14.12.2026) : les propositions
// en attente closes comme échues, les workflows en pause, prêts ou en cours abandonnés (motif restauration), les reprises qui
// attendent ou sont prêtes abandonnées, les mails encore dans leur fenêtre annulés ; aucun texte visible nouveau. Un retour
// pas encore appliqué ne ferme rien.

import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JOUR_MS, jourDe } from "../commun/mesures";
import { PARTAGES } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Titulaire } from "../src/titulaire/instance";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as routines from "../src/titulaire/routines";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const SIGNET = "0000000a-0000000b-00000000-0123456789abcdef0123456789abcdef";
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const extraitUri = (o: unknown) => `EXTRAITURI:${encodeURIComponent(JSON.stringify(o))}`;
const ID = `${(PARTAGES as Json[]).find((y) => y.nom === "brouillon-campagne")!.specialistes[0]}.brouillon-campagne`;
const ENTREE = { audience: "a1b2c3d4e5", campagne: `Nos pains de fête arrivent le 15.\n${extraitUri({ objet: "Noël", apercu: "Pains", titre: "Noël 2026" })}`, sujet: "Campagne de Noël" };

async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
  await viderJournaux();
}

/** Un titulaire avec un workflow en pause sur son brouillon, une reprise qui attend, un mail dans sa fenêtre, un mail déjà tenté. */
async function avecDuEnCours(courriel: string) {
  const t = await inscrire(courriel);
  await brancher(t.jeton, "mailchimp");
  const w = (await dans(t.titulaire, async (m) => {
    const cles = Object.keys(ENTREE);
    return workflows.lancer(m as unknown as VraiMagasin, ID, ENTREE, { parLeTitulaire: true, tapes: cles, exacts: cles });
  })) as Json;
  expect(w).toMatchObject({ etat: "en_pause" });
  await dans(t.titulaire, async (m) => {
    m.sql("INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES ('t-reprise', '', '', 'attend', ?, ?)", Date.now(), Date.now() + JOUR_MS);
    m.sql("INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES ('t-faite', '', '', 'faite', ?, ?)", Date.now(), Date.now() + JOUR_MS);
    m.sql("INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES ('t-tournait', '', '', 'en_cours', ?, ?)", Date.now(), Date.now() + JOUR_MS);
    const ep = await m.c("envoyer_mail julie@exemple.fr Bonjour", "episodes:resume");
    m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", ep, Date.now());
    const e = (m.sql("SELECT last_insert_rowid() AS id") as { id: number }[])[0].id;
    m.sql("INSERT INTO sorties (episode, genre, entree_c, part_le, etat, essais, cree_le) VALUES (?, 'mail', 'x', ?, 'en_attente', 0, ?)", e, Date.now() + 60_000, Date.now());
    m.sql("INSERT INTO sorties (episode, genre, entree_c, part_le, etat, essais, cree_le) VALUES (NULL, 'mail', 'x', ?, 'en_attente', 1, ?)", Date.now() + 60_000, Date.now());
  });
  // Une routine du clone dont l'échéance est passée dans l'état rendu, et un « Lancer maintenant » en attente.
  const r = await appel("/routines", t.jeton, { agent: 1, consigne: "Fais le point.", frequence: { jour: "07:30" } });
  expect(r.statut).toBe(201);
  const routine = r.corps.id as number;
  await lignes(t.titulaire, "UPDATE echeances SET quand = ? WHERE genre = 'routine'", Date.now() - 3600_000);
  await lignes(t.titulaire, "INSERT INTO echeances (genre, quand, donnees) VALUES ('routine_lancee', ?, ?)", Date.now() - 1000, JSON.stringify({ id: routine }));
  return { ...t, id: w.id as string, routine };
}
const dansObjet = async <T>(titulaire: string, f: (o: Titulaire, m: VraiMagasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f(o as unknown as Titulaire, (o as unknown as { m: VraiMagasin }).m));

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

describe("après un retour à un instant donné appliqué", () => {
  it("tout ce qui attendait est fermé, compté, mesuré ; la marque des mesures va jusqu'à la veille", async () => {
    const { titulaire, id } = await avecDuEnCours("s9-restauration@exemple.fr");
    const r = await dansObjet(titulaire, async (o, m) => {
      m.poser("restauration_temoin", "temoin-1");
      return o.apresRestauration({ temoin: "temoin-2", vers: "2026-12-09T00:00:00.000Z", annuler: SIGNET });
    });
    expect(r).toMatchObject({ applique: true, fermes: { workflows: 1, reprises: 2, propositions: 1, mails: 1, routines: 1 } });
    expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "abandonnee" }]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE tache = ?", id)).toEqual([{ etat: "expire" }]);
    expect(await lignes(titulaire, "SELECT tache, etat FROM reprises ORDER BY tache")).toEqual([
      { tache: "t-faite", etat: "faite" },
      { tache: "t-reprise", etat: "abandonnee" },
      { tache: "t-tournait", etat: "abandonnee" },
    ]);
    // La routine due passe à sa prochaine occurrence, sans être lancée ; le « Lancer maintenant » est retiré. À la relance par
    // MEGGA, rien ne part tout de suite.
    const [e] = await lignes(titulaire, "SELECT quand, donnees FROM echeances WHERE genre = 'routine'");
    expect(e.quand).toBeGreaterThan(Date.now());
    expect(JSON.parse(e.donnees).coupee).toBeUndefined();
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'routine_lancee'")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT derniere, derniere_tache FROM routines")).toEqual([{ derniere: null, derniere_tache: null }]);
    await dansObjet(titulaire, (o) => o.couperParMegga(false));
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'routine' AND quand <= ?", Date.now())).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT etat, essais, entree_c IS NULL AS vide FROM sorties ORDER BY id")).toEqual([
      { etat: "annule", essais: 0, vide: 1 },
      // Déjà tenté : il a pu partir, il reste tel quel.
      { etat: "en_attente", essais: 1, vide: 0 },
    ]);
    expect(await lignes(titulaire, "SELECT issue, motif FROM mesures_workflows")).toEqual([{ issue: "abandonnee", motif: "restauration" }]);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'mesures_poussees'")).toEqual([{ valeur: String(jourDe(Date.now()) - JOUR_MS) }]);
    // Le clone reste coupé, comme avant S9, et la coupure a précédé les fermetures.
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'coupe_megga'")).toHaveLength(1);
  });

  it("le retour pas encore appliqué (le témoin encore là) : rien n'est fermé", async () => {
    const { titulaire, id } = await avecDuEnCours("s9-restauration-pas@exemple.fr");
    const r = await dansObjet(titulaire, async (o, m) => {
      m.poser("restauration_temoin", "temoin-1");
      return o.apresRestauration({ temoin: "temoin-1", vers: "2026-12-09T00:00:00.000Z", annuler: SIGNET });
    });
    expect(r.applique).toBe(false);
    expect(r).not.toHaveProperty("fermes");
    expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "en_pause" }]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE tache = ?", id)).toEqual([{ etat: "en_attente" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties WHERE etat = 'en_attente'")).toEqual([{ n: 2 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises WHERE etat = 'en_cours'")).toEqual([{ n: 1 }]);
  });
});

describe("les routines après un retour (avancerApresRestauration)", () => {
  it("chaque routine active recalée sur sa prochaine occurrence, sans être lancée, quelle que soit sa marque ; la « une fois » passée désactivée", async () => {
    const { jeton, titulaire } = await inscrire("s9-restauration-routines@exemple.fr");
    const cas = ["illisible", "coupee", "attente", "heure", "sans", "passee", "une_fois", "juste", "inactive"];
    const ids: Record<string, number> = {};
    for (const [i, c] of cas.entries()) {
      const r = await appel("/routines", jeton, { agent: 1, consigne: `Fais le point ${i}.`, frequence: { jour: "07:30" } });
      expect(r.statut, c).toBe(201);
      ids[c] = r.corps.id as number;
    }
    const maintenant = Date.now();
    const passee = maintenant - 3600_000;
    const ech = (c: string, quand: number, donnees: Json) =>
      lignes(titulaire, "UPDATE echeances SET quand = ?, donnees = ? WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", quand, JSON.stringify({ id: ids[c], ...donnees }), ids[c]);
    // Coupée par MEGGA (repoussée d'un an, marquée), le clone qui attend (un jour, marquée), la coupure générale (une heure, sans
    // marque), sans échéance du tout, une échéance passée sans marque.
    await ech("coupee", maintenant + 365 * 86_400_000, { prevue: passee, coupee: 1 });
    await ech("attente", maintenant + 86_400_000, { prevue: passee, attente: 1 });
    await ech("heure", maintenant + 3600_000, { prevue: passee });
    await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", ids.sans);
    await ech("passee", passee, { prevue: passee });
    // Une « une fois » dont la date est passée dans l'état rendu.
    await lignes(titulaire, "UPDATE routines SET frequence = ? WHERE id = ?", JSON.stringify({ une_fois: passee }), ids.une_fois);
    await ech("une_fois", passee, { prevue: passee });
    await lignes(titulaire, "UPDATE routines SET active = 0 WHERE id = ?", ids.inactive);
    // Une routine illisible, la première : comptée, elle ne bloque pas les suivantes.
    await lignes(titulaire, "UPDATE routines SET frequence = '{' WHERE id = ?", ids.illisible);
    await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", ids.inactive);
    const [juste] = await lignes(titulaire, "SELECT quand, donnees FROM echeances WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", ids.juste);

    const n = await dans(titulaire, async (m) => routines.avancerApresRestauration(m as unknown as VraiMagasin, maintenant));
    expect(n).toBe(6);

    const echeances = async (c: string) => lignes(titulaire, "SELECT quand, donnees FROM echeances WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", ids[c]);
    const routine = async (c: string) => (await lignes(titulaire, "SELECT active, prochaine, derniere, derniere_tache FROM routines WHERE id = ?", ids[c]))[0];
    const prochaine = juste.quand as number;
    expect(prochaine).toBeGreaterThan(maintenant);
    for (const c of ["coupee", "attente", "heure", "sans", "passee"]) {
      // Recalées alors que la première routine était illisible.
      const e = await echeances(c);
      // Une seule échéance, sans marque, sur la même prochaine occurrence que la routine témoin (même heure, même fuseau).
      expect(e, c).toHaveLength(1);
      expect(e[0].quand, c).toBe(prochaine);
      expect(JSON.parse(e[0].donnees), c).toEqual({ id: ids[c], prevue: prochaine });
      expect(await routine(c), c).toMatchObject({ active: 1, prochaine, derniere_tache: null });
    }
    expect(await echeances("une_fois")).toEqual([]);
    expect(await routine("une_fois")).toMatchObject({ active: 0, prochaine: null, derniere_tache: null });
    // Notée comme executer note une occurrence manquée : sa date, en retard, comptée parmi les occurrences sautées.
    expect(await lignes(titulaire, "SELECT derniere, dernier_etat FROM routines WHERE id = ?", ids.une_fois)).toEqual([{ derniere: passee, dernier_etat: "en_retard" }]);
    expect(await lignes(titulaire, "SELECT nom, valeur FROM compteurs WHERE nom IN ('routines_sautees', 'routines_restauration_illisibles') ORDER BY nom")).toEqual([
      { nom: "routines_restauration_illisibles", valeur: 1 },
      { nom: "routines_sautees", valeur: 1 },
    ]);
    expect(await echeances("juste")).toEqual([juste]);
    expect(await echeances("inactive")).toEqual([]);
    expect(await routine("inactive")).toMatchObject({ active: 0 });
    // Rien n'a été lancé : aucune tâche de routine.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM routines_taches")).toEqual([{ n: 0 }]);
    // Rien de dû, même à la relance par MEGGA (elle ne reprend que les échéances marquées).
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'routine' AND (quand <= ? OR json_extract(donnees, '$.coupee') = 1)", Date.now())).toEqual([{ n: 0 }]);
  });

  it("la coupure qui lève : les fermetures passent quand même, puis l'erreur remonte", async () => {
    const { titulaire, id } = await avecDuEnCours("s9-restauration-coupure-leve@exemple.fr");
    const r = await dansObjet(titulaire, async (o, m) => {
      m.poser("restauration_temoin", "temoin-1");
      const couper = o.couperParMegga;
      (o as unknown as { couperParMegga: unknown }).couperParMegga = async () => {
        throw new Error("coupure en panne");
      };
      try {
        await o.apresRestauration({ temoin: "temoin-2", vers: "2026-12-09T00:00:00.000Z", annuler: SIGNET });
        return "passe";
      } catch (x) {
        return (x as Error).message;
      } finally {
        (o as unknown as { couperParMegga: unknown }).couperParMegga = couper;
      }
    });
    expect(r).toBe("coupure en panne");
    expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "abandonnee" }]);
    expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE tache = ?", id)).toEqual([{ etat: "expire" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties WHERE etat = 'annule'")).toEqual([{ n: 1 }]);
  });
});
