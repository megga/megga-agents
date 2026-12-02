import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as appareils } from "@/app/api/clone/activite/route";
import { POST as adresse } from "@/app/api/clone/adresse/route";
import { POST as codesSecours } from "@/app/api/clone/codes-secours/route";
import { POST as comptesLies } from "@/app/api/clone/comptes-lies/route";
import { POST as effacer } from "@/app/api/clone/effacer/route";
import { POST as exporter } from "@/app/api/clone/export/route";
import { DELETE as abandonnerInscription, POST as finirInscription } from "@/app/api/clone/inscription/fournisseur/route";
import { POST as motDePasse } from "@/app/api/clone/mot-de-passe/route";
import { POST as nom } from "@/app/api/clone/nom/route";
import { GET as facteurs, POST as preuve } from "@/app/api/clone/preuve/route";
import { optionsAuth } from "@/lib/auth";
import { oublierSessions } from "@/lib/clone";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { sessionDuCompte } from "@/lib/clone-session";
import type { Base } from "@/lib/donnees/base";
import { AUTRE_COMPTE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { baseEssai } from "./admin/aides";

// Le compte de l'onglet sur les routes du compte (components/clone/compte-onglet.ts ; lib/clone-session.ts, sessionDuCompte).
// Un navigateur n'a qu'un cookie pour tous ses onglets : Ondine est ouverte dans un onglet, Camille se connecte dans un autre,
// et le cookie devient le sien. Ce que l'onglet d'Ondine demande, avec son en-tête, n'atteint jamais le compte de Camille : la
// route répond comme sans session (401), et rien ne part, ni à la porte, ni par courriel, ni dans la base. Le même geste avec
// l'en-tête de Camille passe : la garde seule l'arrêtait. Sans en-tête, rien ne change. La porte et les courriels sont simulés.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
type A = ReturnType<typeof betterAuth>;
type Courriel = { a: string; sujet: string; texte: string; html: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, courriels: [] as Courriel[] }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const o = await original<typeof import("@/lib/auth")>();
  return { ...o, auth: () => etat.auth, sessionDe: (r: Request) => (etat.auth as A).api.getSession({ headers: r.headers }) };
});
vi.mock("@/lib/courriel", async (original) => ({
  ...(await original<typeof import("@/lib/courriel")>()),
  envoyer: async (m: Courriel) => void etat.courriels.push(m),
}));

/** Les chemins appelés à la porte, dans l'ordre. */
const porte: string[] = [];
type Compte = { cookie: string; id: string; courriel: string };
let ondine: Compte;
let camille: Compte;

beforeEach(async () => {
  oublierSessions();
  porte.length = 0;
  etat.courriels.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const chemin = new URL(url).pathname;
      porte.push(chemin);
      if (chemin === "/interne/session") return Response.json({ jeton: "jeton-court" });
      if (chemin === "/interne/effacer") return Response.json({ efface: true });
      if (chemin === "/interne/courriel") return Response.json({ change: true });
      if (chemin === "/export") return Response.json({ portrait: { faits: ["aime le thé"] } });
      return Response.json({ ok: true, revoque: true });
    }),
  );
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
  ondine = await inscrire("Ondine", "ondine@exemple.fr", "t1");
  // Camille se connecte ensuite, dans le même navigateur : son cookie remplace celui d'Ondine pour tous les onglets.
  camille = await inscrire("Camille", "camille@exemple.fr", "t2");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Route = (o: { body?: unknown; headers?: Headers; asResponse?: boolean }) => Promise<Record<string, unknown> & Response>;
const api = () => (etat.auth as A).api as unknown as Record<string, Route> & Pick<A["api"], "getSession">;
const cookieDe = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");

/** Un compte de clone, lié à son titulaire : son cookie, son identifiant, son adresse. */
async function inscrire(prenom: string, courriel: string, titulaire: string): Promise<Compte> {
  const r = await api().signUpEmail({ body: { name: prenom, email: courriel, password: MOT_DE_PASSE }, asResponse: true });
  const id = ((await r.json()) as { user: { id: string } }).user.id;
  await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", id, titulaire);
  return { cookie: cookieDe(r), id, courriel };
}

/**
 * Une requête du navigateur, avec le cookie de Camille : `compte`, l'en-tête que l'onglet porte (celui d'Ondine pour l'onglet
 * resté sur elle) ; null, aucun en-tête. Sans corps, une lecture (GET).
 */
const requete = (chemin: string, compte: string | null, corps?: unknown, cookie = camille.cookie) =>
  new Request(`http://localhost${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { origin: "http://localhost", cookie, "content-type": "application/json", ...(compte === null ? {} : { [ENTETE_COMPTE]: compte }) },
    ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
  });

/** La session de Camille vient d'être prouvée de toutes les façons : sans la garde, rien ne retiendrait le geste. */
const prouverCamille = () => {
  const maintenant = new Date().toISOString();
  return etat.db.ecrire('UPDATE session SET "preuveLe" = ?, "forteLe" = ?, "courrielLe" = ? WHERE "userId" = ?', maintenant, maintenant, maintenant, camille.id);
};
const existe = async (c: Compte) => !!(await etat.db.un('SELECT id FROM "user" WHERE id = ?', c.id));
const vivante = async (cookie: string) => !!(await api().getSession({ headers: new Headers({ cookie }) }));
const marquesDe = (c: Compte) => etat.db.un<{ courrielLe: unknown; echecsPreuve: unknown }>('SELECT "courrielLe", "echecsPreuve" FROM session WHERE "userId" = ?', c.id);

/** Le refus de l'onglet resté sur un autre compte : 401, comme sans session, et le texte de toujours. */
async function refuse(r: Response): Promise<void> {
  expect(r.status).toBe(401);
  expect(await r.json()).toEqual({ erreur: TC.erreurGenerale });
}

describe("sessionDuCompte : la garde de titulaireDe", () => {
  it("rend la session sans en-tête ou pour son compte, null pour un autre compte ou sans session", async () => {
    expect((await sessionDuCompte(requete("/api/clone/preuve", null)))?.user.id).toBe(camille.id);
    expect((await sessionDuCompte(requete("/api/clone/preuve", camille.id)))?.user.id).toBe(camille.id);
    expect(await sessionDuCompte(requete("/api/clone/preuve", ondine.id))).toBeNull();
    expect(await sessionDuCompte(requete("/api/clone/preuve", "", undefined))).toBeNull();
    expect(await sessionDuCompte(requete("/api/clone/preuve", ondine.id, undefined, ""))).toBeNull();
  });
});

describe("l'onglet resté sur Ondine n'agit jamais sur le compte de Camille", () => {
  it("Supprimer mon compte : Camille reste, la porte n'est pas appelée ; avec son en-tête, son compte part", async () => {
    await prouverCamille();
    await refuse(await effacer(requete("/api/clone/effacer", ondine.id, { raison: "cher", precisions: "" })));
    expect(await existe(camille)).toBe(true);
    expect(await existe(ondine)).toBe(true);
    expect(porte).toEqual([]);
    expect((await effacer(requete("/api/clone/effacer", camille.id, { raison: "cher", precisions: "" }))).status).toBe(204);
    expect(await existe(camille)).toBe(false);
    expect(await existe(ondine)).toBe(true);
    expect(porte).toContain("/interne/effacer");
  });

  it("Télécharger mes données : rien ne sort de la porte ; avec son en-tête, l'export de Camille", async () => {
    await prouverCamille();
    await refuse(await exporter(requete("/api/clone/export", ondine.id, {})));
    expect(porte).toEqual([]);
    const r = await exporter(requete("/api/clone/export", camille.id, {}));
    expect(r.status).toBe(200);
    // Avec les accords que garde la console (aucun : ce compte d'essai n'est pas passé par l'inscription).
    expect(await r.json()).toEqual({ portrait: { faits: ["aime le thé"] }, accords: [] });
  });

  it("le mot de passe : celui de Camille ne change pas ; avec son en-tête, il change", async () => {
    await prouverCamille();
    const corps = { actuel: MOT_DE_PASSE, nouveau: "un-autre-mot-de-passe", autres: false };
    await refuse(await motDePasse(requete("/api/clone/mot-de-passe", ondine.id, corps)));
    // Le premier mot de passe d'un compte né d'un fournisseur non plus.
    await refuse(await motDePasse(requete("/api/clone/mot-de-passe", ondine.id, { creer: true, nouveau: "un-autre-mot-de-passe" })));
    expect(porte).toEqual([]);
    expect(await api().signInEmail({ body: { email: camille.courriel, password: MOT_DE_PASSE } })).toBeTruthy();
    expect((await motDePasse(requete("/api/clone/mot-de-passe", camille.id, corps))).status).toBe(204);
    expect(await api().signInEmail({ body: { email: camille.courriel, password: "un-autre-mot-de-passe" } })).toBeTruthy();
  });

  it("le prénom : celui de Camille ne change ni dans le compte ni à la porte ; avec son en-tête, il change", async () => {
    await prouverCamille();
    await refuse(await nom(requete("/api/clone/nom", ondine.id, { prenom: "Rose" })));
    expect(await etat.db.un('SELECT name FROM "user" WHERE id = ?', camille.id)).toEqual({ name: "Camille" });
    expect(porte).toEqual([]);
    expect((await nom(requete("/api/clone/nom", camille.id, { prenom: "Rose" }))).status).toBe(204);
    expect(await etat.db.un('SELECT name FROM "user" WHERE id = ?', camille.id)).toEqual({ name: "Rose" });
    expect(porte).toContain("/interne/prenom");
  });

  it("les codes de secours : ni lus ni renouvelés ; avec son en-tête, la route répond pour Camille", async () => {
    await prouverCamille();
    await refuse(await codesSecours(requete("/api/clone/codes-secours", ondine.id, {})));
    await refuse(await codesSecours(requete("/api/clone/codes-secours", ondine.id, { geste: "renouveler" })));
    expect(porte).toEqual([]);
    // Camille n'a pas la double authentification : la route le dit, à elle.
    const r = await codesSecours(requete("/api/clone/codes-secours", camille.id, {}));
    expect([r.status, await r.json()]).toEqual([409, { erreur: TC.secoursSansDouble }]);
  });

  it("changer le courriel : aucun code ne part à l'adresse de Camille ; avec son en-tête, le premier part", async () => {
    await refuse(await adresse(requete("/api/clone/adresse", ondine.id, { geste: "actuelle" })));
    expect(etat.courriels).toEqual([]);
    expect((await adresse(requete("/api/clone/adresse", camille.id, { geste: "actuelle" }))).status).toBe(204);
    expect(etat.courriels.map((m) => m.a)).toEqual([camille.courriel]);
  });

  it("la preuve par courriel : ni facteurs, ni code envoyé à Camille, ni code vérifié, ni échec compté contre sa session", async () => {
    // Les facteurs : la fenêtre de l'onglet d'Ondine ne s'ouvre jamais sur ceux de Camille.
    await refuse(await facteurs(requete("/api/clone/preuve", ondine.id)));
    const lus = await facteurs(requete("/api/clone/preuve", camille.id));
    expect([lus.status, await lus.json()]).toEqual([200, { facteurs: { cle: false, code: false } }]);
    // L'envoi : rien ne part à l'adresse de Camille depuis l'onglet d'Ondine.
    await refuse(await preuve(requete("/api/clone/preuve", ondine.id, { geste: "envoyer" })));
    expect(etat.courriels).toEqual([]);
    const envoi = await preuve(requete("/api/clone/preuve", camille.id, { geste: "envoyer" }));
    expect([envoi.status, await envoi.json()]).toEqual([200, { courriel: camille.courriel }]);
    const code = etat.courriels.at(-1)!.texte.match(/\d{6}/)![0];
    // La vérification : le bon code, donné dans l'onglet d'Ondine, ne prouve pas la session de Camille ; cinq mauvais codes ne
    // la ferment pas.
    await refuse(await preuve(requete("/api/clone/preuve", ondine.id, { geste: "verifier", code })));
    for (let i = 0; i < 5; i++) await refuse(await preuve(requete("/api/clone/preuve", ondine.id, { geste: "verifier", code: "000000" })));
    expect(await vivante(camille.cookie)).toBe(true);
    expect(await marquesDe(camille)).toMatchObject({ courrielLe: null });
    expect(Number((await marquesDe(camille))?.echecsPreuve) || 0).toBe(0);
    expect(porte).toEqual([]);
    expect((await preuve(requete("/api/clone/preuve", camille.id, { geste: "verifier", code }))).status).toBe(204);
    expect((await marquesDe(camille))?.courrielLe).not.toBeNull();
  });

  it("les appareils : les autres sessions de Camille restent ouvertes ; avec son en-tête, elles se ferment", async () => {
    // Camille connectée aussi sur un autre appareil.
    const ailleurs = cookieDe(await api().signInEmail({ body: { email: camille.courriel, password: MOT_DE_PASSE }, asResponse: true }));
    // Cette connexion se note à l'activité : seul ce qui suit compte.
    porte.length = 0;
    await refuse(await appareils(requete("/api/clone/activite", ondine.id, { geste: "deconnecter-autres" })));
    expect(await vivante(ailleurs)).toBe(true);
    expect(porte).toEqual([]);
    expect((await appareils(requete("/api/clone/activite", camille.id, { geste: "deconnecter-autres" }))).status).toBe(204);
    expect(await vivante(ailleurs)).toBe(false);
    expect(await vivante(camille.cookie)).toBe(true);
  });

  it("les comptes liés : Google reste lié à Camille ; avec son en-tête, il se délie", async () => {
    const maintenant = new Date().toISOString();
    await etat.db.ecrire(
      'INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
      "google-camille",
      "sub-google-camille",
      "google",
      camille.id,
      maintenant,
      maintenant,
    );
    await prouverCamille();
    await refuse(await comptesLies(requete("/api/clone/comptes-lies", ondine.id, { geste: "delier", fournisseur: "google" })));
    expect(await etat.db.un("SELECT id FROM account WHERE id = ?", "google-camille")).toBeTruthy();
    expect(porte).toEqual([]);
    expect((await comptesLies(requete("/api/clone/comptes-lies", camille.id, { geste: "delier", fournisseur: "google" }))).status).toBe(204);
    expect(await etat.db.un("SELECT id FROM account WHERE id = ?", "google-camille")).toBeFalsy();
  });

  it("« Presque fini » : l'onglet resté sur un autre compte ne finit ni n'efface celui de la session", async () => {
    // Camille a son clone : sans la garde, finir répondrait 200 (vers /clone) et effacer 409 ; avec, comme sans session.
    await refuse(await finirInscription(requete("/api/clone/inscription/fournisseur", ondine.id, { prenom: "Ondine" })));
    const efface = await abandonnerInscription(
      new Request("http://localhost/api/clone/inscription/fournisseur", { method: "DELETE", headers: { origin: "http://localhost", cookie: camille.cookie, [ENTETE_COMPTE]: ondine.id } }),
    );
    expect(efface.status).toBe(204);
    expect(await existe(camille)).toBe(true);
    expect(await vivante(camille.cookie)).toBe(true);
    expect(await (await finirInscription(requete("/api/clone/inscription/fournisseur", camille.id, { prenom: "Camille" }))).json()).toEqual({ suite: "/clone" });
  });

  it("sans en-tête (un écran d'avant), les routes du compte servent la session, comme avant", async () => {
    const r = await facteurs(requete("/api/clone/preuve", null));
    expect([r.status, await r.json()]).toEqual([200, { facteurs: { cle: false, code: false } }]);
    await prouverCamille();
    expect((await exporter(requete("/api/clone/export", null, {}))).status).toBe(200);
  });
});

describe("chez Better Auth aussi (lib/auth.ts, CHEMINS_DU_COMPTE), l'onglet resté sur Ondine ne touche jamais au compte de Camille", () => {
  /** Un appel du navigateur à Better Auth : le cookie de Camille, et l'en-tête de l'onglet (null : aucun). */
  const entetes = (compte: string | null) => new Headers({ cookie: camille.cookie, ...(compte === null ? {} : { [ENTETE_COMPTE]: compte }) });
  /** Le refus : comme sans session, avec son code, que le logiciel dit « Session expirée » (lib/auth-client.ts). */
  const refus = { body: { code: AUTRE_COMPTE, message: TC.erreurGenerale } };

  it("les clés d'accès : ni posée, ni lue, ni retirée, ni renommée ; avec l'en-tête de Camille, sa clé se prépare", async () => {
    await prouverCamille();
    // La clé d'Ondine, que son onglet montre.
    const maintenant = new Date().toISOString();
    await etat.db.ecrire(
      'INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      "cle-ondine",
      "Safari sur iOS",
      "cle-publique",
      ondine.id,
      "credential-ondine",
      0,
      "multiDevice",
      true,
      maintenant,
    );
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    // Le pas qui pose vraiment la clé.
    await expect(api().verifyPasskeyRegistration({ body: { response: {} }, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().listPasskeys({ headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().updatePasskey({ body: { id: "cle-ondine", name: "Autre" }, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().deletePasskey({ body: { id: "cle-ondine" }, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    expect(await etat.db.un("SELECT name FROM passkey WHERE id = ?", "cle-ondine")).toEqual({ name: "Safari sur iOS" });
    expect(await etat.db.un('SELECT id FROM passkey WHERE "userId" = ?', camille.id)).toBeFalsy();
    expect(await api().generatePasskeyRegistrationOptions({ headers: entetes(camille.id) })).toMatchObject({ challenge: expect.any(String) });
    expect(await api().listPasskeys({ headers: entetes(camille.id) })).toEqual([]);
  });

  it("la double authentification : ni posée, ni un code compté contre la session de Camille ; avec son en-tête, elle se pose", async () => {
    await prouverCamille();
    await expect(api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().disableTwoFactor({ body: {}, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    for (let i = 0; i < 5; i++) await expect(api().verifyTOTP({ body: { code: "000000" }, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().verifyBackupCode({ body: { code: "aaaaa-bbbbb" }, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    expect(await etat.db.un('SELECT id FROM "twoFactor" WHERE "userId" = ?', camille.id)).toBeFalsy();
    expect(await vivante(camille.cookie)).toBe(true);
    expect(Number((await marquesDe(camille))?.echecsPreuve) || 0).toBe(0);
    expect(await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(camille.id) })).toMatchObject({ totpURI: expect.any(String) });
  });

  it("le mot de passe et les sessions de Camille ne changent pas ; avec son en-tête, ses autres sessions se ferment", async () => {
    await prouverCamille();
    const ailleurs = cookieDe(await api().signInEmail({ body: { email: camille.courriel, password: MOT_DE_PASSE }, asResponse: true }));
    const corps = { currentPassword: MOT_DE_PASSE, newPassword: "un-autre-mot-de-passe" };
    await expect(api().changePassword({ body: corps, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().listSessions({ headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().revokeOtherSessions({ headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    expect(await vivante(ailleurs)).toBe(true);
    expect(await api().signInEmail({ body: { email: camille.courriel, password: MOT_DE_PASSE } })).toBeTruthy();
    await api().revokeOtherSessions({ headers: entetes(camille.id) });
    expect(await vivante(ailleurs)).toBe(false);
    expect(await vivante(camille.cookie)).toBe(true);
  });

  it("la preuve par clé : refusée pour un autre compte sous la session ; sans session, la clé connecte, rien d'autre ne passe", async () => {
    await expect(api().generatePasskeyAuthenticationOptions({ headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    await expect(api().verifyPasskeyAuthentication({ body: { response: {} }, headers: entetes(ondine.id) })).rejects.toMatchObject(refus);
    expect(await api().generatePasskeyAuthenticationOptions({ headers: entetes(camille.id) })).toMatchObject({ challenge: expect.any(String) });
    // Sans session (fermée, ou illisible), l'en-tête suffit à refuser : jamais une session relue plus loin, ni le témoin d'une
    // connexion en cours d'un autre compte (un code de la double authentification). La clé d'accès, elle, connecte.
    const sansSession = new Headers({ [ENTETE_COMPTE]: ondine.id });
    await expect(api().verifyTOTP({ body: { code: "000000" }, headers: sansSession })).rejects.toMatchObject(refus);
    await expect(api().listSessions({ headers: sansSession })).rejects.toMatchObject(refus);
    expect(await api().generatePasskeyAuthenticationOptions({ headers: sansSession })).toMatchObject({ challenge: expect.any(String) });
    // La vérification de la clé aussi : la garde la laisse passer, et elle échoue plus loin, pour une autre raison.
    await expect(api().verifyPasskeyAuthentication({ body: { response: {} }, headers: sansSession })).rejects.not.toMatchObject(refus);
  });

  it("la vérification du mot de passe n'est jamais servie : elle contournerait les 5 essais par heure", async () => {
    const r = await (etat.auth as A).handler(
      new Request("http://localhost/api/auth/verify-password", {
        method: "POST",
        headers: { origin: "http://localhost", cookie: camille.cookie, "content-type": "application/json" },
        body: JSON.stringify({ password: MOT_DE_PASSE }),
      }),
    );
    expect(r.status).toBe(404);
  });

  it("la lecture de la session reste ouverte, et sans en-tête, tout se passe comme avant", async () => {
    expect((await api().getSession({ headers: entetes(ondine.id) }))?.user.id).toBe(camille.id);
    expect(await api().listSessions({ headers: entetes(null) })).toHaveLength(1);
    expect(await api().listSessions({ headers: entetes(camille.id) })).toHaveLength(1);
  });
});
