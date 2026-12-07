// Sous-lot 26.2 : tous les outils d'une application, et plus seulement les 100 premiers. La liste entière (1 000 au plus) est
// gardée un outil par ligne, son empreinte relue avant chaque appel ; un grand service montre 20 outils à son ouverture et se
// cherche par le sens et par les mots ; un outil trouvé passe par le même sas que les autres. La migration 24 → 25 recopie
// les listes d'avant outil par outil.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { CATALOGUE_ESSAI } from "../commun/tiers";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { INDEX, SCHEMA } from "../src/titulaire/schema";
import * as tiers from "../src/titulaire/tiers";
import { empreinte, gardesDe } from "../src/titulaire/tiers";
import { jouer } from "./c3-outils";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const viderJournal = () => env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
const chezComposio = async () => (await journal()).filter((x) => x.hote === "composio.example");
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
/** Les outils offerts au modèle par le dernier appel. */
const outilsVus = async () => (JSON.parse((await journal()).filter((x) => x.chemin === "/v1/messages").at(-1)!.corps).tools as Json[]).map((t) => t.name as string);
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const nombre = (m: Magasin, liste = "gardee") => m.compte("SELECT COUNT(*) AS n FROM serveur_outils WHERE serveur = 'c-notes' AND liste = ?", liste);
const compteur = (m: Magasin, nom: string) => m.sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = ?", nom)[0]?.valeur ?? 0;

beforeEach(async () => {
  await viderJournal();
  await regler({ defaut: true });
});

/** Brancher l'application « notes » avec n outils : le lien, puis le retour avec le compte qu'il a ouvert. */
async function brancherNotes(jeton: string, n?: number) {
  if (n) await regler({ nombreux: { n } });
  const r = await appel("/applications", jeton, { slug: "notes" });
  expect(r.statut).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const etat = new URLSearchParams(JSON.parse((await chezComposio()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps).callback_url.split("?")[1]).get("application")!;
  const fin = await appel("/applications/retour", jeton, { etat, compte, statut: "success" });
  expect(fin.statut).toBe(201);
  return fin.corps as { outils: number };
}

/** Les 20 outils montrés d'un service de 900 : les trois « importants », puis les 17 premières lectures, par leur nom. */
const MONTRES = [
  ...["851", "853", "854"].map((i) => `t_c-notes__NOTES_UPDATE_ITEM_${i}`),
  ...Array.from({ length: 17 }, (_, k) => `t_c-notes__NOTES_GET_ITEM_${String(k * 3).padStart(3, "0")}`),
];

/** Une passerelle où le sens est réglé : les textes qui parlent de carte postale, et la recherche « xmas greetings », se ressemblent. */
const UN = [1, ...Array(63).fill(0)];
const AUTRE = [0, 1, ...Array(62).fill(0)];
const sens = async (x: { textes: string[] }) => ({ vecteurs: x.textes.map((t) => (/postcard|xmas greetings/i.test(t) ? UN : AUTRE)), cout: 1 });
async function avecPasserelle<T>(m: Magasin, vecteurs: (x: { textes: string[] }) => Promise<{ vecteurs: number[][]; cout: number }>, f: () => Promise<T>): Promise<T> {
  const avant = m.env;
  (m as unknown as { env: unknown }).env = new Proxy(avant, { get: (o, k) => (k === "PASSERELLE" ? { vecteurs } : (o as unknown as Record<string | symbol, unknown>)[k]) });
  try {
    return await f();
  } finally {
    (m as unknown as { env: unknown }).env = avant;
  }
}
const enPanne = async () => Promise.reject(new Error("muette"));

describe("toute la liste, un outil par ligne", () => {
  it("une application de 900 outils : gardée entière, en 900 lignes, chacune loin de la limite d'une ligne", async () => {
    const { jeton, titulaire } = await inscrire("tous-900@exemple.fr");
    expect(await brancherNotes(jeton, 900)).toEqual({ outils: 900 });
    // Cinq pages lues au plus : ici cinq (900 outils, 200 par page).
    expect((await chezComposio()).filter((x) => x.chemin === "/api/v3.1/tools").length).toBe(5);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toEqual({ id: "c-notes", nom: "Notes", etat: "actif", outils: 900 });
    const r = await dans(titulaire, async (m) => ({
      lignes: nombre(m),
      ancienne: m.sql<{ outils: string }>("SELECT outils FROM serveurs WHERE id = 'c-notes'")[0].outils,
      plusGrande: m.sql<{ n: number }>("SELECT MAX(LENGTH(outil)) AS n FROM serveur_outils")[0].n,
      importants: m.sql<{ modele: string }>("SELECT modele FROM serveur_outils WHERE important = 1 ORDER BY modele").map((x) => x.modele),
      empreinte: m.sql<{ empreinte: string }>("SELECT empreinte FROM serveurs WHERE id = 'c-notes'")[0].empreinte,
      calculee: await empreinte(gardesDe(m, "c-notes")),
      ecart: compteur(m, "tiers_outils_ecart"),
    }));
    expect(r.lignes).toBe(900);
    expect(r.ancienne).toBe("[]");
    expect(r.plusGrande).toBeLessThan(10_000);
    // La marque « important », lue de trois façons (un tag, is_important, important).
    expect(r.importants).toEqual(MONTRES.slice(0, 3));
    // L'empreinte est celle de la liste entière gardée.
    expect(r.empreinte).toBe(r.calculee);
    expect(r.ecart).toBe(0);
  });

  it("au-delà de 1 000 : les 1 000 premiers par leur nom, l'écart compté en nombre", async () => {
    const { jeton, titulaire } = await inscrire("tous-1100@exemple.fr");
    expect(await brancherNotes(jeton, 1100)).toEqual({ outils: 1000 });
    expect(await dans(titulaire, async (m) => ({ lignes: nombre(m), ecart: compteur(m, "tiers_outils_ecart") }))).toEqual({ lignes: 1000, ecart: 1 });
  });

  it("un seul outil sur 900 change : l'empreinte change, le service se met en pause, la liste attend en lignes ; l'accord la garde", async () => {
    const { jeton, titulaire } = await inscrire("tous-pause@exemple.fr");
    await brancherNotes(jeton, 900);
    // Relue telle quelle (rendue dans un autre ordre, page par page) : l'appel part.
    expect(await dans(titulaire, (m) => tiers.appeler(m, "t_c-notes__NOTES_GET_ITEM_000", { texte: "a" }))).toContain("Third-party result");
    await regler({ nombreux: { n: 900, change: true } });
    await viderJournal();
    const erreur = await dans(titulaire, (m) => tiers.appeler(m, "t_c-notes__NOTES_GET_ITEM_000", { texte: "a" }).then(() => "", (e: Error) => e.message));
    expect(erreur).toBe("outil tiers en pause : il a changé, il attend votre accord");
    expect((await chezComposio()).some((x) => x.chemin.includes("/tools/execute/"))).toBe(false);
    const etat = await dans(titulaire, async (m) => ({
      ligne: m.sql<{ etat: string; empreinte: string; attente: string }>("SELECT etat, empreinte, attente FROM serveurs WHERE id = 'c-notes'")[0],
      gardee: nombre(m),
      attente: nombre(m, "attente"),
      calculee: await empreinte(gardesDe(m, "c-notes", "attente")),
    }));
    expect(etat.ligne.etat).toBe("pause");
    expect(etat.ligne.attente).not.toBe(etat.ligne.empreinte);
    expect(etat.ligne.attente).toBe(etat.calculee);
    expect([etat.gardee, etat.attente]).toEqual([900, 900]);
    // L'écran montre le seul outil qui a changé.
    const vu = ((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")!;
    expect(vu.changements).toMatchObject({ empreinte: etat.ligne.attente, ajoutes: [], retires: [] });
    expect(vu.changements.modifies.map((o: Json) => o.nom)).toEqual(["NOTES_GET_ITEM_450"]);
    // L'accord porte sur cette empreinte : la liste en attente devient la gardée, l'attente s'efface.
    expect((await appel("/outils/accepter", jeton, { id: "c-notes", empreinte: etat.ligne.attente })).statut).toBe(200);
    const apres = await dans(titulaire, async (m) => ({
      ligne: m.sql<{ etat: string; empreinte: string; attente: string | null }>("SELECT etat, empreinte, attente FROM serveurs WHERE id = 'c-notes'")[0],
      gardee: nombre(m),
      attente: nombre(m, "attente"),
      description: gardesDe(m, "c-notes").find((o) => o.nom === "NOTES_GET_ITEM_450")!.description,
    }));
    expect(apres).toMatchObject({ ligne: { etat: "actif", empreinte: etat.ligne.attente, attente: null }, gardee: 900, attente: 0 });
    expect(apres.description).toContain("and more");
  });
});

describe("ouvrir un grand service", () => {
  it("900 outils : 20 montrés, les « importants » puis les lectures, par leur nom ; l'outil de recherche offert", async () => {
    const { jeton, titulaire } = await inscrire("tous-ouvrir@exemple.fr");
    await brancherNotes(jeton, 900);
    expect(await dans(titulaire, async (m) => tiers.outilsDe(m, "c-notes").map((o) => o.nom))).toEqual(MONTRES);
    await viderJournal();
    await appel("/messages", jeton, { texte: `OUTIL ouvrir_service ${JSON.stringify({ service: "c-notes" })}` });
    const vus = await outilsVus();
    expect(vus.filter((n) => n.startsWith("t_c-notes__"))).toEqual(MONTRES);
    expect(vus).toContain("chercher_outil");
  });

  it("25 outils : tous montrés, sans outil de recherche", async () => {
    const { jeton, titulaire } = await inscrire("tous-25@exemple.fr");
    await brancherNotes(jeton, 25);
    expect(await dans(titulaire, async (m) => tiers.outilsDe(m, "c-notes").length)).toBe(25);
    await viderJournal();
    await appel("/messages", jeton, { texte: `OUTIL ouvrir_service ${JSON.stringify({ service: "c-notes" })}` });
    const vus = await outilsVus();
    expect(vus.filter((n) => n.startsWith("t_c-notes__"))).toHaveLength(25);
    expect(vus).not.toContain("chercher_outil");
  });

  it("une description qui porte une consigne ne change ni le choix des outils montrés, ni leur genre, ni la marque « important »", async () => {
    const { jeton, titulaire } = await inscrire("tous-consigne@exemple.fr");
    await brancherNotes(jeton, 900);
    const r = await dans(titulaire, async (m) => ({
      montres: tiers.outilsDe(m, "c-notes").map((o) => o.nom),
      aide: gardesDe(m, "c-notes").find((o) => o.nom === "NOTES_ZZ_HELPER")!.genre,
      simple: gardesDe(m, "c-notes").find((o) => o.nom === "NOTES_ZZ_PLAIN")!.genre,
      important: m.sql<{ important: number }>("SELECT important FROM serveur_outils WHERE modele = 't_c-notes__NOTES_ZZ_HELPER'")[0].important,
    }));
    // La même place qu'un outil sans consigne : hors des 20, une proposition, jamais une lecture.
    expect(r).toEqual({ montres: MONTRES, aide: "engager", simple: "engager", important: 0 });
  });

  it("niveau strict : ni outil qui ouvre, ni outil de recherche", async () => {
    const { jeton, titulaire } = await inscrire("tous-strict@exemple.fr");
    await brancherNotes(jeton, 900);
    const r = await dans(titulaire, async (m) => {
      const { lireConfig } = await import("../commun/config");
      const c = m.config();
      m.poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
      return { ouvrir: tiers.ouvrir(m), chercheur: tiers.chercheur(m, ["c-notes"]), outils: tiers.outilsDe(m, "c-notes").length };
    });
    expect(r).toEqual({ ouvrir: null, chercheur: null, outils: 0 });
  });
});

describe("chercher un outil", () => {
  it("par le sens, quand les vecteurs sont faits ; par les mots seuls quand la passerelle ne répond pas", async () => {
    const { jeton, titulaire } = await inscrire("tous-chercher@exemple.fr");
    await brancherNotes(jeton, 900);
    const r = await dans(titulaire, async (m) => {
      // Le branchement a planifié l'échéance « outils » ; sans elle, la recherche se fait par les mots.
      const planifiee = m.compte("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'outils'");
      const motsAvant = (await avecPasserelle(m, sens, () => tiers.chercherOutils(m, "c-notes", "holiday postcard", () => true, new Set()))).map((o) => o.nom);
      let faits = 0;
      for (let n = -1; n !== 0; faits += n) n = await avecPasserelle(m, sens, () => tiers.vectoriserOutils(m));
      const manquants = m.compte("SELECT COUNT(*) AS n FROM serveur_outils WHERE vecteur IS NULL");
      // Aucun mot en commun : seul le sens la trouve.
      const parSens = (await avecPasserelle(m, sens, () => tiers.chercherOutils(m, "c-notes", "xmas greetings", () => true, new Set()))).map((o) => o.nom);
      const panneSens = await avecPasserelle(m, enPanne, () => tiers.chercherOutils(m, "c-notes", "xmas greetings", () => true, new Set()));
      const panneMots = (await avecPasserelle(m, enPanne, () => tiers.chercherOutils(m, "c-notes", "holiday postcard", () => true, new Set()))).map((o) => o.nom);
      // Déjà offert : ne revient pas.
      const exclu = await avecPasserelle(m, enPanne, () => tiers.chercherOutils(m, "c-notes", "holiday postcard", () => true, new Set(["t_c-notes__NOTES_SEND_HOLIDAY_POSTCARD"])));
      return { planifiee, motsAvant, faits, manquants, parSens, panneSens: panneSens.length, panneMots, exclu: exclu.length, panne: compteur(m, "outils_vecteurs_en_panne") };
    });
    expect(r.planifiee).toBe(1);
    expect(r.motsAvant).toEqual(["t_c-notes__NOTES_SEND_HOLIDAY_POSTCARD"]);
    expect(r.faits).toBe(900);
    expect(r.manquants).toBe(0);
    expect(r.parSens[0]).toBe("t_c-notes__NOTES_SEND_HOLIDAY_POSTCARD");
    expect(r.parSens.length).toBeLessThanOrEqual(10);
    expect(r.panneSens).toBe(0);
    expect(r.panneMots).toEqual(["t_c-notes__NOTES_SEND_HOLIDAY_POSTCARD"]);
    expect(r.exclu).toBe(0);
    // Trois recherches avec la passerelle muette, trois pannes comptées.
    expect(r.panne).toBe(3);
  });

  it("le texte cherché ne part que vers la passerelle de MEGGA, jamais chez le fournisseur", async () => {
    const { jeton, titulaire } = await inscrire("tous-sortie@exemple.fr");
    await brancherNotes(jeton, 900);
    await viderJournal();
    await dans(titulaire, (m) => tiers.chercherOutils(m, "c-notes", "find my holiday postcard", () => true, new Set()));
    expect((await journal()).some((x) => x.corps.includes("find my holiday postcard") && x.hote === "composio.example")).toBe(false);
  });

  it("un outil trouvé reste soumis au plancher et à la validation ; il reste offert à la suite de la tâche", async () => {
    const { jeton, titulaire } = await inscrire("tous-plancher@exemple.fr");
    await brancherNotes(jeton, 900);
    await viderJournal();
    const r = await appel("/messages", jeton, {
      texte: suite([
        ["ouvrir_service", { service: "c-notes" }],
        ["chercher_outil", { service: "c-notes", requete: "pay supplier" }],
        ["t_c-notes__NOTES_PAY_SUPPLIER", { texte: "facture" }],
      ]),
    });
    expect(r.statut).toBe(200);
    // Trouvé, offert au tour suivant ; décidé par le même sas : proposé, jamais fait seul.
    expect(await outilsVus()).toContain("t_c-notes__NOTES_PAY_SUPPLIER");
    expect((r.corps.actions as Json[]).find((a) => a.outil === "t_c-notes__NOTES_PAY_SUPPLIER")).toMatchObject({ decision: "proposer" });
    expect((await chezComposio()).some((x) => x.chemin.endsWith("/tools/execute/NOTES_PAY_SUPPLIER"))).toBe(false);
    // Au plancher : la carte le dit, et le « oui » demande la preuve d'identité.
    expect(((await appel("/a-valider", jeton)).corps as Json[]).find((v) => v.outil === "t_c-notes__NOTES_PAY_SUPPLIER")).toMatchObject({ genre: "engager", plancher: true });
    expect(await dans(titulaire, async (m) => tiers.auPlancherModele(m, "t_c-notes__NOTES_PAY_SUPPLIER"))).toBe(true);
  });

  it("une recherche avant d'ouvrir le service est refusée ; rien n'est ajouté", async () => {
    const { jeton } = await inscrire("tous-ferme@exemple.fr");
    await brancherNotes(jeton, 900);
    await viderJournal();
    await appel("/messages", jeton, { texte: suite([["chercher_outil", { service: "c-notes", requete: "pay supplier" }]]) });
    const corps = JSON.parse((await journal()).filter((x) => x.chemin === "/v1/messages").at(-1)!.corps) as Json;
    expect(JSON.stringify(corps.messages)).toContain("Open the service first with ouvrir_service.");
    expect(await outilsVus()).not.toContain("t_c-notes__NOTES_PAY_SUPPLIER");
  });

  it("les outils trouvés restent offerts à la reprise, et seulement eux de plus que les 20 montrés", async () => {
    const { jeton, titulaire } = await inscrire("tous-reprise@exemple.fr");
    await brancherNotes(jeton, 900);
    const r = await appel("/messages", jeton, {
      texte: suite([
        ["ouvrir_service", { service: "c-notes" }],
        ["chercher_outil", { service: "c-notes", requete: "pay supplier" }],
        ["t_c-notes__NOTES_PAY_SUPPLIER", { texte: "facture" }],
      ]),
    });
    const item = (r.corps.actions as Json[]).find((a) => a.outil === "t_c-notes__NOTES_PAY_SUPPLIER")!.aValider as number;
    // L'état figé garde les outils trouvés par leur nom.
    const etat = await dans(titulaire, async (m) => {
      const l = m.sql<{ tache: string; etat_c: string }>("SELECT tache, etat_c FROM reprises")[0];
      return JSON.parse(await m.d(l.etat_c, `reprises:etat:${l.tache}`)) as Json;
    });
    expect(etat).toMatchObject({ ouverts: ["c-notes"], trouves: ["t_c-notes__NOTES_PAY_SUPPLIER"] });
    // Le « oui » (l'inscription d'essai vaut la preuve d'identité du plancher) : l'appel part, la demande reprend.
    expect((await appel(`/a-valider/${item}`, jeton, { decision: "oui" })).statut).toBe(200);
    await viderJournal();
    await jouer(titulaire, "reprise");
    const vus = (await outilsVus()).filter((n) => n.startsWith("t_c-notes__"));
    expect(vus).toEqual([...MONTRES, "t_c-notes__NOTES_PAY_SUPPLIER"]);
  });
});

describe("les bornes et le sas, après relecture", () => {
  it("une recherche qui porte un secret ne part pas à la passerelle : par les mots seuls", async () => {
    const { jeton, titulaire } = await inscrire("tous-secret@exemple.fr");
    await brancherNotes(jeton, 900);
    const r = await dans(titulaire, async (m) => {
      for (let n = -1; n !== 0; ) n = await avecPasserelle(m, sens, () => tiers.vectoriserOutils(m));
      const vus: string[] = [];
      const espion = async (x: { textes: string[] }) => {
        vus.push(...x.textes);
        return sens(x);
      };
      const trouves = (await avecPasserelle(m, espion, () => tiers.chercherOutils(m, "c-notes", "holiday postcard, password: Tournesol-8841", () => true, new Set()))).map((o) => o.nom);
      const sansSecret = (await avecPasserelle(m, espion, () => tiers.chercherOutils(m, "c-notes", "xmas greetings", () => true, new Set()))).length;
      return { vus, trouves, sansSecret };
    });
    // Seule la recherche sans secret est partie à la passerelle ; l'autre a trouvé par ses mots.
    expect(r.vus).toEqual(["xmas greetings"]);
    expect(r.trouves[0]).toBe("t_c-notes__NOTES_SEND_HOLIDAY_POSTCARD");
    expect(r.sansSecret).toBeGreaterThan(0);
  });

  it("un outil appelé par son nom entre parmi les trouvés, même montré ; la borne de la tâche le refuse au-delà", async () => {
    const { jeton, titulaire } = await inscrire("tous-nom@exemple.fr");
    await brancherNotes(jeton, 900);
    // Sans ouvrir : une lecture parmi les 20 montrés, puis un outil caché ; tous deux comptent parmi les trouvés.
    const r = await appel("/messages", jeton, {
      texte: suite([
        ["t_c-notes__NOTES_GET_ITEM_000", { texte: "a" }],
        ["t_c-notes__NOTES_PAY_SUPPLIER", { texte: "facture" }],
      ]),
    });
    expect((r.corps.actions as Json[]).find((a) => a.outil === "t_c-notes__NOTES_PAY_SUPPLIER")).toMatchObject({ decision: "proposer" });
    const etat = await dans(titulaire, async (m) => {
      const l = m.sql<{ tache: string; etat_c: string }>("SELECT tache, etat_c FROM reprises")[0];
      return JSON.parse(await m.d(l.etat_c, `reprises:etat:${l.tache}`)) as Json;
    });
    expect([...etat.trouves].sort()).toEqual(["t_c-notes__NOTES_GET_ITEM_000", "t_c-notes__NOTES_PAY_SUPPLIER"]);

    // Cinquante trouvés par cinq recherches : l'outil caché appelé ensuite par son nom est refusé comme inconnu.
    const autre = await inscrire("tous-borne@exemple.fr");
    await brancherNotes(autre.jeton, 900);
    const b = await appel("/messages", autre.jeton, {
      texte: suite([
        ["ouvrir_service", { service: "c-notes" }],
        ...Array.from({ length: 5 }, () => ["chercher_outil", { service: "c-notes", requete: "update item" }]),
        ["t_c-notes__NOTES_PAY_SUPPLIER", { texte: "facture" }],
      ]),
    });
    expect((b.corps.actions as Json[]).find((a) => a.outil === "t_c-notes__NOTES_PAY_SUPPLIER")).toMatchObject({ decision: "refuser", raison: "outil inconnu" });
    expect((await outilsVus()).filter((n) => n.startsWith("t_c-notes__")).length).toBe(20 + tiers.BORNES_OUTILS.parTache);
    expect(await outilsVus()).not.toContain("t_c-notes__NOTES_PAY_SUPPLIER");
  });

  it("les vecteurs : seulement des serveurs actifs ; un passage qui ne remplit rien revient dans une heure, pas chaque seconde", async () => {
    const { jeton, titulaire } = await inscrire("tous-vecteurs@exemple.fr");
    await brancherNotes(jeton, 900);
    const r = await dans(titulaire, async (m) => {
      const prochaine = () => m.sql<{ quand: number }>("SELECT quand FROM echeances WHERE genre = 'outils'")[0]?.quand ?? null;
      // En pause : rien n'est lu, rien n'est replanifié.
      m.sql("DELETE FROM echeances WHERE genre = 'outils'");
      m.sql("UPDATE serveurs SET etat = 'pause' WHERE id = 'c-notes'");
      const enPause = await avecPasserelle(m, sens, () => tiers.vectoriserOutils(m));
      const apresPause = prochaine();
      // Actif, une passerelle qui rend des vecteurs vides : rien de rempli, la suite dans une heure.
      m.sql("UPDATE serveurs SET etat = 'actif' WHERE id = 'c-notes'");
      const avant = Date.now();
      await avecPasserelle(m, async (x) => ({ vecteurs: x.textes.map(() => []), cout: 1 }), () => tiers.vectoriserOutils(m));
      return { enPause, apresPause, delai: (prochaine() ?? 0) - avant, manquants: m.compte("SELECT COUNT(*) AS n FROM serveur_outils WHERE vecteur IS NULL") };
    });
    expect(r.enPause).toBe(0);
    expect(r.apresPause).toBeNull();
    expect(r.delai).toBeGreaterThan(3_500_000);
    expect(r.manquants).toBe(900);
  });

  it("l'outil de recherche : seulement si un service dépasse 30 outils que la tâche peut voir", async () => {
    const { jeton, titulaire } = await inscrire("tous-filtre@exemple.fr");
    await brancherNotes(jeton, 900);
    const r = await dans(titulaire, async (m) => ({
      tous: tiers.chercheur(m, ["c-notes"], () => true)?.nom ?? null,
      // Une tâche qui ne voit que les outils « importants » (3) : rien à chercher.
      peu: tiers.chercheur(m, ["c-notes"], (o) => /ITEM_85[134]$/.test(o.nom)),
    }));
    expect(r).toEqual({ tous: "chercher_outil", peu: null });
  });

  it("la borne de 1 000 tient pour toutes les portes : les 1 000 premiers par leur nom, l'écart compté", () => {
    const outils = Array.from({ length: 1005 }, (_, i) => ({ nom: `lire_${String(1004 - i).padStart(4, "0")}`, description: "Read.", schema: { type: "object" }, annotations: { readOnlyHint: true } }));
    const { gardes, ecart } = tiers.garder("essai", CATALOGUE_ESSAI[0], { outils, ecart: 2 });
    expect(gardes).toHaveLength(1000);
    expect(ecart).toBe(7);
    expect(gardes[0].nom).toBe("lire_0000");
    expect(gardes.at(-1)!.nom).toBe("lire_0999");
  });
});

describe("ajouts en attente (choix de Julien)", () => {
  /** Rebrancher l'application : le lien, puis le retour ; le statut du retour, sans rien supposer. */
  async function rebrancher(jeton: string) {
    const r = await appel("/applications", jeton, { slug: "notes" });
    const compte = new URL(r.corps.url).pathname.split("ln_")[1];
    const etat = new URLSearchParams(JSON.parse((await chezComposio()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps).callback_url.split("?")[1]).get("application")!;
    return (await appel("/applications/retour", jeton, { etat, compte, statut: "success" })).statut;
  }
  const ligneNotes = (m: Magasin) => m.sql<{ etat: string; attente: string | null; ajouts: number; empreinte: string }>("SELECT etat, attente, ajouts, empreinte FROM serveurs WHERE id = 'c-notes'")[0];
  const notifications = (m: Magasin) => m.compte("SELECT COUNT(*) AS n FROM notifications");
  const execute = async (outil: string) => (await chezComposio()).some((x) => x.chemin.endsWith(`/tools/execute/${outil}`));

  it("100 outils gardés, 900 relus (les 100 identiques) : actif, les 800 ajoutés attendent l'accord ; après l'accord, les 900", async () => {
    const { jeton, titulaire } = await inscrire("ajouts-900@exemple.fr");
    expect(await brancherNotes(jeton, 100)).toEqual({ outils: 100 });
    await regler({ nombreux: { n: 900 } });
    await viderJournal();
    const avant = await dans(titulaire, async (m) => notifications(m));
    // L'appel d'un outil gardé part.
    expect(await dans(titulaire, (m) => tiers.appeler(m, "t_c-notes__NOTES_GET_ITEM_000", { texte: "a" }))).toContain("Third-party result");
    expect(await execute("NOTES_GET_ITEM_000")).toBe(true);
    const r = await dans(titulaire, async (m) => ({
      ligne: ligneNotes(m),
      gardee: nombre(m),
      attente: nombre(m, "attente"),
      calculee: await empreinte(gardesDe(m, "c-notes", "attente")),
      notifiees: notifications(m),
      // Un outil ajouté : ni offert, ni montré, ni trouvé, ni appelable.
      offert: tiers.outilTiers(m, "t_c-notes__NOTES_UPDATE_ITEM_500").length,
      montres: tiers.outilsDe(m, "c-notes").filter((o) => /ITEM_(?:[1-9]\d\d)$/.test(o.nom) && Number(o.nom.slice(-3)) >= 96).length,
      tous: tiers.outilsTiers(m).filter((o) => o.nom.startsWith("t_c-notes__")).length,
      trouve: (await avecPasserelle(m, enPanne, () => tiers.chercherOutils(m, "c-notes", "update item number 500", () => true, new Set()))).map((o) => o.nom),
      appel: await tiers.appeler(m, "t_c-notes__NOTES_UPDATE_ITEM_500", { texte: "a" }).then(() => "", (e: Error) => e.message),
    }));
    expect(r.ligne).toMatchObject({ etat: "actif", ajouts: 1, attente: r.calculee });
    expect([r.gardee, r.attente]).toEqual([100, 900]);
    expect(r.notifiees).toBe(avant + 1);
    expect(r).toMatchObject({ offert: 0, montres: 0, tous: 100, appel: "outil tiers inconnu" });
    expect(r.trouve).not.toContain("t_c-notes__NOTES_UPDATE_ITEM_500");
    expect(await execute("NOTES_UPDATE_ITEM_500")).toBe(false);
    // Relu de nouveau, la même attente : rien de réécrit, personne de prévenu à nouveau.
    await dans(titulaire, (m) => tiers.appeler(m, "t_c-notes__NOTES_GET_ITEM_003", { texte: "a" }));
    expect(await dans(titulaire, async (m) => notifications(m))).toBe(avant + 1);
    // L'écran : 800 ajoutés et l'accord.
    const vu = ((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")!;
    expect(vu).toMatchObject({ etat: "actif", outils: 100, changements: { empreinte: r.calculee, retires: [], modifies: [] } });
    expect(vu.changements.ajoutes).toHaveLength(800);
    expect((await appel("/outils/accepter", jeton, { id: "c-notes", empreinte: r.calculee })).statut).toBe(200);
    const apres = await dans(titulaire, async (m) => ({ ligne: ligneNotes(m), gardee: nombre(m), attente: nombre(m, "attente"), offert: tiers.outilTiers(m, "t_c-notes__NOTES_UPDATE_ITEM_500").length }));
    expect(apres).toMatchObject({ ligne: { etat: "actif", attente: null, ajouts: 0, empreinte: r.calculee }, gardee: 900, attente: 0, offert: 1 });
  });

  it("un ajout et un retrait : la pause, et rien ne part", async () => {
    const { jeton, titulaire } = await inscrire("ajouts-retrait@exemple.fr");
    await brancherNotes(jeton, 100);
    await regler({ nombreux: { n: 900 } });
    await viderJournal();
    const erreur = await dans(titulaire, async (m) => {
      // Un outil gardé que la liste relue n'a plus.
      const o = { ...gardesDe(m, "c-notes")[0], modele: "t_c-notes__NOTES_FANTOME", nom: "NOTES_FANTOME" };
      m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil, important) VALUES ('c-notes', 'gardee', ?, ?, 0)", o.modele, JSON.stringify(o));
      return tiers.appeler(m, "t_c-notes__NOTES_GET_ITEM_000", { texte: "a" }).then(() => "", (e: Error) => e.message);
    });
    expect(erreur).toBe("outil tiers en pause : il a changé, il attend votre accord");
    expect(await execute("NOTES_GET_ITEM_000")).toBe(false);
    expect(await dans(titulaire, async (m) => ligneNotes(m))).toMatchObject({ etat: "pause", ajouts: 0 });
  });

  it("un ajout et un genre plus strict sur l'outil appelé : pas de pause, mais l'appel ne part pas", async () => {
    const { jeton, titulaire } = await inscrire("ajouts-strict@exemple.fr");
    await brancherNotes(jeton, 100);
    const modele = "t_c-notes__NOTES_UPDATE_ITEM_001";
    const r = await dans(titulaire, async (m) => {
      const o = gardesDe(m, "c-notes").find((x) => x.modele === modele)!;
      // Gardé sous un genre moins strict que celui que les règles du jour lui donnent.
      m.sql("UPDATE serveur_outils SET outil = ? WHERE serveur = 'c-notes' AND liste = 'gardee' AND modele = ?", JSON.stringify({ ...o, genre: "lire" }), modele);
      m.sql("UPDATE serveurs SET empreinte = ? WHERE id = 'c-notes'", await empreinte(gardesDe(m, "c-notes")));
      return o.genre;
    });
    expect(r).not.toBe("lire");
    await regler({ nombreux: { n: 900 } });
    await viderJournal();
    const erreur = await dans(titulaire, (m) => tiers.appeler(m, modele, { texte: "a" }).then(() => "", (e: Error) => e.message));
    expect(erreur).toBe("outil tiers : ses règles ont changé, à redemander");
    expect(await execute("NOTES_UPDATE_ITEM_001")).toBe(false);
    const apres = await dans(titulaire, async (m) => ({ ligne: ligneNotes(m), genre: gardesDe(m, "c-notes").find((x) => x.modele === modele)!.genre, gardee: nombre(m), attente: nombre(m, "attente") }));
    expect(apres).toMatchObject({ ligne: { etat: "actif", ajouts: 1 }, genre: r, gardee: 100, attente: 900 });
  });

  it("rebrancher : un service actif avec des ajouts en attente reste actif ; un service en pause reste en pause", async () => {
    const { jeton, titulaire } = await inscrire("ajouts-rebrancher@exemple.fr");
    await brancherNotes(jeton, 100);
    await regler({ nombreux: { n: 900 } });
    await dans(titulaire, (m) => tiers.appeler(m, "t_c-notes__NOTES_GET_ITEM_000", { texte: "a" }));
    await dans(titulaire, async (m) => m.sql("UPDATE serveurs SET etat = 'a_rebrancher' WHERE id = 'c-notes'"));
    expect([200, 201]).toContain(await rebrancher(jeton));
    expect(await dans(titulaire, async (m) => ligneNotes(m))).toMatchObject({ etat: "actif", ajouts: 1 });

    await dans(titulaire, async (m) => m.sql("UPDATE serveurs SET etat = 'pause', ajouts = 0 WHERE id = 'c-notes'"));
    await dans(titulaire, async (m) => m.sql("UPDATE serveurs SET etat = 'a_rebrancher' WHERE id = 'c-notes'"));
    expect([200, 201]).toContain(await rebrancher(jeton));
    expect(await dans(titulaire, async (m) => ligneNotes(m))).toMatchObject({ etat: "pause", ajouts: 0 });
  });
});

describe("retirer, effacer, migrer", () => {
  it("retirer le service efface ses lignes ; effacer le clone efface tout", async () => {
    const { jeton, titulaire } = await inscrire("tous-retirer@exemple.fr");
    await brancherNotes(jeton, 900);
    expect((await appel("/outils/retirer", jeton, { id: "c-notes" })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM serveur_outils"))).toBe(0);

    const autre = await inscrire("tous-effacer@exemple.fr");
    await brancherNotes(autre.jeton, 900);
    const recu = await runInDurableObject(await instanceDe(env, autre.titulaire, "europe"), async (o) => (o as unknown as { effacer: () => Promise<Json> }).effacer());
    expect(recu).toMatchObject({ efface: true });
    const tables = await runInDurableObject(await instanceDe(env, autre.titulaire, "europe"), async (_, etat) => etat.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'serveur_outils'").toArray());
    expect(tables).toEqual([]);
  });

  it("la migration 24 → 25 : un service branché et un service en pause, recopiés outil par outil ; l'accord marche ensuite", async () => {
    const { jeton, titulaire } = await inscrire("tous-migration@exemple.fr");
    await brancherNotes(jeton);
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    // L'instance telle qu'au schéma 24 : chaque liste dans serveurs.outils, l'attente avec sa liste ; « essai » en pause, un
    // outil de plus dans la liste qui attend.
    const avant = await dans(titulaire, async (m) => {
      const notes = gardesDe(m, "c-notes");
      const essai = gardesDe(m, "essai");
      const gardee = essai.slice(1);
      const attente = { empreinte: await empreinte(essai), outils: essai };
      m.sql("UPDATE serveurs SET outils = ? WHERE id = 'c-notes'", JSON.stringify(notes));
      m.sql("UPDATE serveurs SET etat = 'pause', outils = ?, empreinte = ?, attente = ? WHERE id = 'essai'", JSON.stringify(gardee), await empreinte(gardee), JSON.stringify(attente));
      m.sql("DROP TABLE serveur_outils");
      m.sql("UPDATE reglages SET valeur = '24' WHERE cle = 'schema'");
      return { notes, essai, gardee, attente };
    });
    const reveiller = async () =>
      runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
        etat.storage.sql.exec(SCHEMA);
        (o as unknown as { migrer(): void }).migrer();
        etat.storage.sql.exec(INDEX);
      });
    await reveiller();
    await reveiller();
    const apres = await dans(titulaire, async (m) => ({
      schema: m.reglage("schema"),
      outils: m.sql<{ outils: string }>("SELECT DISTINCT outils FROM serveurs").map((x) => x.outils),
      attentes: m.sql<{ id: string; attente: string | null }>("SELECT id, attente FROM serveurs ORDER BY id"),
      notes: gardesDe(m, "c-notes"),
      essai: gardesDe(m, "essai"),
      essaiAttente: gardesDe(m, "essai", "attente"),
    }));
    expect(apres.schema).toBe("27");
    // Une attente d'avant est une pause, même si elle n'ajoute qu'un outil : le service reste en pause.
    expect(await dans(titulaire, async (m) => m.sql<{ etat: string; ajouts: number }>("SELECT etat, ajouts FROM serveurs WHERE id = 'essai'")[0])).toEqual({ etat: "pause", ajouts: 0 });
    expect(apres.outils).toEqual(["[]"]);
    expect(apres.attentes).toEqual([{ id: "c-notes", attente: null }, { id: "essai", attente: avant.attente.empreinte }]);
    expect(apres.notes).toEqual(avant.notes);
    expect(apres.essai).toEqual(avant.gardee);
    expect(apres.essaiAttente).toEqual(avant.essai);
    // L'écran montre l'outil qui attend ; l'accord porte sur son empreinte et relance le service.
    const vu = ((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "essai")!;
    expect(vu).toMatchObject({ etat: "pause", outils: avant.gardee.length, changements: { empreinte: avant.attente.empreinte, retires: [], modifies: [] } });
    expect(vu.changements.ajoutes.map((o: Json) => o.nom)).toEqual([avant.essai[0].nom]);
    expect((await appel("/outils/accepter", jeton, { id: "essai", empreinte: avant.attente.empreinte })).statut).toBe(200);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "essai")).toMatchObject({ etat: "actif", outils: avant.essai.length });
    // Le service branché travaille comme avant.
    const r = await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_LIRE ${JSON.stringify({ requete: "pain" })}` });
    expect((r.corps.actions as Json[])[0]).toMatchObject({ decision: "lu" });
  });
});
