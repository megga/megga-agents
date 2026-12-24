import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as valider } from "@/app/api/clone/a-valider/route";
import { POST as effacer } from "@/app/api/clone/effacer/route";
import { POST as exporter } from "@/app/api/clone/export/route";
import { GET as lireConversation } from "@/app/api/clone/conversation/route";
import { POST as ecrire } from "@/app/api/clone/messages/route";
import { optionsAuth } from "@/lib/auth";
import { auClone, effacerALaPorte, oublierSessions, revoquerClone } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { messageErreur } from "@/app/connexion/erreurs";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";
import { sujetDe, themeDe } from "./courriels-aides";

// Mes données d'un clone (lot C1.4c) : l'export et l'effacement, au titulaire seul ; et la double authentification des
// entreprises, qui ferme la porte de Google et Microsoft et se note au journal. La porte est simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
type Courriel = { a: string; sujet: string; texte: string; html: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, courriels: [] as Courriel[] }));
vi.mock("@/lib/courriel", async (original) => ({
  ...(await original<typeof import("@/lib/courriel")>()),
  envoyer: async (m: Courriel) => void etat.courriels.push(m),
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const o = await original<typeof import("@/lib/auth")>();
  type A = ReturnType<typeof betterAuth>;
  return { ...o, auth: () => etat.auth, sessionDe: (r: Request) => (etat.auth as A).api.getSession({ headers: r.headers }) };
});

const porte = { theme: "clair", effacer: 200, message: "titulaire introuvable", messages: 200, cartes: null as unknown, conversation: 200, appels: [] as { chemin: string; entete: string; corps?: string }[] };
let cookie = "";
let id = "";
const MOT_DE_PASSE = "un-bon-mot-de-passe";

beforeEach(async () => {
  oublierSessions();
  porte.theme = "clair";
  etat.courriels.length = 0;
  porte.effacer = 200;
  porte.messages = 200;
  porte.cartes = null;
  porte.conversation = 200;
  porte.message = "titulaire introuvable";
  porte.appels.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const chemin = new URL(url).pathname;
    porte.appels.push({ chemin: chemin + new URL(url).search, entete: String((init.headers as Record<string, string>)?.authorization ?? ""), ...(init.body ? { corps: String(init.body) } : {}) });
    if (chemin === "/conversation" && porte.conversation !== 200) return Response.json({ erreur: "x" }, { status: porte.conversation });
    if (chemin === "/conversation") return Response.json([{ id: 1, auteur: "titulaire", canal: "app", texte: "Bonjour", le: "x" }, ...(porte.cartes ? [{ id: 2, auteur: "clone", canal: "app", texte: "", le: "x", cartes: porte.cartes }] : [])]);
    if (chemin === "/messages")
      return porte.messages === 200
        ? Response.json({ reponse: "Bonjour Ondine.", actions: [{ outil: "x" }], route: "exterieur", credits: 1, ...(porte.cartes ? { cartes: porte.cartes } : {}) })
        : Response.json({ erreur: "x" }, { status: porte.messages });
    if (chemin === "/interne/session") return Response.json({ jeton: "jeton-court" });
    if (chemin === "/export") return Response.json({ portrait: { faits: ["aime le thé"] } });
    if (chemin === "/interne/theme") return Response.json({ theme: porte.theme });
    if (chemin === "/interne/effacer") return Response.json(porte.effacer === 200 ? { efface: true } : { erreur: porte.message }, { status: porte.effacer });
    return Response.json({ revoque: true });
  }));
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
  const r = await (etat.auth as ReturnType<typeof betterAuth>).api.signUpEmail({ body: { name: "Ondine", email: "ondine@exemple.fr", password: MOT_DE_PASSE }, asResponse: true });
  cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  id = ((await r.json()) as { user: { id: string } }).user.id;
  await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const appel = (route: (r: Request) => Promise<Response>, chemin: string, corps?: unknown, entetes: Record<string, string> = {}) =>
  route(new Request(`http://localhost${chemin}`, { method: "POST", headers: { origin: "http://localhost", cookie, ...entetes }, body: corps === undefined ? undefined : JSON.stringify(corps) }));
const deuxFacteurs = () => etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, id);
/**
 * Une preuve posée sur la session il y a `il_y_a` ms : le code par e-mail (courrielLe, avec preuveLe comme le fait
 * api/clone/preuve), une preuve d'identité seule (preuveLe : un code de secours, l'inscription), la clé ou l'application
 * (forteLe). Rend l'heure posée.
 */
const prouver = async (marque: "courrielLe" | "preuveLe" | "forteLe", il_y_a = 60_000) => {
  const le = new Date(Date.now() - il_y_a);
  await etat.db.ecrire(`UPDATE session SET "${marque}" = ?`, le.toISOString());
  if (marque === "courrielLe") await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', le.toISOString());
  return le.getTime();
};
/** Une clé d'accès posée sur le compte (par un autre appareil). */
const poserCle = () =>
  etat.db.ecrire(
    'INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    "cle1", "Safari sur iOS", "cle-publique", id, "credential-1", 0, "multiDevice", true, new Date().toISOString(),
  );
const compteExiste = async () => !!(await etat.db.un('SELECT id FROM "user" WHERE id = ?', id));

describe("Mes données", () => {
  it("l'export : au titulaire seul, même origine, après la preuve d'identité de moins de 10 minutes ; tout ce que garde le clone", async () => {
    // Le mot de passe ne suffit plus (lot 4 de l'audit, B4) : la fenêtre « Confirmez votre identité » s'ouvre.
    const sans = await appel(exporter, "/api/clone/export", { motDePasse: MOT_DE_PASSE });
    expect(sans.status).toBe(403);
    expect(await sans.json()).toEqual({ erreur: T.preuveAttendue, preuve: true });
    await prouver("preuveLe", 11 * 60_000);
    expect((await appel(exporter, "/api/clone/export")).status).toBe(403);
    // Le code reçu par e-mail ou un code de secours (preuveLe), comme la clé ou l'application (forteLe). Même prouvé : jamais
    // depuis un autre site, ni sans session.
    await prouver("preuveLe");
    const ailleurs = await appel(exporter, "/api/clone/export", {}, { origin: "https://ailleurs.test" });
    expect([ailleurs.status, await ailleurs.json()]).toEqual([403, { erreur: TC.erreurGenerale }]);
    expect((await appel(exporter, "/api/clone/export", {}, { cookie: "" })).status).toBe(401);
    expect(porte.appels).toEqual([]);
    const r = await appel(exporter, "/api/clone/export");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("mon-clone.json");
    // Les accords que garde la console (aucun pour ce compte d'essai, né sans passer par l'inscription).
    expect(await r.json()).toEqual({ portrait: { faits: ["aime le thé"] }, accords: [] });
    expect(porte.appels.map(({ chemin, entete }) => ({ chemin, entete }))).toEqual([{ chemin: "/interne/session", entete: expect.stringMatching(/^Bearer jeton-de-la-console/) }, { chemin: "/export", entete: "Bearer jeton-court" }]);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = NULL');
    await prouver("forteLe");
    expect((await appel(exporter, "/api/clone/export")).status).toBe(200);
  });

  it("l'export d'un compte né de Google, Microsoft ou Apple, sans mot de passe : la preuve suffit ; 5 par heure", async () => {
    await etat.db.ecrire(`DELETE FROM account WHERE "userId" = ? AND "providerId" = 'credential'`, id);
    expect((await appel(exporter, "/api/clone/export")).status).toBe(403);
    await prouver("preuveLe");
    for (let i = 0; i < 5; i++) expect((await appel(exporter, "/api/clone/export")).status).toBe(200);
    const trop = await appel(exporter, "/api/clone/export");
    expect([trop.status, await trop.json()]).toEqual([429, { erreur: TC.erreurTropDeDemandes }]);
  });

  it("la suppression : la porte d'abord, puis tout le compte ; la session se ferme", async () => {
    await prouver("courrielLe");
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" }, { origin: "https://ailleurs.test" })).status).toBe(403);
    expect(porte.appels).toEqual([]);
    porte.effacer = 503;
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(503);
    expect(await compteExiste()).toBe(true);
    porte.effacer = 200;
    porte.appels.length = 0;
    const r = await appel(effacer, "/api/clone/effacer", { raison: "cher" });
    expect(r.status).toBe(204);
    // Le thème des e-mails, lu tant que le clone existe ; puis la porte efface.
    expect(porte.appels.slice(0, 2).map((a) => a.chemin)).toEqual(["/interne/theme", "/interne/effacer"]);
    expect(r.headers.getSetCookie().some((c) => c.includes("session_token=;") || /session_token=[^;]*;.*Max-Age=0/i.test(c))).toBe(true);
    expect(await compteExiste()).toBe(false);
    for (const t of ["session", "account", "clone_compte"]) {
      const col = t === "clone_compte" ? "utilisateur" : '"userId"';
      expect(await etat.db.un(`SELECT 1 AS n FROM ${t} WHERE ${col} = ?`, id), t).toBeUndefined();
    }
  });

  it("« Votre compte est supprimé » (n-suppression) : une fois, à l'adresse du compte, dans son thème, et seulement après la suppression", async () => {
    porte.theme = "sombre";
    await prouver("courrielLe");
    porte.effacer = 503;
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(503);
    await new Promise((f) => setTimeout(f, 20));
    expect(etat.courriels).toEqual([]);
    porte.effacer = 200;
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(204);
    await vi.waitFor(() => expect(etat.courriels).toHaveLength(1));
    const [m] = etat.courriels;
    expect(m).toMatchObject({ a: "ondine@exemple.fr", sujet: sujetDe("n-suppression") });
    expect(themeDe(m.html)).toBe("sombre");
    expect(m.html).toContain('href="mailto:support@megga.ai"');
    // La session est fermée : un second appel ne trouve plus personne, et rien ne repart.
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(401);
    await new Promise((f) => setTimeout(f, 20));
    expect(etat.courriels).toHaveLength(1);
  });

  it("deux demandes de suppression en même temps (double clic, deux onglets) : un seul e-mail « Votre compte est supprimé », un seul départ noté", async () => {
    await prouver("courrielLe");
    porte.effacer = 200;
    const departs = async () => ((await etat.db.un("SELECT COUNT(*) AS n FROM clone_depart")) as { n: number | string }).n;
    const avant = Number(await departs());
    const reponses = await Promise.all([appel(effacer, "/api/clone/effacer", { raison: "cher" }), appel(effacer, "/api/clone/effacer", { raison: "cher" })]);
    expect(reponses.some((r) => r.status === 204)).toBe(true);
    expect(await compteExiste()).toBe(false);
    await vi.waitFor(() => expect(etat.courriels).toHaveLength(1));
    await new Promise((f) => setTimeout(f, 30));
    expect(etat.courriels).toHaveLength(1);
    expect(Number(await departs())).toBe(avant + 1);
  });

  it("un clone déjà effacé à la porte laisse supprimer le compte ; un autre 404 (une adresse mal posée) non", async () => {
    await prouver("courrielLe");
    porte.effacer = 404;
    porte.message = "introuvable";
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(503);
    expect(await compteExiste()).toBe(true);
    porte.message = "titulaire introuvable";
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(204);
    expect(await compteExiste()).toBe(false);
  });

  it("supprimer le compte : une raison de la liste d'abord ; elle se garde à part, sans lien avec le compte", async () => {
    await prouver("courrielLe");
    expect((await appel(effacer, "/api/clone/effacer", {})).status).toBe(400);
    expect((await appel(effacer, "/api/clone/effacer", { raison: "je-prefere-ne-pas-dire" })).status).toBe(400);
    expect((await appel(effacer, "/api/clone/effacer", { raison: "toString" })).status).toBe(400);
    expect(porte.appels).toEqual([]);
    porte.effacer = 503;
    expect((await appel(effacer, "/api/clone/effacer", { raison: "autre", precisions: "x" })).status).toBe(503);
    expect(await etat.db.tous("SELECT * FROM clone_depart")).toEqual([]);
    porte.effacer = 200;
    const r = await appel(effacer, "/api/clone/effacer", { raison: "autre", precisions: "  Je n'utilise\n plus le clone  " });
    expect(r.status).toBe(204);
    const departs = await etat.db.tous<Record<string, unknown>>("SELECT * FROM clone_depart");
    expect(departs).toEqual([{ id: expect.any(String), raison: "autre", precisions: "Je n'utilise plus le clone", le: new Date().toISOString().slice(0, 10) }]);
    expect(JSON.stringify(departs)).not.toContain(id);
    expect(JSON.stringify(departs)).not.toContain("ondine");
  });

  it("sans clé ni application : le code reçu par e-mail, de moins de 10 minutes ; le mot de passe ne suffit pas", async () => {
    const r = await appel(effacer, "/api/clone/effacer", { raison: "cher", motDePasse: MOT_DE_PASSE });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erreur: TC.preuvePlancher, preuve: true });
    await prouver("courrielLe", 11 * 60_000);
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(403);
    // Une preuve d'identité qui ne vient pas d'un code par e-mail (un code de secours, l'inscription) : jamais au plancher.
    await etat.db.ecrire('UPDATE session SET "courrielLe" = NULL');
    await prouver("preuveLe");
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(403);
    expect(porte.appels).toEqual([]);
    expect(await compteExiste()).toBe(true);
    await prouver("courrielLe");
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(204);
    expect(await compteExiste()).toBe(false);
  });

  it("avec une clé ou l'application : une authentification forte de moins de 10 minutes ; ni le mot de passe ni un code par e-mail", async () => {
    await deuxFacteurs();
    const r = await appel(effacer, "/api/clone/effacer", { raison: "cher", motDePasse: MOT_DE_PASSE });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erreur: TC.preuvePlancher, preuve: true });
    await prouver("preuveLe");
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(403);
    await prouver("courrielLe");
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(403);
    await prouver("forteLe", 11 * 60_000);
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(403);
    expect(porte.appels).toEqual([]);
    expect(await compteExiste()).toBe(true);
    await prouver("forteLe");
    expect((await appel(effacer, "/api/clone/effacer", { raison: "cher" })).status).toBe(204);
    expect(await compteExiste()).toBe(false);
  });
});

describe("le plancher d'À valider (Q6 de l'audit)", () => {
  /** L'heure de la preuve que la console a dite à la porte (forte_le), en demandant la session de l'appel ; sinon undefined. */
  const preuveDite = () =>
    porte.appels
      .filter((a) => a.chemin === "/interne/session" && a.corps)
      .map((a) => (JSON.parse(a.corps!) as { forte_le?: number }).forte_le)
      .find((f) => f !== undefined);
  const oui = async () => {
    porte.appels.length = 0;
    oublierSessions();
    await appel(valider, "/api/clone/a-valider", { geste: "oui", id: 7 });
    return preuveDite();
  };

  it("un compte sans clé ni application : le code reçu par e-mail est sa preuve ; jamais un code de secours ni l'inscription", async () => {
    expect(await oui()).toBeUndefined();
    // preuveLe seule (un code de secours, une application jamais finie, l'inscription) : rien ne part.
    await prouver("preuveLe");
    expect(await oui()).toBeUndefined();
    // Le code reçu par e-mail : son heure part, exactement.
    const le = await prouver("courrielLe", 90_000);
    expect(await oui()).toBe(le);
    // Une authentification forte d'avant (la clé ou l'application retirée depuis) ne masque jamais le code par e-mail.
    await prouver("forteLe", 3600_000);
    expect(await oui()).toBe(le);
  });

  it("un compte avec l'application : seule l'authentification forte compte, jamais le code par e-mail ni un code de secours", async () => {
    await deuxFacteurs();
    await prouver("courrielLe");
    expect(await oui()).toBeUndefined();
    const forte = await prouver("forteLe", 30_000);
    expect(await oui()).toBe(forte);
  });

  it("un compte avec une clé d'accès seule : pareil", async () => {
    await poserCle();
    await prouver("courrielLe");
    expect(await oui()).toBeUndefined();
    const forte = await prouver("forteLe", 45_000);
    expect(await oui()).toBe(forte);
  });
});

describe("la double authentification d'une entreprise", () => {
  const avant = (path: string, userId: string) =>
    optionsAuth(etat.db, { BETTER_AUTH_SECRET: SECRET }).databaseHooks!.session!.create!.before!({ userId } as never, { path } as never);

  it("posée, plus de session par Google ou Microsoft ; le mot de passe, le code et la clé d'accès restent", async () => {
    await etat.db.ecrire("DELETE FROM clone_compte");
    // Sans double authentification, Google ouvre la session ; l'adresse IP n'est jamais gardée.
    await expect(avant("/callback/google", id)).resolves.toEqual({ data: { userId: id, ipAddress: null } });
    await deuxFacteurs();
    await expect(avant("/callback/google", id)).rejects.toThrow(T.connexionParMotDePasse);
    await expect(avant("/sign-in/social", id)).rejects.toThrow();
    await expect(avant("/sign-in/email", id)).resolves.toEqual({ data: { userId: id, ipAddress: null } });
    // Le code de l'application et la clé d'accès : une session forte et prouvée, marquée à cette heure-là.
    const forte = { data: { userId: id, forteLe: expect.any(Date), preuveLe: expect.any(Date), facteurLe: expect.any(Date), ipAddress: null } };
    await expect(avant("/two-factor/verify-totp", id)).resolves.toEqual(forte);
    await expect(avant("/passkey/verify-authentication", id)).resolves.toEqual(forte);
    // Un code de secours : prouvée seulement, jamais forte.
    await expect(avant("/two-factor/verify-backup-code", id)).resolves.toEqual({ data: { userId: id, preuveLe: expect.any(Date), facteurLe: expect.any(Date), ipAddress: null } });
    expect(messageErreur("MOT_DE_PASSE_ET_CODE")).toBe(T.connexionParMotDePasse);
  });

  it("activée puis retirée, notée au journal pour un membre seulement", async () => {
    const apres = optionsAuth(etat.db, { BETTER_AUTH_SECRET: SECRET }).databaseHooks!.user!.update!.after!;
    await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
    await apres({ id: "chef", email: "chef@megga.test", twoFactorEnabled: true } as never, { path: "/two-factor/verify-totp" } as never);
    await apres({ id: "chef", email: "chef@megga.test", twoFactorEnabled: false } as never, { path: "/two-factor/disable" } as never);
    await apres({ id, email: "ondine@exemple.fr", twoFactorEnabled: true } as never, { path: "/two-factor/verify-totp" } as never);
    await apres({ id: "chef", email: "chef@megga.test", twoFactorEnabled: true } as never, { path: "/update-user" } as never);
    const lignes = await etat.db.tous<{ qui: string; action: string }>("SELECT qui, action FROM admin_journal ORDER BY id");
    expect(lignes).toEqual([{ qui: "chef", action: "compte.doubleAuthentification" }, { qui: "chef", action: "compte.sansDoubleAuthentification" }]);
  });
});

describe("la conversation dans l'app", () => {
  it("lue au nom du titulaire seul, double authentification facultative ; ?avant= transmis", async () => {
    const lire = (q = "", entetes: Record<string, string> = {}) =>
      lireConversation(new Request(`http://localhost/api/clone/conversation${q}`, { headers: { cookie, ...entetes } }));
    expect((await lire("", { cookie: "" })).status).toBe(401);
    const r = await lire("?avant=42");
    expect(r.status).toBe(200);
    expect(((await r.json()) as { echanges: { texte: string }[] }).echanges[0].texte).toBe("Bonjour");
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/session", "/conversation?avant=42"]);
    expect(porte.appels[1].entete).toBe("Bearer jeton-court");
    // Un « avant » qui n'est pas un entier positif n'est jamais transmis ; une porte en panne, un refus simple.
    porte.appels.length = 0;
    await lire("?avant=abc");
    await lire("?avant=-1");
    expect(porte.appels.filter((a) => a.chemin.startsWith("/conversation")).map((a) => a.chemin)).toEqual(["/conversation", "/conversation"]);
    porte.conversation = 500;
    const panne = await lire();
    expect([panne.status, ((await panne.json()) as { erreur: string }).erreur]).toEqual([503, TC.erreurGenerale]);
  });

  // Sous-lot 26.1 : une carte gardée avant portait le logo du fournisseur de connexions ; relue ici, jamais au navigateur.
  it("la conversation relue : les cartes gardées passent par le même tri que celles d'un message, logo compris", async () => {
    porte.cartes = [
      { genre: "connexion", service: "notion", nom: "Notion", logo: "https://logos.composio.dev/api/notion", chezApplication: true },
      { genre: "connexion", service: "c-hubspot", nom: "HubSpot", logo: "/logos/hubspot.svg" },
      { genre: "choix", tache: "t", question: "?" },
    ];
    const r = await lireConversation(new Request("http://localhost/api/clone/conversation", { headers: { cookie } }));
    const { echanges } = (await r.json()) as { echanges: Record<string, unknown>[] };
    expect(echanges[1].cartes).toEqual([
      { genre: "connexion", service: "notion", nom: "Notion", chezApplication: true },
      { genre: "connexion", service: "c-hubspot", nom: "HubSpot", logo: "/logos/hubspot.svg" },
    ]);
    expect(JSON.stringify(echanges)).not.toMatch(/composio/i);
    expect(echanges[0]).not.toHaveProperty("cartes");
  });

  it("un message : ses cartes d'applications à connecter reviennent avec la réponse, relues ; aucune autre", async () => {
    porte.cartes = [
      { genre: "connexion", service: "notion", nom: "Notion", logo: "/logos/notion.svg", chezApplication: true },
      { genre: "connexion", service: "c-x", nom: "X", logo: "https://pirate.example/x.png" },
      { genre: "compte", service: "gmail" },
      { genre: "connexion", service: "../y", nom: "Y" },
    ];
    const r = await appel(ecrire, "/api/clone/messages", { texte: "Bonjour" });
    expect(await r.json()).toEqual({
      reponse: "Bonjour Ondine.",
      cartes: [
        { genre: "connexion", service: "notion", nom: "Notion", logo: "/logos/notion.svg", chezApplication: true },
        { genre: "connexion", service: "c-x", nom: "X" },
      ],
    });
  });

  it("un message : même origine, texte requis ; seule la réponse revient ; trop vite, un refus clair", async () => {
    expect((await appel(ecrire, "/api/clone/messages", { texte: "Bonjour" }, { cookie: "" })).status).toBe(401);
    expect((await appel(ecrire, "/api/clone/messages", { texte: "Bonjour" }, { origin: "https://ailleurs.test" })).status).toBe(403);
    expect((await appel(ecrire, "/api/clone/messages", { texte: "   " })).status).toBe(400);
    expect((await appel(ecrire, "/api/clone/messages", { texte: "x".repeat(4001) })).status).toBe(400);
    const r = await appel(ecrire, "/api/clone/messages", { texte: "Bonjour" });
    expect([r.status, await r.json()]).toEqual([200, { reponse: "Bonjour Ondine." }]);
    expect(porte.appels.at(-1)).toMatchObject({ chemin: "/messages", corps: JSON.stringify({ texte: "Bonjour" }) });
    porte.messages = 429;
    const vite = await appel(ecrire, "/api/clone/messages", { texte: "Encore" });
    expect([vite.status, ((await vite.json()) as { erreur: string }).erreur]).toEqual([429, TC.erreurTropVite]);
    porte.messages = 400;
    const refuse = await appel(ecrire, "/api/clone/messages", { texte: "Encore" });
    expect([refuse.status, ((await refuse.json()) as { erreur: string }).erreur]).toEqual([400, TC.erreurGenerale]);
    porte.messages = 500;
    expect((await appel(ecrire, "/api/clone/messages", { texte: "Encore" })).status).toBe(503);
  });
});


describe("les sessions de la porte (C1.7c)", () => {
  const jeton = (exp: number, n: number) => `${Buffer.from(JSON.stringify({ t: "t1", z: "europe", exp })).toString("base64url")}.sig${n}`;

  it("réutilisée tant qu'elle vit ; renouvelée en présentant la précédente ; redemandée neuve sur un refus", async () => {
    let n = 0;
    let exp = Date.now() + 15 * 60_000;
    let refuse = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      porte.appels.push({ chemin, entete: String((init.headers as Record<string, string>)?.authorization ?? ""), ...(init.body ? { corps: String(init.body) } : {}) });
      if (chemin === "/interne/session") return Response.json({ jeton: jeton(exp, ++n) });
      if (refuse) {
        refuse = false;
        return Response.json({ erreur: "x" }, { status: 401 });
      }
      return Response.json({ ok: true });
    }));
    await auClone("t1", "/moi");
    await auClone("t1", "/moi");
    expect(porte.appels.filter((a) => a.chemin === "/interne/session")).toHaveLength(1);
    expect(JSON.parse(porte.appels[0].corps!)).toEqual({ titulaire: "t1" });

    // Moins d'une minute de vie : la précédente est présentée, la porte n'y voit pas une connexion.
    porte.appels.length = 0;
    exp = Date.now() + 30_000;
    oublierSessions();
    await auClone("t1", "/moi");
    exp = Date.now() + 15 * 60_000;
    await auClone("t1", "/moi");
    const renouvellement = porte.appels.filter((a) => a.chemin === "/interne/session")[1];
    expect(JSON.parse(renouvellement.corps!)).toEqual({ titulaire: "t1", session: expect.stringMatching(/\.sig2$/) });

    // Une session refusée (révoquée ailleurs) : une neuve, sans présenter l'ancienne, et l'appel est rejoué une fois.
    porte.appels.length = 0;
    refuse = true;
    expect(await auClone("t1", "/moi")).toEqual({ ok: true });
    const neuve = porte.appels.filter((a) => a.chemin === "/interne/session");
    expect(neuve).toHaveLength(1);
    expect(JSON.parse(neuve[0].corps!)).toEqual({ titulaire: "t1" });
    // L'appel rejoué porte la session neuve.
    expect(porte.appels.filter((a) => a.chemin === "/moi").map((a) => a.entete)).toEqual([expect.stringMatching(/\.sig3$/), `Bearer ${jeton(exp, 4)}`]);
  });

  it("deux appels simultanés : une seule session ; un second refus n'est pas rejoué", async () => {
    let n = 0;
    let refus = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      porte.appels.push({ chemin, entete: String((init.headers as Record<string, string>)?.authorization ?? ""), ...(init.body ? { corps: String(init.body) } : {}) });
      if (chemin === "/interne/session") {
        await new Promise((f) => setTimeout(f, 5));
        return Response.json({ jeton: jeton(Date.now() + 15 * 60_000, ++n) });
      }
      if (refus > 0) {
        refus--;
        return Response.json({ erreur: "x" }, { status: 401 });
      }
      return Response.json({ ok: true });
    }));
    await Promise.all([auClone("t1", "/moi"), auClone("t1", "/moi")]);
    expect(porte.appels.filter((a) => a.chemin === "/interne/session")).toHaveLength(1);

    porte.appels.length = 0;
    refus = 2;
    await expect(auClone("t1", "/moi")).rejects.toMatchObject({ statut: 401 });
    expect(porte.appels.filter((a) => a.chemin === "/moi")).toHaveLength(2);
  });

  it("révoquer ou effacer oublie la session gardée", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      porte.appels.push({ chemin, entete: "", ...(init.body ? { corps: String(init.body) } : {}) });
      if (chemin === "/interne/session") return Response.json({ jeton: jeton(Date.now() + 15 * 60_000, ++n) });
      return Response.json({ ok: true });
    }));
    const sessionsDemandees = () => porte.appels.filter((a) => a.chemin === "/interne/session").length;
    await auClone("t1", "/moi");
    await revoquerClone(etat.db, id);
    await auClone("t1", "/moi");
    expect(sessionsDemandees()).toBe(2);
    await effacerALaPorte("t1");
    await auClone("t1", "/moi");
    expect(sessionsDemandees()).toBe(3);
  });
});
