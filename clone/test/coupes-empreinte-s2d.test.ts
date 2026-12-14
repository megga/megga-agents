// Le lot S2d du plan 29, entre l'instance et le relais (décision de Julien du 14.12.2026) : l'instance envoie l'empreinte de la
// coupe de réponse qu'elle demande ; le relais la compare à celle de sa propre table et refuse l'appel si elle diffère
// (TABLES_CHANGEES), avant tout appel vers l'application. Une coupe sans empreinte passe encore (les instances d'avant S2d),
// jusqu'au lot S2e. Les deux voies : le fournisseur de connexions (GitHub, sa demande de fusion) et une application à clé
// (Brevo, ses campagnes). Les éditeurs sont les faux de test/faux-modeles.js : aucun compte réel.

import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COUPES_REPONSE, empreinteCoupe } from "../commun/coupes";
import { empreinte, FORME_EMPREINTE, TABLES_CHANGEES } from "../commun/empreinte";
import { nomTiers } from "../commun/gestes";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appeler, TablesChangees } from "../src/titulaire/tiers";
import { appel, dans, inscrire, journal, reglerConnexions, viderJournaux, type Json } from "./c3-outils";

const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
/** Les exécutions parties chez le faux fournisseur de connexions. */
const executions = async () => (await journal()).filter((x) => x.chemin.includes("/tools/execute/"));
const vers = async (hote: string) => (await journal()).filter((x) => x.hote === hote);
/** Une empreinte bien formée, qui n'est celle d'aucune coupe. */
const AUTRE = "0".repeat(64);

const VERSION = "20261208_00";
const BREVO_CLE = { secret_text: "xkeysib-cle-essai-brevo1" };
const BREVO = { application: "brevo", action: "list_email_campaigns", cle: BREVO_CLE, arguments: { status: "sent", limit: 5 } };

/** Brancher GitHub chez le faux fournisseur ; rend le compte et l'utilisateur opaque du branchement. */
async function avecGithub(courriel: string) {
  const t = await inscrire(courriel);
  const r = await appel("/applications", t.jeton, { slug: "github" });
  expect(r.statut).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps);
  const etatLien = new URLSearchParams(lien.callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", t.jeton, { etat: etatLien, compte, statut: "success" })).statut).toBe(201);
  await viderJournaux();
  return { ...t, compte, utilisateur: lien.user_id as string };
}
async function avecBrevo(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/applications/cle", t.jeton, { application: "brevo", cle: BREVO_CLE })).statut).toBe(201);
  await viderJournaux();
  return t;
}

/** Un magasin dont le relais note chaque demande d'appel, et peut la changer avant de la passer au vrai relais. */
function relaisNote(v: VraiMagasin, methode: "appelerComposio" | "appelerApplication", notes: Json[], changer: (d: Json) => Json = (d) => d): VraiMagasin {
  const relais = new Proxy(v.env.RELAIS, {
    get: (t, k) =>
      k === methode
        ? (d: Json) => {
            notes.push(d);
            return (t[methode] as (x: never) => Promise<unknown>)(changer(d) as never);
          }
        : Reflect.get(t, k),
  });
  const e = { ...v.env, RELAIS: relais };
  return new Proxy(v, { get: (t, k) => (k === "env" ? e : Reflect.get(t, k)) });
}

beforeEach(async () => {
  await viderJournaux();
  await reglerConnexions({ defaut: true });
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

describe("l'empreinte d'une coupe (empreinteCoupe)", () => {
  it("celle de sa définition entière, pour chaque coupe de la table ; undefined pour un nom qu'elle n'a pas", async () => {
    const noms = Object.keys(COUPES_REPONSE);
    expect(noms.length).toBeGreaterThan(0);
    for (const nom of noms) {
      const e = await empreinteCoupe(nom);
      expect(e, nom).toMatch(FORME_EMPREINTE);
      expect(e, nom).toBe(await empreinte(COUPES_REPONSE[nom]));
    }
    expect(new Set(await Promise.all(noms.map((n) => empreinteCoupe(n)))).size).toBe(noms.length);
    for (const nom of ["inconnue", "toString", "constructor", "__proto__", ""]) expect(await empreinteCoupe(nom), nom).toBeUndefined();
  });

  it("un seul champ changé (chemins, plafond, exiges, outil, cle) change l'empreinte", async () => {
    const d = COUPES_REPONSE.notion_blocs;
    const e = await empreinte(d);
    for (const autre of [
      { ...d, chemins: d.chemins.slice(1) },
      { ...d, plafond: (d.plafond ?? 1) + 1 },
      { ...d, exiges: [] },
      { ...d, outil: "AUTRE" },
      { ...d, cle: true },
    ])
      expect(await empreinte(autre)).not.toBe(e);
  });
});

describe("le relais, sur la voie du fournisseur de connexions", () => {
  const PR = (r: { compte: string; utilisateur: string }, x: Json = {}) => ({
    outil: "GITHUB_GET_A_PULL_REQUEST", utilisateur: r.utilisateur, compte: r.compte, arguments: { owner: "megga", repo: "site.web", pull_number: 42 }, version: VERSION, ...x,
  });
  const relais = (titulaire: string, d: Json): Promise<Json> =>
    dans(titulaire, async (m) => (m as unknown as VraiMagasin).env.RELAIS.appelerComposio(d as never).then((r) => r as Json, (e: Error) => ({ erreur: e.message }) as Json));

  it("la bonne empreinte : l'appel part et la réponse revient coupée", async () => {
    const g = await avecGithub("s2d-fournisseur-ok@exemple.fr");
    const r = await relais(g.titulaire, PR(g, { coupeReponse: "github_pr", empreinteCoupe: await empreinteCoupe("github_pr") }));
    expect(r).toMatchObject({ erreur: false, coupeReponse: "github_pr" });
    expect(r.texte).not.toMatch(/[0-9a-f]{40}/);
    expect(await executions()).toHaveLength(1);
  });

  it("une empreinte qui diffère, ou une coupe que sa table n'a pas : tables changées, rien ne part", async () => {
    const g = await avecGithub("s2d-fournisseur-autre@exemple.fr");
    expect(await relais(g.titulaire, PR(g, { coupeReponse: "github_pr", empreinteCoupe: AUTRE }))).toEqual({ erreur: TABLES_CHANGEES });
    // L'empreinte d'une autre coupe, bien réelle : refusée de même.
    expect(await relais(g.titulaire, PR(g, { coupeReponse: "github_pr", empreinteCoupe: await empreinteCoupe("notion_blocs") }))).toEqual({ erreur: TABLES_CHANGEES });
    expect(await relais(g.titulaire, PR(g, { coupeReponse: "github_pr_retiree", empreinteCoupe: AUTRE }))).toEqual({ erreur: TABLES_CHANGEES });
    expect(await executions()).toEqual([]);
  });

  it("sans empreinte, la coupe passe encore (les instances d'avant S2d)", async () => {
    const g = await avecGithub("s2d-fournisseur-sans@exemple.fr");
    expect(await relais(g.titulaire, PR(g, { coupeReponse: "github_pr" }))).toMatchObject({ erreur: false, coupeReponse: "github_pr" });
    expect(await executions()).toHaveLength(1);
  });

  it("une empreinte sans coupe, ou hors de sa forme : demande invalide, rien ne part", async () => {
    const g = await avecGithub("s2d-fournisseur-invalide@exemple.fr");
    const bonne = await empreinteCoupe("github_pr");
    expect(await relais(g.titulaire, PR(g, { empreinteCoupe: bonne }))).toEqual({ erreur: "demande invalide" });
    for (const e of [bonne!.toUpperCase(), bonne!.slice(1), `${bonne}0`, "", "z".repeat(64), 12, null, { e: bonne }])
      expect(await relais(g.titulaire, PR(g, { coupeReponse: "github_pr", empreinteCoupe: e })), JSON.stringify(e)).toEqual({ erreur: "demande invalide" });
    // Une coupe qui n'est pas une chaîne, avec une empreinte : demande invalide.
    expect(await relais(g.titulaire, PR(g, { coupeReponse: 12, empreinteCoupe: bonne }))).toEqual({ erreur: "demande invalide" });
    // La bonne empreinte d'une coupe qui vise un autre outil : la coupe reste refusée comme avant.
    expect(await relais(g.titulaire, { ...PR(g, { coupeReponse: "github_pr", empreinteCoupe: bonne }), outil: "GITHUB_GET_AN_ISSUE" })).toEqual({ erreur: "demande invalide" });
    expect(await executions()).toEqual([]);
  });
});

describe("le relais, sur la voie des applications à clé", () => {
  const relais = (titulaire: string, d: Json): Promise<Json> =>
    dans(titulaire, async (m) => (m as unknown as VraiMagasin).env.RELAIS.appelerApplication(d as never).then((r) => r as Json, (e: Error) => ({ erreur: e.message }) as Json));

  it("la bonne empreinte : l'appel part et la réponse revient coupée", async () => {
    const { titulaire } = await avecBrevo("s2d-cle-ok@exemple.fr");
    const r = await relais(titulaire, { ...BREVO, coupeReponse: "brevo_campagnes", empreinteCoupe: await empreinteCoupe("brevo_campagnes") });
    expect(r).toMatchObject({ erreur: false, coupeReponse: "brevo_campagnes" });
    expect(Object.keys(JSON.parse(r.texte)).sort()).toEqual(["campaigns", "count"]);
    expect(await vers("api.brevo.com")).not.toEqual([]);
  });

  it("une empreinte qui diffère : tables changées, rien ne part chez l'éditeur", async () => {
    const { titulaire } = await avecBrevo("s2d-cle-autre@exemple.fr");
    expect(await relais(titulaire, { ...BREVO, coupeReponse: "brevo_campagnes", empreinteCoupe: AUTRE })).toEqual({ erreur: TABLES_CHANGEES });
    expect(await relais(titulaire, { ...BREVO, coupeReponse: "brevo_campagnes", empreinteCoupe: await empreinteCoupe("mailerlite_campagnes") })).toEqual({ erreur: TABLES_CHANGEES });
    expect(await vers("api.brevo.com")).toEqual([]);
  });

  it("sans empreinte, la coupe passe encore ; une empreinte sans coupe ou hors de sa forme : demande invalide", async () => {
    const { titulaire } = await avecBrevo("s2d-cle-sans@exemple.fr");
    expect(await relais(titulaire, { ...BREVO, coupeReponse: "brevo_campagnes" })).toMatchObject({ erreur: false, coupeReponse: "brevo_campagnes" });
    await viderJournaux();
    const bonne = await empreinteCoupe("brevo_campagnes");
    expect(await relais(titulaire, { ...BREVO, empreinteCoupe: bonne })).toEqual({ erreur: "demande invalide" });
    for (const e of [bonne!.toUpperCase(), bonne!.slice(2), "", 7, null])
      expect(await relais(titulaire, { ...BREVO, coupeReponse: "brevo_campagnes", empreinteCoupe: e }), JSON.stringify(e)).toEqual({ erreur: "demande invalide" });
    expect(await vers("api.brevo.com")).toEqual([]);
  });
});

describe("l'instance : l'empreinte part avec la coupe, et le refus du relais remonte reconnaissable", () => {
  it("le fournisseur de connexions : l'empreinte de sa table part avec la coupe ; sans coupe, rien", async () => {
    const g = await avecGithub("s2d-instance-fournisseur@exemple.fr");
    const nom = nomTiers("c-github", "GITHUB_GET_A_PULL_REQUEST");
    const notes: Json[] = [];
    await dans(g.titulaire, async (m) => appeler(relaisNote(m as unknown as VraiMagasin, "appelerComposio", notes), nom, { owner: "megga", repo: "site.web", pull_number: 42 }, undefined, "github_pr"));
    await dans(g.titulaire, async (m) => appeler(relaisNote(m as unknown as VraiMagasin, "appelerComposio", notes), nom, { owner: "megga", repo: "site.web", pull_number: 42 }).catch(() => ""));
    expect(notes.map((d) => [d.coupeReponse, d.empreinteCoupe])).toEqual([
      ["github_pr", await empreinteCoupe("github_pr")],
      [undefined, undefined],
    ]);
  });

  it("le fournisseur de connexions : la table du relais diffère, TablesChangees remonte, rien ne part ni ne compte au plafond", async () => {
    const g = await avecGithub("s2d-instance-composio-refus@exemple.fr");
    const nom = nomTiers("c-github", "GITHUB_GET_A_PULL_REQUEST");
    const mois = `tiers_mois:${new Date().toISOString().slice(0, 7)}`;
    const avant = (await lignes(g.titulaire, "SELECT valeur FROM reglages WHERE cle = ?", mois))[0]?.valeur ?? null;
    const x = await dans(g.titulaire, async (m) =>
      appeler(relaisNote(m as unknown as VraiMagasin, "appelerComposio", [], (d) => ({ ...d, empreinteCoupe: AUTRE })), nom, { owner: "megga", repo: "site.web", pull_number: 42 }, undefined, "github_pr").then(
        () => null,
        (e: Error) => ({ classe: e instanceof TablesChangees, nom: e.constructor.name, message: e.message }),
      ),
    );
    expect(x).toEqual({ classe: true, nom: "TablesChangees", message: TABLES_CHANGEES });
    expect(await executions()).toEqual([]);
    expect(await compteur(g.titulaire, "tiers_tables_changees")).toBe(1);
    expect((await lignes(g.titulaire, "SELECT valeur FROM reglages WHERE cle = ?", mois))[0]?.valeur ?? null).toBe(avant);
  });

  it("une application à clé : l'empreinte part avec la coupe ; la table du relais diffère, TablesChangees remonte, rien ne part chez l'éditeur", async () => {
    const { titulaire } = await avecBrevo("s2d-instance-cle@exemple.fr");
    const nom = "t_k-brevo__list_email_campaigns";
    const notes: Json[] = [];
    await dans(titulaire, async (m) => appeler(relaisNote(m as unknown as VraiMagasin, "appelerApplication", notes), nom, { status: "sent" }, undefined, "brevo_campagnes"));
    expect(notes.map((d) => [d.coupeReponse, d.empreinteCoupe])).toEqual([["brevo_campagnes", await empreinteCoupe("brevo_campagnes")]]);
    await viderJournaux();
    const x = await dans(titulaire, async (m) =>
      appeler(relaisNote(m as unknown as VraiMagasin, "appelerApplication", [], (d) => ({ ...d, empreinteCoupe: AUTRE })), nom, { status: "sent" }, undefined, "brevo_campagnes").then(
        () => null,
        (e: Error) => ({ classe: e instanceof TablesChangees, message: e.message }),
      ),
    );
    expect(x).toEqual({ classe: true, message: TABLES_CHANGEES });
    expect(await vers("api.brevo.com")).toEqual([]);
  });
});
