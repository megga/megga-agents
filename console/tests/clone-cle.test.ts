import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as accord } from "@/app/api/clone/outils/accord/route";
import { POST as rappel } from "@/app/api/clone/accord/route";
import { POST as retourAccord } from "@/app/api/clone/outils/accord/retour/route";
import { POST as cle } from "@/app/api/clone/outils/cle/route";
import { oublierSessions } from "@/lib/clone";
import { creerTableAccordCle, noterAccord, prendreAccord } from "@/lib/clone-accord";
import { adresseSure, type ChampCle, champValide, genreDuRefus, nomDuChamp, pageAccordAdmise, retourDe, texteAvis, valeurEnvoyee } from "@/lib/clone-cle";
import { cartesConnexion, serveur } from "@/lib/clone-outils";
import type { Base } from "@/lib/donnees/base";
import { baseSqlite } from "@/lib/donnees/sqlite";
import { TC } from "@/lib/textes-clone";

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
const porte = { appels: [] as { chemin: string; corps?: unknown; jeton?: string }[], reponses: {} as Record<string, Reponse> };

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
      porte.appels.push({ chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      const r = porte.reponses[u.pathname] ?? { statut: 201, corps: {} };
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

const WORDPRESS: ChampCle[] = [
  { nom: "website_url", secret: false, sorte: "adresse" },
  { nom: "username", secret: false, sorte: "identifiant" },
  { nom: "password", secret: true, sansEspaces: true },
];
const WOOCOMMERCE: ChampCle[] = [
  { nom: "baseUrl", secret: false, sorte: "adresse" },
  { nom: "consumerKey", secret: true },
  { nom: "consumerSecret", secret: true },
];
const HEX = "0123456789abcdef0123456789abcdef01234567";

describe("la carte et la liste", () => {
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

  it("DeepL : une clé seule, « :fx » permis ; une clé commune sinon", () => {
    expect(champValide("deepl", { nom: "key", secret: true }, "0123abcd-0123-abcd-0123-0123456789ab:fx")).toBe(true);
    expect(champValide("deepl", { nom: "key", secret: true }, "pas-une-cle")).toBe(false);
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
});

describe("le rappel de WooCommerce", () => {
  const ETAT = "w".repeat(40);
  const appel = (q: string, corps: unknown) =>
    rappel(new Request(`https://app.megga.ai/api/clone/accord${q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }));
  const CLE = { key_id: 7, user_id: ETAT, consumer_key: `ck_${HEX}`, consumer_secret: `cs_${HEX}`, key_permissions: "read_write" };

  it("un user_id différent de l'état est refusé, sans rien chez le clone", async () => {
    await noterAccord(etat.db, ETAT, "t_essai");
    expect((await appel(`?etat=${ETAT}`, { ...CLE, user_id: "x".repeat(40) })).status).toBe(400);
    expect((await appel(`?etat=${ETAT}`, { ...CLE, consumer_key: "ck_court" })).status).toBe(400);
    expect((await appel("?etat=court", CLE)).status).toBe(400);
    expect(porte.appels).toEqual([]);
    // L'état n'a pas été pris : le bon rappel passe encore.
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(200);
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, consumer_key: `ck_${HEX}`, consumer_secret: `cs_${HEX}` } }]);
    // Une fois seulement.
    expect((await appel(`?etat=${ETAT}`, CLE)).status).toBe(400);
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
});

describe("le retour d'une page d'accord", () => {
  const ETAT = "r".repeat(40);
  it("la page lit l'adresse de WordPress et de WooCommerce", () => {
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&site_url=https://monsite.ch&user_login=camille&password=abcd EFGH 1234 ijkl MNOP 5678`))).toEqual({
      application: "wordpress",
      etat: ETAT,
      site_url: "https://monsite.ch",
      user_login: "camille",
      password: "abcd EFGH 1234 ijkl MNOP 5678",
    });
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&success=false`))).toEqual({ application: "wordpress", etat: ETAT, refus: true });
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&success=1&user_id=${ETAT}`))).toEqual({ application: "woocommerce", etat: ETAT, fait: true });
    expect(retourDe(new URLSearchParams(`etat=${ETAT}&success=0&user_id=${ETAT}`))).toEqual({ application: "woocommerce", etat: ETAT, refus: true });
  });

  it("WordPress : le mot de passe au clone, puis la carte de la conversation ; le témoin s'efface", async () => {
    const corps = { application: "wordpress", etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: "abcdEFGH1234ijklMNOP5678" };
    const r = await retourAccord(ecrit("/api/clone/outils/accord/retour", corps, "clone-retour-outils=conversation.k-wordpress"));
    expect(await r.json()).toEqual({ vers: "/clone?outils=branche&service=k-wordpress" });
    expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: "abcdEFGH1234ijklMNOP5678" } }]);
    porte.reponses["/applications/accord/retour"] = { statut: 429, corps: { erreur: "trop d'essais : réessayez demain" } };
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", corps))).json()).toEqual({ vers: "/clone/reglages/applications?outils=erreur", service: "k-wordpress", avis: "essais" });
  });

  it("refusée chez l'éditeur : l'état clos, l'avis ; WooCommerce : la ligne relue dit si c'est fait", async () => {
    const r = await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "wordpress", etat: ETAT, refus: true }));
    expect(await r.json()).toEqual({ vers: "/clone/reglages/applications?outils=refuse", service: "k-wordpress", avis: "refus" });
    expect(porte.appels).toEqual([{ chemin: "/applications/accord/retour", corps: { etat: ETAT, refus: true } }]);
    porte.reponses["/outils"] = { statut: 200, corps: [{ id: "k-woocommerce", etat: "actif" }] };
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, fait: true }))).json()).toEqual({ vers: "/clone/reglages/applications?outils=branche" });
    porte.reponses["/outils"] = { statut: 200, corps: [{ id: "k-woocommerce", etat: "non_branche" }] };
    expect(await (await retourAccord(ecrit("/api/clone/outils/accord/retour", { application: "woocommerce", etat: ETAT, fait: true }))).json()).toEqual({
      vers: "/clone/reglages/applications?outils=erreur",
      service: "k-woocommerce",
      avis: "indispo",
    });
  });
});
