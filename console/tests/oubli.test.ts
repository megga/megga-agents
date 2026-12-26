import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as route } from "@/app/api/clone/mot-de-passe-oublie/route";
import { TA } from "@/lib/admin/textes";
import { optionsAuth } from "@/lib/auth";
import { oublierSessions } from "@/lib/clone";
import { cleDeCode, demandePermise, nouveauCode, sujetDeDemande } from "@/lib/clone-code";
import type { Base } from "@/lib/donnees/base";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";
import { codeAffiche, sujetDe, themeDe } from "./courriels-aides";

// Le mot de passe oublié d'un clone (docs/clone-agent/24, étape 4) : un code par courriel, puis le nouveau mot de passe.
// Toutes les sessions se ferment, celles de la porte aussi ; l'activité le note, un courriel prévient ; la connexion suivante
// demande toujours le code de l'application. Rien ne dit si une adresse est inscrite. La porte et les courriels sont simulés.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const COURRIEL = "ondine@exemple.fr";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const NOUVEAU = "le-nouveau-mot-de-passe";
type A = ReturnType<typeof betterAuth>;
type Courriel = { a: string; sujet: string; texte: string; html: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, courriels: [] as Courriel[], panne: false }));
// Ce que la route fait après sa réponse : noté, puis lancé hors d'elle, comme le fait Next.
const apres = vi.hoisted(() => ({ lances: 0, faits: 0 }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (f: () => Promise<void>) => {
    apres.lances++;
    setImmediate(() => void f().finally(() => apres.faits++));
  },
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const o = await original<typeof import("@/lib/auth")>();
  return { ...o, auth: () => etat.auth };
});
vi.mock("@/lib/courriel", async (original) => ({
  ...(await original<typeof import("@/lib/courriel")>()),
  envoyer: async (m: Courriel) => {
    if (etat.panne) throw new Error("envoi refusé : 502");
    etat.courriels.push(m);
  },
}));

const porte = { appels: [] as { chemin: string; corps: Record<string, unknown> }[], theme: "clair" };

beforeEach(async () => {
  oublierSessions();
  porte.appels.length = 0;
  porte.theme = "clair";
  lus.clear();
  etat.courriels.length = 0;
  etat.panne = false;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      porte.appels.push({ chemin: new URL(url).pathname, corps: init.body ? JSON.parse(String(init.body)) : {} });
      if (new URL(url).pathname === "/interne/theme") return Response.json({ theme: porte.theme });
      return Response.json({ ok: true });
    }),
  );
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Route = (o: { body?: unknown; headers?: Headers; asResponse?: boolean }) => Promise<Record<string, unknown> & Response>;
const api = () => (etat.auth as A).api as unknown as Record<string, Route> & Pick<A["api"], "getSession">;
const cookieDe = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");
const codeDe = (uri: string) => createOTP(new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!))).totp();

/** Un compte (ondine@exemple.fr), lié à son titulaire (t1 pour Ondine) si clone. */
async function inscrire(courriel = COURRIEL, clone = true): Promise<{ cookie: string; id: string }> {
  const titulaire = courriel === COURRIEL ? "t1" : `t-${courriel}`;
  const r = await api().signUpEmail({ body: { name: "Ondine", email: courriel, password: MOT_DE_PASSE }, asResponse: true });
  const id = ((await r.json()) as { user: { id: string } }).user.id;
  if (clone) await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", id, titulaire);
  // Comme la route d'inscription : la session naît prouvée.
  if (clone) await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), id);
  return { cookie: cookieDe(r), id };
}
const seConnecter = (motDePasse: string) => api().signInEmail({ body: { email: COURRIEL, password: motDePasse }, asResponse: true });
let ip = 0;
const geste = (corps: Record<string, unknown>, origine = "http://localhost") =>
  route(
    new Request("http://localhost/api/clone/mot-de-passe-oublie", {
      method: "POST",
      // Une adresse IP par geste : la limite par courriel seule compte ici.
      headers: { origin: origine, "content-type": "application/json", "x-forwarded-for": `203.0.113.${++ip % 250}`, "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0" },
      body: JSON.stringify(corps),
    }),
  );
const demander = (courriel = COURRIEL) => geste({ geste: "demander", courriel });
const changer = (code: string, nouveau = NOUVEAU, courriel = COURRIEL) => geste({ geste: "changer", courriel, code, nouveau });
/** Les codes déjà lus à chaque adresse : codeRecu attend le suivant (les e-mails partent sans retarder la réponse). */
const lus = new Map<string, number>();
/** Le code du prochain e-mail « Changer de mot de passe » (c-oubli) reçu à cette adresse ; les alertes n'en ont pas. */
async function codeRecu(courriel = COURRIEL): Promise<string> {
  const codes = () => etat.courriels.filter((c) => c.a === courriel && c.sujet === sujetDe("c-oubli"));
  await vi.waitFor(() => expect(codes().length).toBeGreaterThan(lus.get(courriel) ?? 0));
  lus.set(courriel, codes().length);
  return codes().at(-1)!.texte.match(/\d{6}/)![0];
}
const vivante = async (cookie: string) => !!(await api().getSession({ headers: new Headers({ cookie }) }));

describe("demander un code", () => {
  it("un code part au courriel d'un compte de clone ; sans compte ou sans clone, la même réponse et rien ne part", async () => {
    await inscrire();
    await inscrire("sans-clone@exemple.fr", false);
    expect((await demander()).status).toBe(204);
    await vi.waitFor(() => expect(etat.courriels).toHaveLength(1));
    expect(etat.courriels).toEqual([{ a: COURRIEL, sujet: sujetDe("c-oubli"), texte: expect.stringContaining("Changer de mot\u00a0de\u00a0passe"), html: expect.any(String) }]);
    expect((await demander("personne@exemple.fr")).status).toBe(204);
    expect((await demander("sans-clone@exemple.fr")).status).toBe(204);
    await new Promise((f) => setTimeout(f, 20));
    expect(etat.courriels).toHaveLength(1);
  });

  it("un inconnu qui se trompe dix fois ne ferme pas le compte : le code suivant a douze chiffres, et lui seul passe", async () => {
    await inscrire();
    // L'inconnu : deux codes demandés pour l'adresse de la victime, cinq codes faux pour chacun.
    for (let n = 0; n < 2; n++) {
      expect((await demander()).status).toBe(204);
      await codeRecu();
      for (let i = 0; i < 5; i++) expect((await changer("000000")).status).toBe(400);
    }
    // La victime demande son code : douze chiffres. Six chiffres devinés ne valent plus rien ; le sien change le mot de passe.
    expect((await demander()).status).toBe(204);
    await codeRecu();
    const long = etat.courriels.filter((c) => c.a === COURRIEL && c.sujet === sujetDe("c-oubli")).at(-1)!.texte.match(/\d{12}/)?.[0];
    expect(long).toBeDefined();
    for (let i = 0; i < 8; i++) expect((await changer(String(100000 + i))).status).toBe(400);
    expect((await changer(long!)).status).toBe(204);
    expect((await seConnecter(NOUVEAU)).status).toBe(200);
  });

  it("le budget de l'oubli est le sien : cinq demandes pour une adresse ne prennent rien aux codes de son compte connecté", async () => {
    const { id } = await inscrire();
    for (let i = 0; i < 5; i++) expect((await demander()).status).toBe(204);
    expect((await demander()).status).toBe(429);
    const maintenant = new Date();
    expect(await demandePermise(etat.db, "198.51.100.7", sujetDeDemande("oubli", COURRIEL), "ailleurs@exemple.fr", process.env, maintenant)).toBe(false);
    expect(await demandePermise(etat.db, "198.51.100.8", sujetDeDemande("preuve", id), null, process.env, maintenant)).toBe(true);
  });

  it("vingt vérifications par heure et par adresse IP, même avec le bon code ensuite", async () => {
    await inscrire();
    expect((await demander()).status).toBe(204);
    const code = await codeRecu();
    const depuis = (corps: Record<string, unknown>) =>
      route(new Request("http://localhost/api/clone/mot-de-passe-oublie", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json", "x-forwarded-for": "198.51.100.77" }, body: JSON.stringify(corps) }));
    // Vingt codes faux pour un compte qui n'existe pas, depuis la même adresse IP : chacun est jugé ; le suivant ne l'est plus.
    for (let i = 0; i < 20; i++) expect((await depuis({ geste: "changer", courriel: "personne@exemple.fr", code: "000000", nouveau: NOUVEAU })).status).toBe(400);
    expect((await depuis({ geste: "changer", courriel: COURRIEL, code, nouveau: NOUVEAU })).status).toBe(429);
    // D'une autre adresse IP, le code de la victime vaut toujours : rien ne lui a été pris.
    expect((await changer(code)).status).toBe(204);
  });

  it("un corps de plus de 64 Kio n'est pas lu en entier : refusé comme un corps illisible, aucun e-mail", async () => {
    const r = await geste({ geste: "demander", courriel: COURRIEL, bourrage: "x".repeat(70_000) });
    expect(r.status).toBe(400);
    expect(etat.courriels).toHaveLength(0);
  });

  it("5 demandes par heure et par courriel, inscrit ou non ; un courriel mal formé, une autre origine : refusé", async () => {
    for (let i = 0; i < 5; i++) expect((await demander("personne@exemple.fr")).status).toBe(204);
    expect(await (await demander("personne@exemple.fr")).json()).toEqual({ erreur: TC.erreurTropDeDemandes });
    // Comptées à part : la même adresse reçoit encore son code de connexion ou de preuve, et celui de l'inscription.
    // Le code de l'inscription part à la même adresse : il partage avec l'oubli le seul budget du destinataire, dix par heure.
    expect(await demandePermise(etat.db, "192.0.2.1", sujetDeDemande("preuve", "compte-de-personne"), null)).toBe(true);
    for (let i = 0; i < 5; i++) expect(await demandePermise(etat.db, `192.0.2.${10 + i}`, sujetDeDemande("inscription", "personne@exemple.fr"), "personne@exemple.fr"), `inscription ${i}`).toBe(true);
    expect(await demandePermise(etat.db, "192.0.2.20", sujetDeDemande("connexion", "autre-compte"), "personne@exemple.fr")).toBe(false);
    expect(await demandePermise(etat.db, "192.0.2.21", sujetDeDemande("preuve", "compte-de-personne"), null)).toBe(true);
    expect((await demander("pas-un-courriel")).status).toBe(400);
    expect((await geste({ geste: "demander", courriel: COURRIEL }, "https://pirate.test")).status).toBe(403);
    expect((await geste({ geste: "inconnu", courriel: COURRIEL })).status).toBe(400);
  });
});

describe("qui passe par ici", () => {
  type Place = Omit<Parameters<typeof membre>[1], "utilisateur">;
  const CLIENT: Place = { role: "administration", externe: true, perimetre: ["garage-essai"] };
  const EQUIPE: Place = { role: "administration" };
  const HIER = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const DEMAIN = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const placer = (id: string, p: Place) => membre(etat.db, { utilisateur: id, ...p });
  /** Finir la place d'un membre : la date écrite telle quelle (membre() attend une place en cours à T0). */
  const finir = (id: string, jour: string) => etat.db.ecrire("UPDATE admin_membre SET fin_acces = ? WHERE utilisateur = ?", jour, id);
  /** La demande, son travail d'après la réponse fini ; combien d'e-mails sont partis. */
  async function envoyes(): Promise<number> {
    const avant = etat.courriels.length;
    const r = await demander();
    expect([r.status, await r.text()]).toEqual([204, ""]);
    await vi.waitFor(() => expect(apres.faits).toBe(apres.lances));
    return etat.courriels.length - avant;
  }
  /** Ni e-mail, ni changement, même avec un code écrit pour ce compte. */
  async function rien(id: string): Promise<void> {
    expect(await envoyes()).toBe(0);
    const r = await changer(await nouveauCode(etat.db, cleDeCode("oubli", id, COURRIEL)));
    expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurCode }]);
  }

  it("un client d'entreprise sans clone : son code, son mot de passe, ses sessions fermées, l'alerte ; rien à la porte", async () => {
    const { cookie, id } = await inscrire(COURRIEL, false);
    await placer(id, CLIENT);
    expect(await envoyes()).toBe(1);
    expect(themeDe(etat.courriels[0].html)).toBe("clair");
    expect((await changer(await codeRecu())).status).toBe(204);
    expect(await vivante(cookie)).toBe(false);
    await vi.waitFor(() => expect(etat.courriels.at(-1)).toMatchObject({ a: COURRIEL, sujet: sujetDe("s-mdp") }));
    expect((await seConnecter(MOT_DE_PASSE)).status).toBe(401);
    expect((await seConnecter(NOUVEAU)).status).toBe(200);
    expect(porte.appels).toEqual([]);
    expect(await etat.db.tous("SELECT id FROM clone_activite_attente")).toEqual([]);
  });

  it("au journal de l'admin pour un client d'entreprise, sans code ni mot de passe ; rien pour un titulaire seul, ni pour un code faux", async () => {
    const lignes = () => etat.db.tous<{ detail: string }>("SELECT courriel, resultat, detail FROM admin_journal WHERE qui = ? AND action = 'compte.motDePasse'", id);
    const { id } = await inscrire();
    await demander();
    expect((await changer(await codeRecu())).status).toBe(204);
    expect(await lignes()).toEqual([]);
    await placer(id, CLIENT);
    await demander();
    const code = await codeRecu();
    expect((await changer(code === "000000" ? "111111" : "000000")).status).toBe(400);
    expect(await lignes()).toEqual([]);
    expect((await changer(code)).status).toBe(204);
    const l = await lignes();
    expect(l).toMatchObject([{ courriel: COURRIEL, resultat: "ok" }]);
    expect(JSON.parse(l[0].detail)).toEqual({ moyen: TA.codeMailTitre });
  });

  it("un client d'entreprise, la porte du clone pas branchée : comme avec elle ; un titulaire seul : la même réponse, rien ne part", async () => {
    vi.stubEnv("CLONE_URL", "");
    const { id } = await inscrire();
    await rien(id);
    await placer(id, CLIENT);
    expect(await envoyes()).toBe(1);
    expect((await changer(await codeRecu())).status).toBe(204);
    expect((await seConnecter(NOUVEAU)).status).toBe(200);
  });

  it("un client d'entreprise, sa place finie demain : son code ; finie hier : rien", async () => {
    const { id } = await inscrire(COURRIEL, false);
    await placer(id, CLIENT);
    await finir(id, DEMAIN);
    expect(await envoyes()).toBe(1);
    await finir(id, HIER);
    await rien(id);
    expect((await seConnecter(MOT_DE_PASSE)).status).toBe(200);
  });

  it("un titulaire dont la place d'entreprise est finie : son code, par son clone", async () => {
    const { id } = await inscrire();
    await placer(id, CLIENT);
    await finir(id, HIER);
    expect(await envoyes()).toBe(1);
  });

  it("un client d'entreprise à double authentification : elle reste, la connexion suivante demande le code", async () => {
    const { cookie, id } = await inscrire(COURRIEL, false);
    await placer(id, CLIENT);
    const r = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: new Headers({ cookie }) })) as unknown as { totpURI: string };
    await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: new Headers({ cookie }) });
    await demander();
    expect((await changer(await codeRecu())).status).toBe(204);
    expect(await (await seConnecter(NOUVEAU)).json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
  });

  it("un client d'entreprise sans mot de passe, né d'un fournisseur : le code lui en crée un, le fournisseur reste", async () => {
    const { id } = await inscrire(COURRIEL, false);
    await placer(id, CLIENT);
    await etat.db.ecrire(`UPDATE account SET "providerId" = 'google', "accountId" = 'g-1', password = NULL WHERE "userId" = ?`, id);
    await demander();
    expect((await changer(await codeRecu())).status).toBe(204);
    expect((await seConnecter(NOUVEAU)).status).toBe(200);
    expect(await etat.db.tous('SELECT "providerId" FROM account WHERE "userId" = ? ORDER BY "providerId"', id)).toMatchObject([{ providerId: "credential" }, { providerId: "google" }]);
  });

  it("un client d'entreprise suspendu, comme un titulaire suspendu : le mot de passe change, le compte reste fermé", async () => {
    const { id } = await inscrire(COURRIEL, false);
    await placer(id, CLIENT);
    await etat.db.ecrire('UPDATE "user" SET banned = ? WHERE id = ?', true, id);
    await demander();
    expect((await changer(await codeRecu())).status).toBe(204);
    expect((await seConnecter(NOUVEAU)).status).toBe(403);
  });

  it("un membre de l'équipe de MEGGA, un superadmin : la même réponse, rien ne part, rien ne change", async () => {
    const { id } = await inscrire(COURRIEL, false);
    for (const place of [EQUIPE, { role: "superadmin" }]) {
      await placer(id, place);
      await rien(id);
    }
    expect((await seConnecter(MOT_DE_PASSE)).status).toBe(200);
  });

  it("un membre de l'équipe de MEGGA, un superadmin, qui a aussi un clone : la même réponse, rien ne part, rien ne change ; sa place retirée, son code", async () => {
    const { id } = await inscrire();
    for (const place of [EQUIPE, { role: "superadmin" }]) {
      await placer(id, place);
      await rien(id);
    }
    expect((await seConnecter(MOT_DE_PASSE)).status).toBe(200);
    await finir(id, DEMAIN);
    await rien(id);
    await finir(id, HIER);
    expect(await envoyes()).toBe(1);
    await etat.db.ecrire("DELETE FROM admin_membre WHERE utilisateur = ?", id);
    expect(await envoyes()).toBe(1);
  });

  it("une inscription pas finie, née d'un fournisseur : la même réponse, rien ne part, aucun mot de passe créé", async () => {
    const { id } = await inscrire(COURRIEL, false);
    await etat.db.ecrire(`UPDATE account SET "providerId" = 'google', "accountId" = 'g-1', password = NULL WHERE "userId" = ?`, id);
    await rien(id);
    expect(await etat.db.tous('SELECT "providerId" FROM account WHERE "userId" = ?', id)).toMatchObject([{ providerId: "google" }]);
  });

  it("la réponse part avant tout travail qui dépend du compte : aucun code écrit, aucun e-mail", async () => {
    const { id } = await inscrire(COURRIEL, false);
    await placer(id, CLIENT);
    expect((await demander()).status).toBe(204);
    expect(await etat.db.tous("SELECT courriel FROM clone_code")).toEqual([]);
    expect(etat.courriels).toEqual([]);
    await codeRecu();
  });
});

describe("les e-mails du mot de passe oublié", () => {
  it("le code (c-oubli) et l'alerte (s-mdp) partent dans le thème du compte ; le code, dans le HTML comme dans le texte", async () => {
    porte.theme = "sombre";
    await inscrire();
    await demander();
    const code = await codeRecu();
    const [m] = etat.courriels;
    expect(m.sujet).toBe(sujetDe("c-oubli"));
    expect(themeDe(m.html)).toBe("sombre");
    expect(m.html).toContain(codeAffiche(code));
    expect(porte.appels.find((a) => a.chemin === "/interne/theme")?.corps).toEqual({ titulaire: "t1" });
    expect((await changer(code)).status).toBe(204);
    await vi.waitFor(() => expect(etat.courriels.at(-1)?.sujet).toBe(sujetDe("s-mdp")));
    expect(themeDe(etat.courriels.at(-1)!.html)).toBe("sombre");
  });

  it("une porte qui ne dit rien : clair", async () => {
    await inscrire();
    await demander();
    await codeRecu();
    expect(themeDe(etat.courriels[0].html)).toBe("clair");
  });

  it("un envoi en panne : le journal ne dit ni l'adresse ni le code", async () => {
    const journal: unknown[][] = [];
    for (const niveau of ["log", "info", "warn", "error"] as const) vi.spyOn(console, niveau).mockImplementation((...a: unknown[]) => void journal.push(a));
    try {
      await inscrire();
      etat.panne = true;
      expect((await demander()).status).toBe(204);
      await vi.waitFor(() => expect(journal.length).toBeGreaterThan(0));
      // Le code du moment, posé à la main pour savoir lequel chercher.
      const { id } = (await etat.db.un<{ id: string }>('SELECT id FROM "user" WHERE email = ?', COURRIEL))!;
      const code = await nouveauCode(etat.db, cleDeCode("oubli", id, COURRIEL));
      journal.length = 0;
      expect((await changer(code)).status).toBe(204);
      await vi.waitFor(() => expect(JSON.stringify(journal)).toContain("alerte du mot de passe oublié"));
      expect(JSON.stringify(journal)).not.toContain("ondine");
      expect(JSON.stringify(journal)).not.toContain(code);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("changer le mot de passe", () => {
  it("le bon code : le nouveau mot de passe, toutes les sessions fermées, la porte aussi, l'activité et l'alerte", async () => {
    const { cookie } = await inscrire();
    const autre = cookieDe(await seConnecter(MOT_DE_PASSE));
    await demander();
    const code = await codeRecu();
    porte.appels.length = 0;
    expect((await changer(code)).status).toBe(204);
    expect(await vivante(cookie)).toBe(false);
    expect(await vivante(autre)).toBe(false);
    expect(porte.appels.map((a) => a.chemin)).toContain("/interne/revoquer");
    expect(porte.appels.find((a) => a.chemin === "/interne/activite")?.corps).toEqual({ titulaire: "t1", genre: "mot_de_passe_oublie", le: expect.any(Number), appareil: "Firefox sur Windows" });
    await vi.waitFor(() => expect(etat.courriels.at(-1)).toMatchObject({ a: COURRIEL, sujet: sujetDe("s-mdp"), texte: expect.stringContaining("Tous vos appareils sont déconnectés") }));
    expect((await seConnecter(MOT_DE_PASSE)).status).toBe(401);
    expect((await seConnecter(NOUVEAU)).status).toBe(200);
    // Le code est consommé : il ne resert pas.
    expect((await changer(code, "encore-un-autre-mot-de-passe")).status).toBe(400);
  });

  it("l'alerte mène au support du gabarit : « Contacter le support », support@megga.ai", async () => {
    await inscrire();
    await demander();
    expect((await changer(await codeRecu())).status).toBe(204);
    await vi.waitFor(() => expect(etat.courriels.at(-1)).toMatchObject({ sujet: sujetDe("s-mdp") }));
    expect(etat.courriels.at(-1)!.texte).toContain("Contacter le support\u00a0: support@megga.ai");
    expect(etat.courriels.at(-1)!.html).toContain('href="mailto:support@megga.ai"');
  });

  it("un mot de passe trop court ou trop long ne consomme pas le code ; un mauvais code, 5 essais au plus", async () => {
    await inscrire();
    await demander();
    const code = await codeRecu();
    expect(await (await changer(code, "court")).json()).toEqual({ erreur: TA.motDePasseCourt });
    expect(await (await changer(code, "x".repeat(129))).json()).toEqual({ erreur: TA.motDePasseLong });
    const faux = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 4; i++) expect(await (await changer(faux)).json()).toEqual({ erreur: TC.erreurCode });
    // Le cinquième essai est le bon : il passe encore.
    expect((await changer(code)).status).toBe(204);
    // Après cinq mauvais, même le bon ne vaut plus.
    await demander();
    const autre = await codeRecu();
    for (let i = 0; i < 5; i++) await changer(autre === "000000" ? "000001" : "000000", "encore-un-autre-mot-de-passe");
    expect((await changer(autre, "encore-un-autre-mot-de-passe")).status).toBe(400);
    expect((await seConnecter(NOUVEAU)).status).toBe(200);
  });

  it("ni le code d'un autre compte, ni celui de l'inscription, ni un code sans compte", async () => {
    const { id } = await inscrire();
    await inscrire("autre@exemple.fr");
    await demander("autre@exemple.fr");
    const sienAutre = await codeRecu("autre@exemple.fr");
    expect((await changer(sienAutre)).status).toBe(400);
    // Le code d'inscription (sa clé est le courriel seul) et celui d'un changement d'adresse ne valent pas ici.
    expect((await changer(await nouveauCode(etat.db, COURRIEL))).status).toBe(400);
    expect((await changer(await nouveauCode(etat.db, `actuelle:${id}:${COURRIEL}`))).status).toBe(400);
    expect(await (await changer("123456", NOUVEAU, "personne@exemple.fr")).json()).toEqual({ erreur: TC.erreurCode });
    expect((await seConnecter(MOT_DE_PASSE)).status).toBe(200);
  });

  it("la double authentification reste : la connexion suivante demande toujours le code", async () => {
    const { cookie } = await inscrire();
    const r = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: new Headers({ cookie }) })) as unknown as { totpURI: string };
    await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: new Headers({ cookie }) });
    await demander();
    expect((await changer(await codeRecu())).status).toBe(204);
    const connexion = await seConnecter(NOUVEAU);
    expect(await connexion.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
    expect(await vivante(cookieDe(connexion))).toBe(false);
  });

  it("une connexion arrêtée à l'étape du code avec l'ancien mot de passe ne se finit plus après le changement", async () => {
    const { cookie } = await inscrire();
    const { totpURI } = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: new Headers({ cookie }) })) as unknown as { totpURI: string };
    await api().verifyTOTP({ body: { code: await codeDe(totpURI) }, headers: new Headers({ cookie }) });
    const finir = async (etape: string) => (await api().verifyTOTP({ body: { code: await codeDe(totpURI) }, headers: new Headers({ cookie: etape }), asResponse: true })).status;
    const avant = cookieDe(await seConnecter(MOT_DE_PASSE));
    await demander();
    expect((await changer(await codeRecu())).status).toBe(204);
    expect(await finir(avant)).toBe(401);
    expect(await finir(cookieDe(await seConnecter(NOUVEAU)))).toBe(200);
  });

  it("changé sans que la recopie le confirme : 503, mais le journal, l'activité et l'alerte le disent", async () => {
    const { id } = await inscrire();
    await membre(etat.db, { utilisateur: id, role: "administration", externe: true, perimetre: ["garage-essai"] });
    await demander();
    const code = await codeRecu();
    vi.stubEnv("MEGGA_RECOPIE", "1");
    expect((await changer(code)).status).toBe(503);
    vi.stubEnv("MEGGA_RECOPIE", "");
    expect((await seConnecter(NOUVEAU)).status).toBe(200);
    expect(await etat.db.tous("SELECT action FROM admin_journal WHERE action = 'compte.motDePasse'")).toHaveLength(1);
    expect(porte.appels.filter((a) => a.chemin === "/interne/activite" && a.corps.genre === "mot_de_passe_oublie")).toHaveLength(1);
    await vi.waitFor(() => expect(etat.courriels.at(-1)).toMatchObject({ a: COURRIEL, sujet: sujetDe("s-mdp") }));
  });

  it("aucun lien de réinitialisation ne part par Better Auth, et /reset-password refuse un jeton inconnu", async () => {
    await inscrire();
    await expect(api().requestPasswordReset({ body: { email: COURRIEL } })).rejects.toMatchObject({ body: { code: "RESET_PASSWORD_DISABLED" } });
    await expect(api().resetPassword({ body: { newPassword: NOUVEAU, token: "inconnu" } })).rejects.toMatchObject({ body: { code: "INVALID_TOKEN" } });
    expect(etat.courriels).toEqual([]);
  });
});
