import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { format } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as accord } from "@/app/api/clone/outils/accord/route";
import { POST as rappel } from "@/app/api/clone/accord/route";
import { POST as retourAccord } from "@/app/api/clone/outils/accord/retour/route";
import { POST as cle } from "@/app/api/clone/outils/cle/route";
import { oublierSessions } from "@/lib/clone";
import { abandonnerAccord, creerTableAccordCle, noterAccord, prendreAccord } from "@/lib/clone-accord";
import { adresseSure, AVIS_RETOUR, type ChampCle, champValide, genreDuRefus, lireAvisRetour, nomDuChamp, pageAccordAdmise, retourDe, texteAvis, valeurEnvoyee } from "@/lib/clone-cle";
import { cartesConnexion, serveur } from "@/lib/clone-outils";
import type { Base } from "@/lib/donnees/base";
import { baseSqlite } from "@/lib/donnees/sqlite";
import { TC } from "@/lib/textes-clone";
import { baseVide, moteurParDefaut } from "./moteurs";

// Les applications à clé côté console (sous-lot 26.8) : les champs que le clone décrit, leur forme vérifiée avant l'envoi,
// le genre de chaque refus, la page d'accord de WordPress et de WooCommerce, son retour et le rappel de WooCommerce. La porte
// est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null, db: undefined as unknown as Base }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
  preuvePlancher: async (t: { forte?: number }) => t.forte,
  facteursDuTitulaire: async () => ({ cle: false, code: false }),
}));
vi.mock("@/lib/base", () => ({ pret: async () => etat.db, donnees: () => etat.db }));

type Reponse = { statut: number; corps: unknown };
/** Une réponse de la porte, fixe ou tirée du corps reçu (une panne qui le répète, un réseau qui tombe). */
const porte = { appels: [] as { chemin: string; corps?: unknown; jeton?: string }[], reponses: {} as Record<string, Reponse | ((corps: unknown) => Reponse)> };

beforeEach(async () => {
  oublierSessions();
  etat.titulaire = "t_essai";
  etat.db = baseSqlite(":memory:");
  await creerTableAccordCle(etat.db);
  porte.appels.length = 0;
  porte.reponses = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      const corps: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
      porte.appels.push({ chemin: u.pathname, corps });
      const x = porte.reponses[u.pathname];
      const r = (typeof x === "function" ? x(corps) : x) ?? { statut: 201, corps: {} };
      return Response.json(r.corps, { status: r.statut });
    }),
  );
});
afterEach(async () => {
  await etat.db.fermer();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ecrit = (chemin: string, corps: unknown, cookie?: string) =>
  new Request(`https://app.megga.ai${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://app.megga.ai", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(corps),
  });

/** Une écriture à l'origine donnée (aucune : sans l'en-tête). */
const depuis = (chemin: string, corps: unknown, origine: string | undefined, cookie?: string) =>
  new Request(`https://app.megga.ai${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(origine ? { origin: origine } : {}), ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(corps),
  });
/** Ce qu'une écriture du logiciel refuse : un autre site, un faux sous-domaine, http, une page isolée (« null »), aucune origine. */
const HORS_ORIGINE = ["https://ailleurs.ch", "https://app.megga.ai.ailleurs.ch", "http://app.megga.ai", "null", undefined];

/** Le rappel tel que la boutique l'envoie : un JSON, sa longueur annoncée (content-length). */
const appel = (q: string, corps: unknown, entetes: Record<string, string> = {}) => {
  const texte = typeof corps === "string" ? corps : JSON.stringify(corps);
  return rappel(
    new Request(`https://app.megga.ai/api/clone/accord${q}`, {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(new TextEncoder().encode(texte).byteLength), ...entetes },
      body: texte,
    }),
  );
};

/**
 * La base du moteur des essais à la place de celle en mémoire : SQLite, ou Postgres au second passage de l'intégration
 * continue (CONSOLE_ESSAI_MOTEUR), où des transactions simultanées passent par des connexions différentes.
 */
async function surLeMoteur(): Promise<Base> {
  await etat.db.fermer();
  etat.db = await baseVide(moteurParDefaut());
  await creerTableAccordCle(etat.db);
  return etat.db;
}

/** La déclaration de la forme d'un champ, prise dans le fichier de son application comme le clone la rend (lot S2e). */
const formeDe = (application: string, nom: string): ChampCle["forme"] =>
  (
    JSON.parse(readFileSync(fileURLToPath(new URL(`../../atelier/gabarits/catalogue/_applications/${application}.json`, import.meta.url)), "utf8")) as {
      cle: { champs: { nom: string; forme?: ChampCle["forme"] }[] };
    }
  ).cle.champs.find((c) => c.nom === nom)!.forme;
const WORDPRESS: ChampCle[] = [
  { nom: "website_url", secret: false, sorte: "adresse" },
  { nom: "username", secret: false, sorte: "identifiant" },
  { nom: "password", secret: true, sansEspaces: true, forme: formeDe("wordpress", "password") },
];
const WOOCOMMERCE: ChampCle[] = [
  { nom: "baseUrl", secret: false, sorte: "adresse" },
  { nom: "consumerKey", secret: true, forme: formeDe("woocommerce", "consumerKey") },
  { nom: "consumerSecret", secret: true, forme: formeDe("woocommerce", "consumerSecret") },
];
const HEX = "0123456789abcdef0123456789abcdef01234567";

describe("la carte et la liste", () => {
  it("la carte d'une application à clé porte ses champs, l'accord et l'adresse du site (WordPress, WooCommerce seuls)", () => {
    const l = cartesConnexion([
      { genre: "connexion", service: "k-wordpress", nom: "WordPress", parCle: true, accord: true, champs: WORDPRESS, adresse: "monsite.ch/blog" },
      { genre: "connexion", service: "k-woocommerce", nom: "WooCommerce", parCle: true, accord: true, champs: WOOCOMMERCE, adresse: "http://boutique.ch" },
      { genre: "connexion", service: "k-odoo", nom: "Odoo", parCle: true, champs: [{ nom: "base_url", secret: false, sorte: "adresse" }], adresse: "odoo.ch", accord: true },
      { genre: "connexion", service: "k-deepl", nom: "DeepL", parCle: true },
      { genre: "connexion", service: "c-notion", nom: "Notion", champs: WORDPRESS, accord: true, adresse: "monsite.ch" },
    ]);
    expect(l).toEqual([
      { service: "k-wordpress", nom: "WordPress", parCle: true, accord: true, champs: WORDPRESS, adresse: "monsite.ch/blog" },
      // Une adresse refusée (http) est jetée ; la carte garde ses champs.
      { service: "k-woocommerce", nom: "WooCommerce", parCle: true, accord: true, champs: WOOCOMMERCE },
      // L'accord et l'adresse, jamais hors de WordPress et WooCommerce.
      { service: "k-odoo", nom: "Odoo", parCle: true, champs: [{ nom: "base_url", secret: false, sorte: "adresse" }] },
      // Une ancienne carte, sans champs : la fenêtre relira la liste.
      { service: "k-deepl", nom: "DeepL", parCle: true },
      { service: "c-notion", nom: "Notion" },
    ]);
    expect(cartesConnexion([{ genre: "connexion", service: "k-wordpress", nom: "WordPress", parCle: true, champs: WORDPRESS, adresse: `${"a".repeat(300)}.ch` }])[0].adresse).toBeUndefined();
  });

  it("parCle seulement pour une application à clé ; jamais pour un autre serveur", () => {
    const l = cartesConnexion([
      { genre: "connexion", service: "k-wordpress", nom: "WordPress", logo: "/logos/wordpress.svg", parCle: true },
      { genre: "connexion", service: "c-notion", nom: "Notion", parCle: true },
      { genre: "connexion", service: "k-deepl", nom: "DeepL" },
    ]);
    expect(l).toEqual([
      { service: "k-wordpress", nom: "WordPress", logo: "/logos/wordpress.svg", parCle: true },
      { service: "c-notion", nom: "Notion" },
      { service: "k-deepl", nom: "DeepL" },
    ]);
  });

  it("serveur() garde les champs riches et l'accord ; jamais une valeur de départ pour un secret", () => {
    const s = serveur({
      id: "k-invoiceninja",
      nom: "Invoice Ninja",
      etat: "non_branche",
      outils: 0,
      champs: [
        { nom: "base_url", secret: false, sorte: "adresse", defaut: "https://invoicing.co" },
        { nom: "access_token", secret: true, defaut: "fuite" },
        { nom: "pas un nom", secret: true },
      ],
    });
    expect(s.champs).toEqual([
      { nom: "base_url", secret: false, sorte: "adresse", defaut: "https://invoicing.co" },
      { nom: "access_token", secret: true },
    ]);
    expect(s.accord).toBeUndefined();
    const w = serveur({ id: "k-wordpress", nom: "WordPress", etat: "non_branche", champs: [...WORDPRESS, { nom: "x", secret: false }].slice(0, 3), accord: true });
    expect(w.champs).toEqual(WORDPRESS);
    expect(w.accord).toBe(true);
    // L'ancienne forme (des noms seuls) se lit comme des secrets ; un serveur qui n'est pas à clé n'a pas de champs.
    expect(serveur({ id: "k-brevo", nom: "Brevo", champs: ["secret_text"] }).champs).toEqual([{ nom: "secret_text", secret: true }]);
    expect(serveur({ id: "notion", nom: "Notion", champs: WORDPRESS, accord: true })).toEqual({ id: "notion", nom: "Notion", etat: "non_branche", outils: 0 });
  });

  it("chaque champ nommé comme la toile", () => {
    expect(WORDPRESS.map((c) => nomDuChamp("wordpress", c))).toEqual(["Adresse du site", "Identifiant", "Mot de passe d’application"]);
    expect(WOOCOMMERCE.map((c) => nomDuChamp("woocommerce", c))).toEqual(["Adresse de la boutique", "Clé client", "Secret client"]);
    expect(nomDuChamp("deepl", { nom: "key", secret: true })).toBe("Clé d’API");
    expect(nomDuChamp("invoiceninja", { nom: "access_token", secret: true })).toBe("Jeton d’API");
    expect(texteAvis("refus", "WordPress")).toBe("Connexion refusée dans WordPress.");
    expect(texteAvis("essais", "DeepL")).toBe(TC.avisCle.essais);
  });
});

describe("la forme des champs, avant l'envoi", () => {
  it("l'adresse de WordPress et de WooCommerce s'écrit sans https ; http reste refusé", () => {
    expect(champValide("wordpress", WORDPRESS[0], "monsite.ch")).toBe(true);
    expect(valeurEnvoyee("wordpress", WORDPRESS[0], "  monsite.ch/blog/ ")).toBe("https://monsite.ch/blog/");
    expect(champValide("woocommerce", WOOCOMMERCE[0], "https://boutique.ch")).toBe(true);
    expect(champValide("wordpress", WORDPRESS[0], "http://monsite.ch")).toBe(false);
    expect(champValide("wordpress", WORDPRESS[0], "localhost")).toBe(false);
    expect(champValide("wordpress", WORDPRESS[0], "192.168.1.10")).toBe(false);
    expect(champValide("wordpress", WORDPRESS[0], "site.megga.ai")).toBe(false);
    // Une autre application demande l'adresse entière.
    expect(champValide("odoo", { nom: "base_url", secret: false, sorte: "adresse" }, "odoo.exemple.ch")).toBe(false);
    expect(champValide("invoiceninja", { nom: "base_url", secret: false, sorte: "adresse" }, "https://invoicing.co")).toBe(true);
    expect(adresseSure("https://Site.ch/")).toBe("https://site.ch");
  });

  it("ck_ et cs_ de WooCommerce : 40 caractères hexadécimaux", () => {
    expect(champValide("woocommerce", WOOCOMMERCE[1], `ck_${HEX}`)).toBe(true);
    expect(champValide("woocommerce", WOOCOMMERCE[2], ` cs_${HEX} `)).toBe(true);
    expect(champValide("woocommerce", WOOCOMMERCE[1], `cs_${HEX}`)).toBe(false);
    expect(champValide("woocommerce", WOOCOMMERCE[1], `ck_${HEX.slice(1)}`)).toBe(false);
  });

  it("le mot de passe d'application de WordPress : 24 lettres et chiffres, une fois ses espaces retirées", () => {
    expect(champValide("wordpress", WORDPRESS[2], "abcd EFGH 1234 ijkl MNOP 5678")).toBe(true);
    expect(valeurEnvoyee("wordpress", WORDPRESS[2], " abcd EFGH 1234 ijkl MNOP 5678 ")).toBe("abcdEFGH1234ijklMNOP5678");
    expect(champValide("wordpress", WORDPRESS[2], "abcd EFGH 1234 ijkl MNOP 567")).toBe(false);
    expect(champValide("wordpress", WORDPRESS[1], "camille@exemple.ch")).toBe(true);
    expect(champValide("wordpress", WORDPRESS[1], "camille dupont")).toBe(false);
  });

  it("l'identifiant de WordPress admet des espaces quand le clone le dit (espaces) ; jamais « : » ; Odoo, sans espaces", () => {
    const champs = serveur({ id: "k-wordpress", nom: "WordPress", champs: [WORDPRESS[0], { ...WORDPRESS[1], espaces: true }, WORDPRESS[2]], accord: true }).champs ?? [];
    const identifiant = champs[1];
    expect(identifiant).toEqual({ nom: "username", secret: false, sorte: "identifiant", espaces: true });
    expect(champValide("wordpress", identifiant, "Jean Dupont")).toBe(true);
    expect(champValide("wordpress", identifiant, " Jean Dupont ")).toBe(true);
    expect(valeurEnvoyee("wordpress", identifiant, " Jean Dupont ")).toBe("Jean Dupont");
    expect(champValide("wordpress", identifiant, "camille@exemple.ch")).toBe(true);
    expect(champValide("wordpress", identifiant, "Jean:Dupont")).toBe(false);
    expect(champValide("wordpress", identifiant, "Jean\tDupont")).toBe(false);
    expect(champValide("wordpress", identifiant, `${"a".repeat(255)}`)).toBe(false);
    expect(champValide("wordpress", identifiant, "   ")).toBe(false);
    // Un identifiant sans la propriété, et une propriété ailleurs que sur un identifiant : rien ne change.
    const odoo = serveur({ id: "k-odoo", nom: "Odoo", champs: [{ nom: "username", secret: false, sorte: "identifiant" }, { nom: "api_key", secret: true, espaces: true }] }).champs ?? [];
    expect(odoo).toEqual([{ nom: "username", secret: false, sorte: "identifiant" }, { nom: "api_key", secret: true }]);
    expect(champValide("odoo", odoo[0], "Jean Dupont")).toBe(false);
  });

  it("DeepL : une clé seule, « :fx » permis ; une clé commune sinon", () => {
    const deepl: ChampCle = { nom: "key", secret: true, forme: formeDe("deepl", "key") };
    expect(champValide("deepl", deepl, "0123abcd-0123-abcd-0123-0123456789ab:fx")).toBe(true);
    expect(champValide("deepl", deepl, "pas-une-cle")).toBe(false);
    expect(champValide("brevo", { nom: "secret_text", secret: true }, "court")).toBe(false);
    expect(champValide("brevo", { nom: "secret_text", secret: true }, "xkeysib-abcdef0123456789")).toBe(true);
  });
});

describe("le genre d'un refus du clone", () => {
  it("400, 409, 429, 502", () => {
    expect(genreDuRefus(400, "clé refusée par l'application")).toBe("refusee");
    expect(genreDuRefus(400, "clé invalide")).toBe("invalide");
    expect(genreDuRefus(400, "adresse refusée")).toBe("adresse");
    expect(genreDuRefus(400, "serveur déjà branché")).toBe("deja");
    expect(genreDuRefus(409, "accord indisponible")).toBe("secours");
    expect(genreDuRefus(429, "trop d'essais : réessayez demain")).toBe("essais");
    expect(genreDuRefus(502, "application : injoignable")).toBe("indispo");
    expect(genreDuRefus(500, "erreur interne")).toBe("indispo");
  });
});

describe("POST /api/clone/outils/cle", () => {
  it("les champs au clone, sans espaces au bord ; le genre d'un refus, jamais le texte de la porte", async () => {
    const r = await cle(ecrit("/api/clone/outils/cle", { application: "invoiceninja", cle: { base_url: " https://invoicing.co ", access_token: "  jeton-de-test-123 " } }));
    expect(r.status).toBe(201);
    expect(porte.appels).toEqual([{ chemin: "/applications/cle", corps: { application: "invoiceninja", cle: { base_url: "https://invoicing.co", access_token: "jeton-de-test-123" } } }]);
    const essai = async (statut: number, erreur: string) => {
      porte.reponses["/applications/cle"] = { statut, corps: { erreur } };
      const x = await cle(ecrit("/api/clone/outils/cle", { application: "deepl", cle: { key: "k" } }));
      return [x.status, ((await x.json()) as { code: string }).code];
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await essai(400, "clé refusée par l'application")).toEqual([400, "refusee"]);
    expect(await essai(400, "adresse refusée")).toEqual([400, "adresse"]);
    expect(await essai(429, "trop d'essais : réessayez demain")).toEqual([429, "essais"]);
    expect(await essai(502, "application : injoignable")).toEqual([503, "indispo"]);
    expect(await essai(400, "serveur déjà branché")).toEqual([409, "deja"]);
  });

  it("depuis la console seule, au titulaire de la session, une clé bien formée", async () => {
    const hors = new Request("https://app.megga.ai/api/clone/outils/cle", { method: "POST", headers: { origin: "https://ailleurs.ch" }, body: "{}" });
    expect((await cle(hors)).status).toBe(403);
    expect((await cle(ecrit("/api/clone/outils/cle", { application: "deepl", cle: { key: 3 } }))).status).toBe(400);
    expect((await cle(ecrit("/api/clone/outils/cle", { application: "../x", cle: { key: "k" } }))).status).toBe(400);
    etat.titulaire = null;
    expect((await cle(ecrit("/api/clone/outils/cle", { application: "deepl", cle: { key: "k" } }))).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });
});

describe("la page d'accord", () => {
  const ETAT = "e".repeat(40);
  it("WordPress : l'adresse au clone, avec https ; seulement une page du même site ; le témoin de la conversation", async () => {
    porte.reponses["/applications/accord"] = { statut: 201, corps: { url: "https://monsite.ch/wp-admin/authorize-application.php?app_name=MEGGA", etat: "e".repeat(40) } };
    const r = await accord(ecrit("/api/clone/outils/accord", { application: "wordpress", adresse: " monsite.ch ", depuis: "conversation" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ url: "https://monsite.ch/wp-admin/authorize-application.php?app_name=MEGGA" });
    expect(porte.appels).toEqual([{ chemin: "/applications/accord", corps: { application: "wordpress", adresse: "https://monsite.ch" } }]);
    expect(r.headers.get("set-cookie")).toContain("clone-retour-outils=conversation.k-wordpress");
    porte.reponses["/applications/accord"] = { statut: 201, corps: { url: "https://ailleurs.ch/wp-admin/authorize-application.php" } };
    expect((await accord(ecrit("/api/clone/outils/accord", { application: "wordpress", adresse: "monsite.ch" }))).status).toBe(503);
    expect(pageAccordAdmise("https://www.monsite.ch/x", "https://monsite.ch")?.hostname).toBe("www.monsite.ch");
    expect(pageAccordAdmise("http://monsite.ch/x", "https://monsite.ch")).toBeNull();
  });

  it("une adresse mal formée n'atteint pas le clone ; sans page d'accord, le secours", async () => {
    const x = await accord(ecrit("/api/clone/outils/accord", { application: "wordpress", adresse: "http://monsite.ch" }));
    expect([x.status, ((await x.json()) as { code: string }).code]).toEqual([400, "adresse"]);
    expect((await accord(ecrit("/api/clone/outils/accord", { application: "odoo", adresse: "odoo.ch" }))).status).toBe(400);
    expect(porte.appels).toEqual([]);
    porte.reponses["/applications/accord"] = { statut: 409, corps: { erreur: "accord indisponible" } };
    const s = await accord(ecrit("/api/clone/outils/accord", { application: "wordpress", adresse: "monsite.ch" }));
    expect([s.status, ((await s.json()) as { code: string }).code]).toEqual([409, "secours"]);
  });

  it("WooCommerce : l'état de la page noté avec son titulaire, pour le rappel", async () => {
    // Sans l'état rendu par le clone, pas de page d'accord : le rappel ne trouverait pas le titulaire.
    porte.reponses["/applications/accord"] = { statut: 201, corps: { url: `https://boutique.ch/wc-auth/v1/authorize?app_name=MEGGA&scope=read_write&user_id=${ETAT}` } };
    expect((await accord(ecrit("/api/clone/outils/accord", { application: "woocommerce", adresse: "boutique.ch" }))).status).toBe(503);
    porte.reponses["/applications/accord"] = { statut: 201, corps: { url: `https://boutique.ch/wc-auth/v1/authorize?app_name=MEGGA&scope=read_write&user_id=${ETAT}`, etat: ETAT } };
    const r = await accord(ecrit("/api/clone/outils/accord", { application: "woocommerce", adresse: "boutique.ch" }));
    expect(r.status).toBe(200);
    expect(Object.keys((await r.json()) as object)).toEqual(["url"]);
    expect(await prendreAccord(etat.db, ETAT)).toBe("t_essai");
    // Une fois seulement.
    expect(await prendreAccord(etat.db, ETAT)).toBeNull();
  });

  it("hors de la console ou sans session : 403 ou 401, rien au clone ni noté, aucun témoin", async () => {
    porte.reponses["/applications/accord"] = { statut: 201, corps: { url: `https://boutique.ch/wc-auth/v1/authorize?app_name=MEGGA&user_id=${ETAT}`, etat: ETAT } };
    const corps = { application: "woocommerce", adresse: "boutique.ch", depuis: "conversation" };
    for (const origine of HORS_ORIGINE) {
      const r = await accord(depuis("/api/clone/outils/accord", corps, origine));
      expect([origine, r.status, r.headers.get("set-cookie")]).toEqual([origine, 403, null]);
    }
    etat.titulaire = null;
    const r = await accord(depuis("/api/clone/outils/accord", corps, "https://app.megga.ai"));
    expect([r.status, r.headers.get("set-cookie")]).toEqual([401, null]);
    // Ni la session de la porte demandée, ni la page d'accord, ni l'état noté pour un rappel.
    expect(fetch).not.toHaveBeenCalled();
    expect(await prendreAccord(etat.db, ETAT)).toBeNull();
  });
});

describe("le rappel de WooCommerce", () => {
  const ETAT = "w".repeat(40);
  const CLE ={ key_id: 7, user_id: ETAT, consumer_key: `ck_${HEX}`, consumer_secret: `cs_${HEX}`, key_permissions: "read_write" };
  beforeEach(() => {
    porte.reponses["/applications/accord/retour"] = { statut: 201, corps: { attente: true } };
  });

  it("la clé au clone, en attente : 200 à la boutique ; un user_id différent de l'état est refusé, sans rien chez le clone", async () => {
    await noterAccord(etat.db, ETAT, "t_essai");
    expect((await appel(`?etat=${ETAT}`, { ...CLE, user_id: "x".repeat(40) })).status).toBe(400);
    expect((await appel(`?etat=${ETAT}`, { ...CLE, consumer_key: "ck_court" })).status).toBe(400);
    expect((await appel("?etat=court", CLE)).status).toBe(400);
    expect(porte.appels).toEqual([]);
    // L'état n'a pas été pris : le bon rappel passe encore.
    const r = await appel(`?etat=${ETAT}`, CLE);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({});
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, consumer_key: `ck_${HEX}`, consumer_secret: `cs_${HEX}` } }]);
    // Une fois seulement.
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(400);
  });

  it("un second rappel (« clé déjà reçue ») : 200, la première clé gardée par le clone", async () => {
    await noterAccord(etat.db, ETAT, "t_essai");
    porte.reponses["/applications/accord/retour"] = { statut: 400, corps: { erreur: "clé déjà reçue" } };
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(200);
  });

  it("le clone qui ne dit pas la clé en attente : jamais 200 à la boutique", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await noterAccord(etat.db, ETAT, "t_essai");
    porte.reponses["/applications/accord/retour"] = { statut: 201, corps: { outils: 12 } };
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(502);
  });

  it("un corps sans longueur annoncée, ou de plus de 4 000 octets, même annoncé plus court : refusé, sans rien chez le clone", async () => {
    await noterAccord(etat.db, ETAT, "t_essai");
    const texte = JSON.stringify(CLE);
    // Sans content-length (un envoi par morceaux).
    const sans = new Request(`https://app.megga.ai/api/clone/accord?etat=${ETAT}`, { method: "POST", headers: { "content-type": "application/json" }, body: texte });
    expect(sans.headers.get("content-length")).toBeNull();
    expect((await rappel(sans)).status).toBe(400);
    // Annoncé trop grand.
    expect((await appel(`?etat=${ETAT}`, { ...CLE, bourre: "x".repeat(4000) })).status).toBe(400);
    // Annoncé petit, plus long en vrai : la lecture s'arrête à l'annonce.
    expect((await appel(`?etat=${ETAT}`, { ...CLE, bourre: "x".repeat(5000) }, { "content-length": "200" })).status).toBe(400);
    expect((await appel(`?etat=${ETAT}`, CLE, { "content-length": "20" })).status).toBe(400);
    expect((await appel(`?etat=${ETAT}`, CLE, { "content-length": "abc" })).status).toBe(400);
    expect(porte.appels).toEqual([]);
    // L'état est resté : le vrai rappel passe.
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(200);
  });

  it("un état inconnu ou échu : refusé ; une panne du clone ne journalise ni l'état ni la clé", async () => {
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(400);
    await noterAccord(etat.db, ETAT, "t_essai", new Date(Date.now() - 11 * 60_000));
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(400);
    expect(porte.appels).toEqual([]);
    const journal = vi.spyOn(console, "error").mockImplementation(() => {});
    const trace = vi.spyOn(console, "log").mockImplementation(() => {});
    await noterAccord(etat.db, ETAT, "t_essai");
    porte.reponses["/applications/accord/retour"] = { statut: 502, corps: { erreur: "application : injoignable" } };
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(502);
    const ecrit = JSON.stringify([...journal.mock.calls, ...trace.mock.calls]);
    expect(ecrit).not.toContain(HEX);
    expect(ecrit).not.toContain(ETAT);
  });

  it("deux rappels simultanés sur le même état : une seule clé au clone, l'autre refusé", async () => {
    await surLeMoteur();
    await noterAccord(etat.db, ETAT, "t_essai");
    // La vraie clé de la boutique et une autre, envoyée en même temps par qui connaîtrait l'état.
    const AUTRE = "fedcba9876543210fedcba9876543210fedcba98";
    const [a, b] = await Promise.all([appel(`?etat=${ETAT}`, CLE), appel(`?etat=${ETAT}`, { ...CLE, consumer_key: `ck_${AUTRE}`, consumer_secret: `cs_${AUTRE}` })]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    const prise = a.status === 200 ? HEX : AUTRE;
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, consumer_key: `ck_${prise}`, consumer_secret: `cs_${prise}` } }]);
  });
});

describe("les états de la page d'accord, côté console", () => {
  const A = "a".repeat(40);
  const B = "b".repeat(40);
  const lignes = async () => Number((await etat.db.un<{ n: unknown }>("SELECT COUNT(*) AS n FROM clone_accord_cle"))?.n);

  it("prendre un état efface aussi les lignes échues", async () => {
    await noterAccord(etat.db, A, "t_essai", new Date(Date.now() - 11 * 60_000));
    // Une ligne échue écrite à la main (noterAccord les efface déjà au passage).
    await etat.db.ecrire("INSERT INTO clone_accord_cle (empreinte, titulaire, expire_le) VALUES ('echue', 't_autre', ?)", new Date(Date.now() - 60_000).toISOString());
    await etat.db.ecrire("INSERT INTO clone_accord_cle (empreinte, titulaire, expire_le) VALUES ('vive', 't_autre', ?)", new Date(Date.now() + 60_000).toISOString());
    expect(await lignes()).toBe(3);
    expect(await prendreAccord(etat.db, B)).toBeNull();
    expect(await etat.db.tous("SELECT empreinte FROM clone_accord_cle")).toEqual([{ empreinte: "vive" }]);
  });

  it("abandonner un état : seulement celui de ce titulaire", async () => {
    await noterAccord(etat.db, A, "t_autre");
    await abandonnerAccord(etat.db, A, "t_essai");
    expect(await lignes()).toBe(1);
    await abandonnerAccord(etat.db, A, "t_autre");
    expect(await lignes()).toBe(0);
  });

  it("trois prises simultanées du même état : une seule rend le titulaire", async () => {
    const b = await surLeMoteur();
    await noterAccord(b, A, "t_essai");
    const prises = await Promise.all([prendreAccord(b, A), prendreAccord(b, A), prendreAccord(b, A)]);
    expect(prises.filter((p) => p !== null)).toEqual(["t_essai"]);
    expect(await lignes()).toBe(0);
  });
});

describe("le retour d'une page d'accord", () => {
  const ETAT = "r".repeat(40);
  it("la page lit l'adresse de WordPress et de WooCommerce ; sans état, rien ne part", () => {
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&site_url=https://monsite.ch&user_login=camille&password=abcd EFGH 1234 ijkl MNOP 5678`))).toEqual({
      application: "wordpress",
      etat: ETAT,
      site_url: "https://monsite.ch",
      user_login: "camille",
      password: "abcd EFGH 1234 ijkl MNOP 5678",
    });
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&success=false`))).toEqual({ application: "wordpress", etat: ETAT, refus: true });
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&success=1&user_id=${ETAT}`))).toEqual({ application: "woocommerce", etat: ETAT, confirme: true });
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&success=0&user_id=${ETAT}`))).toEqual({ application: "woocommerce", etat: ETAT, refus: true });
    // /clone/accord sans paramètre, ou sans état lisible : rien à poster, la page ramène à /clone.
    expect(retourDe(new URLSearchParams(""))).toBeNull();
    expect(retourDe(new URLSearchParams("success=1&user_id=x"))).toBeNull();
    expect(retourDe(new URLSearchParams("etat=court&success=false"))).toBeNull();
  });

  it("WordPress : le mot de passe au clone, puis la carte de la conversation ; le témoin s'efface", async () => {
    const corps = { application: "wordpress", etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: "abcdEFGH1234ijklMNOP5678" };
    const r = await retourAccord(ecrit("/api/clone/outils/accord/retour", corps, "clone-retour-outils=conversation.k-wordpress"));
    expect(await r.json()).toEqual({ vers: "/clone?outils=branche&service=k-wordpress" });
    expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: "abcdEFGH1234ijklMNOP5678" } }]);
    porte.reponses["/applications/accord/retour"] = { statut: 429, corps: { erreur: "trop d'essais : réessayez demain" } };
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", corps))).json()).toEqual({
      vers: "/clone/reglages/applications?outils=erreur&service=k-wordpress",
      service: "k-wordpress",
      avis: "essais",
    });
  });

  it("refusée chez l'éditeur : l'état clos, l'avis", async () => {
    const r = await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "wordpress", etat: ETAT, refus: true }));
    expect(await r.json()).toEqual({ vers: "/clone/reglages/applications?outils=refuse&service=k-wordpress", service: "k-wordpress", avis: "refus" });
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, refus: true } }]);
  });

  it("WooCommerce : la confirmation du titulaire au clone, qui rend l'issue réelle ; la liste n'est pas relue", async () => {
    porte.reponses["/applications/accord/retour"] = { statut: 201, corps: { outils: 12 } };
    const ok = await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, confirme: true }, "clone-retour-outils=conversation.k-woocommerce"));
    expect(await ok.json()).toEqual({ vers: "/clone?outils=branche&service=k-woocommerce" });
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, confirme: true } }]);
    // La clé refusée par la boutique : l'avis de brancherCle.
    porte.reponses["/applications/accord/retour"] = { statut: 400, corps: { erreur: "clé refusée par l'application" } };
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, confirme: true }))).json()).toEqual({
      vers: "/clone/reglages/applications?outils=erreur&service=k-woocommerce",
      service: "k-woocommerce",
      avis: "refusee",
    });
    // Confirmée sans rappel reçu (« clé invalide », l'état pris) : la boutique n'a pas répondu.
    porte.reponses["/applications/accord/retour"] = { statut: 400, corps: { erreur: "clé invalide" } };
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, confirme: true }))).json()).toEqual({
      vers: "/clone/reglages/applications?outils=erreur&service=k-woocommerce",
      service: "k-woocommerce",
      avis: "indispo",
    });
    // Sans confirmation explicite, rien ne part au clone.
    porte.appels.length = 0;
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, fait: true }))).json()).toEqual({
      vers: "/clone/reglages/applications?outils=erreur&service=k-woocommerce",
      service: "k-woocommerce",
      avis: "indispo",
    });
    expect(porte.appels.map((a) => a.chemin)).not.toContain("/outils");
    expect(porte.appels).toEqual([]);
  });

  it("état inconnu : la fenêtre reprend à l'adresse, sans avis ; déjà connectée : connectée", async () => {
    porte.reponses["/applications/accord/retour"] = { statut: 400, corps: { erreur: "état inconnu" } };
    expect(genreDuRefus(400, "état inconnu")).toBe("inconnu");
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, confirme: true }, "clone-retour-outils=conversation.k-woocommerce"))).json()).toEqual({
      vers: "/clone?outils=erreur&service=k-woocommerce",
      service: "k-woocommerce",
      avis: null,
    });
    porte.reponses["/applications/accord/retour"] = { statut: 400, corps: { erreur: "serveur déjà branché" } };
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, confirme: true }))).json()).toEqual({
      vers: "/clone/reglages/applications?outils=branche&service=k-woocommerce",
    });
  });

  it("WooCommerce refusé dans la boutique : la ligne de l'état n'est effacée que si elle est au titulaire de la session", async () => {
    // Un autre titulaire connaît l'état : son essai reste.
    await noterAccord(etat.db, ETAT, "t_autre");
    const r = await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, refus: true }));
    expect(((await r.json()) as { avis: string }).avis).toBe("refus");
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, refus: true } }]);
    expect(await prendreAccord(etat.db, ETAT)).toBe("t_autre");
    // Le sien : effacée.
    await noterAccord(etat.db, ETAT, "t_essai");
    await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, refus: true }));
    expect(await prendreAccord(etat.db, ETAT)).toBeNull();
  });

  it("hors de la console ou sans session : 403 ou 401, rien au clone, l'état de WooCommerce gardé, aucun témoin", async () => {
    await noterAccord(etat.db, ETAT, "t_essai");
    const corps = [
      { application: "wordpress", etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: "abcdEFGH1234ijklMNOP5678" },
      { application: "woocommerce", etat: ETAT, confirme: true },
      { application: "woocommerce", etat: ETAT, refus: true },
    ];
    const cookie = "clone-retour-outils=conversation.k-woocommerce";
    for (const c of corps) {
      for (const origine of HORS_ORIGINE) {
        const r = await retourAccord(depuis("/api/clone/outils/accord/retour", c, origine, cookie));
        expect([origine, r.status, r.headers.get("set-cookie")]).toEqual([origine, 403, null]);
      }
    }
    etat.titulaire = null;
    for (const c of corps) {
      const r = await retourAccord(depuis("/api/clone/outils/accord/retour", c, "https://app.megga.ai", cookie));
      expect([r.status, r.headers.get("set-cookie")]).toEqual([401, null]);
    }
    expect(fetch).not.toHaveBeenCalled();
    // Le refus d'un autre n'a pas effacé la ligne : le rappel de la boutique la trouve encore.
    expect(await prendreAccord(etat.db, ETAT)).toBe("t_essai");
  });

  it("deux retours simultanés : chacun va au clone, seul juge de l'état ; la console rend l'issue de chacun", async () => {
    // Le clone prend l'état au premier retour : le second ne le trouve plus.
    let pris = false;
    porte.reponses["/applications/accord/retour"] = () => (pris ? { statut: 400, corps: { erreur: "état inconnu" } } : ((pris = true), { statut: 201, corps: { outils: 3 } }));
    const corps = { application: "wordpress", etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: "abcdEFGH1234ijklMNOP5678" };
    const issues = await Promise.all([1, 2].map(async () => (await retourAccord(ecrit("/api/clone/outils/accord/retour", corps))).json()));
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/applications/accord/retour", "/applications/accord/retour"]);
    expect(issues).toEqual(
      expect.arrayContaining([
        { vers: "/clone/reglages/applications?outils=branche&service=k-wordpress" },
        { vers: "/clone/reglages/applications?outils=erreur&service=k-wordpress", service: "k-wordpress", avis: null },
      ]),
    );
  });
});

describe("rien de secret au journal", () => {
  const ETAT = "j".repeat(40);
  const MOT_DE_PASSE = "abcdEFGH1234ijklMNOP5678";
  const CLE_API = "jeton-secret-des-essais-987";
  /** Tout ce que la console écrirait au journal pendant l'essai, mis en forme comme console le ferait. */
  const journal = () => {
    const espions = (["log", "info", "warn", "error", "debug"] as const).map((n) => vi.spyOn(console, n).mockImplementation(() => {}));
    return () => espions.flatMap((e) => e.mock.calls.map((a) => format(...a))).join("\n");
  };
  const REUSSITES: Record<string, Reponse> = {
    "/applications/cle": { statut: 201, corps: { outils: 3 } },
    "/applications/accord": { statut: 201, corps: { url: `https://boutique.ch/wc-auth/v1/authorize?app_name=MEGGA&user_id=${ETAT}`, etat: ETAT } },
    "/applications/accord/retour": { statut: 201, corps: { attente: true } },
  };
  /** La porte qui refuse en répétant tout ce qu'elle a reçu ; le réseau qui tombe, le corps dans son message. */
  const repete = (c: unknown): Reponse => ({ statut: 502, corps: { erreur: `application : injoignable ${JSON.stringify(c)}` } });
  const tombe = (c: unknown): Reponse => {
    throw new TypeError(`fetch failed ${JSON.stringify(c)}`);
  };

  it("clé, page d'accord, rappel, retour : ni la clé, ni l'état, ni le secret client, ni le mot de passe, même quand la porte les répète", async () => {
    const lire = journal();
    for (const issue of [undefined, repete, tombe]) {
      for (const chemin of Object.keys(REUSSITES)) porte.reponses[chemin] = issue ?? REUSSITES[chemin];
      await cle(ecrit("/api/clone/outils/cle", { application: "deepl", cle: { key: CLE_API } }));
      await accord(ecrit("/api/clone/outils/accord", { application: "woocommerce", adresse: "boutique.ch" }));
      await noterAccord(etat.db, ETAT, "t_essai");
      await appel(`?etat=${ETAT}`, { key_id: 7, user_id: ETAT, consumer_key: `ck_${HEX}`, consumer_secret: `cs_${HEX}`, key_permissions: "read_write" });
      await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "wordpress", etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: MOT_DE_PASSE }));
      await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, confirme: true }));
    }
    // Les secrets sont bien partis au clone…
    const envoye = JSON.stringify(porte.appels);
    for (const secret of [CLE_API, MOT_DE_PASSE, ETAT, `cs_${HEX}`]) expect(envoye).toContain(secret);
    // …et les pannes bien journalisées, par leur statut seul.
    const texte = lire();
    for (const ligne of [/^clé d'une application : 50[23]$/m, /^page d'accord : 50[23]$/m, /^rappel d'une page d'accord : 50[23]$/m, /^retour d'une page d'accord : 50[23]$/m]) {
      expect(texte).toMatch(ligne);
    }
    for (const secret of [CLE_API, MOT_DE_PASSE, ETAT, HEX]) expect(texte).not.toContain(secret);
  });
});

describe("l'avis gardé par la page de retour (sessionStorage)", () => {
  /** Un stockage de session en mémoire. */
  const stockage = (v: unknown) => {
    const m = new Map<string, string>(v === undefined ? [] : [[AVIS_RETOUR, JSON.stringify(v)]]);
    return { getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k), m };
  };

  it("lu pour son propre service, et toujours effacé à la lecture", () => {
    const s = stockage({ service: "k-wordpress", avis: "essais" });
    expect(lireAvisRetour(s, "k-wordpress", "erreur")).toEqual({ avis: "essais" });
    expect(s.m.size).toBe(0);
    // L'avis d'une autre application : effacé, jamais montré ici ; ce que dit l'adresse à la place.
    const autre = stockage({ service: "k-woocommerce", avis: "refusee" });
    expect(lireAvisRetour(autre, "k-wordpress", "erreur")).toEqual({ avis: "indispo" });
    expect(autre.m.size).toBe(0);
  });

  it("sans avis (état inconnu) : la fenêtre sans avis ; sans retour : rien de lu ; sans stockage : l'adresse seule", () => {
    expect(lireAvisRetour(stockage({ service: "k-woocommerce", avis: null }), "k-woocommerce", "erreur")).toEqual({ avis: null });
    const garde = stockage({ service: "k-wordpress", avis: "refus" });
    expect(lireAvisRetour(garde, "k-wordpress", null)).toBeNull();
    expect(garde.m.size).toBe(1);
    expect(lireAvisRetour(null, "k-wordpress", "refuse")).toEqual({ avis: "refus" });
    expect(lireAvisRetour(stockage({ service: "k-wordpress", avis: "inconnu" }), "k-wordpress", "erreur")).toEqual({ avis: "indispo" });
    expect(lireAvisRetour(stockage(undefined), "notion", "erreur")).toBeNull();
  });
});
