import { betterAuth } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as changerNom } from "@/app/api/admin/compte/route";
import { POST as changerMotDePasse } from "@/app/api/admin/compte/mot-de-passe/route";
import { DELETE as retirerPhoto, PUT as poserPhoto } from "@/app/api/admin/compte/photo/route";
import { DELETE as deconnecterAutres } from "@/app/api/admin/compte/sessions/route";
import { lireJournal } from "@/lib/admin/journal";
import { lirePhoto } from "@/lib/admin/photo";
import { TA } from "@/lib/admin/textes";
import { optionsAuth } from "@/lib/auth";
import { PREUVE_ATTENDUE, PREUVE_MS } from "@/lib/preuve";
import { T } from "@/lib/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// Les gestes de Mon compte, par leurs routes, avec un vrai Better Auth sur la base de l'essai : de vrais comptes, de vraies
// sessions (leurs cookies), de vrais mots de passe. La garde est celle de l'admin (gardeMembre) : membre en cours, sans droit.

const SECRET = "secret-des-essais-de-la-console-assez-long";
type Auth = ReturnType<typeof betterAuth>;

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown as ReturnType<typeof betterAuth> }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  auth: () => etat.auth,
  sessionDe: async (r: Request) => etat.auth.api.getSession({ headers: r.headers }),
}));

beforeEach(async () => {
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte" }), secret: SECRET, baseURL: "http://localhost:3000" }) as Auth;
});

/** Le cookie que le navigateur renverrait, d'après les Set-Cookie d'une réponse de Better Auth. */
const cookieDe = (h: Headers) => h.getSetCookie().map((c) => c.split(";")[0]).join("; ");

/** Un compte inscrit (et connecté) ; rend son identifiant et le cookie de sa session. */
async function inscrire(courriel: string, motDePasse = "ancien-mot-de-passe") {
  const { headers, response } = await etat.auth.api.signUpEmail({ body: { name: "Chef", email: courriel, password: motDePasse }, returnHeaders: true });
  return { id: response.user.id, cookie: cookieDe(headers) };
}

/** Une session de plus pour ce compte (un autre appareil) : son cookie. */
async function connecter(courriel: string, motDePasse = "ancien-mot-de-passe"): Promise<string> {
  const { headers } = await etat.auth.api.signInEmail({ body: { email: courriel, password: motDePasse }, returnHeaders: true });
  return cookieDe(headers);
}

/** Une session d'un membre, son code reçu par e-mail déjà donné (api/equipe/code-mail, essayé dans code-mail.test.ts). */
async function connecterAvecCode(courriel: string): Promise<string> {
  const cookie = await connecter(courriel);
  const s = await etat.auth.api.getSession({ headers: new Headers({ cookie }) });
  await etat.db.ecrire('UPDATE session SET "codeAttendu" = ? WHERE token = ?', false, s!.session.token);
  return cookie;
}

const reussit = async (courriel: string, motDePasse: string) => connecter(courriel, motDePasse).then(() => true, () => false);

/**
 * La preuve d'identité de moins de 10 minutes, donnée dans cette session (par la clé, le code de l'application ou de secours,
 * ou le code reçu par e-mail : essayés dans compte-preuve.test.ts).
 */
async function prouver(cookie: string): Promise<void> {
  const s = await etat.auth.api.getSession({ headers: new Headers({ cookie }) });
  await (await etat.auth.$context).internalAdapter.updateSession(s!.session.token, { preuveLe: new Date() });
}

/** Un membre de l'admin, inscrit par Better Auth ; sa session prouvée, sauf sansPreuve. */
async function membreInscrit(courriel = "chef@megga.test", o: { sansPreuve?: boolean } = {}) {
  const c = await inscrire(courriel);
  await membre(etat.db, { utilisateur: c.id, role: "superadmin" });
  if (!o.sansPreuve) await prouver(c.cookie);
  return c;
}

type Route = (r: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

function appel(f: Route, methode: string, cookie: string, corps?: unknown) {
  const headers: Record<string, string> = { origin: "http://localhost", cookie };
  return f(new Request("http://localhost/api/admin/compte", { method: methode, headers, body: corps === undefined ? undefined : JSON.stringify(corps) }),
    { params: Promise.resolve({}) });
}

const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;
const image = async (id: string) => (await etat.db.un<{ image: string | null }>('SELECT image FROM "user" WHERE id = ?', id))?.image;
const nom = async (id: string) => (await etat.db.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', id))?.name;

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const photo = { donnees: Buffer.from(PNG).toString("base64"), type: "image/png" };

describe("la photo de son compte", () => {
  it("pose la photo et met à jour l'image du compte", async () => {
    const c = await membreInscrit();
    const r = await appel(poserPhoto, "PUT", c.cookie, photo);
    expect(r.status).toBe(200);
    const { image: adresse } = await r.json();
    expect(adresse).toMatch(new RegExp(`^/api/compte/photo/${c.id}\\?v=[0-9a-f]{12}$`));
    expect(await image(c.id)).toBe(adresse);
    expect([...(await lirePhoto(etat.db, c.id))!.octets]).toEqual([...PNG]);
  });

  it("retire la photo", async () => {
    const c = await membreInscrit();
    await appel(poserPhoto, "PUT", c.cookie, photo);
    const r = await appel(retirerPhoto, "DELETE", c.cookie);
    expect(r.status).toBe(204);
    expect(await image(c.id)).toBeNull();
    expect(await lirePhoto(etat.db, c.id)).toBeUndefined();
  });

  it("note la photo au journal sans ses données", async () => {
    const c = await membreInscrit();
    await appel(poserPhoto, "PUT", c.cookie, photo);
    await appel(retirerPhoto, "DELETE", c.cookie);
    const [retrait, pose] = await journal();
    expect(pose).toMatchObject({ qui: c.id, action: "compte.photo", resultat: "ok", detail: { type: "image/png", octets: PNG.length } });
    expect(retrait).toMatchObject({ qui: c.id, action: "compte.photoRetiree", resultat: "ok", detail: null });
    expect(JSON.stringify(await etat.db.tous("SELECT * FROM admin_journal"))).not.toContain(photo.donnees);
  });

  it("refuse une image déguisée, sans rien ranger ni changer l'image du compte", async () => {
    const c = await membreInscrit();
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64");
    const r = await appel(poserPhoto, "PUT", c.cookie, { donnees: svg, type: "image/png" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erreur: TA.photoInvalide });
    expect(await image(c.id)).toBeNull();
    expect(await lirePhoto(etat.db, c.id)).toBeUndefined();
    const [ligne] = await journal();
    expect(ligne).toMatchObject({ action: "compte.photo", resultat: "refuse 400" });
    expect(JSON.stringify(ligne)).not.toContain(svg);
  });
});

describe("le champ image, hors de l'envoi vérifié", () => {
  /** POST /api/auth/update-user, comme un navigateur l'enverrait à Better Auth, avec la session de ce cookie. */
  const majParBetterAuth = (cookie: string, corps: unknown) =>
    etat.auth.handler(new Request("http://localhost:3000/api/auth/update-user", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie },
      body: JSON.stringify(corps),
    }));

  it("/api/auth/update-user refuse une adresse d'ailleurs, une data: URI ou la photo d'un autre compte ; l'image ne change pas", async () => {
    const c = await membreInscrit();
    const autre = await inscrire("autre@megga.test");
    const { image: adresse } = await (await appel(poserPhoto, "PUT", c.cookie, photo)).json();
    const refusees = [
      "https://exemple.test/x.png",
      `data:image/png;base64,${photo.donnees}`,
      `/api/compte/photo/${autre.id}?v=0123456789ab`,
      `/api/compte/photo/${c.id}?v=pas-hexa-123`,
      `/api/compte/photo/${c.id}?v=0123456789ab&x=1`,
      "//exemple.test/api/compte/photo/x?v=0123456789ab",
    ];
    for (const valeur of refusees) {
      const r = await majParBetterAuth(c.cookie, { image: valeur });
      expect(r.status, valeur).toBe(400);
      expect(await r.json(), valeur).toMatchObject({ code: "IMAGE_REFUSEE", message: T.imageRefusee });
      expect(await image(c.id), valeur).toBe(adresse);
    }
    // Un compte qui n'est pas membre non plus, même pour la sienne d'avant.
    expect((await majParBetterAuth(autre.cookie, { image: "https://exemple.test/x.png" })).status).toBe(400);
    expect(await image(autre.id)).toBeNull();
    // null (retirer) passe, et le nom seul aussi.
    expect((await majParBetterAuth(c.cookie, { image: null })).status).toBe(200);
    expect(await image(c.id)).toBeNull();
    expect((await majParBetterAuth(c.cookie, { name: "Chef" })).status).toBe(200);
  });

  it("l'envoi vérifié pose toujours l'image ; une inscription ne garde aucune image", async () => {
    const c = await membreInscrit();
    const r = await appel(poserPhoto, "PUT", c.cookie, photo);
    expect(r.status).toBe(200);
    expect(await image(c.id)).toMatch(new RegExp(`^/api/compte/photo/${c.id}\\?v=[0-9a-f]{12}$`));
    const { response } = await etat.auth.api.signUpEmail({
      body: { name: "Neuf", email: "neuf@megga.test", password: "mot-de-passe-neuf", image: "https://exemple.test/x.png" },
      returnHeaders: true,
    });
    expect(await image(response.user.id)).toBeNull();
  });
});

describe("un corps de photo démesuré", () => {
  it("est refusé 413 vite, sans travail en proportion de sa taille", async () => {
    const c = await membreInscrit();
    for (const donnees of ["=".repeat(300_000), "A".repeat(300_000), "=".repeat(300_000) + "x"]) {
      const debut = performance.now();
      const r = await appel(poserPhoto, "PUT", c.cookie, { donnees, type: "image/png" });
      expect(r.status).toBe(413);
      expect(performance.now() - debut, donnees.slice(-3)).toBeLessThan(1000);
    }
    // Juste sous la limite, un base64 mal formé est refusé 400, vite aussi.
    const debut = performance.now();
    const r = await appel(poserPhoto, "PUT", c.cookie, { donnees: "=".repeat(273_000) + "x", type: "image/png" });
    expect(r.status).toBe(400);
    expect(performance.now() - debut).toBeLessThan(1000);
    expect(await lirePhoto(etat.db, c.id)).toBeUndefined();
    const lignes = await journal();
    expect(lignes.map((l) => l.resultat)).toEqual(["refuse 400", "refuse 413", "refuse 413", "refuse 413"]);
    expect(lignes[1].detail).toEqual({ type: "image/png", octets: 225_000 });
  });
});

describe("le nom de son compte", () => {
  it("change le nom", async () => {
    const c = await membreInscrit();
    const r = await appel(changerNom, "PATCH", c.cookie, { nom: "  Alix Martin " });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ nom: "Alix Martin" });
    expect(await nom(c.id)).toBe("Alix Martin");
    const [ligne] = await journal();
    expect(ligne).toMatchObject({ qui: c.id, action: "compte.nom", resultat: "ok", detail: { nom: "Alix Martin" } });
  });

  it("refuse un nom vide", async () => {
    const c = await membreInscrit();
    for (const corps of [{ nom: "   " }, { nom: "" }, {}, { nom: "x".repeat(81) }]) {
      const r = await appel(changerNom, "PATCH", c.cookie, corps);
      expect(r.status, JSON.stringify(corps)).toBe(400);
      expect(await r.json()).toEqual({ erreur: TA.nomCompteManquant });
    }
    expect(await nom(c.id)).toBe("Chef");
  });
});

describe("le mot de passe de son compte", () => {
  it("change le mot de passe", async () => {
    const c = await membreInscrit();
    const r = await appel(changerMotDePasse, "POST", c.cookie, { actuel: "ancien-mot-de-passe", nouveau: "nouveau-mot-de-passe" });
    expect(r.status).toBe(200);
    expect(await reussit("chef@megga.test", "nouveau-mot-de-passe")).toBe(true);
    expect(await reussit("chef@megga.test", "ancien-mot-de-passe")).toBe(false);
    expect(await etat.auth.api.getSession({ headers: new Headers({ cookie: c.cookie }) })).not.toBeNull(); // la session reste
    // Le mot de passe refusé est noté aussi ; la connexion réussie attend encore le code reçu par e-mail (code-mail.test.ts).
    const lignes = await journal();
    expect(lignes.slice(0, 2).map((l) => [l.action, l.resultat])).toEqual([
      ["compte.connexionRefusee", "refuse identifiants"],
      ["compte.motDePasse", "ok"],
    ]);
    expect(lignes[1]).toMatchObject({ qui: c.id, action: "compte.motDePasse", resultat: "ok", detail: null });
  });

  it("refuse un ancien mot de passe faux", async () => {
    const c = await membreInscrit();
    const r = await appel(changerMotDePasse, "POST", c.cookie, { actuel: "pas-le-bon-mot", nouveau: "nouveau-mot-de-passe" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erreur: TA.ancienMotDePasseFaux });
    expect(await reussit("chef@megga.test", "ancien-mot-de-passe")).toBe(true);
    expect(await reussit("chef@megga.test", "nouveau-mot-de-passe")).toBe(false);
    const ligne = (await journal()).find((l) => l.action === "compte.motDePasse");
    expect(ligne).toMatchObject({ qui: c.id, action: "compte.motDePasse", resultat: "refuse 400", detail: null });
    const tout = JSON.stringify(await etat.db.tous("SELECT * FROM admin_journal"));
    expect(tout).not.toContain("pas-le-bon-mot");
    expect(tout).not.toContain("nouveau-mot-de-passe");
  });

  it("refuse un nouveau mot de passe de moins de 8 caractères", async () => {
    const c = await membreInscrit();
    const r = await appel(changerMotDePasse, "POST", c.cookie, { actuel: "ancien-mot-de-passe", nouveau: "court" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erreur: TA.motDePasseCourt });
    expect(await reussit("chef@megga.test", "ancien-mot-de-passe")).toBe(true);
    const sans = await appel(changerMotDePasse, "POST", c.cookie, { nouveau: "nouveau-mot-de-passe" });
    expect(await sans.json()).toEqual({ erreur: TA.ancienMotDePasseManquant });
  });
});

describe("les autres appareils", () => {
  it("déconnecte seulement les autres sessions de ce compte", async () => {
    const c = await membreInscrit();
    const deux = await connecterAvecCode("chef@megga.test");
    const trois = await connecterAvecCode("chef@megga.test");
    const autre = await inscrire("autre@megga.test");
    const valide = async (cookie: string) => (await etat.auth.api.getSession({ headers: new Headers({ cookie }) })) !== null;
    expect(await Promise.all([c.cookie, deux, trois, autre.cookie].map(valide))).toEqual([true, true, true, true]);

    const r = await appel(deconnecterAutres, "DELETE", deux);
    expect(r.status).toBe(200);
    expect(await valide(deux)).toBe(true); // celle-ci
    expect(await valide(c.cookie)).toBe(false);
    expect(await valide(trois)).toBe(false);
    expect(await valide(autre.cookie)).toBe(true); // un autre compte
    const restantes = await etat.db.tous<{ userId: string }>('SELECT "userId" FROM session ORDER BY "userId"');
    expect(restantes.map((s) => s.userId).sort()).toEqual([c.id, autre.id].sort());
    const [ligne] = await journal();
    expect(ligne).toMatchObject({ qui: c.id, action: "compte.autresAppareils", resultat: "ok", detail: null });
  });
});

describe("la preuve d'identité de l'équipe", () => {
  const refus = { erreur: T.preuveAttendue, preuve: true };

  it("nom, photo, retrait de la photo et mot de passe attendent la preuve, rien ne change ; se déconnecter n'en attend pas", async () => {
    const c = await membreInscrit("chef@megga.test", { sansPreuve: true });
    const gestes: [Route, string, unknown][] = [
      [changerNom, "PATCH", { nom: "Intrus" }],
      [poserPhoto, "PUT", photo],
      [retirerPhoto, "DELETE", undefined],
      [changerMotDePasse, "POST", { actuel: "ancien-mot-de-passe", nouveau: "nouveau-mot-de-passe" }],
    ];
    for (const [f, methode, corps] of gestes) {
      const r = await appel(f, methode, c.cookie, corps);
      expect(r.status, methode).toBe(403);
      expect(await r.json(), methode).toEqual(refus);
    }
    expect(await nom(c.id)).toBe("Chef");
    expect(await image(c.id)).toBeNull();
    expect(await lirePhoto(etat.db, c.id)).toBeUndefined();
    expect(await reussit("chef@megga.test", "ancien-mot-de-passe")).toBe(true);
    // Les refus se notent au journal, sans le corps.
    const lignes = (await journal()).filter((l) => l.action !== "compte.connexion" && l.action !== "compte.connexionRefusee");
    expect(lignes.map((l) => [l.action, l.resultat])).toEqual([
      ["compte.motDePasse", "refuse 403"],
      ["compte.photoRetiree", "refuse 403"],
      ["compte.photo", "refuse 403"],
      ["compte.nom", "refuse 403"],
    ]);
    expect((await appel(deconnecterAutres, "DELETE", c.cookie)).status).toBe(200);
  });

  it("la preuve vaut 10 minutes, pour plusieurs modifications", async () => {
    const c = await membreInscrit("chef@megga.test", { sansPreuve: true });
    await prouver(c.cookie);
    expect((await appel(changerNom, "PATCH", c.cookie, { nom: "Alix" })).status).toBe(200);
    expect((await appel(poserPhoto, "PUT", c.cookie, photo)).status).toBe(200);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', new Date(Date.now() - PREUVE_MS - 1000).toISOString());
    expect((await appel(changerNom, "PATCH", c.cookie, { nom: "Bob" })).status).toBe(403);
    expect(await nom(c.id)).toBe("Alix");
  });

  it("la connexion ne vaut pas preuve : ni le mot de passe et le code reçu par e-mail, ni l'arrivée par une clé ou un code", async () => {
    const c = await membreInscrit("chef@megga.test");
    const cookie = await connecterAvecCode("chef@megga.test");
    const r = await appel(changerNom, "PATCH", cookie, { nom: "Intrus" });
    expect(r.status).toBe(403);
    // Une session ouverte à l'entrée par une clé d'accès ou le code de l'application ne porte aucune marque.
    const avant = optionsAuth(etat.db, { BETTER_AUTH_SECRET: SECRET }).databaseHooks!.session!.create!.before!;
    for (const chemin of ["/passkey/verify-authentication", "/two-factor/verify-totp", "/two-factor/verify-backup-code"]) {
      const { data } = (await avant({ userId: c.id, token: "t", expiresAt: new Date() } as never, { path: chemin, context: { session: null }, headers: new Headers() } as never)) as {
        data: { preuveLe?: Date; forteLe?: Date };
      };
      expect([data.preuveLe, data.forteLe], chemin).toEqual([undefined, undefined]);
    }
    // Un client (pas membre) garde les marques de sa connexion, comme avant.
    const client = await inscrire("client@exemple.fr");
    const { data } = (await avant({ userId: client.id, token: "t", expiresAt: new Date() } as never, { path: "/two-factor/verify-totp", context: { session: null }, headers: new Headers() } as never)) as {
      data: { preuveLe?: Date; forteLe?: Date };
    };
    expect(data.preuveLe).toBeInstanceOf(Date);
    expect(data.forteLe).toBeInstanceOf(Date);
  });

  it("appelés directement chez Better Auth, le nom, le mot de passe et les facteurs forts attendent la même preuve, même sans facteur", async () => {
    const c = await membreInscrit("chef@megga.test", { sansPreuve: true });
    const direct = async (chemin: string, corps?: unknown) => {
      const r = await etat.auth.handler(new Request(`http://localhost:3000/api/auth${chemin}`, {
        method: corps === undefined ? "GET" : "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie: c.cookie },
        body: corps === undefined ? undefined : JSON.stringify(corps),
      }));
      return [r.status, ((await r.json().catch(() => ({}))) as { code?: string }).code];
    };
    for (const [chemin, corps] of [
      ["/update-user", { name: "Intrus" }],
      ["/update-user", { image: null }],
      ["/change-password", { currentPassword: "ancien-mot-de-passe", newPassword: "nouveau-mot-de-passe" }],
      ["/two-factor/enable", { password: "ancien-mot-de-passe" }],
      ["/passkey/generate-register-options", undefined],
    ] as const) expect(await direct(chemin, corps), chemin).toEqual([403, PREUVE_ATTENDUE]);
    expect(await nom(c.id)).toBe("Chef");
    expect(await reussit("chef@megga.test", "ancien-mot-de-passe")).toBe(true);
    // La preuve donnée : tout repasse.
    await prouver(c.cookie);
    expect((await direct("/update-user", { name: "Alix" }))[0]).toBe(200);
    expect((await direct("/passkey/generate-register-options"))[0]).toBe(200);
    expect(await nom(c.id)).toBe("Alix");
  });

  it("un compte qui n'est pas de l'équipe garde sa règle : /update-user sans preuve", async () => {
    const autre = await inscrire("autre@megga.test");
    const r = await etat.auth.handler(new Request("http://localhost:3000/api/auth/update-user", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie: autre.cookie },
      body: JSON.stringify({ name: "Autre" }),
    }));
    expect(r.status).toBe(200);
    expect(await nom(autre.id)).toBe("Autre");
  });
});

describe("la garde de Mon compte", () => {
  it("refuse un compte qui n'est pas membre", async () => {
    const c = await inscrire("passant@megga.test");
    const gestes: [Route, string, unknown][] = [
      [poserPhoto, "PUT", photo],
      [retirerPhoto, "DELETE", undefined],
      [changerNom, "PATCH", { nom: "Intrus" }],
      [changerMotDePasse, "POST", { actuel: "ancien-mot-de-passe", nouveau: "nouveau-mot-de-passe" }],
      [deconnecterAutres, "DELETE", undefined],
    ];
    for (const [f, methode, corps] of gestes) {
      const r = await appel(f, methode, c.cookie, corps);
      expect(r.status, methode).toBe(404);
    }
    expect(await etat.db.tous("SELECT * FROM admin_journal")).toEqual([]);
    expect(await nom(c.id)).toBe("Chef");
    expect(await image(c.id)).toBeNull();
    expect(await reussit("passant@megga.test", "ancien-mot-de-passe")).toBe(true);
  });

  it("refuse sans session (401) et d'une autre origine (403)", async () => {
    const c = await membreInscrit();
    expect((await appel(changerNom, "PATCH", "", { nom: "X" })).status).toBe(401);
    const ailleurs = await changerNom(new Request("http://localhost/api/admin/compte", {
      method: "PATCH", headers: { origin: "https://ailleurs.example", cookie: c.cookie }, body: JSON.stringify({ nom: "X" }),
    }), { params: Promise.resolve({}) });
    expect(ailleurs.status).toBe(403);
    expect(await nom(c.id)).toBe("Chef");
  });
});

describe("un compte qui a son clone règle son compte dans son clone", () => {
  // Le client d'une entreprise qui a ouvert son clone (docs/clones-et-agents.md, règle 7). Son prénom change aussi dans
  // l'instance de son clone, et sa preuve est celle du clone : « Mon compte » de l'espace le refuse, d'un 409 qui dit où
  // aller, AVANT d'avoir rien écrit. Sans ce refus, Better Auth levait après coup : 500, et une photo rangée sans compte.
  async function clientAvecClone() {
    const c = await inscrire("patron@megga.test");
    await membre(etat.db, { utilisateur: c.id, role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    await prouver(c.cookie);
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't_patron', 'europe', 'x')", c.id);
    return c;
  }
  const refuse = async (r: Response) => {
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ erreur: T.compteDansLeClone });
  };

  it("son nom, son mot de passe : refusés, rien n'a changé", async () => {
    const c = await clientAvecClone();
    await refuse(await appel(changerNom, "PATCH", c.cookie, { nom: "Autre Nom" }));
    expect(await nom(c.id)).toBe("Chef");
    await refuse(await appel(changerMotDePasse, "POST", c.cookie, { actuel: "ancien-mot-de-passe", nouveau: "nouveau-mot-de-passe" }));
    expect(await reussit("patron@megga.test", "ancien-mot-de-passe")).toBe(true);
    expect(await reussit("patron@megga.test", "nouveau-mot-de-passe")).toBe(false);
  });

  it("sa photo : refusée avant d'être rangée ; une photo d'avant n'est pas retirée", async () => {
    const c = await inscrire("patron@megga.test");
    await membre(etat.db, { utilisateur: c.id, role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    await prouver(c.cookie);
    // Une photo posée avant d'ouvrir son clone.
    expect((await appel(poserPhoto, "PUT", c.cookie, photo)).status).toBe(200);
    const avant = await image(c.id);
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't_patron', 'europe', 'x')", c.id);
    await refuse(await appel(retirerPhoto, "DELETE", c.cookie));
    expect(await image(c.id)).toBe(avant);
    expect(await lirePhoto(etat.db, c.id)).toBeDefined();
    const autre = { donnees: Buffer.from(Uint8Array.from([...PNG, 1, 2, 3])).toString("base64"), type: "image/png" };
    await refuse(await appel(poserPhoto, "PUT", c.cookie, autre));
    expect(await image(c.id)).toBe(avant);
    expect([...(await lirePhoto(etat.db, c.id))!.octets]).toEqual([...PNG]);
  });

  it("le même client sans clone garde « Mon compte » dans son espace", async () => {
    const c = await inscrire("patron@megga.test");
    await membre(etat.db, { utilisateur: c.id, role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    expect((await appel(changerNom, "PATCH", c.cookie, { nom: "Camille Dupont" })).status).toBe(200);
    expect(await nom(c.id)).toBe("Camille Dupont");
  });
});
