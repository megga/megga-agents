// Plan 26 : des essais d'attaque sur les applications à clé et leur page d'accord (26.4, 26.8, W11), quand aucun fichier
// voisin ne les accueille. Chacun simule ce qu'un second onglet, un site ou un éditeur pourrait tenter, et affirme ce qui ne
// doit jamais arriver : deux envois pour un « oui », une réponse lue sans borne, une redirection suivie hors du site, un état
// rejoué ou croisé, une clé qui ressort dans ce que le titulaire, le modèle ou les journaux lisent. Les sites et les éditeurs
// des titulaires d'essai sont le faux fournisseur (test/faux-modeles.js, LOT_B).

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accordWooCommerce, accordWordPress, avecSonde, jugerWordPress, sondeWordPress } from "../applications/src/sondes";
import { instanceDe } from "../src/porte/instances";
import { signer } from "../src/porte/session";
import { hoteEcrit } from "../src/titulaire/bornes";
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

/** Le faux modèle appelle cet outil tel quel. */
const outil = async (jeton: string, nom: string, entree: unknown) => (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const viderJournal = () => env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const MODELES = /(^\/v1\/messages|\/chat\/completions|\/embeddings|:generateContent)$/;
/** Ce qui est sorti vers autre chose que les modèles : les sites et les éditeurs des titulaires. */
const sites = async () => (await journal()).filter((x) => !MODELES.test(x.chemin));
/** Tout ce que les modèles ont reçu. */
const auxModeles = async () => (await journal()).filter((x) => MODELES.test(x.chemin)).map((x) => x.corps).join("\n");
const ecritures = async () => (await (await env.FAUX.fetch("https://x/__ecritures-cle")).json()) as Json[];
const serveurs = (titulaire: string) => dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length);
const cleGardee = (titulaire: string, id: string) =>
  dans(titulaire, async (m) => {
    const l = m.sql<{ connexion_c: string }>("SELECT connexion_c FROM serveurs WHERE id = ?", id)[0];
    return (JSON.parse(await m.d(l.connexion_c, "serveurs:connexion")) as { cle: Record<string, string> }).cle;
  });
/** Toutes les tables de l'instance, telles qu'elles sont gardées. */
const toutesLesTables = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const tables = m.sql<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").map((x) => x.name);
    return JSON.stringify(tables.map((t) => m.sql(`SELECT * FROM "${t}"`)));
  });

/** Chaque morceau de huit caractères d'un secret : le masque du Worker d'applications travaille à cette taille (sansCle). */
const morceaux = (s: string) => Array.from({ length: s.length - 7 }, (_, i) => s.slice(i, i + 8));
/** Ce que `texte` laisse voir d'un secret : lui-même, ou un de ses morceaux de huit caractères. */
const fuites = (texte: string, secret: string) => [secret, ...morceaux(secret)].filter((x) => texte.includes(x));

const WP = { website_url: "https://blog.exemple-client.ch", username: "redaction", password: "CleEssaiWordPress1234567" };
const WOO_A = { ck: `ck_${"a1".repeat(20)}`, cs: `cs_${"b2".repeat(20)}` };
const WOO_B = { ck: `ck_${"c3".repeat(20)}`, cs: `cs_${"d4".repeat(20)}` };
/** La clé canari d'Invoice Ninja (LOT_B, canari.exemple-client.ch) : aucun morceau n'en est écrit ailleurs. */
const CANARI = "Qz7Kp2Wm9Xc4Rt8Ln3Vb6Hj";
const NINJA_CANARI = { base_url: "https://canari.exemple-client.ch", access_token: CANARI };

/** Une session à preuve récente : ce qu'un « oui » à un engagement demande. */
const fort = (titulaire: string) => signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
const accord = async (jeton: string, application: string, adresse: string) => ((await appel("/applications/accord", jeton, { application, adresse })).corps as { etat: string }).etat;
const retour = (jeton: string, d: Json) => appel("/applications/accord/retour", jeton, d);
const essai = (titulaire: string, application: string) => dans(titulaire, async (m) => m.reglage(`accord_attente:${application}`));
/** Deux réponses rangées par statut : la réussite d'abord. */
const parStatut = <T extends { statut: number }>(l: T[]) => [...l].sort((a, b) => a.statut - b.statut);

beforeEach(async () => {
  await viderJournal();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("deux « oui » en même temps (M2)", () => {
  it("un mail proposé : deux « oui » simultanés, un seul envoi ; le second est refusé", async () => {
    const { jeton, titulaire } = await inscrire("attaque-oui-mail@exemple.fr");
    const a = (await outil(jeton, "envoyer_mail", { a: "inconnu@exemple.net", sujet: "Devis", corps: "Voici le devis." })).actions.find((x: Json) => x.outil === "envoyer_mail");
    expect(a).toMatchObject({ decision: "proposer" });
    const deux = parStatut(await Promise.all([1, 2].map(() => appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" }))));
    expect(deux[0]).toMatchObject({ statut: 200, corps: { etat: "valide" } });
    expect(deux[1].statut).toBe(400);
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM mails WHERE sens = 'envoye'").length)).toBe(1);
    expect(await dans(titulaire, async (m) => m.sql("SELECT resultat FROM episodes WHERE resultat = 'valide'").length)).toBe(1);
  });

  it("un article WordPress proposé : deux « oui » simultanés, une seule écriture arrive chez le site", async () => {
    const { jeton, titulaire } = await inscrire("attaque-oui-wp@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).statut).toBe(201);
    const a = (await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Nouveautés", content: "Bonjour" })).actions[0];
    expect(a).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
    const jeton2 = await fort(titulaire);
    const deux = parStatut(await Promise.all([1, 2].map(() => appel(`/a-valider/${a.aValider}`, jeton2, { decision: "oui" }))));
    expect(deux[0]).toMatchObject({ statut: 200, corps: { etat: "valide" } });
    expect(deux[1].statut).toBe(400);
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await ecritures()).map((e) => `${e.methode} ${e.hote}${e.chemin}`)).toEqual(["POST blog.exemple-client.ch/wp-json/wp/v2/posts"]);
  });
});

describe("les bornes de lecture des sondes (M3)", () => {
  const TROIS_MIO = 3 * 1024 * 1024;
  const MORCEAU = 65_536;
  /** Un corps servi à la demande par morceaux de 64 Kio : ce qui en a été tiré, et s'il a été abandonné. */
  function corpsCompte(texte: string) {
    const octets = new TextEncoder().encode(texte);
    const etat = { tires: 0, annule: false };
    let i = 0;
    const flux = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (i >= octets.length) return c.close();
          const m = octets.slice(i, i + MORCEAU);
          i += m.byteLength;
          etat.tires += m.byteLength;
          c.enqueue(m);
        },
        cancel() {
          etat.annule = true;
        },
      },
      { highWaterMark: 0 },
    );
    return { flux, etat };
  }
  /** `fetch` remplacé le temps d'un appel : chaque requête reçoit ce corps, avec ce statut. */
  const servir = (texte: string, statut: number) => {
    const { flux, etat } = corpsCompte(texte);
    const espion = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(flux, { status: statut, headers: { "content-type": "application/json" } }));
    return { etat, espion };
  };
  const remplissage = "x".repeat(TROIS_MIO);
  const INDEX = (r: string) => JSON.stringify({ remplissage: r, authentication: { "application-passwords": { endpoints: { authorization: "https://blog.exemple-client.ch/wp-admin/authorize-application.php" } } } });
  afterEach(() => vi.restoreAllMocks());

  it("l'index de WordPress : 1 Mio lu au plus, puis abandonné ; le même index, court, est pris", async () => {
    const { etat, espion } = servir(INDEX(remplissage), 200);
    expect(await accordWordPress("https://blog.exemple-client.ch")).toBeNull();
    expect(espion).toHaveBeenCalledTimes(1);
    expect(etat.tires).toBeLessThanOrEqual(1_048_576 + MORCEAU);
    expect(etat.annule).toBe(true);
    vi.restoreAllMocks();
    servir(INDEX(""), 200);
    expect(await accordWordPress("https://blog.exemple-client.ch")).toBe("https://blog.exemple-client.ch/wp-admin/authorize-application.php");
  });

  it("la page d'accord de WooCommerce : 64 Kio lus au plus ; la même, courte, est prise", async () => {
    const page = (r: string) => `<html><body>${r}<p>Error: Missing parameter app_name.</p></body></html>`;
    const { etat } = servir(page(remplissage), 401);
    expect(await accordWooCommerce("https://boutique.exemple-client.ch")).toBeNull();
    expect(etat.tires).toBeLessThanOrEqual(65_536 + MORCEAU);
    expect(etat.annule).toBe(true);
    vi.restoreAllMocks();
    servir(page(""), 401);
    expect(await accordWooCommerce("https://boutique.exemple-client.ch")).toBe("https://boutique.exemple-client.ch/wc-auth/v1/authorize");
  });

  it("la vérification d'une clé WordPress : 16 Kio lus au plus, la réponse dite injoignable ; la même, courte, accepte la clé", async () => {
    const sonde = avecSonde({ actions: () => ({}), auth: { type: "CUSTOM_AUTH" } } as never, "CUSTOM_AUTH", sondeWordPress, { remplacer: true, juger: jugerWordPress });
    const valider = (sonde.auth as { validate: (x: { auth: unknown }) => Promise<{ valid: boolean }> }[])[0].validate;
    const { etat } = servir(JSON.stringify({ remplissage, id: 1 }), 200);
    await expect(valider({ auth: WP })).rejects.toMatchObject({ statut: 200, message: "vérification sans réponse" });
    expect(etat.tires).toBeLessThanOrEqual(16_384 + MORCEAU);
    expect(etat.annule).toBe(true);
    vi.restoreAllMocks();
    servir(JSON.stringify({ id: 1 }), 200);
    expect(await valider({ auth: WP })).toEqual({ valid: true });
  });

  it("de bout en bout : un site de plus de 3 Mio, valide seulement lu en entier, n'est jamais pris, et rien ne plante", async () => {
    const { jeton, titulaire } = await inscrire("attaque-geant@exemple.fr");
    await regler({ geant: true });
    expect(await appel("/applications/accord", jeton, { application: "wordpress", adresse: "blog.exemple-client.ch" })).toMatchObject({ statut: 409, corps: { erreur: "accord indisponible" } });
    expect(await appel("/applications/accord", jeton, { application: "woocommerce", adresse: "boutique.exemple-client.ch" })).toMatchObject({ statut: 409, corps: { erreur: "accord indisponible" } });
    expect(await appel("/applications/cle", jeton, { application: "wordpress", cle: WP })).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    expect(await serveurs(titulaire)).toBe(0);
    expect(await essai(titulaire, "wordpress")).toBeNull();
    // Le même site, à sa taille : la page d'accord est trouvée.
    await regler({ geant: false });
    expect((await appel("/applications/accord", jeton, { application: "wordpress", adresse: "blog.exemple-client.ch" })).statut).toBe(201);
  });
});

describe("une redirection vers le jumeau à « www. » près, mais hors du site (M5)", () => {
  // Chaque cible garde le chemin et la requête demandés : seul l'hôte, le port ou le schéma change.
  const CIBLES = (jumeau: string) => [`https://${jumeau}:8443`, "https://93.184.216.34", "https://[::ffff:127.0.0.1]", "https://169.254.169.254", `http://${jumeau}`];
  const CAS = [
    { application: "wordpress", de: "blog.exemple-client.ch", chemin: "/wp-json/?_fields=authentication", faire: (j: string) => appel("/applications/accord", j, { application: "wordpress", adresse: "blog.exemple-client.ch" }), refus: 409 },
    { application: "woocommerce", de: "boutique.exemple-client.ch", chemin: "/wc-auth/v1/authorize", faire: (j: string) => appel("/applications/accord", j, { application: "woocommerce", adresse: "boutique.exemple-client.ch" }), refus: 409 },
    { application: "wordpress", de: "blog.exemple-client.ch", chemin: "/wp-json/wp/v2/users/me?_fields=id", faire: (j: string) => appel("/applications/cle", j, { application: "wordpress", cle: WP }), refus: 502 },
    {
      application: "woocommerce",
      de: "boutique.exemple-client.ch",
      chemin: "/wp-json/wc/v3/products?per_page=1&_fields=id",
      faire: (j: string) => appel("/applications/cle", j, { application: "woocommerce", cle: { baseUrl: "https://boutique.exemple-client.ch", consumerKey: WOO_A.ck, consumerSecret: WOO_A.cs } }),
      refus: 502,
    },
  ];

  it("vers le jumeau sur un autre port, vers une IP, vers http : la page d'accord et la clé sont refusées, rien n'arrive à la cible", async () => {
    const { jeton, titulaire } = await inscrire("attaque-redirection@exemple.fr");
    for (const c of CAS)
      for (const cible of CIBLES(`www.${c.de}`)) {
        const vers = `${cible}${c.chemin}`;
        await regler({ redirection: { de: c.de, vers } });
        await viderJournal();
        const r = await c.faire(jeton);
        expect(r.statut, vers).toBe(c.refus);
        expect((await sites()).map((x) => x.hote), vers).toEqual([c.de]);
      }
    expect(await serveurs(titulaire)).toBe(0);
    expect(await essai(titulaire, "wordpress")).toBeNull();
    expect(await essai(titulaire, "woocommerce")).toBeNull();
  });
});

describe("le retour de la page d'accord, rejoué ou croisé (M6)", () => {
  it("un état WordPress échu au retour : « état inconnu », rien ne part, l'essai est effacé", async () => {
    const { jeton, titulaire } = await inscrire("attaque-echu-wp@exemple.fr");
    const etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
    await dans(titulaire, async (m) => m.poser("accord_attente:wordpress", JSON.stringify({ ...JSON.parse(m.reglage("accord_attente:wordpress")!), expire: Date.now() - 1 })));
    await viderJournal();
    expect(await retour(jeton, { etat, site_url: WP.website_url, user_login: WP.username, password: WP.password })).toMatchObject({ statut: 400, corps: { erreur: "état inconnu" } });
    expect(await sites()).toEqual([]);
    expect(await serveurs(titulaire)).toBe(0);
    expect(await essai(titulaire, "wordpress")).toBeNull();
  });

  it("un état WordPress présenté avec une clé WooCommerce : refusé, rien ne part, l'état consommé", async () => {
    const { jeton, titulaire } = await inscrire("attaque-croise-wp@exemple.fr");
    for (const d of [{ consumer_key: WOO_A.ck, consumer_secret: WOO_A.cs }, { confirme: true }]) {
      const etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
      await viderJournal();
      expect(await retour(jeton, { etat, ...d }), JSON.stringify(d)).toMatchObject({ statut: 400, corps: { erreur: "adresse refusée" } });
      expect(await sites()).toEqual([]);
      expect(await essai(titulaire, "wordpress")).toBeNull();
      expect((await retour(jeton, { etat, site_url: WP.website_url, user_login: WP.username, password: WP.password })).corps.erreur).toBe("état inconnu");
    }
    expect(await serveurs(titulaire)).toBe(0);
  });

  it("un état WooCommerce présenté avec un retour WordPress : refusé, rien n'est gardé ni ne part ; l'état reste, comme pour tout rappel mal formé", async () => {
    const { jeton, titulaire } = await inscrire("attaque-croise-woo@exemple.fr");
    const etat = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    await viderJournal();
    expect(await retour(jeton, { etat, site_url: "https://boutique.exemple-client.ch", user_login: WP.username, password: WP.password })).toMatchObject({ statut: 400, corps: { erreur: "clé invalide" } });
    expect(await sites()).toEqual([]);
    expect(await serveurs(titulaire)).toBe(0);
    // Voulu (applications-accord, « un rappel mal formé ne consomme pas l'état ») : rien n'est gardé, l'essai attend sa clé.
    const garde = JSON.parse((await essai(titulaire, "woocommerce"))!);
    expect(garde.cle_c).toBeUndefined();
    expect(await toutesLesTables(titulaire)).not.toContain(WP.password);
    // Sa confirmation, sans clé reçue : l'état consommé, rien de branché.
    expect(await retour(jeton, { etat, confirme: true })).toMatchObject({ statut: 400, corps: { erreur: "clé invalide" } });
    expect(await essai(titulaire, "woocommerce")).toBeNull();
    expect(await sites()).toEqual([]);
  });

  it("deux retours WordPress simultanés avec le même état : un seul branchement, le second « état inconnu », une seule clé", async () => {
    const { jeton, titulaire } = await inscrire("attaque-double-wp@exemple.fr");
    const etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
    await viderJournal();
    const d = { etat, site_url: WP.website_url, user_login: WP.username, password: WP.password };
    const deux = parStatut(await Promise.all([retour(jeton, d), retour(jeton, d)]));
    expect(deux[0].statut).toBe(201);
    expect(deux[1]).toMatchObject({ statut: 400, corps: { erreur: "état inconnu" } });
    expect((await sites()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET blog.exemple-client.ch/wp-json/wp/v2/users/me"]);
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").map((x) => x.id))).toEqual(["k-wordpress"]);
    expect(await cleGardee(titulaire, "k-wordpress")).toEqual(WP);
    expect(await dans(titulaire, async (m) => m.sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = 'cles_branchements'")[0]?.valeur)).toBe(1);
  });

  it("deux confirmations WooCommerce simultanées : une seule vérification, un seul branchement ; deux rappels : une seule clé gardée", async () => {
    const { jeton, titulaire } = await inscrire("attaque-double-woo@exemple.fr");
    const etat = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    // Deux rappels en même temps : le premier arrivé est gardé, l'autre « clé déjà reçue ».
    const rappels = await Promise.all([WOO_A, WOO_B].map((k) => retour(jeton, { etat, consumer_key: k.ck, consumer_secret: k.cs })));
    expect(rappels.map((r) => r.statut).sort()).toEqual([201, 400]);
    expect(rappels.find((r) => r.statut === 400)!.corps.erreur).toBe("clé déjà reçue");
    const gardee = rappels[0].statut === 201 ? WOO_A : WOO_B;
    await viderJournal();
    // L'ordre dans lequel l'instance traite les deux confirmations n'est pas sûr : chacune est lue par son issue, triée.
    const issues = (await Promise.all([retour(jeton, { etat, confirme: true }), retour(jeton, { etat, confirme: true })]))
      .map((r) => (r.statut === 201 ? "branchée" : `${r.statut} ${r.corps.erreur}`))
      .sort();
    expect((await sites()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET boutique.exemple-client.ch/wp-json/wc/v3/products"]);
    if (gardee === WOO_A) {
      expect(issues).toEqual(["400 état inconnu", "branchée"]);
      expect(await cleGardee(titulaire, "k-woocommerce")).toEqual({ baseUrl: "https://boutique.exemple-client.ch", consumerKey: WOO_A.ck, consumerSecret: WOO_A.cs });
    } else expect(issues).toEqual(["400 clé refusée par l'application", "400 état inconnu"]);
    expect(await serveurs(titulaire)).toBe(gardee === WOO_A ? 1 : 0);
    expect(await essai(titulaire, "woocommerce")).toBeNull();
  });
});

describe("une clé canari ne ressort nulle part (M8)", () => {
  it("ni entière ni par morceau de huit caractères : export, journal, conversation, notifications, outils, ce que voit le modèle, les tables", async () => {
    const { jeton, titulaire } = await inscrire("attaque-canari@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "invoiceninja", cle: NINJA_CANARI })).statut).toBe(201);
    expect((await sites()).map((x) => `${x.hote}${x.chemin}`)).toEqual(["canari.exemple-client.ch/api/v1/ping"]);
    // Une lecture par le sas : le modèle reçoit les clients, la clé est partie chez l'éditeur seulement.
    expect((await outil(jeton, "t_k-invoiceninja__find_clients", { search: "essai" })).actions[0]).toMatchObject({ decision: "lu" });
    expect(await auxModeles()).toContain("CLIENT_ESSAI_CANARI");
    // Un éditeur qui recopie l'en-tête reçu dans son erreur : l'erreur arrive au modèle, la clé masquée.
    await regler({ echo: true });
    expect((await outil(jeton, "t_k-invoiceninja__find_clients", { search: "essai" })).actions[0]).toMatchObject({ outil: "t_k-invoiceninja__find_clients" });
    expect(await auxModeles()).toContain("received X-API-TOKEN: [clé]");
    await regler({ echo: false });
    const lu: [string, string][] = [];
    for (const chemin of ["/export", "/journal", "/conversation", "/notifications", "/outils", "/a-valider"]) {
      const r = await appel(chemin, jeton);
      expect(r.statut, chemin).toBe(200);
      lu.push([chemin, JSON.stringify(r.corps)]);
    }
    lu.push(["modèles", await auxModeles()], ["tables", await toutesLesTables(titulaire)]);
    for (const [ou, texte] of lu) expect(fuites(texte, CANARI), ou).toEqual([]);
    // La clé est bien branchée, et lisible par l'instance seule.
    expect(await cleGardee(titulaire, "k-invoiceninja")).toEqual(NINJA_CANARI);
  });
});

describe("aucun journal ne porte une clé, un état ni un mot de passe d'application (M9)", () => {
  // Limite : seuls la porte et les instances tournent dans l'isolat des essais. Le Worker d'applications (console rendue
  // muette, applications/src/index.ts) et le relais (une issue fermée par appel) tournent à part : l'espion ne les voit pas.
  it("un branchement de clé, une erreur de l'éditeur, une page d'accord et son retour", async () => {
    const ecrits: string[] = [];
    const methodes = ["log", "info", "warn", "error", "debug"] as const;
    const espions = methodes.map((k) =>
      vi.spyOn(console, k).mockImplementation((...args: unknown[]) => {
        ecrits.push(args.map((a) => (typeof a === "string" ? a : a instanceof Error ? `${a.message} ${a.stack}` : JSON.stringify(a))).join(" "));
      }),
    );
    try {
      const { jeton, titulaire } = await inscrire("attaque-journaux@exemple.fr");
      expect((await appel("/applications/cle", jeton, { application: "invoiceninja", cle: NINJA_CANARI })).statut).toBe(201);
      await regler({ echo: true });
      await outil(jeton, "t_k-invoiceninja__find_clients", { search: "essai" });
      await regler({ panne: true });
      await outil(jeton, "t_k-invoiceninja__find_clients", { search: "essai" });
      await regler({ defaut: true });
      // Une page d'accord, un retour refusé par le site, puis un retour accepté.
      let etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
      const etats = [etat];
      expect((await retour(jeton, { etat, site_url: WP.website_url, user_login: WP.username, password: "CleEssaiWordPress7654321" })).statut).toBe(400);
      etat = await accord(jeton, "wordpress", "blog.exemple-client.ch");
      etats.push(etat);
      expect((await retour(jeton, { etat, site_url: WP.website_url, user_login: WP.username, password: WP.password })).statut).toBe(201);
      // Une confirmation WooCommerce, sa clé reçue d'abord par le rappel.
      etat = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
      etats.push(etat);
      expect((await retour(jeton, { etat, consumer_key: WOO_A.ck, consumer_secret: WOO_A.cs })).statut).toBe(201);
      expect((await retour(jeton, { etat, confirme: true })).statut).toBe(201);
      expect(await serveurs(titulaire)).toBe(3);
    } finally {
      for (const e of espions) e.mockRestore();
    }
    // L'espion voit bien les instances : leurs étapes sont écrites.
    expect(ecrits.some((x) => x.includes('"instance"'))).toBe(true);
    const tout = ecrits.join("\n");
    for (const secret of [CANARI, WP.password, "CleEssaiWordPress7654321", WOO_A.ck, WOO_A.cs]) expect(fuites(tout, secret), secret).toEqual([]);
    for (const b64 of [btoa(`${WP.username}:${WP.password}`), btoa(`${WOO_A.ck}:${WOO_A.cs}`)]) expect(tout).not.toContain(b64.slice(4, 24));
  });
});

describe("une confirmation WooCommerce que la boutique refuse (M10)", () => {
  it("rien de branché, la clé en attente effacée avec son essai, le refus compté ; l'état ne sert plus", async () => {
    const { jeton, titulaire } = await inscrire("attaque-woo-refus@exemple.fr");
    const etat = await accord(jeton, "woocommerce", "boutique.exemple-client.ch");
    // Une clé bien formée, mais d'une autre boutique.
    expect(await retour(jeton, { etat, consumer_key: WOO_B.ck, consumer_secret: WOO_B.cs })).toEqual({ statut: 201, corps: { attente: true } });
    expect(typeof JSON.parse((await essai(titulaire, "woocommerce"))!).cle_c).toBe("string");
    await viderJournal();
    expect(await retour(jeton, { etat, confirme: true })).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect((await sites()).map((x) => `${x.methode} ${x.hote}${x.chemin}`)).toEqual(["GET boutique.exemple-client.ch/wp-json/wc/v3/products"]);
    expect(await serveurs(titulaire)).toBe(0);
    expect(await essai(titulaire, "woocommerce")).toBeNull();
    const tables = await toutesLesTables(titulaire);
    expect(tables).not.toContain("cle_c");
    for (const s of [WOO_B.ck, WOO_B.cs]) expect(tables).not.toContain(s);
    expect(JSON.parse((await dans(titulaire, async (m) => m.reglage("cles_refusees_le")))!)).toHaveLength(1);
    expect(await retour(jeton, { etat, confirme: true })).toMatchObject({ statut: 400, corps: { erreur: "état inconnu" } });
  });
});

describe("l'hôte d'une adresse écrit par le titulaire (26.8, hoteEcrit)", () => {
  it("le même hôte sous une autre forme est écrit ; un sous-domaine, un hôte vu dans une adresse e-mail ou après « @ » ne l'est pas", () => {
    const ecrit = (adresse: string, texte: string) => hoteEcrit(adresse, [texte]);
    // « www. », la casse, un point final, une barre finale, le schéma absent, d'un côté comme de l'autre.
    expect(ecrit("https://www.monsite.ch", "Mon site : monsite.ch")).toBe(true);
    expect(ecrit("monsite.ch", "Mon site : www.monsite.ch")).toBe(true);
    expect(ecrit("https://MonSite.CH", "Mon site : monsite.ch")).toBe(true);
    expect(ecrit("monsite.ch", "Mon site : MONSITE.CH")).toBe(true);
    expect(ecrit("https://monsite.ch", "Mon site est monsite.ch.")).toBe(true);
    expect(ecrit("monsite.ch.", "Mon site : monsite.ch")).toBe(true);
    expect(ecrit("https://monsite.ch/", "Mon site : monsite.ch")).toBe(true);
    expect(ecrit("monsite.ch", "Mon site : https://monsite.ch/")).toBe(true);
    // Un domaine nu de deux niveaux, écrit seul.
    expect(ecrit("https://camille-blog.ch", "Branche camille-blog.ch")).toBe(true);
    // Un nom de domaine international et sa forme punycode.
    expect(ecrit("https://café.ch", "Mon site : xn--caf-dma.ch")).toBe(true);
    expect(ecrit("https://xn--caf-dma.ch", "Mon site : café.ch")).toBe(true);
    // Ce qui n'est pas l'hôte écrit.
    expect(ecrit("https://blog.monsite.ch", "Mon site : monsite.ch")).toBe(false);
    expect(ecrit("https://monsite.ch", "Écrivez-moi à camille@monsite.ch")).toBe(false);
    expect(ecrit("exemple.ch@pirate.ch", "Mon site : exemple.ch")).toBe(false);
    expect(ecrit("https://monsite-ch.co", "Mon site : monsite.ch")).toBe(false);
    expect(ecrit("", "Mon site : monsite.ch")).toBe(false);
  });

  it("seulement les liens tels qu'écrits sur une ligne, jamais un nom de fichier courant écrit seul (seconde relecture du 13.12.2026)", () => {
    const ecrit = (adresse: string, texte: string) => hoteEcrit(adresse, [texte]);
    // Rien n'est recollé par-dessus une fin de ligne ou une tabulation : la phrase suivante n'allonge pas l'hôte écrit.
    expect(ecrit("https://exemple.fr.best", "Mon site : https://exemple.fr.\nBest")).toBe(false);
    expect(ecrit("https://exemple.fr.best", "Mon site : https://exemple.fr.\r\nBest")).toBe(false);
    expect(ecrit("https://exemple.fr.best", "Mon site : https://exemple.fr.\tBest")).toBe(false);
    expect(ecrit("https://exemple.fr", "Mon site : https://exemple.fr.\nBest")).toBe(true);
    // Un nom de fichier courant écrit seul (« README.md », « setup.py ») n'est pas un site ; écrit avec https:// ou
    // « www. », il en est un.
    expect(ecrit("https://readme.md", "voir README.md")).toBe(false);
    expect(ecrit("https://readme.md", "voir docs/README.md#installation")).toBe(false);
    expect(ecrit("https://setup.py", "lance setup.py")).toBe(false);
    expect(ecrit("https://archive.zip", "dans archive.zip")).toBe(false);
    expect(ecrit("https://monsite.md", "Mon site : https://monsite.md")).toBe(true);
    expect(ecrit("https://monsite.md", "Mon site : www.monsite.md")).toBe(true);
  });
});
