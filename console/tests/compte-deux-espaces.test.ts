import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as changerMotDePasse } from "@/app/api/admin/compte/mot-de-passe/route";
import { DELETE as retirerPhoto, PUT as poserPhoto } from "@/app/api/admin/compte/photo/route";
import { POST as prouver } from "@/app/api/admin/compte/preuve/route";
import { PATCH as changerNom } from "@/app/api/admin/compte/route";
import { POST as changerPrenom } from "@/app/api/clone/nom/route";
import { lireJournal } from "@/lib/admin/journal";
import { lirePhoto } from "@/lib/admin/photo";
import { TA } from "@/lib/admin/textes";
import { optionsAuth } from "@/lib/auth";
import { preparer } from "@/lib/base";
import { creerTableClone, ENTETE_CLONE, garderPrenomAPart, jetonInscriptionClone, lier, prenomAPart } from "@/lib/clone";
import { etapeClone } from "@/lib/clone-garde";
import type { Base } from "@/lib/donnees/base";
import { PREUVE_MS } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { acces, baseEssai, colonnes, membre } from "./admin/aides";

// Un compte, deux espaces : le prénom du clone et le nom du compte dans l'entreprise, chacun changé sans toucher à l'autre, et
// « Mon compte » de l'entreprise pour un membre externe qui a aussi un clone. Un vrai Better Auth, une porte simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const BASE = "http://localhost:3000";
type Auth = ReturnType<typeof betterAuth>;
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, session: null as unknown }));
const courriels = vi.hoisted(() => [] as { a: string; id: string; code?: string }[]);
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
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

const porte = { prenom: 200, /** Ce qui se passe ailleurs pendant un changement de prénom. */ pendant: null as (() => Promise<unknown>) | null, appels: [] as { chemin: string; corps: Record<string, unknown> }[] };
const prenomsALaPorte = () => porte.appels.filter((a) => a.chemin === "/interne/prenom").map((a) => a.corps.prenom);

beforeEach(async () => {
  Object.assign(porte, { prenom: 200, pendant: null });
  porte.appels.length = 0;
  courriels.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname;
    porte.appels.push({ chemin, corps: JSON.parse(String(init.body ?? "{}")) });
    if (chemin === "/interne/prenom") await porte.pendant?.();
    return chemin === "/interne/prenom" && porte.prenom !== 200 ? Response.json({ erreur: "panne" }, { status: porte.prenom }) : Response.json({});
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  etat.session = null;
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "invitation", BETTER_AUTH_SECRET: SECRET }), secret: SECRET, baseURL: BASE });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Compte = { id: string; cookie: string };
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const COURRIEL = "lea@fleuriste.ch";

/** Un membre externe d'une entreprise, connecté. `clone` : null sans clone, "" un titulaire d'avant (colonne vide), sinon son prénom. */
async function client(o: { clone?: string | null; preuve?: boolean; externe?: boolean } = {}): Promise<Compte> {
  const auth = etat.auth as Auth;
  const { user } = await auth.api.signUpEmail({
    body: { name: "Léa Favre", email: COURRIEL, password: MOT_DE_PASSE },
    headers: new Headers({ [ENTETE_CLONE]: jetonInscriptionClone({ BETTER_AUTH_SECRET: SECRET })! }),
  });
  await etat.db.ecrire('DELETE FROM session WHERE "userId" = ?', user.id);
  await membre(etat.db, { utilisateur: user.id, role: "administration", externe: o.externe ?? true, perimetre: ["fleuriste-geneve"] });
  const r = await auth.api.signInEmail({ body: { email: COURRIEL, password: MOT_DE_PASSE }, asResponse: true });
  await etat.db.ecrire('UPDATE session SET "codeAttendu" = ? WHERE "userId" = ?', false, user.id);
  const clone = o.clone === undefined ? "Zoé" : o.clone;
  if (clone !== null) await lier(etat.db, user.id, { titulaire: "t_lea", zone: "europe" }, clone || null);
  if (o.preuve !== false) await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), user.id);
  return { id: user.id, cookie: r.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ") };
}

type Route = (r: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const appel = (f: Route, methode: string, c: Compte, corps?: unknown) =>
  f(new Request(`${BASE}/api/admin/compte`, { method: methode, headers: { origin: BASE, cookie: c.cookie }, body: corps === undefined ? undefined : JSON.stringify(corps) }), { params: Promise.resolve({}) });
const prenom = (c: Compte, p: string) => changerPrenom(new Request(`${BASE}/api/clone/nom`, { method: "POST", headers: { origin: BASE, cookie: c.cookie }, body: JSON.stringify({ prenom: p }) }));

const ligne = (id: string) => etat.db.un<{ name: string; image: string | null }>('SELECT name, image FROM "user" WHERE id = ?', id);
const nomDe = async (id: string) => (await ligne(id))?.name;
/** Le prénom que lit le logiciel du clone. */
async function vuParLeClone(id: string): Promise<string | null> {
  etat.session = { user: await etat.db.un('SELECT * FROM "user" WHERE id = ?', id), session: {} };
  const e = await etapeClone();
  return e.etape === "pret" ? e.prenom : null;
}
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const PHOTO = { donnees: Buffer.from(PNG).toString("base64"), type: "image/png" };
const REFUS_PREUVE = { erreur: T.preuveAttendue, preuve: true };

describe("les colonnes ajoutées à clone_compte", () => {
  const ancienne = async () => {
    await etat.db.executer("DROP TABLE clone_compte");
    await etat.db.executer("CREATE TABLE clone_compte (utilisateur TEXT PRIMARY KEY, titulaire TEXT NOT NULL UNIQUE, zone TEXT NOT NULL, cree_le TEXT NOT NULL)");
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('u1', 't1', 'europe', 'x')");
  };

  it("s'ajoutent à une base qui ne les a pas, une seule fois, ses lignes gardées, sans rien exiger d'elles", async () => {
    const neuve = await colonnes(etat.db, "clone_compte");
    await ancienne();
    await preparer(etat.db);
    await preparer(etat.db);
    expect(await colonnes(etat.db, "clone_compte")).toEqual(neuve);
    expect(neuve).toEqual(["utilisateur", "titulaire", "zone", "cree_le", "prenom", "facteur_exige", "secours_le", "jeu_gare"]);
    expect(await etat.db.tous("SELECT * FROM clone_compte")).toEqual([{ utilisateur: "u1", titulaire: "t1", zone: "europe", cree_le: "x", prenom: null, facteur_exige: 0, secours_le: null, jeu_gare: null }]);
    await garderPrenomAPart(etat.db, "u1", "Zoé");
    await preparer(etat.db);
    expect(await prenomAPart(etat.db, "u1")).toBe("Zoé");
  });

  it("deux ouvertures à la fois ne se gênent pas", async () => {
    await ancienne();
    await Promise.all([creerTableClone(etat.db), creerTableClone(etat.db)]);
    expect((await colonnes(etat.db, "clone_compte")).filter((c) => c === "prenom")).toHaveLength(1);
  });
});

describe("le prénom changé dans le clone (api/clone/nom)", () => {
  it("gardé à part : la porte et la colonne changent, le nom du compte reste", async () => {
    const lea = await client();
    expect(await vuParLeClone(lea.id)).toBe("Zoé");
    expect((await prenom(lea, "Zoé")).status).toBe(204); // le même : rien ne part
    expect(porte.appels).toEqual([]);
    expect((await prenom(lea, "Lili")).status).toBe(204);
    expect(prenomsALaPorte()).toEqual(["Lili"]);
    expect(await vuParLeClone(lea.id)).toBe("Lili");
    expect(await nomDe(lea.id)).toBe("Léa Favre");
  });

  it("la porte absente : rien ne change ; la base qui refuse : la porte reprend le prénom gardé à part", async () => {
    const lea = await client();
    porte.prenom = 503;
    expect((await prenom(lea, "Lili")).status).toBe(503);
    expect(await vuParLeClone(lea.id)).toBe("Zoé");
    porte.prenom = 200;
    porte.appels.length = 0;
    await etat.db.executer("CREATE TRIGGER refuse BEFORE UPDATE ON clone_compte BEGIN SELECT RAISE(ABORT, 'refus'); END");
    expect((await prenom(lea, "Lili")).status).toBe(503);
    expect(prenomsALaPorte()).toEqual(["Lili", "Zoé"]);
    expect(await vuParLeClone(lea.id)).toBe("Zoé");
    expect(await nomDe(lea.id)).toBe("Léa Favre");
  });

  it("un titulaire d'avant, colonne vide : le nom du compte change, comme aujourd'hui", async () => {
    const lea = await client({ clone: "" });
    expect(await vuParLeClone(lea.id)).toBe("Léa Favre");
    expect((await prenom(lea, "Lili")).status).toBe(204);
    expect(await nomDe(lea.id)).toBe("Lili");
    expect(await prenomAPart(etat.db, lea.id)).toBeNull();
  });

  it("le nom changé dans l'entreprise pendant ce temps : il reste, le prénom va dans la colonne", async () => {
    const lea = await client({ clone: "" });
    porte.pendant = async () => {
      porte.pendant = null;
      expect((await appel(changerNom, "PATCH", lea, { nom: "Mme Favre" })).status).toBe(200);
    };
    expect((await prenom(lea, "Lili")).status).toBe(204);
    expect([await nomDe(lea.id), await vuParLeClone(lea.id), prenomsALaPorte().at(-1)]).toEqual(["Mme Favre", "Lili", "Lili"]);
  });

  it("deux changements à la fois : l'un après l'autre, la porte et la console finissent avec le même prénom", async () => {
    for (const clone of ["Zoé", ""]) {
      const lea = await client({ clone });
      let premier = true;
      // Le premier arrivé à la porte est le plus lent.
      porte.pendant = () => new Promise((r) => setTimeout(r, premier ? ((premier = false), 40) : 0));
      const r = await Promise.all([prenom(lea, "Lili"), prenom(lea, "Mia"), appel(changerNom, "PATCH", lea, { nom: "Mme Favre" })]);
      expect(r.map((x) => x.status)).toEqual([204, 204, 200]);
      expect(await vuParLeClone(lea.id)).toBe(prenomsALaPorte().at(-1));
      expect(await nomDe(lea.id)).toBe("Mme Favre");
      await etat.db.ecrire('DELETE FROM session');
      await etat.db.ecrire('DELETE FROM account');
      await etat.db.ecrire('DELETE FROM admin_membre');
      await etat.db.ecrire('DELETE FROM clone_compte');
      await etat.db.ecrire('DELETE FROM "user"');
    }
  });

  it("la porte se tait sans refus net : l'ancien prénom lui est redit", async () => {
    const lea = await client();
    porte.prenom = 503;
    await prenom(lea, "Lili");
    expect(prenomsALaPorte()).toEqual(["Lili", "Zoé"]);
    porte.appels.length = 0;
    porte.prenom = 404;
    await prenom(lea, "Lili");
    expect(prenomsALaPorte()).toEqual(["Lili"]);
  });
});

describe("« Mon compte » de l'entreprise, pour un externe qui a aussi un clone", () => {
  it("sans preuve de moins de 10 minutes : 403 { preuve: true } partout, rien ne change", async () => {
    const lea = await client({ preuve: false });
    const refuse = async () => {
      for (const r of [
        await appel(changerNom, "PATCH", lea, { nom: "Léa F." }),
        await appel(poserPhoto, "PUT", lea, PHOTO),
        await appel(retirerPhoto, "DELETE", lea),
        await appel(changerMotDePasse, "POST", lea, { actuel: MOT_DE_PASSE, nouveau: "un-autre-mot-de-passe" }),
      ])
        expect([r.status, await r.json()]).toEqual([403, REFUS_PREUVE]);
    };
    await refuse();
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date(Date.now() - PREUVE_MS - 1000).toISOString(), lea.id);
    await refuse();
    expect(await ligne(lea.id)).toEqual({ name: "Léa Favre", image: null });
    expect(await lirePhoto(etat.db, lea.id)).toBeUndefined();
  });

  it("la preuve par le code reçu à son adresse (api/admin/compte/preuve) ouvre les gestes", async () => {
    const lea = await client({ preuve: false });
    expect((await appel(prouver, "POST", lea, { geste: "envoyer" })).status).toBe(200);
    const recu = courriels.at(-1)!;
    expect(recu.a).toBe(COURRIEL);
    expect((await appel(prouver, "POST", lea, { geste: "verifier", code: recu.code })).status).toBe(204);
    expect((await appel(changerNom, "PATCH", lea, { nom: "Léa F." })).status).toBe(200);
  });

  it("le nom change dans l'entreprise, noté au journal ; le prénom du clone ne bouge pas, la porte n'est pas appelée", async () => {
    const lea = await client();
    const r = await appel(changerNom, "PATCH", lea, { nom: "  Léa F.  " });
    expect([r.status, await r.json()]).toEqual([200, { nom: "Léa F." }]);
    expect(await nomDe(lea.id)).toBe("Léa F.");
    expect(await vuParLeClone(lea.id)).toBe("Zoé");
    expect(porte.appels).toEqual([]);
    const { lignes } = await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 });
    expect(lignes[0]).toMatchObject({ qui: lea.id, action: "compte.nom", resultat: "ok", detail: { nom: "Léa F." } });
    expect((await appel(changerNom, "PATCH", lea, { nom: " " })).status).toBe(400);
  });

  it("un titulaire d'avant : son prénom est fixé à l'ancien nom au premier changement, puis ne bouge plus", async () => {
    const lea = await client({ clone: "" });
    expect((await appel(changerNom, "PATCH", lea, { nom: "Léa Favre" })).status).toBe(200); // le même nom : rien à fixer
    expect(await prenomAPart(etat.db, lea.id)).toBeNull();
    await appel(changerNom, "PATCH", lea, { nom: "Mme Favre" });
    expect([await nomDe(lea.id), await vuParLeClone(lea.id)]).toEqual(["Mme Favre", "Léa Favre"]);
    await appel(changerNom, "PATCH", lea, { nom: "Direction" });
    expect([await nomDe(lea.id), await vuParLeClone(lea.id)]).toEqual(["Direction", "Léa Favre"]);
    expect((await prenom(lea, "Léa")).status).toBe(204);
    expect([await nomDe(lea.id), await vuParLeClone(lea.id)]).toEqual(["Direction", "Léa"]);
  });

  it("le nom refusé par la base : le prénom n'est pas fixé non plus", async () => {
    const lea = await client({ clone: "" });
    await etat.db.executer(`CREATE TRIGGER refuse BEFORE UPDATE OF name ON "user" BEGIN SELECT RAISE(ABORT, 'refus'); END`);
    expect((await appel(changerNom, "PATCH", lea, { nom: "Mme Favre" })).status).toBe(500);
    expect([await nomDe(lea.id), await prenomAPart(etat.db, lea.id)]).toEqual(["Léa Favre", null]);
  });

  it("la photo posée puis retirée ; une image déguisée refusée sans rien changer", async () => {
    const lea = await client();
    const r = await appel(poserPhoto, "PUT", lea, PHOTO);
    expect(r.status).toBe(200);
    const { image } = await r.json();
    expect(image).toMatch(new RegExp(`^/api/compte/photo/${lea.id}\\?v=[0-9a-f]{12}$`));
    expect((await ligne(lea.id))?.image).toBe(image);
    const deguisee = await appel(poserPhoto, "PUT", lea, { ...PHOTO, type: "image/webp" });
    expect([deguisee.status, await deguisee.json()]).toEqual([400, { erreur: TA.photoInvalide }]);
    expect((await ligne(lea.id))?.image).toBe(image);
    expect((await appel(retirerPhoto, "DELETE", lea)).status).toBe(204);
    expect((await ligne(lea.id))?.image).toBeNull();
    expect(await lirePhoto(etat.db, lea.id)).toBeUndefined();
  });

  it("le mot de passe : l'actuel faux refusé, puis changé", async () => {
    const lea = await client();
    const faux = await appel(changerMotDePasse, "POST", lea, { actuel: "pas-le-bon", nouveau: "un-autre-mot-de-passe" });
    expect([faux.status, await faux.json()]).toEqual([400, { erreur: TA.ancienMotDePasseFaux }]);
    expect((await appel(changerMotDePasse, "POST", lea, { actuel: MOT_DE_PASSE, nouveau: "un-autre-mot-de-passe" })).status).toBe(200);
    await expect((etat.auth as Auth).api.signInEmail({ body: { email: COURRIEL, password: "un-autre-mot-de-passe" } })).resolves.toBeTruthy();
  });

  it("/update-user reste fermé à un compte de clone", async () => {
    const lea = await client();
    await expect((etat.auth as Auth).api.updateUser({ body: { name: "Autre" }, headers: new Headers({ cookie: lea.cookie }) })).rejects.toMatchObject({ body: { code: "PAR_LA_CONSOLE" } });
  });
});

describe("ce qui ne change pas", () => {
  it("un externe sans clone : aucun geste ne demande la preuve", async () => {
    const lea = await client({ clone: null, preuve: false });
    expect((await appel(changerNom, "PATCH", lea, { nom: "Léa F." })).status).toBe(200);
    expect((await appel(poserPhoto, "PUT", lea, PHOTO)).status).toBe(200);
    expect((await appel(retirerPhoto, "DELETE", lea)).status).toBe(204);
    expect((await appel(changerMotDePasse, "POST", lea, { actuel: MOT_DE_PASSE, nouveau: "un-autre-mot-de-passe" })).status).toBe(200);
    expect(await nomDe(lea.id)).toBe("Léa F.");
  });

  it("un membre de l'équipe : la preuve d'abord, puis le geste", async () => {
    const chef = await client({ clone: null, externe: false, preuve: false });
    const r = await appel(changerNom, "PATCH", chef, { nom: "Chef" });
    expect([r.status, await r.json()]).toEqual([403, REFUS_PREUVE]);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), chef.id);
    expect((await appel(changerNom, "PATCH", chef, { nom: "Chef" })).status).toBe(200);
    expect(await nomDe(chef.id)).toBe("Chef");
  });
});
