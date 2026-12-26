import { betterAuth } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as changerNom } from "@/app/api/admin/compte/route";
import { POST as codeMail } from "@/app/api/equipe/code-mail/route";
import { accesAccueil } from "@/lib/accueil";
import { gardePage } from "@/lib/admin/garde";
import { adresseAProuver } from "@/lib/admin/invitations";
import { TA } from "@/lib/admin/textes";
import { CODE_MAIL_ATTENDU, codeMailAttendu, optionsAuth, PAGE_CODE_MAIL } from "@/lib/auth";
import type { Base } from "@/lib/donnees/base";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { codeAffiche, sujetDe, themeDe } from "../courriels-aides";
import { baseEssai, membre } from "./aides";

// Un membre de l'équipe entré par son mot de passe seul donne ensuite un code reçu par e-mail (décision de Julien du
// 29.11.2026) : sa session l'attend, l'admin reste fermée jusque-là (pages et routes), et la connexion se note au journal
// quand le code est bon. La clé d'accès et le code de l'application n'en demandent pas ; un client non plus.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const creerAuth = (b: Base) => betterAuth({ ...optionsAuth(b, { CONSOLE_INSCRIPTION: "ouverte" }), secret: SECRET });

const etat = vi.hoisted(() => ({
  db: undefined as unknown as Base,
  auth: undefined as unknown as { api: { getSession: (o: { headers: Headers }) => Promise<unknown> } },
  courante: null as unknown,
  mails: [] as { a: string; sujet: string; texte: string; html: string }[],
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  auth: () => etat.auth,
  sessionDe: async (r: Request) => etat.auth.api.getSession({ headers: r.headers }),
  session: async () => etat.courante,
}));
vi.mock("@/lib/courriel", () => ({
  envoyer: async (m: { a: string; sujet: string; texte: string; html: string }) => {
    etat.mails.push(m);
  },
}));

let auth: ReturnType<typeof creerAuth>;
beforeEach(async () => {
  etat.db = await baseEssai();
  auth = creerAuth(etat.db);
  etat.auth = auth as never;
  etat.courante = null;
  etat.mails = [];
});

const MDP = "un-bon-mot-de-passe";
async function inscrire(email: string) {
  return (await auth.api.signUpEmail({ body: { name: "Chef", email, password: MDP } })).user.id;
}
/** La connexion par mot de passe, comme l'entrée de l'équipe : le cookie de la session. */
async function connecter(email: string): Promise<string> {
  const r = await auth.handler(new Request("http://localhost/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify({ email, password: MDP }),
  }));
  expect(r.status).toBe(200);
  return r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}
const lireSession = (cookie: string) => auth.api.getSession({ headers: new Headers({ cookie }) });
const appel = (cookie: string, corps: unknown, origine = "http://localhost") =>
  codeMail(new Request("http://localhost/api/equipe/code-mail", { method: "POST", headers: { "content-type": "application/json", origin: origine, cookie }, body: JSON.stringify(corps) }));
const journal = () => etat.db.tous<{ action: string; resultat: string; detail: string | null }>("SELECT action, resultat, detail FROM admin_journal ORDER BY id");
const nom = (cookie: string) =>
  changerNom(new Request("http://localhost/api/admin/compte", { method: "PATCH", headers: { "content-type": "application/json", origin: "http://localhost", cookie }, body: JSON.stringify({ nom: "Chef Renommé" }) }), { params: Promise.resolve({}) });

describe("le code reçu par e-mail de l'équipe", () => {
  it("un membre entré par son mot de passe : l'admin attend le code ; le bon code l'ouvre et se note au journal", async () => {
    const id = await inscrire("chef@megga.test");
    await membre(etat.db, { utilisateur: id, role: "superadmin" });
    const cookie = await connecter("chef@megga.test");
    expect(codeMailAttendu(await lireSession(cookie))).toBe(true);
    expect(await journal()).toEqual([]); // la connexion se note au code, pas avant

    // Les routes de l'admin refusent, les pages mènent au code.
    const refus = await nom(cookie);
    expect(refus.status).toBe(401);
    expect(await refus.json()).toEqual({ erreur: TA.codeMailAttendu });
    etat.courante = await lireSession(cookie);
    await expect(gardePage()).rejects.toThrow(`redirect:${PAGE_CODE_MAIL}`);

    // Le code part à l'adresse du compte ; un code faux est refusé et noté, le bon ouvre la session.
    expect((await appel(cookie, { geste: "envoyer" })).status).toBe(204);
    expect(etat.mails.map((m) => m.a)).toEqual(["chef@megga.test"]);
    const code = /(\d{6})/.exec(etat.mails[0].texte)![1];
    // « Connexion à la console » (c-equipe), en clair, le code dans le HTML comme dans le texte.
    expect(etat.mails[0].sujet).toBe(sujetDe("c-equipe"));
    expect(themeDe(etat.mails[0].html)).toBe("clair");
    expect(etat.mails[0].html).toContain(codeAffiche(code));
    const faux = code === "000000" ? "111111" : "000000";
    const r1 = await appel(cookie, { geste: "verifier", code: faux });
    expect(r1.status).toBe(400);
    expect(await r1.json()).toEqual({ erreur: TC.erreurCode });
    expect((await appel(cookie, { geste: "verifier", code })).status).toBe(204);
    expect(codeMailAttendu(await lireSession(cookie))).toBe(false);
    expect((await journal()).map((l) => [l.action, l.resultat, l.detail])).toEqual([
      ["compte.connexionRefusee", "refuse code", "{}"],
      ["compte.connexion", "ok", JSON.stringify({ moyen: TA.moyensConnexion.codeMail })],
    ]);

    // L'admin s'ouvre ; le code de la connexion ne vaut jamais preuve d'identité (api/admin/compte/preuve la donne) ; il ne
    // vaut plus une seconde fois, la session ne l'attend plus.
    const sansPreuve = await nom(cookie);
    expect(sansPreuve.status).toBe(403);
    expect(await sansPreuve.json()).toEqual({ erreur: T.preuveAttendue, preuve: true });
    expect((await lireSession(cookie))?.session).not.toHaveProperty("preuveLe", expect.any(Date));
    expect((await appel(cookie, { geste: "verifier", code })).status).toBe(409);
  });

  it("en attente du code : ni facteur fort, ni mot de passe, ni nom, ni l'espace d'un client", async () => {
    const id = await inscrire("chef@megga.test");
    await membre(etat.db, { utilisateur: id, role: "superadmin" });
    const cookie = await connecter("chef@megga.test");
    const geste = async (chemin: string, corps: unknown) => {
      const r = await auth.handler(new Request(`http://localhost/api/auth${chemin}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost", cookie },
        body: JSON.stringify(corps),
      }));
      return { statut: r.status, code: ((await r.json().catch(() => ({}))) as { code?: string }).code };
    };
    // Sinon, le mot de passe seul poserait l'application ou une clé, puis entrerait par elle sans code.
    for (const [chemin, corps] of [
      ["/two-factor/enable", { password: MDP }],
      ["/change-password", { currentPassword: MDP, newPassword: "un-autre-mot-de-passe" }],
      ["/update-user", { name: "Intrus" }],
      ["/revoke-other-sessions", {}],
    ] as const) expect(await geste(chemin, corps), chemin).toEqual({ statut: 403, code: CODE_MAIL_ATTENDU });
    const cle = await auth.handler(new Request("http://localhost/api/auth/passkey/generate-register-options", { headers: { origin: "http://localhost", cookie } }));
    expect([cle.status, ((await cle.json()) as { code?: string }).code]).toEqual([403, CODE_MAIL_ATTENDU]);
    expect(codeMailAttendu(await lireSession(cookie))).toBe(true);
    // Les routes de l'espace d'un client, comme celles de l'admin.
    await expect(accesAccueil(new Request("http://localhost/api/accueil/garage-essai", { headers: { cookie } }), "garage-essai")).rejects.toMatchObject({
      statut: 401,
      message: TA.codeMailAttendu,
    });
  });

  it("refuse un autre site, une session absente, et un compte qui n'est pas membre", async () => {
    const id = await inscrire("chef@megga.test");
    await membre(etat.db, { utilisateur: id, role: "superadmin" });
    const cookie = await connecter("chef@megga.test");
    expect((await appel(cookie, { geste: "envoyer" }, "https://ailleurs.example")).status).toBe(403);
    expect((await appel("", { geste: "envoyer" })).status).toBe(401);
    await inscrire("titulaire@exemple.fr");
    const autre = await connecter("titulaire@exemple.fr");
    expect(codeMailAttendu(await lireSession(autre))).toBe(false);
    expect((await appel(autre, { geste: "envoyer" })).status).toBe(409);
    expect(etat.mails).toEqual([]);
  });

  it("jamais après une clé d'accès, le code de l'application ou un code de secours ; un mot de passe changé garde ce que la session avait", async () => {
    const id = await inscrire("chef@megga.test");
    await membre(etat.db, { utilisateur: id, role: "superadmin" });
    const avant = optionsAuth(etat.db, { BETTER_AUTH_SECRET: SECRET }).databaseHooks!.session!.create!.before!;
    const creer = async (path: string, courante: unknown = null) =>
      (await avant({ userId: id, token: "t", expiresAt: new Date() } as never, { path, context: { session: courante }, headers: new Headers() } as never)) as { data: { codeAttendu?: boolean } };
    for (const fort of ["/passkey/verify-authentication", "/two-factor/verify-totp", "/two-factor/verify-backup-code"]) expect((await creer(fort)).data.codeAttendu, fort).toBeUndefined();
    expect((await creer("/sign-in/email")).data.codeAttendu).toBe(true);
    expect((await creer("/change-password", { session: { codeAttendu: false } })).data.codeAttendu).toBeUndefined();
    expect((await creer("/change-password", { session: { codeAttendu: true } })).data.codeAttendu).toBe(true);
  });

  it("un membre qui a rejoint sans prouver son adresse attend le code par tous les chemins, jusqu'au bon code", async () => {
    const id = await inscrire("nouveau@megga.test");
    await membre(etat.db, { utilisateur: id, role: "superadmin" });
    // Comme l'acceptation d'une invitation le pose (lib/admin/invitations.ts).
    await etat.db.ecrire("INSERT INTO admin_adresse_a_prouver (utilisateur, depuis) VALUES (?, ?)", id, new Date().toISOString());
    const avant = optionsAuth(etat.db, { BETTER_AUTH_SECRET: SECRET }).databaseHooks!.session!.create!.before!;
    const creer = async (path: string) =>
      (await avant({ userId: id, token: "t", expiresAt: new Date() } as never, { path, context: { session: null }, headers: new Headers() } as never)) as { data: { codeAttendu?: boolean } };
    // Une clé d'accès ou une application, qu'il a pu poser lui-même avant de rejoindre, ne l'en dispensent pas.
    for (const chemin of ["/passkey/verify-authentication", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/sign-in/email"])
      expect((await creer(chemin)).data.codeAttendu, chemin).toBe(true);
    // La table fait foi même pour une session qui ne porte pas la marque : l'admin refuse, la page mène au code, et le
    // code se demande depuis cette session.
    const cookie = await connecter("nouveau@megga.test");
    const jeton = (await lireSession(cookie))!.session.token;
    await etat.db.ecrire('UPDATE session SET "codeAttendu" = ? WHERE token = ?', false, jeton);
    expect(codeMailAttendu(await lireSession(cookie))).toBe(false);
    const refus = await nom(cookie);
    expect([refus.status, await refus.json()]).toEqual([401, { erreur: TA.codeMailAttendu }]);
    etat.courante = await lireSession(cookie);
    await expect(gardePage()).rejects.toThrow(`redirect:${PAGE_CODE_MAIL}`);
    // Le bon code, donné une fois : l'adresse est prouvée, et un facteur fort ouvre ensuite sans code, comme pour tout membre.
    expect((await appel(cookie, { geste: "envoyer" })).status).toBe(204);
    const code = /(\d{6})/.exec(etat.mails.at(-1)!.texte)![1];
    expect((await appel(cookie, { geste: "verifier", code: code === "000000" ? "111111" : "000000" })).status).toBe(400);
    expect(await adresseAProuver(etat.db, id)).toBe(true);
    expect((await appel(cookie, { geste: "verifier", code })).status).toBe(204);
    expect(await adresseAProuver(etat.db, id)).toBe(false);
    expect((await nom(cookie)).status).not.toBe(401);
    expect((await creer("/passkey/verify-authentication")).data.codeAttendu).toBeUndefined();
    expect((await creer("/sign-in/email")).data.codeAttendu).toBe(true);
  });

  it("un client de l'admin (externe) n'en reçoit pas : sa connexion se note comme avant", async () => {
    const id = await inscrire("client@exemple.fr");
    await membre(etat.db, { utilisateur: id, role: "administration", externe: true, perimetre: ["garage-essai"] });
    const cookie = await connecter("client@exemple.fr");
    expect(codeMailAttendu(await lireSession(cookie))).toBe(false);
    expect((await journal()).map((l) => [l.action, l.detail])).toEqual([["compte.connexion", JSON.stringify({ moyen: TA.moyensConnexion.motDePasse })]]);
  });
});
