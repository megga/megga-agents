// Le Journal par jour (lot J2, src/titulaire/journal.ts) : une ligne par racine et ses étapes, le tri en un passage par
// moment, l'état vrai, les lignes en cours, la confidentialité, l'échange, l'agent, les envois, la pagination par jours
// entiers, et le temps d'une page sur une instance chargée. Les cas se préparent en écrivant les lignes dans l'instance ;
// deux parcours passent par le faux modèle (un mail envoyé, une délégation).

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { debutDuJour } from "../src/titulaire/conversations";
import { LIGNES_MAX, page, type Ligne, type Page } from "../src/titulaire/journal";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, type Json, type Magasin } from "./c3-outils";

const H = 3_600_000;
const JOUR = 24 * H;
/** Un jour d'hiver passé, à minuit UTC : à Paris (UTC+1), 9 h UTC est 10 h, le matin. */
const J0 = Date.UTC(2026, 11, 1);
const paris = (jour: number, heure: number, minute = 0) => J0 + jour * JOUR + (heure - 1) * H + minute * 60_000;
const jourDe = (jour: number) => new Date(J0 + jour * JOUR).toISOString().slice(0, 10);
const FIN = Date.now() + 7 * JOUR;

type T = { id?: string; origine?: string; etat?: string; le: number; cause?: Json | null; agent?: number | null; parent?: string; trace?: string; exterieur?: number; masques?: number; services?: string[]; arret_le?: number; raison?: string };

/** Une tâche, comme le moteur l'écrit : sa trace est elle-même, sauf dit autrement. */
async function tache(m: Magasin, t: T): Promise<string> {
  const id = t.id ?? crypto.randomUUID();
  const cause = t.cause === undefined ? { genre: "demande", texte: "Une demande" } : t.cause;
  m.sql(
    "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, cause_c, exterieur, masques, services, agent, parent, trace, arret_le, raison) VALUES (?, ?, 'standard', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, t.origine ?? "titulaire", t.etat ?? "finie", t.le, cause === null ? null : await m.c(JSON.stringify(cause), "taches:cause"), t.exterieur ?? 0, t.masques ?? 0,
    t.services ? JSON.stringify(t.services) : null, t.agent ?? null, t.parent ?? null, t.trace ?? id, t.arret_le ?? null, t.raison ?? null,
  );
  return id;
}
const GENRES: Record<string, [string, string]> = {
  envoyer_mail: ["mails", "envoyer"],
  archiver_mail: ["mails", "agir"],
  creer_evenement: ["agenda", "agir"],
  // Deux outils réels d'une application de tableurs : le premier n'a qu'un geste qui y mène, le second deux.
  t_airtable__AIRTABLE_CREATE_RECORDS: ["administratif", "engager"],
  t_airtable__AIRTABLE_LIST_RECORDS: ["administratif", "lire"],
  t_airtable__create_records: ["administratif", "engager"],
};
async function episode(m: Magasin, t: string, outil: string, entree: Json, resultat: string, le: number, raison?: Json): Promise<number> {
  const [domaine, genre] = GENRES[outil] ?? ["administratif", "engager"];
  m.sql(
    "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, raison_c) VALUES (?, ?, ?, ?, ?, ?, ?)",
    t, domaine, genre, await m.c(`${outil} ${JSON.stringify(entree)}`, "episodes:resume"), resultat, le, raison ? await m.c(JSON.stringify(raison), "episodes:raison") : null,
  );
  return m.dernier();
}
async function sortie(m: Magasin, ep: number, etat: string, part_le: number, o: { genre?: string; essais?: number } = {}): Promise<number> {
  m.sql("INSERT INTO sorties (episode, genre, part_le, etat, essais, cree_le) VALUES (?, ?, ?, ?, ?, ?)", ep, o.genre ?? "mail", part_le, etat, o.essais ?? 0, part_le);
  return m.dernier();
}
async function proposition(m: Magasin, t: string, outil: string, entree: Json, cree_le: number, expire_le: number): Promise<number> {
  const [domaine, genre] = GENRES[outil] ?? ["administratif", "engager"];
  m.sql(
    "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le) VALUES (?, ?, ?, ?, ?, 'r', ?, ?)",
    t, domaine, genre, outil, await m.c(JSON.stringify(entree), "a_valider:entree"), cree_le, expire_le,
  );
  return m.dernier();
}
async function personne(m: Magasin, nom: string, courriel: string): Promise<void> {
  m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)", await m.c(nom, "personnes:nom"), await m.c(courriel, "personnes:courriel"), Date.now());
}
async function agent(m: Magasin, prenom: string): Promise<number> {
  m.sql("INSERT INTO agents (prenom_c, outils, couleur, cree_le, maj_le) VALUES (?, '[]', '#336699', ?, ?)", await m.c(prenom, "agents:prenom"), Date.now(), Date.now());
  return m.dernier();
}
async function echange(m: Magasin, t: string, le: number, o: { agent?: number; canal?: string } = {}): Promise<number> {
  m.sql("INSERT INTO echanges (auteur, canal, texte_c, le, agent, tache) VALUES ('titulaire', ?, ?, ?, ?, ?)", o.canal ?? "app", await m.c("Bonjour.", "echanges:texte"), le, o.agent ?? 1, t);
  return m.dernier();
}
const MAIL = (a = "julie@exemple.fr", sujet = "Facture de novembre") => ({ a, sujet, corps: "Bonjour Julie, le corps du mail zanzibar." });

/** La page, lue dans l'instance (le vrai magasin) ou par la route. */
const lire = (titulaire: string, o: { avant?: number; agent?: number } = {}) => dans(titulaire, async (m) => page(m as unknown as VraiMagasin, o));
const toutes = (p: Page): Ligne[] => p.jours.flatMap((j) => j.lignes);
const nouveau = async (nom: string) => inscrire(`j2-lignes-${nom}-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("une ligne et ses étapes", () => {
  it("une demande qui envoie un mail : une ligne, son étape sans le corps, son échange ; une demande sans action n'en fait pas", async () => {
    const { jeton, titulaire } = await nouveau("demande");
    const ids = await dans(titulaire, async (m) => {
      await personne(m, "Julie Martin", "julie@exemple.fr");
      const r = await tache(m, { le: paris(2, 9), cause: { genre: "demande", texte: "Envoie la facture de novembre à Julie" }, services: ["gmail"] });
      const e = await echange(m, r, paris(2, 9));
      const ep = await episode(m, r, "envoyer_mail", MAIL(), "valide", paris(2, 9, 5));
      await sortie(m, ep, "parti", paris(2, 9, 6));
      // Une demande sans action, réussie : elle reste dans la conversation.
      await tache(m, { le: paris(2, 11), cause: { genre: "demande", texte: "Quel temps fait-il ?" } });
      return { r, e, ep };
    });
    const r = await appel("/journal/taches", jeton);
    expect(r.statut).toBe(200);
    const p = r.corps as Page;
    expect(p.en_cours).toEqual([]);
    expect(p.suite).toBeNull();
    expect(p.jours).toEqual([
      {
        jour: jourDe(2),
        lignes: [
          {
            id: ids.r,
            agent: 1,
            titre: { genre: "demande", texte: "Envoie la facture de novembre à Julie" },
            applications: ["gmail"],
            etat: null,
            debut: new Date(paris(2, 9)).toISOString(),
            le: new Date(paris(2, 9, 5)).toISOString(),
            etapes: [
              {
                cle: "envoyer_mail",
                issue: "valide",
                n: 1,
                le: new Date(paris(2, 9, 5)).toISOString(),
                service: "gmail",
                donnees: { a: { adresse: "julie@exemple.fr", nom: "Julie Martin" }, sujet: "Facture de novembre" },
                episode: ids.ep,
              },
            ],
            confidentialite: { exterieur: false, masques: 0 },
            echange: { agent: 1, id: ids.e },
            envois: [],
          },
        ],
      },
    ]);
    expect(p.agents).toEqual({ 1: { prenom: expect.any(String), image: expect.anything() } });
    // Jamais le corps d'un mail.
    expect(JSON.stringify(p)).not.toContain("zanzibar");
  });

  it("la délégation et le workflow rejoignent la racine : une étape par étape du workflow, l'agent sur la sienne", async () => {
    const { titulaire } = await nouveau("arbre");
    const ids = await dans(titulaire, async (m) => {
      const margaux = await agent(m, "Margaux");
      const r = await tache(m, { le: paris(3, 10), cause: { genre: "demande", texte: "Relance la facture et préviens Paul" } });
      const d = await tache(m, { le: paris(3, 10, 1), cause: null, agent: margaux, parent: r, trace: r, exterieur: 1, masques: 2 });
      const e1 = await episode(m, d, "envoyer_mail", MAIL("paul@exemple.fr", "Point"), "fait", paris(3, 10, 2));
      await sortie(m, e1, "parti", paris(3, 10, 3));
      const w = await tache(m, { le: paris(3, 10, 4), origine: "mission", cause: null, parent: r });
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, 'finance-bookkeeper-controller.relance-facture', 8, 'finie', 'x', ?, ?)", w, paris(3, 10, 4), paris(3, 10, 9));
      // La rédaction du workflow : sa tâche, sans action.
      await tache(m, { le: paris(3, 10, 5), origine: "mission", cause: null, parent: w, trace: w });
      const e2 = await episode(m, w, "envoyer_mail", MAIL(), "fait", paris(3, 10, 8));
      await sortie(m, e2, "parti", paris(3, 10, 9));
      return { r, margaux, e1, e2 };
    });
    const p = await lire(titulaire);
    const [l] = toutes(p);
    expect(toutes(p)).toHaveLength(1);
    expect(l.id).toBe(ids.r);
    expect(l.etapes.map((e) => [e.cle, e.issue, e.agent ?? 1, e.exterieur ?? false])).toEqual([
      ["confier", "delegue", ids.margaux, true],
      ["envoyer_mail", "fait", ids.margaux, true],
      ["workflow:relance-facture", "fait", 1, false],
      ["workflow:relance-facture:envoi", "fait", 1, false],
    ]);
    expect(l.etapes[1]).toMatchObject({ donnees: { a: { adresse: "paul@exemple.fr", nom: null }, sujet: "Point" }, episode: ids.e1 });
    expect(l.confidentialite).toEqual({ exterieur: true, masques: 2 });
    expect(p.agents[ids.margaux]).toEqual({ prenom: "Margaux", image: null });
    // La ligne du workflow effacée (30 jours après sa fin) : son action garde la clé de son outil, sa rédaction n'est
    // jamais lue comme une délégation.
    await dans(titulaire, async (m) => {
      m.sql("DELETE FROM workflows");
    });
    const [apres] = toutes(await lire(titulaire));
    expect(apres.etapes.map((e) => [e.cle, e.issue, e.agent ?? 1])).toEqual([
      ["confier", "delegue", ids.margaux],
      ["envoyer_mail", "fait", ids.margaux],
      ["envoyer_mail", "fait", 1],
    ]);
  });

  it("un outil tiers : la clé de son geste quand un seul y mène, sinon son genre ; dans un workflow, celle de son étape ; jamais ses arguments", async () => {
    const { titulaire } = await nouveau("tiers");
    const ids = await dans(titulaire, async (m) => {
      const secret = { texte: "zanzibar", fields: { Montant: "1200" } };
      const r = await tache(m, { le: paris(18, 9), services: ["airtable"] });
      await episode(m, r, "t_airtable__AIRTABLE_CREATE_RECORDS", secret, "fait", paris(18, 9, 1));
      await episode(m, r, "t_airtable__AIRTABLE_LIST_RECORDS", secret, "fait", paris(18, 9, 2));
      await episode(m, r, "t_airtable__create_records", secret, "valide", paris(18, 9, 3));
      const w = await tache(m, { le: paris(18, 9, 4), origine: "mission", cause: null, parent: r, services: ["airtable"] });
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, 'finance-bookkeeper-controller.ajouter-ligne', 1, 'finie', 'x', ?, ?)", w, paris(18, 9, 4), paris(18, 9, 6));
      await episode(m, w, "t_airtable__AIRTABLE_CREATE_RECORDS", secret, "valide", paris(18, 9, 5));
      return { r };
    });
    const p = await lire(titulaire);
    const [l] = toutes(p);
    expect(l.id).toBe(ids.r);
    expect(l.applications).toEqual(["airtable"]);
    expect(l.etapes.map((e) => [e.cle, e.issue, e.service])).toEqual([
      ["geste:tableurs_bases__ajouter_ligne", "fait", "airtable"],
      ["tiers:lire", "lu", "airtable"],
      ["tiers:engager", "valide", "airtable"],
      ["workflow:ajouter-ligne", "fait", undefined],
      ["workflow:ajouter-ligne:ligne", "valide", "airtable"],
    ]);
    expect(l.etapes.every((e) => e.donnees === undefined)).toBe(true);
    expect(JSON.stringify(p)).not.toMatch(/zanzibar|1200/);
  });
});

describe("le tri du courrier", () => {
  it("une ligne par passage : même agent, même jour, même moment ; ses étapes additionnées par clé et par issue", async () => {
    const { titulaire } = await nouveau("tri");
    const ids = await dans(titulaire, async (m) => {
      const tri = (le: number) => tache(m, { le, origine: "contenu", cause: { genre: "mail", ref: 1 }, services: ["gmail"] });
      const matin = [await tri(paris(4, 8)), await tri(paris(4, 9)), await tri(paris(4, 10, 30))];
      const midi = [await tri(paris(4, 14)), await tri(paris(4, 15))];
      const lendemain = await tri(paris(5, 6, 59));
      // Une proposition du passage qui attend encore : elle reste dans À valider, le passage n'est jamais en cours.
      await proposition(m, lendemain, "archiver_mail", { id: 4 }, paris(5, 7), Date.now() + 2 * JOUR);
      const e1 = await episode(m, matin[0], "archiver_mail", { id: 1 }, "valide", paris(4, 11));
      await sortie(m, e1, "parti", paris(4, 11), { genre: "archive" });
      const e2 = await episode(m, matin[1], "archiver_mail", { id: 2 }, "valide", paris(4, 11, 30));
      await sortie(m, e2, "parti", paris(4, 11, 30), { genre: "archive" });
      await episode(m, matin[2], "archiver_mail", { id: 3 }, "refuse", paris(4, 11, 40));
      return { matin, midi, lendemain };
    });
    const p = await lire(titulaire);
    expect(p.en_cours ?? []).toEqual([]);
    expect(p.jours.map((j) => [j.jour, j.lignes.map((l) => l.id)])).toEqual([
      [jourDe(5), [`tri:${jourDe(5)}:nuit:1`]],
      [jourDe(4), [`tri:${jourDe(4)}:apres_midi:1`, `tri:${jourDe(4)}:matin:1`]],
    ]);
    const matin = p.jours[1].lignes[1];
    expect(matin).toMatchObject({
      agent: 1,
      titre: { genre: "tri", moment: "matin", mails: 3 },
      applications: ["gmail"],
      // Un mail archivé est parti : le refus d'un autre ne fait pas l'état du passage.
      etat: null,
      debut: new Date(paris(4, 8)).toISOString(),
      le: new Date(paris(4, 11, 40)).toISOString(),
      envois: [],
    });
    expect(matin.etapes).toEqual([
      { cle: "lire_mail", issue: "lu", n: 3, le: new Date(paris(4, 10, 30)).toISOString(), service: "gmail" },
      { cle: "archiver_mail", issue: "valide", n: 2, le: new Date(paris(4, 11, 30)).toISOString(), service: "gmail", donnees: { domaine: "mails" } },
      { cle: "archiver_mail", issue: "refuse", n: 1, le: new Date(paris(4, 11, 40)).toISOString(), service: "gmail", donnees: { domaine: "mails" } },
    ]);
    expect(p.jours[1].lignes[0].titre).toEqual({ genre: "tri", moment: "apres_midi", mails: 2 });
    expect(p.jours[0].lignes[0].titre).toEqual({ genre: "tri", moment: "nuit", mails: 1 });
    // Jamais une ligne par mail.
    expect(toutes(p).some((l) => ids.matin.includes(l.id))).toBe(false);
  });
});

describe("la pagination", () => {
  /** n lignes d'un jour, une par minute à partir de `heure`, chacune avec un mail parti. */
  const remplir = async (m: Magasin, jour: number, n: number, heure = 8) => {
    const l: string[] = [];
    for (let i = 0; i < n; i++) {
      const le = paris(jour, heure, i);
      const r = await tache(m, { le, cause: { genre: "demande", texte: `Demande ${jour}-${i}` } });
      await sortie(m, await episode(m, r, "envoyer_mail", MAIL(), "fait", le + 1000), "parti", le + 1000);
      l.push(r);
    }
    return l;
  };

  it("des jours entiers jusqu'à 60 lignes au moins, du plus récent au plus ancien ; `avant` exclusif ; la suite à null à la fin", async () => {
    const { jeton, titulaire } = await nouveau("pages");
    await dans(titulaire, async (m) => {
      await remplir(m, 10, 50);
      await remplir(m, 9, 30);
      await remplir(m, 8, 10);
    });
    const p1 = (await appel("/journal/taches", jeton)).corps as Page;
    expect(p1.jours.map((j) => [j.jour, j.lignes.length])).toEqual([
      [jourDe(10), 50],
      [jourDe(9), 30],
    ]);
    // La suite : le début du jour le plus ancien rendu, minuit à Paris.
    expect(p1.suite).toBe(paris(9, 0));
    const p2 = (await appel(`/journal/taches?avant=${p1.suite}`, jeton)).corps as Page;
    expect(p2.en_cours).toBeUndefined();
    expect(p2.jours.map((j) => [j.jour, j.lignes.length])).toEqual([[jourDe(8), 10]]);
    expect(p2.suite).toBeNull();
    // `avant` exclusif : la ligne de cette heure-là n'y est pas, celle d'avant y est.
    const derniere = p1.jours[0].lignes[0];
    const p3 = await lire(titulaire, { avant: Date.parse(derniere.le) });
    expect(toutes(p3).map((l) => l.id)).not.toContain(derniere.id);
    expect(toutes(p3)[0].id).toBe(p1.jours[0].lignes[1].id);
    // Des valeurs invalides sont ignorées, comme pour la conversation.
    expect(((await appel("/journal/taches?avant=abc&agent=-2", jeton)).corps as Page).jours).toEqual(p1.jours);
  });

  it("un jour de plus de 200 lignes est coupé à l'heure de la dernière rendue, ses ex aequo gardés ; la page suivante reprend ce jour", async () => {
    const { titulaire } = await nouveau("coupe");
    const ids = await dans(titulaire, async (m) => {
      const l = await remplir(m, 6, 250, 1);
      // Les 50e et 51e plus anciennes (la 200e et la 201e rendues) à la même milliseconde.
      m.sql("UPDATE episodes SET le = (SELECT le FROM episodes e WHERE e.tache = ?) WHERE tache = ?", l[50], l[49]);
      m.sql("UPDATE taches SET cree_le = (SELECT cree_le FROM taches t WHERE t.id = ?) WHERE id = ?", l[50], l[49]);
      return l;
    });
    const p1 = await lire(titulaire);
    expect(p1.jours).toHaveLength(1);
    expect(p1.jours[0].lignes).toHaveLength(LIGNES_MAX + 1);
    const coupe = p1.jours[0].lignes[LIGNES_MAX];
    expect(p1.suite).toBe(Date.parse(coupe.le));
    expect(Date.parse(p1.jours[0].lignes[LIGNES_MAX - 1].le)).toBe(p1.suite);
    const p2 = await lire(titulaire, { avant: p1.suite as number });
    expect(p2.jours.map((j) => [j.jour, j.lignes.length])).toEqual([[jourDe(6), 49]]);
    expect(p2.suite).toBeNull();
    const vues = [...toutes(p1), ...toutes(p2)].map((l) => l.id);
    expect(new Set(vues).size).toBe(250);
    expect(new Set(vues)).toEqual(new Set(ids));
  });
});

describe("l'état d'une ligne", () => {
  it("dans l'ordre du contrat : échec, à vérifier, arrêtée, bloquée, puis refusée, expirée, annulée si rien n'est parti", async () => {
    const { titulaire } = await nouveau("etats");
    const regle = { cle: "regle", regle: { id: 3, texte: "Jamais le dimanche" } };
    const c = await dans(titulaire, async (m) => {
      let h = 0;
      const racine = async (o: Partial<T> = {}) => tache(m, { le: paris(12, 0, ++h * 2), ...o });
      const ep = (r: string, resultat: string, raison?: Json, outil = "envoyer_mail") => episode(m, r, outil, MAIL(), resultat, paris(12, 0, h * 2 + 1), raison);
      const x: Record<string, string> = {};
      // L'échec l'emporte sur un blocage ; sa raison est celle de l'épisode.
      x.echecEpisode = await racine();
      await ep(x.echecEpisode, "refuser", regle);
      await ep(x.echecEpisode, "echec", { cle: "erreur_application" });
      x.echecSortie = await racine();
      await sortie(m, await ep(x.echecSortie, "valide"), "echec", paris(12, 1));
      x.echecTache = await racine({ etat: "echec", raison: "limite_jour" });
      x.echecWorkflow = await racine();
      const w = await tache(m, { le: paris(12, 0, h * 2 + 1), origine: "mission", cause: null, parent: x.echecWorkflow, etat: "echec", raison: "gestes_changes" });
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, 'finance-bookkeeper-controller.relance-facture', 1, 'echec', 'x', ?, ?)", w, paris(12, 0), paris(12, 0));
      x.interrompue = await racine({ etat: "en_cours" });
      await ep(x.interrompue, "fait");
      x.verifier = await racine();
      await ep(x.verifier, "incertain", { cle: "sans_reponse" });
      x.arretee = await racine({ etat: "arretee", arret_le: paris(12, 2) });
      await ep(x.arretee, "refuser", regle);
      x.bloque = await racine();
      await ep(x.bloque, "refuser", regle);
      await ep(x.bloque, "fait");
      x.refuse = await racine();
      await ep(x.refuse, "refuse");
      await ep(x.refuse, "annule");
      x.expire = await racine();
      await ep(x.expire, "expire");
      x.echue = await racine();
      await ep(x.echue, "annule");
      await proposition(m, x.echue, "envoyer_mail", MAIL(), paris(12, 0), paris(12, 1));
      x.annuleSortie = await racine();
      await sortie(m, await ep(x.annuleSortie, "valide"), "annule", paris(12, 1));
      // La PR 659 : l'épisode lui-même dit « annule ».
      x.annuleEpisode = await racine();
      await ep(x.annuleEpisode, "annule");
      // Un mail annulé, un autre parti : rien à dire.
      x.partiEtAnnule = await racine();
      await ep(x.partiEtAnnule, "annule");
      await sortie(m, await ep(x.partiEtAnnule, "valide"), "parti", paris(12, 1));
      x.partiEtRefuse = await racine();
      await ep(x.partiEtRefuse, "refuse");
      await ep(x.partiEtRefuse, "fait");
      return x;
    });
    const parId = new Map(toutes(await lire(titulaire)).map((l) => [l.id, l]));
    const vu = (k: string) => {
      const l = parId.get(c[k]);
      return [l?.etat, l?.raison];
    };
    expect(vu("echecEpisode")).toEqual(["echec", { cle: "erreur_application" }]);
    expect(vu("echecSortie")).toEqual(["echec", undefined]);
    expect(vu("echecTache")).toEqual(["echec", { cle: "limite_jour" }]);
    expect(vu("echecWorkflow")).toEqual(["echec", { cle: "gestes_changes" }]);
    expect(vu("interrompue")).toEqual(["echec", { cle: "interrompue" }]);
    expect(vu("verifier")).toEqual(["verifier", { cle: "sans_reponse" }]);
    expect(vu("arretee")).toEqual(["arretee", undefined]);
    expect(vu("bloque")).toEqual(["bloque", regle]);
    expect(vu("refuse")).toEqual(["refuse", undefined]);
    expect(vu("expire")).toEqual(["expire", undefined]);
    expect(vu("echue")).toEqual(["expire", undefined]);
    expect(vu("annuleSortie")).toEqual(["annule", undefined]);
    expect(vu("annuleEpisode")).toEqual(["annule", undefined]);
    expect(vu("partiEtAnnule")).toEqual([null, undefined]);
    expect(vu("partiEtRefuse")).toEqual([null, undefined]);
    // Les issues des étapes : l'épisode annulé (PR 659) et la sortie annulée donnent « annule », jamais « fait ».
    expect(parId.get(c.annuleEpisode)?.etapes.map((e) => e.issue)).toEqual(["annule"]);
    expect(parId.get(c.annuleSortie)?.etapes.map((e) => e.issue)).toEqual(["annule"]);
    expect(parId.get(c.echue)?.etapes.map((e) => e.issue)).toEqual(["expire", "annule"]);
    expect(parId.get(c.bloque)?.etapes.map((e) => [e.issue, e.raison])).toEqual([["bloque", regle], ["fait", undefined]]);
    expect(parId.get(c.arretee)?.etapes[0]).toMatchObject({ issue: "bloque", raison: regle });
  });

  it("une routine : son titre, et sa panne d'avant le correctif lue dans sa dernière occurrence", async () => {
    const { titulaire } = await nouveau("routine");
    const ids = await dans(titulaire, async (m) => {
      const consigne = await m.c("Fais le point des factures", "routines:consigne");
      m.sql("INSERT INTO routines (agent, consigne_c, frequence, cree_le, maj_le, titre_c) VALUES (1, ?, '{\"jour\":\"08:00\"}', ?, ?, ?)", consigne, Date.now(), Date.now(), await m.c("Point du lundi", "routines:titre"));
      const routine = m.dernier();
      const panne = await tache(m, { le: paris(13, 8), origine: "mission", cause: { genre: "routine" } });
      m.sql("INSERT INTO routines_taches (routine, tache) VALUES (?, ?)", routine, panne);
      const bonne = await tache(m, { le: paris(14, 8), origine: "mission", cause: { genre: "routine" } });
      m.sql("INSERT INTO routines_taches (routine, tache) VALUES (?, ?)", routine, bonne);
      m.sql("UPDATE routines SET dernier_etat = 'panne', derniere_tache = ? WHERE id = ?", panne, routine);
      return { panne, bonne };
    });
    const parId = new Map(toutes(await lire(titulaire)).map((l) => [l.id, l]));
    // Une routine fait une ligne même sans action.
    expect(parId.get(ids.bonne)).toMatchObject({ titre: { genre: "routine", titre: "Point du lundi" }, etat: null, etapes: [] });
    expect(parId.get(ids.panne)).toMatchObject({ titre: { genre: "routine", titre: "Point du lundi" }, etat: "echec", raison: { cle: "routine_panne" } });
  });
});

describe("les lignes en cours", () => {
  it("les tâches internes en échec ne font pas de ligne ; une reprise restée « en_cours » sans le moteur n'est pas en cours", async () => {
    const { titulaire } = await nouveau("internes");
    const r = await dans(titulaire, async (m) => {
      // Un brouillon du premier service (premier.ts : origine « contenu », sans cause) en échec.
      const brouillon = await tache(m, { le: paris(15, 9), origine: "contenu", cause: null, etat: "echec", raison: "passerelle" });
      // L'agent d'accueil de l'onboarding, en échec : ses échanges au canal « accueil ».
      const accueil = await tache(m, { le: paris(15, 10), etat: "echec", raison: "passerelle" });
      m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, agent, tache) VALUES ('titulaire', 'accueil', ?, 0, ?, 1, ?)", await m.c("Bonjour", "echanges:texte"), paris(15, 10), accueil);
      // Une demande en échec : elle fait sa ligne.
      const demande = await tache(m, { le: paris(15, 11), etat: "echec", raison: "passerelle" });
      // Une reprise passée « en_cours » puis laissée là par un redémarrage.
      const reprise = await tache(m, { le: paris(15, 12), etat: "en_cours" });
      m.sql("INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES (?, 'x', 'x', 'en_cours', ?, ?)", reprise, paris(15, 12), FIN);
      return { brouillon, accueil, demande, reprise };
    });
    const p = await lire(titulaire);
    expect(p.en_cours ?? []).toEqual([]);
    const ids = toutes(p).map((l) => l.id);
    expect(ids).toContain(r.demande);
    expect(ids).toContain(r.reprise);
    expect(ids).not.toContain(r.brouillon);
    expect(ids).not.toContain(r.accueil);
  });

  it("marche ou attend, jamais rangées dans un jour ; un mail dans sa fenêtre reste à son jour avec ses envois", async () => {
    const { titulaire } = await nouveau("vivantes");
    const r = await dans(titulaire, async (m) => {
      const x: Record<string, string> = {};
      x.proposee = await tache(m, { le: paris(15, 9) });
      await proposition(m, x.proposee, "envoyer_mail", MAIL(), paris(15, 9, 1), FIN);
      x.pause = await tache(m, { le: paris(15, 10) });
      const w1 = await tache(m, { le: paris(15, 10, 1), origine: "mission", cause: null, parent: x.pause, etat: "en_cours" });
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, 'finance-bookkeeper-controller.relance-facture', 5, 'en_pause', 'x', ?, ?)", w1, paris(15, 10), paris(15, 10));
      x.marche = await tache(m, { le: paris(15, 11) });
      const w2 = await tache(m, { le: paris(15, 11, 1), origine: "mission", cause: null, parent: x.marche, etat: "en_cours" });
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, 'finance-bookkeeper-controller.relance-facture', 1, 'en_cours', 'x', ?, ?)", w2, paris(15, 11), paris(15, 11));
      const reprise = async (t: string, attend: Json) =>
        m.sql("INSERT INTO reprises (tache, attend_c, etat_c, etat, cree_le, expire_le) VALUES (?, ?, 'x', 'attend', ?, ?)", t, await m.c(JSON.stringify(attend), `reprises:attend:${t}`), paris(15, 12), FIN);
      x.question = await tache(m, { le: paris(15, 12) });
      await reprise(x.question, { items: [], services: [], question: { rang: 0, appel: "a", autres: [], n: 2 } });
      x.connexion = await tache(m, { le: paris(15, 13) });
      await reprise(x.connexion, { items: [], services: ["notion"] });
      x.fenetre = await tache(m, { le: paris(15, 14) });
      x.envoi = String(await episode(m, x.fenetre, "envoyer_mail", MAIL(), "valide", paris(15, 14, 1)));
      await sortie(m, Number(x.envoi), "en_attente", FIN);
      x.tourne = await tache(m, { le: paris(15, 15), etat: "en_cours" });
      // La demande qui tourne : posée dans l'instance le temps de la page (instance.pendant).
      const vm = m as unknown as VraiMagasin;
      vm.enCours = { debut: Date.now(), tache: x.tourne, agent: 1, genre: "demande" };
      try {
        return { x, avec: await page(vm), sans: await page(vm, { avant: Date.now() }) };
      } finally {
        delete vm.enCours;
      }
    });
    const { x } = r;
    expect(r.avec.en_cours?.map((l) => [l.id, l.cours, l.attend])).toEqual([
      [x.tourne, "marche", undefined],
      [x.connexion, "attend", "connexion"],
      [x.question, "attend", "question"],
      [x.marche, "marche", undefined],
      [x.pause, "attend", "validation"],
      [x.proposee, "attend", "validation"],
    ]);
    expect(r.avec.en_cours?.[5].etapes).toEqual([
      { cle: "envoyer_mail", issue: "propose", n: 1, le: new Date(paris(15, 9, 1)).toISOString(), service: expect.any(String), donnees: { a: { adresse: "julie@exemple.fr", nom: null }, sujet: "Facture de novembre" } },
    ]);
    expect(r.avec.en_cours?.[4].etapes.map((e) => [e.cle, e.issue])).toEqual([["workflow:relance-facture", "propose"]]);
    // Le mail dans sa fenêtre : à son jour, annulable.
    expect(toutes(r.avec).map((l) => l.id)).toEqual([x.fenetre]);
    expect(toutes(r.avec)[0]).toMatchObject({ envois: [{ episode: Number(x.envoi), part: new Date(FIN).toISOString() }], etapes: [{ issue: "en_attente", episode: Number(x.envoi) }] });
    // Avec `avant` : pas de lignes en cours, et jamais dans un jour.
    expect(r.sans.en_cours).toBeUndefined();
    expect(toutes(r.sans).map((l) => l.id)).toEqual([x.fenetre]);
  });
});

describe("l'agent, la confidentialité, l'échange, les envois", () => {
  it("le filtre par agent porte sur la racine (1 : le clone, sans agent compris) ; un agent supprimé laisse sa ligne sans titre ni tête", async () => {
    const { titulaire } = await nouveau("agents");
    const ids = await dans(titulaire, async (m) => {
      const margaux = await agent(m, "Margaux");
      const leonie = await agent(m, "Léonie");
      const clone = await tache(m, { le: paris(16, 9) });
      await episode(m, clone, "envoyer_mail", MAIL(), "fait", paris(16, 9, 1));
      const sienne = await tache(m, { le: paris(16, 10), agent: margaux, cause: { genre: "demande", texte: "Prépare la paie" } });
      await episode(m, sienne, "envoyer_mail", MAIL(), "fait", paris(16, 10, 1));
      const tri = await tache(m, { le: paris(16, 11), origine: "contenu", cause: { genre: "mail", ref: 1 } });
      const supprimee = await tache(m, { le: paris(16, 12), agent: leonie, cause: { genre: "demande", texte: "Relance Paul" } });
      await episode(m, supprimee, "envoyer_mail", MAIL(), "fait", paris(16, 12, 1));
      // La suppression d'un agent (agents.supprimer) : sa ligne, la cause de ses tâches.
      m.sql("DELETE FROM agents WHERE id = ?", leonie);
      m.sql("UPDATE taches SET cause_c = NULL WHERE agent = ?", leonie);
      return { margaux, leonie, clone, sienne, tri, supprimee };
    });
    const tous = await lire(titulaire);
    expect(toutes(tous).map((l) => [l.id, l.agent])).toEqual([
      [ids.supprimee, ids.leonie],
      [`tri:${jourDe(16)}:matin:1`, 1],
      [ids.sienne, ids.margaux],
      [ids.clone, 1],
    ]);
    expect(toutes(tous)[0]).toMatchObject({ titre: { genre: "illisible" }, etat: null, etapes: [{ cle: "envoyer_mail", issue: "fait" }] });
    expect(tous.agents).toMatchObject({ [ids.leonie]: null, [ids.margaux]: { prenom: "Margaux" } });
    expect(toutes(await lire(titulaire, { agent: ids.margaux })).map((l) => l.id)).toEqual([ids.sienne]);
    expect(toutes(await lire(titulaire, { agent: 1 })).map((l) => l.id)).toEqual([`tri:${jourDe(16)}:matin:1`, ids.clone]);
  });

  it("la confidentialité s'additionne sur l'arbre ; le lien vers l'échange, présent puis absent ; seuls les mails dans leur fenêtre sont annulables", async () => {
    const { titulaire } = await nouveau("details");
    const ids = await dans(titulaire, async (m) => {
      const margaux = await agent(m, "Margaux");
      const r = await tache(m, { le: paris(17, 9), masques: 1, services: ["gmail", "conversation"] });
      const d = await tache(m, { le: paris(17, 9, 1), parent: r, trace: r, agent: margaux, exterieur: 1, masques: 3, services: ["gmail", "notion"] });
      const e = await echange(m, r, paris(17, 9), { canal: "whatsapp" });
      const annulable = await episode(m, d, "envoyer_mail", MAIL(), "valide", paris(17, 9, 2));
      await sortie(m, annulable, "en_attente", FIN);
      const essaye = await episode(m, d, "envoyer_mail", MAIL("paul@exemple.fr"), "valide", paris(17, 9, 3));
      await sortie(m, essaye, "en_attente", FIN, { essais: 1 });
      const perdu = await episode(m, d, "envoyer_mail", MAIL("lea@exemple.fr"), "valide", paris(17, 9, 4));
      await sortie(m, perdu, "en_attente", paris(17, 9, 5));
      const seule = await tache(m, { le: paris(17, 10) });
      await episode(m, seule, "creer_evenement", { titre: "Point budget", debut: "2026-12-18T10:00:00+01:00", fin: "2026-12-18T11:00:00+01:00", avec: ["julie@exemple.fr"] }, "fait", paris(17, 10, 1));
      return { r, e, annulable, seule, margaux };
    });
    const p = await lire(titulaire);
    const l = toutes(p).find((x) => x.id === ids.r) as Ligne;
    expect(l.confidentialite).toEqual({ exterieur: true, masques: 4 });
    expect(l.echange).toEqual({ agent: 1, id: ids.e });
    expect(l.applications).toEqual(["gmail", "notion", "whatsapp"]);
    expect(l.envois).toEqual([{ episode: ids.annulable, part: new Date(FIN).toISOString() }]);
    // Les trois mails d'une même tâche se regroupent : le sujet commun reste, les destinataires différents partent.
    expect(l.etapes.map((e) => [e.cle, e.issue, e.n, e.agent, e.exterieur, e.episode])).toEqual([
      ["confier", "delegue", 1, ids.margaux, true, undefined],
      ["envoyer_mail", "en_attente", 3, ids.margaux, true, undefined],
    ]);
    expect(l.etapes[1].donnees).toEqual({ sujet: "Facture de novembre" });
    const seule = toutes(p).find((x) => x.id === ids.seule) as Ligne;
    expect(seule.echange).toBeUndefined();
    expect(seule.etapes[0]).toMatchObject({
      cle: "creer_evenement",
      issue: "fait",
      donnees: { titre: "Point budget", debut: "2026-12-18T10:00:00+01:00", fin: "2026-12-18T11:00:00+01:00", avec: [{ adresse: "julie@exemple.fr", nom: null }] },
    });
  });
});

describe("de bout en bout, par le faux modèle", () => {
  async function brancher(jeton: string, service: string, code: string, ecriture = false) {
    const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
    expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
  }
  async function fenetrePassee(titulaire: string) {
    await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'envoi'");
    });
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  }
  const journalDe = async (jeton: string) => (await appel("/journal/taches", jeton)).corps as Page;
  const ENVOI = (sujet: string) => `OUTIL envoyer_mail ${JSON.stringify({ a: "julie@exemple.fr", sujet, corps: "Bonjour Julie, le corps zanzibar." })}`;

  it("une demande qui envoie un mail : en attente de validation, en partance, partie ; un autre annulé ; l'échange puis plus d'échange", async () => {
    const { jeton, titulaire } = await nouveau("e2e-mail");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = ((await appel("/messages", jeton, { texte: ENVOI("Devis été") })).corps as Json).actions[0];
    expect(a).toMatchObject({ outil: "envoyer_mail", decision: "proposer" });

    let p = await journalDe(jeton);
    expect(p.jours).toEqual([]);
    expect(p.en_cours).toHaveLength(1);
    const [l] = p.en_cours as Ligne[];
    expect(l).toMatchObject({ agent: 1, titre: { genre: "demande" }, applications: ["gmail"], etat: null, cours: "attend", attend: "validation", envois: [], echange: { agent: 1 } });
    expect(l.etapes).toMatchObject([{ cle: "envoyer_mail", issue: "propose", n: 1, service: "gmail", donnees: { a: { adresse: "julie@exemple.fr", nom: null }, sujet: "Devis été" } }]);
    expect(Date.parse(l.le)).toBe(Date.parse(l.etapes[0].le));

    // Validé : dans sa fenêtre, annulable ; la tâche reprend (une reprise prête : la ligne marche).
    const oui = (await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps as Json;
    p = await journalDe(jeton);
    expect(p.en_cours?.[0]).toMatchObject({ id: l.id, cours: "marche", envois: [{ episode: oui.envoi, part: oui.part }], etapes: [{ issue: "en_attente", episode: oui.envoi }] });

    // Parti : rangé à son jour, réussi, sans envoi annulable.
    await fenetrePassee(titulaire);
    p = await journalDe(jeton);
    expect(p.en_cours).toEqual([]);
    expect(toutes(p)).toMatchObject([{ id: l.id, etat: null, envois: [], etapes: [{ cle: "envoyer_mail", issue: "valide", episode: oui.envoi }], echange: l.echange }]);

    // Un second, annulé dans sa fenêtre : rien d'autre n'est parti, la ligne dit « annulé ».
    const b = ((await appel("/messages", jeton, { texte: ENVOI("Oups") })).corps as Json).actions[0];
    const oui2 = (await appel(`/a-valider/${b.aValider}`, jeton, { decision: "oui" })).corps as Json;
    expect((await appel(`/journal/${oui2.envoi}/annuler`, jeton, {})).corps).toEqual({ annule: true });
    await fenetrePassee(titulaire);
    p = await journalDe(jeton);
    expect(toutes(p).map((x) => [x.etat, x.etapes.map((e) => [e.cle, e.issue])])).toEqual([
      ["annule", [["envoyer_mail", "annule"]]],
      [null, [["envoyer_mail", "valide"]]],
    ]);
    expect(JSON.stringify(p)).not.toContain("zanzibar");

    // Le message de départ effacé (la conversation ne garde que ses derniers échanges) : plus de lien, jamais une ancre morte.
    await dans(titulaire, async (m) => {
      m.sql("DELETE FROM echanges WHERE tache = ?", l.id);
    });
    const sans = toutes(await journalDe(jeton)).find((x) => x.id === l.id) as Ligne;
    expect(sans).not.toHaveProperty("echange");
  });

  it("une délégation : la ligne du clone porte l'étape confiée et le mail préparé par l'agent, à sa tête ; refusé, la ligne le dit", async () => {
    const { jeton, titulaire } = await nouveau("e2e-confier");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: "finance-bookkeeper-controller" }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    const MAIL = 'OUTIL envoyer_mail {"a":"julie@exemple.fr","sujet":"Facture de novembre","corps":"Bonjour Julie, voici la facture zanzibar."}';
    const r = (await appel("/messages", jeton, { texte: `SUITE ${JSON.stringify([["confier", { agent: 2, demande: MAIL }]])}` })).corps as Json;
    expect(r.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", agent: 2 }]);

    let p = await journalDe(jeton);
    expect(p.en_cours).toHaveLength(1);
    const [l] = p.en_cours as Ligne[];
    expect(l).toMatchObject({ agent: 1, titre: { genre: "demande" }, cours: "attend", attend: "validation" });
    expect(l.etapes.map((e) => [e.cle, e.issue, e.agent])).toEqual([
      ["confier", "delegue", 2],
      ["envoyer_mail", "propose", 2],
    ]);
    expect(p.agents).toMatchObject({ 1: { prenom: expect.any(String) }, 2: { prenom: "Margaux" } });
    // Le filtre par agent porte sur la racine : la ligne est celle du clone.
    expect(((await appel("/journal/taches?agent=2", jeton)).corps as Page).en_cours).toEqual([]);

    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "non" })).statut).toBe(200);
    p = await journalDe(jeton);
    expect(p.en_cours).toEqual([]);
    expect(toutes(p)).toMatchObject([{ id: l.id, etat: "refuse", etapes: [{ cle: "confier", issue: "delegue", agent: 2 }, { cle: "envoyer_mail", issue: "refuse", agent: 2 }] }]);
    expect(JSON.stringify(p)).not.toContain("zanzibar");
  });
});

describe("le temps d'une page", () => {
  it("une instance Ultra de 30 jours (330 tâches de tri et 50 demandes par jour) : la page et la page d'il y a 25 jours, mesurées", async () => {
    const { jeton, titulaire } = await nouveau("charge");
    const { compte, jours } = await dans(titulaire, async (m) => {
      // Les trente jours d'avant aujourd'hui, entiers, dans le fuseau du titulaire.
      const fuseau = (m as unknown as VraiMagasin).config().fuseau;
      const jourLocal = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
      const jours = Array.from({ length: 32 }, (_, d) => {
        const jour = jourLocal(Date.now() - d * JOUR);
        return { jour, debut: debutDuJour(jour, fuseau) as number };
      });
      // Un chiffré par valeur : la lecture ne fait que déchiffrer, le remplissage reste court.
      const causeTri = await m.c(JSON.stringify({ genre: "mail", ref: 1 }), "taches:cause");
      const causeDemande = await m.c(JSON.stringify({ genre: "demande", texte: "Envoie le devis à Julie" }), "taches:cause");
      const archive = await m.c('archiver_mail {"id":1}', "episodes:resume");
      const envoi = await m.c(`envoyer_mail ${JSON.stringify(MAIL())}`, "episodes:resume");
      const texte = await m.c("Envoie le devis à Julie", "echanges:texte");
      const tache = (id: string, origine: string, cause: string, le: number) =>
        m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, cause_c, services, trace) VALUES (?, ?, 'standard', 'finie', 0, ?, ?, '[\"gmail\"]', ?)", id, origine, le, cause, id);
      const episode = (t: string, domaine: string, genre: string, resume: string, resultat: string, le: number) => {
        m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, ?, ?, ?, ?, ?)", t, domaine, genre, resume, resultat, le);
        m.sql("INSERT INTO sorties (episode, genre, part_le, etat, essais, cree_le) VALUES (?, ?, ?, 'parti', 0, ?)", m.dernier(), domaine === "mails" && genre === "envoyer" ? "mail" : "archive", le, le);
      };
      // Du plus ancien au plus récent, comme le moteur : les identifiants croissent avec le temps.
      const evenements: [number, () => void][] = [];
      for (let d = 30; d >= 1; d--) {
        const debut = jours[d].debut;
        const duree = jours[d - 1].debut - debut;
        for (let i = 0; i < 330; i++) {
          const le = debut + Math.floor((i * duree) / 330);
          const id = crypto.randomUUID();
          evenements.push([le, () => tache(id, "contenu", causeTri, le)]);
          if (i % 3 === 0) evenements.push([le + 2000, () => episode(id, "mails", "agir", archive, "valide", le + 2000)]);
        }
        for (let i = 0; i < 50; i++) {
          const le = debut + Math.floor((i * duree) / 50) + 17_000;
          const id = crypto.randomUUID();
          evenements.push([le, () => tache(id, "titulaire", causeDemande, le)]);
          evenements.push([le + 1, () => m.sql("INSERT INTO echanges (auteur, canal, texte_c, le, agent, tache) VALUES ('titulaire', 'app', ?, ?, 1, ?)", texte, le, id)]);
          evenements.push([le + 5000, () => episode(id, "mails", "envoyer", envoi, "valide", le + 5000)]);
        }
      }
      for (const [, f] of evenements.sort((x, y) => x[0] - y[0])) f();
      return { compte: m.sql("SELECT (SELECT COUNT(*) FROM taches) AS t, (SELECT COUNT(*) FROM episodes) AS e")[0] as { t: number; e: number }, jours };
    });
    expect(compte).toEqual({ t: 30 * 380, e: 30 * (110 + 50) });

    const mesurer = async (chemin: string, fois = 5) => {
      const temps: number[] = [];
      let p: Page | undefined;
      for (let i = 0; i < fois; i++) {
        const t0 = performance.now();
        const r = await appel(chemin, jeton);
        temps.push(performance.now() - t0);
        expect(r.statut).toBe(200);
        p = r.corps as Page;
      }
      temps.sort((a, b) => a - b);
      return { p: p as Page, mediane: temps[Math.floor(fois / 2)], pire: temps[fois - 1] };
    };
    const premiere = await mesurer("/journal/taches");
    const ancienne = await mesurer(`/journal/taches?avant=${jours[25].debut}`);
    // Deux jours entiers : 4 passages de tri et 50 demandes par jour, 54 lignes, donc deux jours pour passer 60.
    expect(premiere.p.jours.map((j) => [j.jour, j.lignes.length])).toEqual([[jours[1].jour, 54], [jours[2].jour, 54]]);
    expect(premiere.p.suite).toBe(jours[2].debut);
    expect(ancienne.p.jours.map((j) => [j.jour, j.lignes.length])).toEqual([[jours[26].jour, 54], [jours[27].jour, 54]]);
    expect(premiere.p.jours[0].lignes.filter((l) => l.titre.genre === "tri").map((l) => (l.titre as { mails: number }).mails).reduce((a, b) => a + b, 0)).toBeGreaterThan(300);
    // La recherche : un mot de toutes les demandes (50 lignes, vite), puis un mot d'aucune (les 30 jours parcourus en entier).
    const trouve = await mesurer("/journal/recherche?q=devis");
    const rien = await mesurer("/journal/recherche?q=zzz", 3);
    expect(trouve.p.jours.flatMap((j) => j.lignes)).toHaveLength(50);
    expect(rien.p.jours).toEqual([]);
    expect(rien.p.suite).not.toBeNull();
    const mesure = {
      premiere: [premiere.mediane, premiere.pire],
      ancienne: [ancienne.mediane, ancienne.pire],
      recherche: [trouve.mediane, trouve.pire],
      rien: [rien.mediane, rien.pire],
    };
    // Le chiffre, gardé dans le message de l'attente quand elle échoue. Seuls, sur ce Mac : une page autour de 40 ms, la
    // recherche sans réponse autour de 500 ms ; les bornes laissent la marge des essais lancés en parallèle.
    expect(mesure.premiere[1], JSON.stringify(mesure)).toBeLessThan(2000);
    expect(mesure.ancienne[1], JSON.stringify(mesure)).toBeLessThan(2000);
    expect(mesure.recherche[1], JSON.stringify(mesure)).toBeLessThan(2000);
    expect(mesure.rien[1], JSON.stringify(mesure)).toBeLessThan(10_000);
  }, 120_000);
});
