import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as inscrire } from "@/app/api/clone/inscription/route";
import { optionsAuth } from "@/lib/auth";
import { ENTETE_CLONE, jetonInscriptionClone } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { TC } from "@/lib/textes-clone";
import { baseEssai } from "./admin/aides";

// L'inscription d'un clone (lot C1.4b) : le compte ici, le clone à la porte, dans cet ordre et sans orphelin, même quand
// l'inscription des entreprises est sur invitation. La porte est simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), auth: () => etat.auth }));

const porte = { statut: 201, appels: [] as { chemin: string; corps: Record<string, unknown> }[] };

beforeEach(async () => {
  porte.statut = 201;
  porte.appels.length = 0;
  vi.stubEnv("CONSOLE_INSCRIPTION", "invitation");
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname;
    porte.appels.push({ chemin, corps: JSON.parse(String(init.body)) });
    if (chemin === "/interne/titulaires")
      return porte.statut === 202 ? Response.json({ liste_attente: true, message: "attente" }, { status: 202 }) : Response.json({ titulaire: "t_essai", zone: "europe" }, { status: 201 });
    return Response.json({ efface: true });
  }));
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "invitation", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const CORPS = { prenom: "Ondine", courriel: "Ondine@exemple.fr", motDePasse: "un-bon-mot-de-passe", pays: "FR", majeur: true, accordTraitement: true, accordComptes: true };
const envoyer = (c: unknown) => inscrire(new Request("http://localhost/api/clone/inscription", { method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify(c) }));
const comptes = async () => (await etat.db.tous<{ email: string }>('SELECT email FROM "user"')).map((u) => u.email);

describe("l'inscription d'un clone", () => {
  it("crée le compte et le clone, les lie, ouvre la session, même sur invitation", async () => {
    const r = await envoyer(CORPS);
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ suite: "/clone/securite" });
    expect(r.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(true);
    expect(await comptes()).toEqual(["ondine@exemple.fr"]);
    const lien = await etat.db.un<{ titulaire: string; zone: string }>("SELECT titulaire, zone FROM clone_compte");
    expect(lien).toEqual({ titulaire: "t_essai", zone: "europe" });
    expect(porte.appels[0]).toMatchObject({ chemin: "/interne/titulaires", corps: { courriel: "ondine@exemple.fr", prenom: "Ondine", pays: "FR", consentements: { traitement: true, comptes: true } } });
  });

  it("refuse sans rien créer : champs, mineur, accords, courriel déjà pris, porte absente", async () => {
    const cas: [Record<string, unknown>, number, string][] = [
      [{ ...CORPS, pays: "ZZ" }, 400, TC.erreurChamps],
      [{ ...CORPS, prenom: "" }, 400, TC.erreurChamps],
      [{ ...CORPS, motDePasse: "court" }, 400, TC.erreurMotDePasseCourt],
      [{ ...CORPS, majeur: false }, 400, TC.erreurMajeur],
      [{ ...CORPS, accordComptes: false }, 400, TC.erreurAccords],
    ];
    for (const [c, statut, erreur] of cas) {
      const r = await envoyer(c);
      expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([statut, erreur]);
    }
    expect(porte.appels).toEqual([]);
    await envoyer(CORPS);
    porte.appels.length = 0;
    expect((await envoyer({ ...CORPS, courriel: "ONDINE@exemple.fr" })).status).toBe(409);
    expect(porte.appels).toEqual([]);
    vi.stubEnv("CLONE_URL", "");
    expect((await envoyer({ ...CORPS, courriel: "autre@exemple.fr" })).status).toBe(503);
    expect(await comptes()).toEqual(["ondine@exemple.fr"]);
  });

  it("la liste d'attente de la porte ne crée aucun compte", async () => {
    porte.statut = 202;
    const r = await envoyer(CORPS);
    expect(r.status).toBe(202);
    expect(await comptes()).toEqual([]);
  });

  it("un compte qui ne se crée pas fait effacer le clone à la porte : pas d'orphelin", async () => {
    // Sans le jeton d'inscription du clone (secret absent), l'inscription sur invitation refuse le compte.
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    const r = await envoyer(CORPS);
    expect(r.status).toBe(400);
    expect(await comptes()).toEqual([]);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/titulaires", "/interne/effacer"]);
    expect(await etat.db.un("SELECT * FROM clone_compte")).toBeUndefined();
  });

  it("le jeton d'inscription d'un clone ne s'invente pas depuis le navigateur", async () => {
    const auth = etat.auth as ReturnType<typeof betterAuth>;
    for (const faux of ["", "faux", jetonInscriptionClone({ BETTER_AUTH_SECRET: "un-autre-secret" }) ?? ""]) {
      await expect(auth.api.signUpEmail({ body: { name: "X", email: `x${faux.length}@exemple.fr`, password: "un-bon-mot-de-passe" }, headers: new Headers({ [ENTETE_CLONE]: faux }) })).rejects.toThrow();
    }
    expect(await comptes()).toEqual([]);
  });
});
