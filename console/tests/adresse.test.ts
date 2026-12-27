import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as route } from "@/app/api/clone/adresse/route";
import { optionsAuth } from "@/lib/auth";
import { oublierSessions } from "@/lib/clone";
import { actuelleVerifiee, CHANGEMENT_MS, commencer, masquer, poserNouvelle } from "@/lib/clone-adresse";
import { nouveauCode } from "@/lib/clone-code";
import type { Base, Valeur } from "@/lib/donnees/base";
import { PREUVE_MS } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai } from "./admin/aides";
import { sujetDe } from "./courriels-aides";
import { sousOptionB } from "./recopie-aides";

// Changer le courriel d'un clone (docs/clone-agent/24) : un code à l'adresse actuelle, un code à la nouvelle, la confirmation ;
// la porte d'abord, puis le compte ; les autres sessions fermées ; l'ancienne adresse prévenue. La porte et l'envoi des
// courriels sont simulés.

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

const porte = { appels: [] as { chemin: string; corps: Record<string, unknown> }[], refus: null as { statut: number; erreur: string } | null };

beforeEach(async () => {
  oublierSessions();
  porte.appels.length = 0;
  porte.refus = null;
  etat.courriels.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      const corps = init.body ? JSON.parse(String(init.body)) : {};
      porte.appels.push({ chemin, corps });
      if (chemin === "/interne/courriel" && porte.refus) return Response.json({ erreur: porte.refus.erreur }, { status: porte.refus.statut });
      return Response.json(chemin === "/interne/courriel" ? { change: true } : { revoque: true });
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
const cookieDe = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");

/** Un clone inscrit (ondine@exemple.fr), lié au titulaire t1 : son cookie et son identifiant. */
async function inscrire(courriel = "ondine@exemple.fr", titulaire = "t1"): Promise<{ cookie: string; id: string }> {
  const r = await api().signUpEmail({ body: { name: "Ondine", email: courriel, password: MOT_DE_PASSE }, asResponse: true });
  const id = ((await r.json()) as { user: { id: string } }).user.id;
  await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", id, titulaire);
  return { cookie: cookieDe(r), id };
}

const geste = (cookie: string, corps: Record<string, unknown>) =>
  route(new Request("http://localhost/api/clone/adresse", { method: "POST", headers: { origin: "http://localhost", cookie, "content-type": "application/json" }, body: JSON.stringify(corps) }));

/** Le dernier code envoyé à cette adresse, lu dans le courriel. */
const codeA = (a: string) => etat.courriels.filter((m) => m.a === a).at(-1)!.texte.match(/\d{6}/)![0];

/** Le parcours jusqu'à la confirmation, sans confirmer. */
async function jusquAConfirmer(cookie: string, nouvelle = "camille.martin@exemple.ch"): Promise<void> {
  expect((await geste(cookie, { geste: "actuelle" })).status).toBe(204);
  expect((await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") })).status).toBe(204);
  expect((await geste(cookie, { geste: "nouvelle", courriel: nouvelle })).status).toBe(204);
  expect((await geste(cookie, { geste: "verifier-nouvelle", code: codeA(nouvelle.toLowerCase()) })).status).toBe(200);
}

const courrielDuCompte = async (id: string) => (await etat.db.un<{ email: string }>('SELECT email FROM "user" WHERE id = ?', id))!.email;
const appelsCourriel = () => porte.appels.filter((a) => a.chemin === "/interne/courriel");

describe("changer de courriel", () => {
  it("sans mot de passe, ou quand la lecture échoue : le code part, sans dire de le changer", async () => {
    const { cookie, id } = await inscrire();
    const un = etat.db.un.bind(etat.db);
    const panne = vi.spyOn(etat.db, "un").mockImplementation(((sql: string, ...v: never[]) => (sql.includes("SELECT password FROM account") ? Promise.reject(new Error("panne")) : un(sql, ...v))) as typeof etat.db.un);
    const lu = () => etat.courriels.at(-1)!.texte.replace(/[\s\u00a0]+/g, " ");
    expect((await geste(cookie, { geste: "actuelle" })).status).toBe(204);
    panne.mockRestore();
    expect(lu()).toContain("ne le donnez à personne.");
    await etat.db.ecrire(`DELETE FROM account WHERE "userId" = ? AND "providerId" = 'credential'`, id);
    etat.courriels.length = 0;
    expect((await geste(cookie, { geste: "actuelle" })).status).toBe(204);
    expect(lu()).toContain("ne le donnez à personne.");
  });

  it("le parcours entier : deux codes, la porte puis le compte, les autres sessions fermées, l'ancienne adresse prévenue", async () => {
    const { cookie, id } = await inscrire();
    const autre = cookieDe(await api().signInEmail({ body: { email: "ondine@exemple.fr", password: MOT_DE_PASSE }, asResponse: true }));
    expect((await geste(cookie, { geste: "actuelle" })).status).toBe(204);
    expect(etat.courriels.at(-1)).toMatchObject({ a: "ondine@exemple.fr", sujet: sujetDe("c-adresse") });
    expect(etat.courriels.at(-1)!.texte.replace(/[\s\u00a0]+/g, " ")).toContain("changez votre mot de passe.");
    expect((await geste(cookie, { geste: "verifier-actuelle", code: "000000" })).status).toBe(400);
    expect((await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") })).status).toBe(204);
    expect((await geste(cookie, { geste: "nouvelle", courriel: "Camille.Martin@Exemple.ch" })).status).toBe(204);
    expect(etat.courriels.at(-1)).toMatchObject({ a: "camille.martin@exemple.ch", sujet: sujetDe("c-nouvelle") });
    const v = await geste(cookie, { geste: "verifier-nouvelle", code: codeA("camille.martin@exemple.ch") });
    expect(await v.json()).toEqual({ actuelle: "ondine@exemple.fr", nouvelle: "camille.martin@exemple.ch" });

    const r = await geste(cookie, { geste: "confirmer" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ courriel: "camille.martin@exemple.ch" });
    expect(appelsCourriel()).toEqual([{ chemin: "/interne/courriel", corps: { titulaire: "t1", courriel: "camille.martin@exemple.ch" } }]);
    expect(await courrielDuCompte(id)).toBe("camille.martin@exemple.ch");
    // La session de ce navigateur reste ; l'autre est fermée, et celles de la porte aussi.
    expect(await api().getSession({ headers: new Headers({ cookie }) })).not.toBeNull();
    expect(await api().getSession({ headers: new Headers({ cookie: autre }) })).toBeNull();
    expect(porte.appels.map((a) => a.chemin)).toContain("/interne/revoquer");
    // L'ancienne adresse est prévenue, la nouvelle à demi cachée ; la nouvelle adresse reçoit le sien.
    const fin = etat.courriels.slice(-2);
    expect(fin.find((m) => m.a === "ondine@exemple.fr")).toMatchObject({ sujet: sujetDe("s-adresse"), texte: expect.stringContaining("c***@exemple.ch") });
    expect(fin.find((m) => m.a === "ondine@exemple.fr")!.texte).not.toContain("camille.martin");
    expect(fin.find((m) => m.a === "camille.martin@exemple.ch")).toMatchObject({ sujet: sujetDe("s-nouvelle") });
    // La connexion se fait avec la nouvelle adresse, plus avec l'ancienne.
    await expect(api().signInEmail({ body: { email: "camille.martin@exemple.ch", password: MOT_DE_PASSE } })).resolves.toBeTruthy();
    await expect(api().signInEmail({ body: { email: "ondine@exemple.fr", password: MOT_DE_PASSE } })).rejects.toThrow();
  });

  // D3 (phase 6 de la base, lot 4) : sous l'option B, l'adresse changée n'est acquittée que recopiée.
  it("sous l'option B, la recopie en retard : 503 ; l'adresse est changée ici, pas acquittée", async () => {
    const { cookie, id } = await inscrire();
    expect((await geste(cookie, { geste: "actuelle" })).status).toBe(204);
    expect((await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") })).status).toBe(204);
    expect((await geste(cookie, { geste: "nouvelle", courriel: "camille.martin@exemple.ch" })).status).toBe(204);
    expect((await geste(cookie, { geste: "verifier-nouvelle", code: codeA("camille.martin@exemple.ch") })).status).toBe(200);
    const b = await sousOptionB(6);
    expect((await geste(cookie, { geste: "confirmer" })).status).toBe(503);
    expect(b.demandes()).toBe(1);
    expect(await courrielDuCompte(id)).toBe("camille.martin@exemple.ch");
  });

  it("les étapes se suivent dans l'ordre, dans la même session", async () => {
    const { cookie } = await inscrire();
    expect((await geste(cookie, { geste: "verifier-actuelle", code: "123456" })).status).toBe(409);
    await geste(cookie, { geste: "actuelle" });
    // Pas de nouvelle adresse avant le code de l'actuelle, pas de confirmation avant le code de la nouvelle.
    expect((await geste(cookie, { geste: "nouvelle", courriel: "x@exemple.fr" })).status).toBe(409);
    await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") });
    await geste(cookie, { geste: "nouvelle", courriel: "x@exemple.fr" });
    expect((await geste(cookie, { geste: "confirmer" })).status).toBe(409);
    // Une autre session du même compte ne reprend pas le parcours.
    const autre = cookieDe(await api().signInEmail({ body: { email: "ondine@exemple.fr", password: MOT_DE_PASSE }, asResponse: true }));
    expect((await geste(autre, { geste: "verifier-nouvelle", code: codeA("x@exemple.fr") })).status).toBe(409);
    expect(appelsCourriel()).toHaveLength(0);
  });

  it("une nouvelle adresse posée pendant que le code de la précédente se vérifie n'est jamais marquée vérifiée", async () => {
    const { cookie, id } = await inscrire();
    expect((await geste(cookie, { geste: "actuelle" })).status).toBe(204);
    expect((await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") })).status).toBe(204);
    expect((await geste(cookie, { geste: "nouvelle", courriel: "a@exemple.fr" })).status).toBe(204);
    // La course : le code de a@ vient d'être consommé quand une requête « nouvelle » pose b@, avant que a@ soit marquée.
    const ecrire = etat.db.ecrire;
    let course = true;
    etat.db.ecrire = async (sql: string, ...p: Valeur[]) => {
      const r = await ecrire(sql, ...p);
      if (course && sql.startsWith("DELETE FROM clone_code")) {
        course = false;
        expect((await geste(cookie, { geste: "nouvelle", courriel: "b@exemple.fr" })).status).toBe(204);
      }
      return r;
    };
    const v = await geste(cookie, { geste: "verifier-nouvelle", code: codeA("a@exemple.fr") });
    etat.db.ecrire = ecrire;
    expect(course).toBe(false);
    expect([v.status, await v.json()]).toEqual([409, { erreur: TC.adresseExpiree }]);
    // b@, dont aucun code n'a été donné, ne se confirme pas.
    expect(await (await geste(cookie, { geste: "confirmer" })).json()).toEqual({ erreur: TC.adresseExpiree });
    expect(await courrielDuCompte(id)).toBe("ondine@exemple.fr");
    expect(appelsCourriel()).toHaveLength(0);
  });

  it("un changement recommencé par une autre session pendant que le code de l'actuelle se vérifie n'en hérite pas", async () => {
    const { cookie, id } = await inscrire();
    const autre = cookieDe(await api().signInEmail({ body: { email: "ondine@exemple.fr", password: MOT_DE_PASSE }, asResponse: true }));
    expect((await geste(cookie, { geste: "actuelle" })).status).toBe(204);
    const code = codeA("ondine@exemple.fr");
    // La course : le code de cette session vient d'être consommé quand l'autre session recommence le changement.
    const ecrire = etat.db.ecrire;
    let course = true;
    etat.db.ecrire = async (sql: string, ...p: Valeur[]) => {
      const r = await ecrire(sql, ...p);
      if (course && sql.startsWith("DELETE FROM clone_code")) {
        course = false;
        expect((await geste(autre, { geste: "actuelle" })).status).toBe(204);
      }
      return r;
    };
    const v = await geste(cookie, { geste: "verifier-actuelle", code });
    etat.db.ecrire = ecrire;
    expect(course).toBe(false);
    expect([v.status, await v.json()]).toEqual([409, { erreur: TC.adresseExpiree }]);
    // L'autre session n'a donné aucun code : son adresse actuelle n'est pas vérifiée.
    expect((await geste(autre, { geste: "nouvelle", courriel: "x@exemple.fr" })).status).toBe(409);
    expect((await etat.db.un<{ v: unknown }>("SELECT actuelle_le AS v FROM clone_adresse WHERE utilisateur = ?", id))?.v).toBeNull();
    expect(etat.courriels.some((m) => m.a === "x@exemple.fr")).toBe(false);
  });

  it("une nouvelle adresse ne se pose que dans le changement de sa session, l'actuelle vérifiée", async () => {
    const { id } = await inscrire();
    await commencer(etat.db, id, "s1");
    expect(await poserNouvelle(etat.db, id, "s1", "a@exemple.fr")).toBe(false);
    expect(await actuelleVerifiee(etat.db, id, "s1")).toBe(true);
    // Une autre session recommence : la première n'écrit plus rien dans son changement.
    await commencer(etat.db, id, "s2");
    expect(await actuelleVerifiee(etat.db, id, "s1")).toBe(false);
    expect(await poserNouvelle(etat.db, id, "s1", "a@exemple.fr")).toBe(false);
    expect(await etat.db.un("SELECT session, actuelle_le, nouvelle FROM clone_adresse WHERE utilisateur = ?", id)).toEqual({ session: "s2", actuelle_le: null, nouvelle: null });
  });

  it("après 15 minutes, tout est à recommencer", async () => {
    const { cookie } = await inscrire();
    await jusquAConfirmer(cookie);
    const t = new Date(Date.now() - CHANGEMENT_MS - 1000).toISOString();
    await etat.db.ecrire("UPDATE clone_adresse SET commence_le = ?", t);
    expect(await (await geste(cookie, { geste: "confirmer" })).json()).toEqual({ erreur: TC.adresseExpiree });
    expect(appelsCourriel()).toHaveLength(0);
  });

  it("un code d'inscription, ou celui d'une autre adresse, ne vaut pas", async () => {
    const { cookie } = await inscrire();
    await geste(cookie, { geste: "actuelle" });
    const inscription = await nouveauCode(etat.db, "ondine@exemple.fr");
    expect((await geste(cookie, { geste: "verifier-actuelle", code: inscription })).status).toBe(400);
    await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") });
    await geste(cookie, { geste: "nouvelle", courriel: "a@exemple.fr" });
    const codeDeA = codeA("a@exemple.fr");
    // La nouvelle adresse change : le code de la précédente ne vaut plus pour elle.
    await geste(cookie, { geste: "nouvelle", courriel: "b@exemple.fr" });
    expect((await geste(cookie, { geste: "verifier-nouvelle", code: codeDeA === codeA("b@exemple.fr") ? "000000" : codeDeA })).status).toBe(400);
  });

  it("la même adresse, ou une adresse invalide : refusées", async () => {
    const { cookie } = await inscrire();
    await geste(cookie, { geste: "actuelle" });
    await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") });
    expect(await (await geste(cookie, { geste: "nouvelle", courriel: "Ondine@exemple.fr" })).json()).toEqual({ erreur: TC.adresseIdentique });
    expect((await geste(cookie, { geste: "nouvelle", courriel: "pas-une-adresse" })).status).toBe(400);
    expect((await geste(cookie, { geste: "inconnu" })).status).toBe(400);
  });

  it("une adresse qui a déjà un compte : la même réponse à la saisie, le refus à la confirmation, rien ne change", async () => {
    await inscrire("pris@exemple.fr", "t2");
    const { cookie, id } = await inscrire();
    await geste(cookie, { geste: "actuelle" });
    await geste(cookie, { geste: "verifier-actuelle", code: codeA("ondine@exemple.fr") });
    // Rien ne dit ici que l'adresse est inscrite : le code part comme pour une autre.
    expect((await geste(cookie, { geste: "nouvelle", courriel: "pris@exemple.fr" })).status).toBe(204);
    await geste(cookie, { geste: "verifier-nouvelle", code: codeA("pris@exemple.fr") });
    expect(await (await geste(cookie, { geste: "confirmer" })).json()).toEqual({ erreur: TC.adresseIndisponible });
    expect(appelsCourriel()).toHaveLength(0);
    expect(await courrielDuCompte(id)).toBe("ondine@exemple.fr");
  });

  it("la porte refuse l'adresse (déjà dans l'annuaire) : le compte ne change pas", async () => {
    const { cookie, id } = await inscrire();
    await jusquAConfirmer(cookie);
    porte.refus = { statut: 409, erreur: "adresse indisponible" };
    expect(await (await geste(cookie, { geste: "confirmer" })).json()).toEqual({ erreur: TC.adresseIndisponible });
    expect(await courrielDuCompte(id)).toBe("ondine@exemple.fr");
    porte.refus = { statut: 500, erreur: "panne" };
    expect((await geste(cookie, { geste: "confirmer" })).status).toBe(503);
    expect(await courrielDuCompte(id)).toBe("ondine@exemple.fr");
  });

  it("le compte refuse après la porte : la porte reprend l'ancienne adresse", async () => {
    const { cookie, id } = await inscrire();
    await jusquAConfirmer(cookie);
    // L'adresse est prise dans le compte entre la vérification et l'écriture.
    const contexte = await (etat.auth as A).$context;
    const mise = vi.spyOn(contexte.internalAdapter, "updateUser").mockRejectedValueOnce(new Error("unique"));
    expect(await (await geste(cookie, { geste: "confirmer" })).json()).toEqual({ erreur: TC.adresseIndisponible });
    mise.mockRestore();
    expect(appelsCourriel().map((a) => a.corps.courriel)).toEqual(["camille.martin@exemple.ch", "ondine@exemple.fr"]);
    expect(await courrielDuCompte(id)).toBe("ondine@exemple.fr");
  });

  it("un compte qui a l'application donne d'abord sa preuve d'identité, et la redonne si elle a passé ses 10 minutes", async () => {
    const { cookie: inscrit, id } = await inscrire();
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, id);
    const recul = new Date(Date.now() - PREUVE_MS - 60_000).toISOString();
    await etat.db.ecrire('UPDATE session SET "preuveLe" = NULL, "forteLe" = NULL');
    expect(await (await geste(inscrit, { geste: "actuelle" })).json()).toEqual({ erreur: T.preuveAttendue, preuve: true });
    expect(etat.courriels).toHaveLength(0);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', new Date().toISOString());
    await jusquAConfirmer(inscrit);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', recul);
    expect((await geste(inscrit, { geste: "confirmer" })).status).toBe(403);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', new Date().toISOString());
    expect((await geste(inscrit, { geste: "confirmer" })).status).toBe(200);
  });

  it("sans session, sans clone, ou d'une autre origine : refusé", async () => {
    expect((await geste("", { geste: "actuelle" })).status).toBe(401);
    const r = await api().signUpEmail({ body: { name: "Sans", email: "sans@exemple.fr", password: MOT_DE_PASSE }, asResponse: true });
    expect((await geste(cookieDe(r), { geste: "actuelle" })).status).toBe(401);
    const { cookie } = await inscrire();
    const ailleurs = await route(new Request("http://localhost/api/clone/adresse", { method: "POST", headers: { origin: "https://pirate.test", cookie }, body: JSON.stringify({ geste: "actuelle" }) }));
    expect(ailleurs.status).toBe(403);
  });

  it("l'adresse à demi cachée", () => {
    expect(masquer("camille.martin@exemple.ch")).toBe("c***@exemple.ch");
  });
});
