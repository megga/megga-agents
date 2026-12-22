import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as demanderCode } from "@/app/api/clone/code/route";
import { POST as ouvrir } from "@/app/api/clone/inscription/compte/route";
import { VERSIONS } from "@/lib/accords";
import { optionsAuth } from "@/lib/auth";
import { ENTETE_CLONE, jetonInscriptionClone, lier, prenomAPart } from "@/lib/clone";
import { nouveauCode } from "@/lib/clone-code";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { ouvertureDuClone } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";

// Le client d'une entreprise ouvre son clone depuis son compte connecté (api/clone/inscription/compte) : la règle d'ouverture,
// chaque refus, la naissance, et le compte de l'entreprise intact quoi qu'il arrive. La porte est simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const BASE = "http://localhost:3000";
type Auth = ReturnType<typeof betterAuth>;
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, session: null as unknown }));
const courriels = vi.hoisted(() => [] as { a: string; id: string; code?: string }[]);
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  auth: () => etat.auth,
  session: async () => etat.session,
  sessionDe: (r: Request) => (etat.auth as Auth).api.getSession({ headers: r.headers }),
}));
vi.mock("@/lib/courriel-modele", async (original) => ({
  ...(await original<typeof import("@/lib/courriel-modele")>()),
  envoyerCourriel: async (a: string, d: { id: string; code?: string }) => void courriels.push({ a, ...d }),
}));

const porte = {
  statut: 201,
  erreur: "panne",
  deja: false,
  parrainage: undefined as string | undefined,
  /** Ce qui se passe ailleurs pendant la naissance. */
  pendant: null as (() => Promise<unknown>) | null,
  appels: [] as { chemin: string; corps: Record<string, unknown> }[],
};
const chemins = () => porte.appels.map((a) => a.chemin);

beforeEach(async () => {
  Object.assign(porte, { statut: 201, erreur: "panne", deja: false, parrainage: undefined, pendant: null });
  porte.appels.length = 0;
  courriels.length = 0;
  for (const [k, v] of Object.entries({
    CONSOLE_INSCRIPTION: "invitation",
    BETTER_AUTH_SECRET: SECRET,
    CLONE_URL: "http://porte.test",
    CLONE_JETON: "jeton-de-la-console-des-essais-32-caracteres-au-moins",
    ATELIER_URL: "http://atelier.test",
    ATELIER_JETON: "jeton-megga",
  }))
    vi.stubEnv(k, v);
  const nes = new Set<string>();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname;
    const corps = JSON.parse(String(init.body)) as Record<string, unknown>;
    porte.appels.push({ chemin, corps });
    if (chemin !== "/interne/titulaires") {
      nes.clear();
      return Response.json({ efface: true });
    }
    await porte.pendant?.();
    if (porte.statut !== 201) return Response.json({ erreur: porte.erreur }, { status: porte.statut });
    // Comme la porte : un titulaire actif à cette adresse est rendu tel quel, sinon il naît.
    const deja = porte.deja || nes.has(String(corps.courriel));
    nes.add(String(corps.courriel));
    return Response.json({ titulaire: "t_essai", zone: "europe", ...(deja ? { deja: true } : {}), ...(porte.parrainage ? { parrainage: porte.parrainage } : {}) }, { status: deja ? 200 : 201 });
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  etat.session = null;
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "invitation", BETTER_AUTH_SECRET: SECRET }), secret: SECRET, baseURL: BASE });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Compte = { id: string; courriel: string; cookie: string };
const MOT_DE_PASSE = "un-bon-mot-de-passe";

/** Un compte à mot de passe, connecté, sa session prouvée depuis `preuve` minutes (null : jamais). */
async function compte(o: { courriel?: string; nom?: string; garantie?: boolean; preuve?: number | null } = {}): Promise<Compte> {
  const courriel = o.courriel ?? "lea@fleuriste.ch";
  const auth = etat.auth as Auth;
  const { user } = await auth.api.signUpEmail({
    body: { name: o.nom ?? "Léa Favre", email: courriel, password: MOT_DE_PASSE },
    headers: new Headers({ [ENTETE_CLONE]: jetonInscriptionClone({ BETTER_AUTH_SECRET: SECRET })! }),
  });
  await etat.db.ecrire('UPDATE "user" SET "emailVerified" = ? WHERE id = ?', o.garantie ?? true, user.id);
  await etat.db.ecrire('DELETE FROM session WHERE "userId" = ?', user.id);
  const r = await auth.api.signInEmail({ body: { email: courriel, password: MOT_DE_PASSE }, asResponse: true });
  const preuve = o.preuve === undefined ? 1 : o.preuve;
  if (preuve !== null) await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date(Date.now() - preuve * 60_000).toISOString(), user.id);
  return { id: user.id, courriel, cookie: r.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ") };
}
/** Le client d'une seule entreprise. */
async function client(o: Parameters<typeof compte>[0] = {}): Promise<Compte> {
  const c = await compte(o);
  await membre(etat.db, { utilisateur: c.id, role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
  return c;
}

const CORPS = { prenom: "Léa", pays: "CH", accordConditions: true, accordConfidentialite: true };
const envoyer = (c: Compte | null, corps: unknown = CORPS, o: { origine?: string | null; compte?: string | null } = {}) => {
  const entetes = new Headers({ "content-type": "application/json", cookie: c?.cookie ?? "" });
  if (o.origine !== null) entetes.set("origin", o.origine ?? BASE);
  const dit = o.compte === undefined ? c?.id : o.compte;
  if (dit) entetes.set(ENTETE_COMPTE, dit);
  return ouvrir(new Request(`${BASE}/api/clone/inscription/compte`, { method: "POST", headers: entetes, body: JSON.stringify(corps) }));
};
const lu = async (r: Response) => [r.status, await r.json()] as const;
const lienDe = (id: string) => etat.db.un<{ titulaire: string }>("SELECT titulaire FROM clone_compte WHERE utilisateur = ?", id);
const accordsDe = (id: string) => etat.db.tous("SELECT accord, version FROM compte_accord WHERE utilisateur = ? ORDER BY accord", id);

/** Le compte de l'entreprise : son nom, son adresse, son mot de passe, sa place, sa session. */
const photo = async (id: string) => ({
  user: await etat.db.un('SELECT * FROM "user" WHERE id = ?', id),
  account: await etat.db.tous('SELECT * FROM account WHERE "userId" = ?', id),
  membre: await etat.db.un("SELECT * FROM admin_membre WHERE utilisateur = ?", id),
  session: await etat.db.tous('SELECT * FROM session WHERE "userId" = ?', id),
});

describe("qui peut ouvrir son clone (ouvertureDuClone)", () => {
  const vue = async (c: Compte) => {
    etat.session = { user: await etat.db.un('SELECT * FROM "user" WHERE id = ?', c.id), session: {} };
    return ouvertureDuClone();
  };

  it("le client d'une seule entreprise, sans clone ; le prénom du nom, s'il est fait de lettres", async () => {
    expect(await ouvertureDuClone()).toBeNull(); // sans session
    const lea = await client();
    expect(await vue(lea)).toEqual({ utilisateur: lea.id, courriel: "lea@fleuriste.ch", prenom: "Léa", garantie: true });
    expect(await vue(await client({ courriel: "b@fleuriste.ch", nom: "24h Fleurs", garantie: false }))).toMatchObject({ prenom: "", garantie: false });
    await lier(etat.db, lea.id, { titulaire: "t_lea", zone: "europe" });
    expect(await vue(lea)).toBeNull();
  });

  it("une adresse que son fournisseur ne garantit pas n'est pas prouvée ; une autre adresse, prouvée depuis, l'est", async () => {
    const lea = await client();
    const noter = (adresse: string) =>
      etat.db.ecrire("INSERT INTO compte_fournisseur (utilisateur, fournisseur, adresse, garantie, lie_le) VALUES (?, 'microsoft', ?, 0, 'x') ON CONFLICT (utilisateur, fournisseur) DO UPDATE SET adresse = excluded.adresse", lea.id, adresse);
    await noter(lea.courriel);
    expect(await vue(lea)).toMatchObject({ garantie: false });
    await noter("ancienne@fleuriste.ch");
    expect(await vue(lea)).toMatchObject({ garantie: true });
  });
});

describe("les refus : rien ne naît, le compte ne change pas", () => {
  it("l'origine, la porte absente, la session, l'onglet d'un autre compte", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    expect((await envoyer(lea, CORPS, { origine: "https://ailleurs.test" })).status).toBe(403);
    expect((await envoyer(lea, CORPS, { origine: null })).status).toBe(403);
    expect((await envoyer(null)).status).toBe(401);
    expect((await envoyer(lea, CORPS, { compte: null })).status).toBe(401);
    expect((await envoyer(lea, CORPS, { compte: "u-autre" })).status).toBe(401);
    vi.stubEnv("CLONE_URL", "");
    expect(await lu(await envoyer(lea))).toEqual([503, { erreur: TC.erreurIndisponible }]);
    expect(porte.appels).toEqual([]);
    expect(await photo(lea.id)).toEqual(avant);
  });

  it("une session qui attend encore son code par e-mail", async () => {
    const lea = await client();
    await etat.db.ecrire('UPDATE session SET "codeAttendu" = ? WHERE "userId" = ?', true, lea.id);
    expect((await envoyer(lea)).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("l'équipe de MEGGA, plusieurs entreprises, un accès fini, aucune entreprise : 409, relu à chaque appel", async () => {
    const un = await compte({ courriel: "a@essai.ch" });
    // Sans entreprise.
    expect(await lu(await envoyer(un))).toEqual([409, { erreur: TC.erreurGenerale }]);
    // Des sessions sans code attendu : le refus vient de la règle d'ouverture.
    await membre(etat.db, { utilisateur: un.id, role: "administration", perimetre: ["fleuriste-geneve"] });
    expect((await envoyer(un)).status).toBe(409);
    await membre(etat.db, { utilisateur: un.id, role: "superadmin" });
    expect((await envoyer(un)).status).toBe(409);
    await membre(etat.db, { utilisateur: un.id, role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
    expect((await envoyer(un)).status).toBe(409);
    await membre(etat.db, { utilisateur: un.id, role: "administration", externe: true, perimetre: ["a-un"] });
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = '2026-01-01' WHERE utilisateur = ?", un.id);
    expect((await envoyer(un)).status).toBe(409);
    expect(porte.appels).toEqual([]);
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = NULL WHERE utilisateur = ?", un.id);
    expect((await envoyer(un)).status).toBe(201);
  });

  it("les champs et les deux accords", async () => {
    const lea = await client();
    for (const corps of [null, "x", { ...CORPS, prenom: "" }, { ...CORPS, prenom: "R2" }, { ...CORPS, pays: "XX" }, { ...CORPS, accordConditions: false }, { ...CORPS, accordConfidentialite: "oui" }])
      expect(await lu(await envoyer(lea, corps))).toEqual([400, { erreur: TC.erreurChamps }]);
    expect(porte.appels).toEqual([]);
  });

  it("sans preuve d'identité de moins de 10 minutes : 403 preuve, et le code n'est pas dépensé ; l'authentification forte vaut", async () => {
    const lea = await client({ garantie: false, preuve: null });
    const code = await nouveauCode(etat.db, lea.courriel);
    expect(await lu(await envoyer(lea, { ...CORPS, code }))).toEqual([403, { erreur: T.preuveAttendue, preuve: true }]);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', new Date(Date.now() - 11 * 60_000).toISOString());
    expect((await envoyer(lea, { ...CORPS, code })).status).toBe(403);
    expect(porte.appels).toEqual([]);
    await etat.db.ecrire('UPDATE session SET "forteLe" = ?', new Date(Date.now() - 60_000).toISOString());
    expect((await envoyer(lea, { ...CORPS, code })).status).toBe(201);
  });

  it("la porte refuse : 409, inscriptions fermées, 429, panne", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    for (const [statut, erreur, attendu, texte] of [
      [409, "Un compte existe déjà pour ce courriel.", 409, TC.erreurDejaInscrit],
      [403, "pays non ouvert", 403, TC.inscriptionFermee],
      [403, "bloqué par le pare-feu", 503, TC.erreurGenerale],
      [429, "trop", 429, TC.erreurGenerale],
      [503, "panne", 503, TC.erreurGenerale],
    ] as const) {
      Object.assign(porte, { statut, erreur });
      expect(await lu(await envoyer(lea))).toEqual([attendu, { erreur: texte }]);
    }
    expect(new Set(chemins())).toEqual(new Set(["/interne/titulaires"]));
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(await photo(lea.id)).toEqual(avant);
  });
});

describe("la naissance", () => {
  it("le clone lié, les deux accords, le prénom à la porte et gardé avec le lien ; le compte de l'entreprise inchangé", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    expect(await lu(await envoyer(lea, { ...CORPS, prenom: "Lé", courriel: "autre@essai.ch" }))).toEqual([201, { suite: "/clone/securite/premiere" }]);
    expect(porte.appels).toEqual([{ chemin: "/interne/titulaires", corps: { courriel: "lea@fleuriste.ch", prenom: "Lé", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } } }]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
    expect(await prenomAPart(etat.db, lea.id)).toBe("Lé");
    expect(await accordsDe(lea.id)).toEqual([
      { accord: "conditions", version: VERSIONS.conditions },
      { accord: "confidentialite", version: VERSIONS.confidentialite },
    ]);
    expect(await photo(lea.id)).toEqual(avant);
    // Rejoué : le compte a déjà son clone, rien ne repart.
    expect(await lu(await envoyer(lea, null))).toEqual([200, { suite: "/clone" }]);
    expect(porte.appels).toHaveLength(1);
  });

  it("une adresse pas prouvée : le code reçu à l'adresse du compte, jamais celui d'une autre", async () => {
    const lea = await client({ garantie: false });
    expect(await lu(await envoyer(lea))).toEqual([400, { erreur: TC.erreurCode }]);
    const autre = await nouveauCode(etat.db, "autre@essai.ch");
    expect((await envoyer(lea, { ...CORPS, courriel: "autre@essai.ch", code: autre })).status).toBe(400);
    expect(porte.appels).toEqual([]);
    // La route du code accepte l'adresse d'un compte existant.
    const r = await demanderCode(new Request(`${BASE}/api/clone/code`, { method: "POST", headers: { origin: BASE, "content-type": "application/json" }, body: JSON.stringify({ courriel: lea.courriel }) }));
    expect(r.status).toBe(204);
    expect(courriels).toMatchObject([{ a: "lea@fleuriste.ch", id: "c-inscription" }]);
    const code = courriels[0].code;
    // La porte en panne rend le code ; fermée, non.
    porte.statut = 503;
    expect((await envoyer(lea, { ...CORPS, code })).status).toBe(503);
    porte.statut = 201;
    expect((await envoyer(lea, { ...CORPS, code })).status).toBe(201);
    const bob = await client({ courriel: "bob@fleuriste.ch", garantie: false });
    const deux = await nouveauCode(etat.db, bob.courriel);
    Object.assign(porte, { statut: 403, erreur: "places gratuites prises" });
    expect((await envoyer(bob, { ...CORPS, code: deux })).status).toBe(403);
    porte.statut = 201;
    expect((await envoyer(bob, { ...CORPS, code: deux })).status).toBe(400);
  });

  it("le code de parrainage : bien formé, il part ; ignoré ou mal formé, l'écran suivant le dit", async () => {
    const lea = await client();
    expect((await lu(await envoyer(lea, { ...CORPS, parrain: "???" })))[1]).toEqual({ suite: "/clone/securite/premiere?parrainage=ignore" });
    expect(porte.appels[0].corps).not.toHaveProperty("parrain");
  });
});

describe("un titulaire déjà là à cette adresse (deja)", () => {
  it("sans aucun compte : il est lié", async () => {
    const lea = await client();
    porte.deja = true;
    expect((await envoyer(lea)).status).toBe(201);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
  });

  it("celui d'un autre compte : 409, jamais lié ni effacé", async () => {
    const lea = await client();
    const autre = await compte({ courriel: "autre@essai.ch" });
    await lier(etat.db, autre.id, { titulaire: "t_essai", zone: "europe" });
    porte.deja = true;
    expect(await lu(await envoyer(lea))).toEqual([409, { erreur: TC.erreurDejaInscrit }]);
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(await accordsDe(lea.id)).toEqual([]);
    expect(await lienDe(autre.id)).toEqual({ titulaire: "t_essai" });
    expect(chemins()).toEqual(["/interne/titulaires"]);
  });
});

describe("le lien qui échoue", () => {
  /** Les accords ne s'écrivent plus : le lien, écrit juste avant dans la même transaction, tombe avec eux. */
  const casser = () => etat.db.executer("CREATE TRIGGER panne BEFORE INSERT ON compte_accord BEGIN SELECT RAISE(ABORT, 'panne'); END");

  it("le titulaire né de cet appel est effacé à la porte ; le compte reste entier, et l'ouverture se refait", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    await casser();
    expect(await lu(await envoyer(lea))).toEqual([500, { erreur: TC.erreurGenerale }]);
    expect(porte.appels.at(-1)).toEqual({ chemin: "/interne/effacer", corps: { titulaire: "t_essai" } });
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(await photo(lea.id)).toEqual(avant);
    await etat.db.executer("DROP TRIGGER panne");
    expect((await envoyer(lea)).status).toBe(201);
  });

  it("un titulaire qui existait déjà n'est pas effacé", async () => {
    const lea = await client();
    porte.deja = true;
    await casser();
    expect((await envoyer(lea)).status).toBe(500);
    expect(chemins()).toEqual(["/interne/titulaires"]);
  });

  it("le compte supprimé pendant la naissance : aucun lien vers lui, le titulaire effacé", async () => {
    const lea = await client();
    porte.pendant = async () => {
      await etat.db.ecrire('DELETE FROM session WHERE "userId" = ?', lea.id);
      await etat.db.ecrire('DELETE FROM account WHERE "userId" = ?', lea.id);
      await etat.db.ecrire('DELETE FROM "user" WHERE id = ?', lea.id);
    };
    expect((await envoyer(lea)).status).toBe(500);
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(chemins()).toEqual(["/interne/titulaires", "/interne/effacer"]);
  });
});

describe("deux appels en même temps", () => {
  it("une seule naissance, un seul code dépensé ; le second trouve le clone du premier, rien n'est effacé", async () => {
    const lea = await client({ garantie: false });
    const code = await nouveauCode(etat.db, lea.courriel);
    porte.pendant = () => new Promise((r) => setTimeout(r, 30));
    const r = await Promise.all([envoyer(lea, { ...CORPS, code }), envoyer(lea, { ...CORPS, code })]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 201]);
    expect(chemins()).toEqual(["/interne/titulaires"]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
  });

  it("le premier échoue : le second repart à neuf, son titulaire reste lié", async () => {
    const lea = await client();
    await etat.db.executer("CREATE TRIGGER panne BEFORE INSERT ON compte_accord BEGIN SELECT RAISE(ABORT, 'panne'); END");
    let naissances = 0;
    porte.pendant = async () => {
      if (++naissances === 2) await etat.db.executer("DROP TRIGGER panne");
    };
    const r = await Promise.all([envoyer(lea), envoyer(lea)]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 500]);
    // L'effacement du premier est fini avant la naissance du second.
    expect(chemins()).toEqual(["/interne/titulaires", "/interne/effacer", "/interne/titulaires"]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
  });

  it("le lien écrit par ailleurs pendant la naissance : le titulaire n'est jamais effacé", async () => {
    const lea = await client();
    porte.pendant = () => lier(etat.db, lea.id, { titulaire: "t_essai", zone: "europe" });
    expect(await lu(await envoyer(lea))).toEqual([200, { suite: "/clone" }]);
    expect(chemins()).toEqual(["/interne/titulaires"]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
  });
});
