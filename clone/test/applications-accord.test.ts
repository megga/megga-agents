// Sous-lot 26.8 : la fenêtre des applications à clé (docs/clone-agent/27-applications-a-cle.md). Essayés ici : les champs que
// la fenêtre montre (GET /outils), la clé collée ôtée de ses blancs et le plan DeepL lu dans la clé (POST /applications/cle),
// et la page d'accord de l'éditeur pour WordPress et WooCommerce (POST /applications/accord et son retour) : le titulaire n'y
// donne que l'adresse de son site, l'éditeur rend la clé, branchée par le même chemin qu'une clé collée. Les sites des
// titulaires d'essai sont le faux fournisseur (test/faux-modeles.js, LOT_B).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";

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
const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
/** Ce qui est sorti vers autre chose que les modèles : les sites des titulaires. */
const sites = async () => (await journal()).filter((x) => !/(^\/v1\/messages|\/chat\/completions|\/embeddings|:generateContent)$/.test(x.chemin));
/** La clé gardée d'une application, déchiffrée. */
const cleGardee = (titulaire: string, id: string) =>
  dans(titulaire, async (m) => {
    const l = m.sql<{ connexion_c: string }>("SELECT connexion_c FROM serveurs WHERE id = ?", id)[0];
    return (JSON.parse(await m.d(l.connexion_c, "serveurs:connexion")) as { cle: Record<string, string> }).cle;
  });
/** Tout ce que l'instance garde, en texte : un secret ne doit jamais y être en clair. */
const brut = (titulaire: string) => dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));

const WP_MDP = "CleEssaiWordPress1234567";
const WOO_A = { ck: `ck_${"a1".repeat(20)}`, cs: `cs_${"b2".repeat(20)}` };
const RETOUR = "https://app.megga.ai/clone/accord";
const RAPPEL = "https://app.megga.ai/api/clone/accord";

beforeEach(async () => {
  await viderJournal();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("la fenêtre de clé (26.8)", () => {
  it("GET /outils : chaque champ avec sa nature ; DeepL sans son plan, Invoice Ninja avec son adresse proposée, la page d'accord dite", async () => {
    const { jeton } = await inscrire("accord-outils@exemple.fr");
    const liste = (await appel("/outils", jeton)).corps as Json[];
    const de = (id: string) => liste.find((x) => x.id === id)!;
    expect(de("k-deepl")).toEqual({ id: "k-deepl", nom: "DeepL", etat: "non_branche", outils: 0, champs: [{ nom: "key", secret: true }] });
    expect(de("k-invoiceninja").champs).toEqual([
      { nom: "base_url", secret: false, sorte: "adresse", defaut: "https://invoicing.co" },
      { nom: "access_token", secret: true },
    ]);
    expect(de("k-wordpress")).toMatchObject({
      accord: true,
      champs: [
        { nom: "website_url", secret: false, sorte: "adresse" },
        { nom: "username", secret: false, sorte: "identifiant" },
        { nom: "password", secret: true, sansEspaces: true },
      ],
    });
    expect(de("k-woocommerce")).toMatchObject({ accord: true, champs: [{ nom: "baseUrl", secret: false, sorte: "adresse" }, { nom: "consumerKey", secret: true }, { nom: "consumerSecret", secret: true }] });
    // Les autres n'ont pas de page d'accord ; aucune forme, aucune liste de valeurs n'est montrée.
    for (const id of ["k-deepl", "k-invoiceninja", "k-odoo", "k-brevo"]) expect(de(id).accord, id).toBeUndefined();
    expect(JSON.stringify(liste)).not.toMatch(/"forme"|"valeurs"|"deduit"/);
  });

  it("POST /applications/cle : les blancs du début et de la fin ôtés de chaque champ ; le plan DeepL lu dans la clé", async () => {
    const { jeton, titulaire } = await inscrire("accord-blancs@exemple.fr");
    // DeepL sans plan, collée avec ses blancs : gratuite (« :fx »), vérifiée chez api-free.deepl.com.
    expect((await appel("/applications/cle", jeton, { application: "deepl", cle: { key: "  0e55a100-0000-4000-8000-000000000001:fx\n" } })).statut).toBe(201);
    expect((await sites()).map((x) => `${x.hote}${x.chemin}`)).toEqual(["api-free.deepl.com/v2/usage"]);
    expect(await cleGardee(titulaire, "k-deepl")).toEqual({ key: "0e55a100-0000-4000-8000-000000000001:fx", type: "free" });
    // Invoice Ninja : l'adresse et le jeton, chacun avec ses blancs.
    await viderJournal();
    expect((await appel("/applications/cle", jeton, { application: "invoiceninja", cle: { base_url: " https://factures.exemple-client.ch ", access_token: "CleEssaiNinjaA1\t" } })).statut).toBe(201);
    expect(await cleGardee(titulaire, "k-invoiceninja")).toEqual({ base_url: "https://factures.exemple-client.ch", access_token: "CleEssaiNinjaA1" });
    // Un blanc au milieu reste : la clé est refusée avant tout appel.
    await viderJournal();
    expect(await appel("/applications/cle", jeton, { application: "brevo", cle: { secret_text: "xkeysib-cle essai-brevo1" } })).toMatchObject({ statut: 400, corps: { erreur: "clé invalide" } });
    expect(await sites()).toEqual([]);
  });
});

describe("la page d'accord de l'éditeur (26.8)", () => {
  it("WordPress : l'adresse sans schéma acceptée, la page lue dans l'index du site, l'adresse rendue avec l'état", async () => {
    const { jeton, titulaire } = await inscrire("accord-wp@exemple.fr");
    const r = await appel("/applications/accord", jeton, { application: "wordpress", adresse: " blog.exemple-client.ch/ " });
    expect(r.statut).toBe(201);
    const { url, etat } = r.corps as { url: string; etat: string };
    expect(etat).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe("https://blog.exemple-client.ch/wp-admin/authorize-application.php");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      app_name: "MEGGA",
      app_id: "53151d52-6ae4-4f52-a75d-ee62382bfe51",
      success_url: `${RETOUR}?etat=${etat}`,
      reject_url: `${RETOUR}?etat=${etat}&success=false`,
    });
    // Seul l'index du site est lu, sans clé ; l'état est gardé avec l'adresse normalisée.
    expect((await sites()).map((x) => `${x.methode} ${x.hote}${x.chemin}${x.q}`)).toEqual(["GET blog.exemple-client.ch/wp-json/?_fields=authentication"]);
    const garde = await dans(titulaire, async (m) => JSON.parse(m.reglage("accord_attente:wordpress")!));
    expect(garde).toMatchObject({ etat, application: "wordpress", adresse: "https://blog.exemple-client.ch" });
    expect(garde.expire - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(garde.expire - Date.now()).toBeLessThanOrEqual(10 * 60_000);
  });

  it("WooCommerce : la page d'accord sondée, l'adresse rendue avec l'état en user_id et les deux adresses de la console", async () => {
    const { jeton } = await inscrire("accord-woo@exemple.fr");
    const r = await appel("/applications/accord", jeton, { application: "woocommerce", adresse: "https://boutique.exemple-client.ch/" });
    expect(r.statut).toBe(201);
    const { url, etat } = r.corps as { url: string; etat: string };
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe("https://boutique.exemple-client.ch/wc-auth/v1/authorize");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      app_name: "MEGGA",
      scope: "read_write",
      user_id: etat,
      return_url: `${RETOUR}?etat=${etat}`,
      callback_url: `${RAPPEL}?etat=${etat}`,
    });
    expect((await sites()).map((x) => `${x.methode} ${x.hote}${x.chemin}${x.q}`)).toEqual(["GET boutique.exemple-client.ch/wc-auth/v1/authorize"]);
  });

  it("une adresse refusée (http, une IP, un nom local) ne part pas ; une application sans page d'accord non plus", async () => {
    const { jeton } = await inscrire("accord-adresse@exemple.fr");
    for (const adresse of ["http://blog.exemple-client.ch", "10.0.0.1", "https://blog.exemple-client.ch:8443", "intranet.local", "ftp://blog.exemple-client.ch"])
      expect(await appel("/applications/accord", jeton, { application: "wordpress", adresse }), adresse).toMatchObject({ statut: 400, corps: { erreur: "adresse refusée" } });
    expect(await appel("/applications/accord", jeton, { application: "deepl", adresse: "blog.exemple-client.ch" })).toMatchObject({ statut: 400, corps: { erreur: "application inconnue" } });
    expect((await appel("/applications/accord", jeton, { application: "wordpress" })).statut).toBe(400);
    expect(await sites()).toEqual([]);
  });

  it("409 sans page d'accord : coupée sur le site, sur un autre hôte, derrière une redirection ; 502 si le site est en panne", async () => {
    const { jeton, titulaire } = await inscrire("accord-sans@exemple.fr");
    const demander = (application: string, adresse: string) => appel("/applications/accord", jeton, { application, adresse });
    await regler({ sansAccord: true });
    expect(await demander("wordpress", "blog.exemple-client.ch")).toMatchObject({ statut: 409, corps: { erreur: "accord indisponible" } });
    expect(await demander("woocommerce", "boutique.exemple-client.ch")).toMatchObject({ statut: 409, corps: { erreur: "accord indisponible" } });
    await regler({ sansAccord: false, accordAilleurs: true });
    expect(await demander("wordpress", "blog.exemple-client.ch")).toMatchObject({ statut: 409, corps: { erreur: "accord indisponible" } });
    await regler({ accordAilleurs: false, redirection: { de: "blog.exemple-client.ch", vers: "https://ailleurs.exemple-client.ch/wp-json/" } });
    expect(await demander("wordpress", "blog.exemple-client.ch")).toMatchObject({ statut: 409, corps: { erreur: "accord indisponible" } });
    expect((await sites()).map((x) => x.hote)).not.toContain("ailleurs.exemple-client.ch");
    await regler({ redirection: null, panne: true });
    expect(await demander("wordpress", "blog.exemple-client.ch")).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    // Aucun état n'est gardé quand la page manque.
    expect(await dans(titulaire, async (m) => m.reglage("accord_attente:wordpress"))).toBeNull();
  });

  it("au-delà de 30 pages d'accord en 24 h : la suivante ne part plus", async () => {
    const { jeton, titulaire } = await inscrire("accord-plafond@exemple.fr");
    await dans(titulaire, async (m) => m.poser("accords_le", JSON.stringify(Array(30).fill(Date.now() - 1000))));
    expect(await appel("/applications/accord", jeton, { application: "wordpress", adresse: "blog.exemple-client.ch" })).toMatchObject({ statut: 429, corps: { erreur: "trop d'essais : réessayez demain" } });
    expect(await sites()).toEqual([]);
  });
});

describe("le retour de la page d'accord (26.8)", () => {
  const accord = async (jeton: string, application: string, adresse: string) => ((await appel("/applications/accord", jeton, { application, adresse })).corps as { etat: string }).etat;

  it("WordPress : le mot de passe rendu, vérifié sur le site de l'état, gardé chiffré ; l'état ne sert qu'une fois", async () => {
    const { jeton, titulaire } = await inscrire("retour-wp@exemple.fr");
    const etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
    await viderJournal();
    const r = await appel("/applications/accord/retour", jeton, { etat, site_url: "https://blog.exemple-client.ch", user_login: "redaction", password: WP_MDP });
    expect(r.statut).toBe(201);
    expect(r.corps.outils).toBeGreaterThan(0);
    expect(JSON.stringify(r.corps)).not.toContain(WP_MDP);
    // Vérifié chez le site de l'état, par le même chemin qu'une clé collée.
    expect((await sites()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET blog.exemple-client.ch/wp-json/wp/v2/users/me"]);
    expect(await cleGardee(titulaire, "k-wordpress")).toEqual({ website_url: "https://blog.exemple-client.ch", username: "redaction", password: WP_MDP });
    expect(await brut(titulaire)).not.toContain(WP_MDP);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-wordpress")).toMatchObject({ etat: "actif" });
    // L'état consommé : un second retour est refusé.
    expect(await appel("/applications/accord/retour", jeton, { etat, site_url: "https://blog.exemple-client.ch", user_login: "redaction", password: WP_MDP })).toMatchObject({
      statut: 400,
      corps: { erreur: "état inconnu" },
    });
  });

  it("WooCommerce : la clé et le secret rendus, vérifiés sur la boutique de l'état, gardés chiffrés", async () => {
    const { jeton, titulaire } = await inscrire("retour-woo@exemple.fr");
    const etat = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    await viderJournal();
    const r = await appel("/applications/accord/retour", jeton, { etat, consumer_key: WOO_A.ck, consumer_secret: WOO_A.cs });
    expect(r.statut).toBe(201);
    expect((await sites()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET boutique.exemple-client.ch/wp-json/wc/v3/products"]);
    expect(await cleGardee(titulaire, "k-woocommerce")).toEqual({ baseUrl: "https://boutique.exemple-client.ch", consumerKey: WOO_A.ck, consumerSecret: WOO_A.cs });
    const tout = await brut(titulaire);
    expect(tout).not.toContain(WOO_A.ck);
    expect(tout).not.toContain(WOO_A.cs);
  });

  it("WordPress : un site_url d'une autre origine est refusé, rien ne part, et l'état est consommé", async () => {
    const { jeton, titulaire } = await inscrire("retour-wp-origine@exemple.fr");
    for (const site_url of ["https://autre.exemple-client.ch", "http://blog.exemple-client.ch", "https://blog.exemple-client.ch.pirate.ch", undefined]) {
      const etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
      await viderJournal();
      expect(await appel("/applications/accord/retour", jeton, { etat, site_url, user_login: "redaction", password: WP_MDP }), String(site_url)).toMatchObject({
        statut: 400,
        corps: { erreur: "adresse refusée" },
      });
      expect(await sites()).toEqual([]);
      expect((await appel("/applications/accord/retour", jeton, { etat, site_url: "https://blog.exemple-client.ch", user_login: "redaction", password: WP_MDP })).corps.erreur).toBe("état inconnu");
    }
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    // Le même site, à un autre chemin (WordPress dans un sous-dossier) : la même origine, accepté ; l'adresse reste celle de l'état.
    const etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
    expect((await appel("/applications/accord/retour", jeton, { etat, site_url: "https://blog.exemple-client.ch/wp", user_login: "redaction", password: WP_MDP })).statut).toBe(201);
    expect((await cleGardee(titulaire, "k-wordpress")).website_url).toBe("https://blog.exemple-client.ch");
  });

  it("un état échu, inconnu, remplacé par un nouvel essai, ou d'un autre titulaire : « état inconnu »", async () => {
    const { jeton, titulaire } = await inscrire("retour-echu@exemple.fr");
    const retour = (j: string, etat: string) => appel("/applications/accord/retour", j, { etat, consumer_key: WOO_A.ck, consumer_secret: WOO_A.cs });
    // Échu.
    const echu = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    await dans(titulaire, async (m) => m.poser("accord_attente:woocommerce", JSON.stringify({ ...JSON.parse(m.reglage("accord_attente:woocommerce")!), expire: Date.now() - 1 })));
    expect(await retour(jeton, echu)).toMatchObject({ statut: 400, corps: { erreur: "état inconnu" } });
    // Inconnu.
    expect(await retour(jeton, "x".repeat(43))).toMatchObject({ statut: 400, corps: { erreur: "état inconnu" } });
    // Remplacé : seul le dernier essai d'une application vaut.
    const premier = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    const second = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    expect(await retour(jeton, premier)).toMatchObject({ statut: 400, corps: { erreur: "état inconnu" } });
    // D'un autre titulaire : son état ne vaut que chez lui.
    const autre = await inscrire("retour-autre@exemple.fr");
    expect(await retour(autre.jeton, second)).toMatchObject({ statut: 400, corps: { erreur: "état inconnu" } });
    expect(await dans(autre.titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    expect((await retour(jeton, second)).statut).toBe(201);
  });

  it("le refus du titulaire clôt l'état sans rien brancher", async () => {
    const { jeton, titulaire } = await inscrire("retour-refus@exemple.fr");
    const etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
    await viderJournal();
    expect(await appel("/applications/accord/retour", jeton, { etat, refus: true })).toEqual({ statut: 200, corps: { refus: true } });
    expect(await sites()).toEqual([]);
    expect(await dans(titulaire, async (m) => [m.sql("SELECT id FROM serveurs").length, m.reglage("accord_attente:wordpress")])).toEqual([0, null]);
    expect((await appel("/applications/accord/retour", jeton, { etat, refus: true })).corps.erreur).toBe("état inconnu");
  });

  it("le chemin d'une clé collée : refusée par le site, comptée ; mal formée, refusée avant tout appel ; au plafond, plus rien ne part", async () => {
    const { jeton, titulaire } = await inscrire("retour-chemin@exemple.fr");
    // Refusée par le site : rien n'est gardé, le refus est compté, le mot de passe ne revient pas.
    let etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
    const refus = await appel("/applications/accord/retour", jeton, { etat, site_url: "https://blog.exemple-client.ch", user_login: "redaction", password: "CleEssaiWordPress7654321" });
    expect(refus).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect(JSON.stringify(refus.corps)).not.toContain("7654321");
    expect(JSON.parse((await dans(titulaire, async (m) => m.reglage("cles_refusees_le")))!)).toHaveLength(1);
    // Mal formée (une clé WooCommerce hors de sa forme) : refusée avant tout appel.
    etat = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    await viderJournal();
    expect(await appel("/applications/accord/retour", jeton, { etat, consumer_key: "ck_court", consumer_secret: WOO_A.cs })).toMatchObject({ statut: 400, corps: { erreur: "clé invalide" } });
    expect(await sites()).toEqual([]);
    // Au plafond des clés refusées : ni la page d'accord ni le retour ne font plus rien partir.
    etat = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    await dans(titulaire, async (m) => m.poser("cles_refusees_le", JSON.stringify(Array(10).fill(Date.now() - 1000))));
    await viderJournal();
    expect(await appel("/applications/accord/retour", jeton, { etat, consumer_key: WOO_A.ck, consumer_secret: WOO_A.cs })).toMatchObject({ statut: 429, corps: { erreur: "trop d'essais : réessayez demain" } });
    expect(await appel("/applications/accord", jeton, { application: "woocommerce", adresse: "boutique.exemple-client.ch" })).toMatchObject({ statut: 429 });
    expect(await sites()).toEqual([]);
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
  });
});
