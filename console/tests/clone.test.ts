import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as inscrire } from "@/app/api/clone/inscription/route";
import { VERSIONS } from "@/lib/accords";
import { optionsAuth, sessionDeClonePermise } from "@/lib/auth";
import { POST as demanderCode } from "@/app/api/clone/code/route";
import { POST as deconnecter } from "@/app/api/clone/deconnexion/route";
import PageAide from "@/app/clone/(logiciel)/aide/page";
import PageBrouillons from "@/app/clone/(logiciel)/brouillons/page";
import PageQuestions from "@/app/clone/(logiciel)/questions/page";
import { ContenuReglages } from "@/app/clone/(logiciel)/reglages/contenu";
import PageSecuriteClone from "@/app/clone/(logiciel)/securite/page";
import PageSources from "@/app/clone/(logiciel)/sources/page";
import { gardeClone } from "@/lib/clone-garde";
import { ENTETE_CLONE, estClone, jetonInscriptionClone, revoquerClone } from "@/lib/clone";
import { cleDeCode, codeVivant, nouveauCode, oublierCode, verifierCode } from "@/lib/clone-code";
import type { Base } from "@/lib/donnees/base";
import { TC } from "@/lib/textes-clone";
import { baseEssai } from "./admin/aides";

// L'inscription d'un clone (lot C1.4b) : le compte ici, le clone à la porte, dans cet ordre et sans orphelin, même quand
// l'inscription des entreprises est sur invitation. La porte est simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, session: null as unknown }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), auth: () => etat.auth, session: async () => etat.session }));

const porte = { statut: 201, deja: false, parrainage: undefined as string | undefined, appels: [] as { chemin: string; corps: Record<string, unknown> }[] };

beforeEach(async () => {
  porte.statut = 201;
  porte.deja = false;
  porte.parrainage = undefined;
  porte.appels.length = 0;
  vi.stubEnv("CONSOLE_INSCRIPTION", "invitation");
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname;
    porte.appels.push({ chemin, corps: JSON.parse(String(init.body)) });
    if (chemin === "/interne/titulaires") {
      if (porte.statut === 202) return Response.json({ liste_attente: true, message: "attente" }, { status: 202 });
      if (porte.statut === 403) return Response.json({ erreur: "pays non ouvert" }, { status: 403 });
      if (porte.statut === 418) return Response.json({ erreur: "bloqué par le pare-feu" }, { status: 403 });
      if (porte.statut === 503) return Response.json({ erreur: "panne" }, { status: 503 });
      if (porte.statut === 409) return Response.json({ erreur: "Un compte existe déjà pour ce courriel." }, { status: 409 });
      const courriel = String(JSON.parse(String(init.body)).courriel);
      return Response.json({ titulaire: courriel === "ondine@exemple.fr" ? "t_essai" : `t_${courriel}`, zone: "europe", ...(porte.deja ? { deja: true } : {}), ...(porte.parrainage ? { parrainage: porte.parrainage } : {}) }, { status: porte.deja ? 200 : 201 });
    }
    return Response.json({ efface: true });
  }));
  etat.session = null;
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "invitation", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const CORPS = { prenom: "Ondine", courriel: "Ondine@exemple.fr", motDePasse: "un-bon-mot-de-passe", pays: "FR", accordConditions: true, accordConfidentialite: true };
/** Le formulaire avec le bon code, demandé juste avant (comme le fait l'écran). */
const avecCode = async (c: Record<string, unknown>) => ({ ...c, code: await nouveauCode(etat.db, String(c.courriel).toLowerCase()) });
const envoyer = (c: unknown) => inscrire(new Request("http://localhost/api/clone/inscription", { method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify(c) }));
/** Better Auth refuse le compte (une fois) : ce qui a été créé avant doit être défait. */
const refuserCompte = () =>
  vi.spyOn((etat.auth as ReturnType<typeof betterAuth>).api, "signUpEmail").mockResolvedValueOnce(Response.json({ message: "refus" }, { status: 400 }) as never);
const comptes = async () => (await etat.db.tous<{ email: string }>('SELECT email FROM "user"')).map((u) => u.email);

describe("l'inscription d'un clone", () => {
  it("refuse une inscription venue d'un autre site, sans rien créer", async () => {
    const c = await avecCode(CORPS);
    const r = await inscrire(new Request("http://localhost/api/clone/inscription", { method: "POST", headers: { origin: "https://ailleurs.example" }, body: JSON.stringify(c) }));
    expect(r.status).toBe(403);
    expect(await comptes()).toEqual([]);
    expect(porte.appels).toEqual([]);
  });

  it("crée le compte et le clone, les lie, ouvre la session, même sur invitation", async () => {
    const r = await envoyer(await avecCode(CORPS));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ suite: "/clone/securite/premiere" });
    expect(r.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(true);
    // Le code du courriel vient d'être vérifié : la session naît prouvée (docs/clone-agent/24, étape 1).
    expect((await etat.db.un<{ v: unknown }>('SELECT "preuveLe" AS v FROM session'))?.v).toBeTruthy();
    expect(await comptes()).toEqual(["ondine@exemple.fr"]);
    const lien = await etat.db.un<{ titulaire: string; zone: string }>("SELECT titulaire, zone FROM clone_compte");
    expect(lien).toEqual({ titulaire: "t_essai", zone: "europe" });
    expect(porte.appels[0]).toMatchObject({ chemin: "/interne/titulaires", corps: { courriel: "ondine@exemple.fr", prenom: "Ondine", pays: "FR", accord_ue: true, consentements: { traitement: true, comptes: true } } });
    // Les deux accords de « Presque fini », gardés avec la version de leur texte sur megga.ai et l'heure (lib/accords.ts).
    const accords = await etat.db.tous<{ accord: string; version: string; donne_le: string; retire_le: string | null }>("SELECT accord, version, donne_le, retire_le FROM compte_accord ORDER BY accord");
    expect(accords.map(({ accord, version, retire_le }) => ({ accord, version, retire_le }))).toEqual([
      { accord: "conditions", version: VERSIONS.conditions, retire_le: null },
      { accord: "confidentialite", version: VERSIONS.confidentialite, retire_le: null },
    ]);
    expect(Date.now() - Date.parse(accords[0].donne_le)).toBeLessThan(60_000);
    // Un compte de clone : refusé aux API des entreprises (estClone), ses sessions de la porte révocables.
    const id = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!.id;
    expect(await estClone(etat.db, id)).toBe(true);
    expect(await estClone(etat.db, "une-entreprise")).toBe(false);
    porte.appels.length = 0;
    await revoquerClone(etat.db, id);
    await revoquerClone(etat.db, "une-entreprise");
    expect(porte.appels).toEqual([{ chemin: "/interne/revoquer", corps: { titulaire: "t_essai" } }]);
  });

  it("refuse sans rien créer : champs, accords, courriel déjà pris, porte absente", async () => {
    const cas: [Record<string, unknown>, number, string][] = [
      [{ ...CORPS, pays: "ZZ" }, 400, TC.erreurChamps],
      // Les pays non ouverts ne sont plus proposés (pas de liste d'attente) : refusés avant la porte.
      [{ ...CORPS, pays: "US" }, 400, TC.erreurChamps],
      [{ ...CORPS, pays: "JP" }, 400, TC.erreurChamps],
      [{ ...CORPS, prenom: "" }, 400, TC.erreurChamps],
      [{ ...CORPS, motDePasse: "court" }, 400, TC.erreurMotDePasseCourt],
      [{ ...CORPS, accordConditions: false }, 400, TC.erreurChamps],
      [{ ...CORPS, accordConfidentialite: undefined }, 400, TC.erreurChamps],
      [{ ...CORPS, accordConditions: "oui" }, 400, TC.erreurChamps],
    ];
    for (const [c, statut, erreur] of cas) {
      const r = await envoyer(c);
      expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([statut, erreur]);
    }
    expect(porte.appels).toEqual([]);
    // Un mauvais code : refusé avant la porte.
    expect((await envoyer({ ...CORPS, code: "000000" })).status).toBe(400);
    expect(porte.appels).toEqual([]);
    await envoyer(await avecCode(CORPS));
    porte.appels.length = 0;
    expect((await envoyer(await avecCode({ ...CORPS, courriel: "ONDINE@exemple.fr" }))).status).toBe(409);
    expect(porte.appels).toEqual([]);
    vi.stubEnv("CLONE_URL", "");
    expect((await envoyer(await avecCode({ ...CORPS, courriel: "autre@exemple.fr" }))).status).toBe(503);
    expect(await comptes()).toEqual(["ondine@exemple.fr"]);
  });

  it("le code de parrainage part avec la naissance ; ignoré, l'écran suivant le dit, et l'inscription se fait quand même", async () => {
    porte.parrainage = "rattache";
    let r = await envoyer(await avecCode({ ...CORPS, parrain: " abcd2345 " }));
    expect([r.status, await r.json()]).toEqual([201, { suite: "/clone/securite/premiere" }]);
    expect(porte.appels[0].corps.parrain).toBe("ABCD2345");
    // Ignoré par la porte (inconnu, suspendu, le sien) : le compte est créé, la suite le dit.
    porte.parrainage = "ignore";
    porte.appels.length = 0;
    r = await envoyer(await avecCode({ ...CORPS, courriel: "deux@exemple.fr", parrain: "ZZZZ2345" }));
    expect([r.status, await r.json()]).toEqual([201, { suite: "/clone/securite/premiere?parrainage=ignore" }]);
    // Mal formé : il ne part pas à la porte, et la suite le dit aussi.
    porte.parrainage = undefined;
    porte.appels.length = 0;
    r = await envoyer(await avecCode({ ...CORPS, courriel: "trois@exemple.fr", parrain: "abc" }));
    expect([r.status, await r.json()]).toEqual([201, { suite: "/clone/securite/premiere?parrainage=ignore" }]);
    expect(porte.appels[0].corps).not.toHaveProperty("parrain");
    // Sans code : rien ne part, rien n'est dit.
    porte.appels.length = 0;
    r = await envoyer(await avecCode({ ...CORPS, courriel: "quatre@exemple.fr", parrain: "" }));
    expect(await r.json()).toEqual({ suite: "/clone/securite/premiere" });
    expect(porte.appels[0].corps).not.toHaveProperty("parrain");
    expect(await comptes()).toHaveLength(4);
  });

  it("pas de liste d'attente : un refus de la porte (pays fermé, places prises) ne crée aucun compte et le dit", async () => {
    porte.statut = 403;
    const c = await avecCode(CORPS);
    const r = await envoyer(c);
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([403, TC.inscriptionFermee]);
    expect(await comptes()).toEqual([]);
    // Le code n'est pas rendu : il ne vaut plus.
    expect((await envoyer(c)).status).toBe(400);
    // Un autre 403 (un pare-feu devant la porte) reste une panne, jamais « fermé ».
    porte.statut = 418;
    const panne = await envoyer(await avecCode({ ...CORPS, courriel: "pare-feu@exemple.fr" }));
    expect([panne.status, ((await panne.json()) as { erreur: string }).erreur]).toEqual([503, TC.erreurGenerale]);
    // Une ancienne porte qui répondrait encore 202 (liste d'attente) : refusé de même, sans compte.
    porte.statut = 202;
    const ancien = await envoyer(await avecCode({ ...CORPS, courriel: "ancien@exemple.fr" }));
    expect(ancien.status).toBe(403);
    expect(await comptes()).toEqual([]);
  });

  it("un compte qui ne se crée pas fait effacer le clone à la porte : pas d'orphelin", async () => {
    refuserCompte();
    const r = await envoyer(await avecCode(CORPS));
    expect(r.status).toBe(400);
    expect(await comptes()).toEqual([]);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/titulaires", "/interne/effacer"]);
    expect(await etat.db.un("SELECT * FROM clone_compte")).toBeUndefined();
    expect(await etat.db.un("SELECT * FROM compte_accord")).toBeUndefined();
  });

  it("le jeton d'inscription d'un clone ne s'invente pas depuis le navigateur", async () => {
    const auth = etat.auth as ReturnType<typeof betterAuth>;
    for (const faux of ["", "faux", jetonInscriptionClone({ BETTER_AUTH_SECRET: "un-autre-secret" }) ?? ""]) {
      await expect(auth.api.signUpEmail({ body: { name: "X", email: `x${faux.length}@exemple.fr`, password: "un-bon-mot-de-passe" }, headers: new Headers({ [ENTETE_CLONE]: faux }) })).rejects.toThrow();
    }
    expect(await comptes()).toEqual([]);
  });

  it("le lien et les accords tombent ensemble : une panne après le lien ne laisse ni compte, ni lien, ni accord, ni titulaire", async () => {
    // La transaction du lien échoue après avoir écrit le lien et les accords : tout est défait, la porte efface le titulaire.
    const transaction = etat.db.transaction.bind(etat.db);
    vi.spyOn(etat.db, "transaction").mockImplementationOnce(async (f) =>
      transaction(async (tx) => {
        await f(tx);
        throw new Error("panne après le lien");
      }),
    );
    const r = await envoyer(await avecCode(CORPS));
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([500, TC.erreurGenerale]);
    expect(await comptes()).toEqual([]);
    expect(await etat.db.tous("SELECT utilisateur FROM clone_compte")).toEqual([]);
    expect(await etat.db.tous("SELECT utilisateur FROM compte_accord")).toEqual([]);
    // Tout ce que le compte a laissé en naissant : sa connexion notée, sa session, son mot de passe.
    expect(await etat.db.tous("SELECT utilisateur FROM compte_connexion")).toEqual([]);
    expect(await etat.db.tous("SELECT id FROM session")).toEqual([]);
    expect(await etat.db.tous("SELECT id FROM account")).toEqual([]);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/titulaires", "/interne/effacer"]);
  });

  it("la base refuse aussi l'effacement : Better Auth supprime au moins le compte", async () => {
    const transaction = etat.db.transaction.bind(etat.db);
    vi.spyOn(etat.db, "transaction")
      .mockImplementationOnce(async (f) =>
        transaction(async (tx) => {
          await f(tx);
          throw new Error("panne après le lien");
        }),
      )
      .mockImplementationOnce(async () => {
        throw new Error("base en panne");
      });
    expect((await envoyer(await avecCode(CORPS))).status).toBe(500);
    expect(await comptes()).toEqual([]);
    expect(await etat.db.tous("SELECT utilisateur FROM clone_compte")).toEqual([]);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/titulaires", "/interne/effacer"]);
  });

  it("une naissance retrouvée (déjà faite par une autre inscription) n'est jamais effacée ; un refus 409 de la porte reste 409", async () => {
    porte.deja = true;
    refuserCompte();
    await envoyer(await avecCode(CORPS));
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/titulaires"]);
    porte.statut = 409;
    const r = await envoyer(await avecCode({ ...CORPS, courriel: "conflit@exemple.fr" }));
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([409, TC.erreurDejaInscrit]);
  });

  it("un mauvais code ne dit pas si le courriel a un compte ; une porte en panne rend le code, qui vaut encore", async () => {
    await envoyer(await avecCode(CORPS));
    const r = await envoyer({ ...CORPS, code: "000000" });
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([400, TC.erreurCode]);
    porte.statut = 503;
    const autre = await avecCode({ ...CORPS, courriel: "panne@exemple.fr" });
    expect((await envoyer(autre)).status).toBe(503);
    porte.statut = 201;
    expect((await envoyer(autre)).status).toBe(201);
  });

  it("la déconnexion (de la console comme de Better Auth) révoque les sessions de la porte ; une autre origine est refusée", async () => {
    const r = await envoyer(await avecCode(CORPS));
    const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    porte.appels.length = 0;
    const sortie = (origine: string) => deconnecter(new Request("http://localhost/api/clone/deconnexion", { method: "POST", headers: { origin: origine, cookie } }));
    expect((await sortie("https://ailleurs.test")).status).toBe(403);
    expect(porte.appels).toEqual([]);
    const auth = etat.auth as ReturnType<typeof betterAuth>;
    await auth.api.signOut({ headers: new Headers({ cookie }) });
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/revoquer"]);
  });

  it("un compte de clone n'ouvre de session que par son mot de passe et sa double authentification", () => {
    // Google, Microsoft, Apple au retour (/callback/:id) : permis, le code suit s'il est posé (tests/fournisseurs.test.ts).
    for (const ok of ["/sign-in/email", "/sign-up/email", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/callback/:id"]) expect(sessionDeClonePermise(ok), ok).toBe(true);
    for (const non of ["/callback/google", "/sign-in/social", "/oauth2/callback/x", "/admin/impersonate-user"]) expect(sessionDeClonePermise(non), non).toBe(false);
  });

  it("la garde de l'espace : la connexion, puis l'inscription, puis l'espace, double authentification posée ou non", async () => {
    await expect(gardeClone()).rejects.toThrow("redirect:/connexion");
    etat.session = { user: { id: "u1", name: "Ondine", twoFactorEnabled: false } };
    await expect(gardeClone()).rejects.toThrow("redirect:/clone/inscription");
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('u1', 't1', 'europe', 'x')");
    expect(await gardeClone()).toMatchObject({ etape: "pret", deuxFacteurs: false });
    const compte = () => ContenuReglages({ chemin: ["compte"], recherche: {}, pleinePage: true });
    expect(await compte()).toBeTruthy(); // proposée, pas imposée
    etat.session = { user: { id: "u1", name: "Ondine", twoFactorEnabled: true } };
    expect(await gardeClone()).toMatchObject({ etape: "pret", prenom: "Ondine", lien: { titulaire: "t1" }, deuxFacteurs: true });
    // Posée ou non, Compte et sécurité reste ouvert : les clés d'accès et la double authentification s'y gèrent.
    expect(await compte()).toBeTruthy();
    // L'adresse d'avant y mène, avec le retour d'un fournisseur (Comptes liés), que Better Auth y envoie toujours.
    await expect(PageSecuriteClone({ searchParams: Promise.resolve({ lie: "google" }) } as never)).rejects.toThrow("redirect:/clone/reglages/compte?lie=google");
  });

  it("Aide : l'identifiant de support, tiré à la première visite, puis le même (lot 4 de l'audit)", async () => {
    const aide = () => ContenuReglages({ chemin: ["aide"], recherche: {}, pleinePage: false });
    await expect(aide()).rejects.toThrow("redirect:/connexion");
    // L'adresse d'avant mène à la section des Réglages.
    await expect(PageAide()).rejects.toThrow("redirect:/clone/reglages/aide");
    etat.session = { user: { id: "u1", name: "Ondine", twoFactorEnabled: false } };
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('u1', 't1', 'europe', 'x')");
    expect(await aide()).toBeTruthy();
    const lu = async () => (await etat.db.tous<{ identifiant: string }>("SELECT identifiant FROM clone_support WHERE utilisateur = 'u1'")).map((l) => l.identifiant);
    const [identifiant] = await lu();
    expect(identifiant).toMatch(/^MG-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
    await aide();
    expect(await lu()).toEqual([identifiant]);
  });

  it("Questions, Brouillons, Mes sources : leurs adresses d'avant mènent à leur place (Q12 de l'audit)", async () => {
    await expect(PageQuestions()).rejects.toThrow("redirect:/clone/apprendre");
    await expect(PageBrouillons()).rejects.toThrow("redirect:/clone/a-valider");
    await expect(PageSources()).rejects.toThrow("redirect:/clone/reglages/applications/gmail");
  });

  it("un lien qui ne s'écrit pas défait le compte et le titulaire", async () => {
    await etat.db.executer("DROP TABLE clone_compte");
    const r = await envoyer(await avecCode(CORPS));
    expect(r.status).toBe(500);
    expect(await comptes()).toEqual([]);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/interne/titulaires", "/interne/effacer"]);
  });
});

describe("le code envoyé au courriel", () => {
  const demander = (ip: string, courriel = "x@exemple.fr", origine = "http://localhost") =>
    demanderCode(new Request("http://localhost/api/clone/code", { method: "POST", headers: { "x-forwarded-for": ip, origin: origine }, body: JSON.stringify({ courriel }) }));

  it("deux envois en même temps ne se heurtent pas ; oublier un code n'efface jamais un plus récent", async () => {
    const k = cleDeCode("preuve", "u1", "camille@exemple.fr");
    await Promise.all([nouveauCode(etat.db, k), nouveauCode(etat.db, k)]);
    expect(Number((await etat.db.un<{ n: unknown }>("SELECT COUNT(*) AS n FROM clone_code WHERE courriel = ?", k))?.n)).toBe(1);
    const ancien = await nouveauCode(etat.db, k);
    const recent = await nouveauCode(etat.db, k);
    if (ancien !== recent) {
      await oublierCode(etat.db, k, ancien);
      expect(await codeVivant(etat.db, k)).toBe(true);
    }
    await oublierCode(etat.db, k, recent);
    expect(await codeVivant(etat.db, k)).toBe(false);
  });

  it("refuse une demande venue d'un autre site, ou sans origine, et n'envoie rien", async () => {
    expect((await demander("203.0.113.20", "a@exemple.fr", "https://ailleurs.example")).status).toBe(403);
    const sans = await demanderCode(new Request("http://localhost/api/clone/code", { method: "POST", headers: { "x-forwarded-for": "203.0.113.21" }, body: JSON.stringify({ courriel: "a@exemple.fr" }) }));
    expect(sans.status).toBe(403);
    expect(await etat.db.un("SELECT courriel FROM clone_code WHERE courriel = 'a@exemple.fr'")).toBeUndefined();
  });

  it("répond pareil pour tout courriel valable, et limite à 5 demandes par heure, par adresse comme par courriel", async () => {
    const statuts = [];
    for (let i = 0; i < 6; i++) statuts.push((await demander("203.0.113.7", `c${i}@exemple.fr`)).status);
    expect(statuts).toEqual([204, 204, 204, 204, 204, 429]);
    expect((await demander("203.0.113.8")).status).toBe(204);
    const parCourriel = [];
    for (let i = 0; i < 6; i++) parCourriel.push((await demander(`198.51.100.${i}`, "cible@exemple.fr")).status);
    expect(parCourriel).toEqual([204, 204, 204, 204, 204, 429]);
    expect((await demander("203.0.113.9", "pas-un-courriel")).status).toBe(400);
  });

  it("un code ne vaut qu'une fois, et pas après cinq mauvais essais", async () => {
    const bon = await nouveauCode(etat.db, "u@exemple.fr");
    const deux = await Promise.all([verifierCode(etat.db, "u@exemple.fr", bon), verifierCode(etat.db, "u@exemple.fr", bon)]);
    expect(deux.filter(Boolean)).toHaveLength(1);
    expect(await verifierCode(etat.db, "u@exemple.fr", bon)).toBeNull();
    const autre = await nouveauCode(etat.db, "u@exemple.fr");
    await Promise.all(Array.from({ length: 20 }, () => verifierCode(etat.db, "u@exemple.fr", "999999")));
    expect(await verifierCode(etat.db, "u@exemple.fr", autre)).toBeNull();
    expect((await etat.db.un<{ essais: number }>("SELECT essais FROM clone_code WHERE courriel = 'u@exemple.fr'"))?.essais).toBe(5);
  });
});
