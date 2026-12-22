import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as demanderCodeInscription } from "@/app/api/clone/code/route";
import { POST as demanderCode } from "@/app/api/clone/inscription/compte/code/route";
import * as routeCompte from "@/app/api/clone/inscription/compte/route";
import { DELETE as changerDeCompte, POST as finirFournisseur } from "@/app/api/clone/inscription/fournisseur/route";
import { FormulaireClone } from "@/app/clone/inscription/formulaire";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { lireJournal } from "@/lib/admin/journal";
import { cleDeCode, nouveauCode } from "@/lib/clone-code";
import { clientDEntreprise } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { lienDuCompte } from "@/lib/espace";
import { paysTries } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";
import { acces, baseEssai, compte, membre } from "./admin/aides";

// Ouvrir son clone depuis le compte d'une entreprise (docs/clones-et-agents.md, règle 7 ; api/clone/inscription/compte). Qui
// passe : un client d'une entreprise (externe en cours), connecté, sans clone, qui donne son prénom, son pays, les deux
// accords et le code reçu à l'adresse de son compte. Qui ne passe pas : l'équipe de MEGGA, un compte sans place, un accès
// terminé, une session d'un autre onglet. Rien n'efface jamais ce compte d'ici. La porte du clone est simulée.

type Session = { user: { id: string; email: string; name: string }; session: { token: string } } | null;
const etat = vi.hoisted(() => ({
  db: undefined as unknown as Base,
  session: null as unknown,
  ecrits: [] as unknown[],
  courriels: [] as { a: string; id: string }[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, refresh: () => {}, push: () => {} }),
  usePathname: () => "/clone/inscription/accords",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async () => etat.session,
  auth: () => ({
    $context: Promise.resolve({
      internalAdapter: {
        updateUser: async (id: string, d: unknown) => void etat.ecrits.push(["compte", id, d]),
        updateSession: async (jeton: string, d: Record<string, unknown>) => void etat.ecrits.push(["session", jeton, Object.keys(d)]),
      },
    }),
  }),
}));
vi.mock("@/lib/courriel-modele", async (original) => ({
  ...(await original<typeof import("@/lib/courriel-modele")>()),
  envoyerCourriel: async (a: string, d: { id: string }) => void etat.courriels.push({ a, id: d.id }),
}));

const porte = { appels: [] as { chemin: string; corps: Record<string, unknown> }[], statut: 201, reponse: { titulaire: "t_patron", zone: "europe" } as unknown };
const ESPACE = JSON.stringify(["clients.voir", "versions.preparer"]);
const APP = "https://app.megga.ai";
const ACCORDS = { prenom: "Camille", pays: "FR", accordConditions: true, accordConfidentialite: true };

const session = (id: string): Session => ({ user: { id, email: `${id}@megga.test`, name: id.toUpperCase() }, session: { token: `jeton-${id}` } });
const requete = (corps: unknown, o: { compte?: string | null; origine?: string | null; methode?: string } = {}) =>
  new Request(`${APP}/api/clone/inscription/compte`, {
    method: o.methode ?? "POST",
    headers: {
      "content-type": "application/json",
      ...(o.origine === null ? {} : { origin: o.origine ?? APP }),
      ...(o.compte === null ? {} : { [ENTETE_COMPTE]: o.compte ?? (etat.session as Session)?.user.id ?? "" }),
    },
    body: o.methode === "DELETE" ? undefined : JSON.stringify(corps),
  });
const ouvrir = (corps: unknown, o?: Parameters<typeof requete>[1]) => routeCompte.POST(requete(corps, o));
/** Le code qui ouvre le clone de ce compte : lié au compte, envoyé à son adresse (api/clone/inscription/compte/code). */
const codeDe = (id: string) => nouveauCode(etat.db, cleDeCode("ouverture", id, `${id}@megga.test`));
const lie = async (id: string) => etat.db.un<{ titulaire: string }>("SELECT titulaire FROM clone_compte WHERE utilisateur = ?", id);

beforeEach(async () => {
  etat.session = null;
  etat.ecrits.length = 0;
  etat.courriels.length = 0;
  porte.appels.length = 0;
  porte.statut = 201;
  porte.reponse = { titulaire: "t_patron", zone: "europe" };
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", APP);
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      if (u.origin !== "http://porte.test") throw new Error(`réseau fermé aux essais : ${url}`);
      porte.appels.push({ chemin: u.pathname, corps: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  etat.db = await baseEssai();
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", ESPACE);
  await membre(etat.db, { utilisateur: "patron", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("un client d'une entreprise ouvre son clone", () => {
  it("avec ses accords et le code reçu à l'adresse de son compte : le clone naît, lié à ce compte", async () => {
    etat.session = session("patron");
    const code = await codeDe("patron");
    const r = await ouvrir({ ...ACCORDS, code });
    expect(r.status).toBe(201);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ suite: "/clone/securite/premiere" });
    // Né à la porte avec l'adresse du compte (jamais une adresse du corps), le prénom et le pays donnés.
    expect(porte.appels).toEqual([{ chemin: "/interne/titulaires", corps: expect.objectContaining({ courriel: "patron@megga.test", prenom: "Camille", pays: "FR" }) }]);
    expect(await lie("patron")).toEqual({ titulaire: "t_patron" });
    // Les deux accords notés, avec leur version ; le prénom au compte, l'adresse prouvée par le code, la session prouvée.
    expect((await etat.db.tous<{ accord: string }>("SELECT accord FROM compte_accord WHERE utilisateur = 'patron' ORDER BY accord")).map((x) => x.accord)).toEqual(["conditions", "confidentialite"]);
    expect(etat.ecrits).toEqual([["compte", "patron", { name: "Camille", emailVerified: true }], ["session", "jeton-patron", ["preuveLe"]]]);
    // Sa place dans l'entreprise n'a pas bougé.
    expect(await clientDEntreprise(etat.db, { id: "patron", email: "patron@megga.test", name: "PATRON" })).toBe(true);
    // Le journal de l'administration le note : un membre d'une entreprise a désormais un clone.
    const journal = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;
    expect(journal.filter((l) => l.action === "compte.cloneOuvert")).toMatchObject([{ qui: "patron", resultat: "ok" }]);
  });

  it("le code est exigé, toujours : sans lui, faux, ou celui d'une autre adresse, rien ne naît", async () => {
    etat.session = session("patron");
    const sien = await codeDe("patron");
    // Le code de l'inscription de la même adresse (n'importe qui peut le demander), et celui d'un autre compte : aucun ne vaut.
    const inscription = await nouveauCode(etat.db, "patron@megga.test");
    await membre(etat.db, { utilisateur: "voisin", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    const voisin = await codeDe("voisin");
    const faux = [0, 1, 2, 3].map((n) => String(n).padStart(6, "0")).find((c) => c !== sien) as string;
    for (const code of [undefined, "", faux, inscription === sien ? faux : inscription, voisin === sien ? faux : voisin]) {
      const r = await ouvrir({ ...ACCORDS, ...(code === undefined ? {} : { code }) });
      expect(r.status, String(code)).toBe(400);
      expect(await r.json()).toEqual({ erreur: TC.erreurCode });
    }
    expect(porte.appels).toEqual([]);
    expect(await lie("patron")).toBeUndefined();
    expect(etat.ecrits).toEqual([]);
    // Une adresse glissée dans le corps ne remplace pas celle du compte : le code de cette autre adresse ne vaut rien.
    const r = await ouvrir({ ...ACCORDS, courriel: "autre@megga.test", code: await nouveauCode(etat.db, "autre@megga.test") });
    expect(r.status).toBe(400);
    expect(porte.appels).toEqual([]);
    // Cinq essais au plus par code : le code du compte lui-même ne vaut plus après eux. Les refus ci-dessus les ont usés.
    expect((await ouvrir({ ...ACCORDS, code: sien })).status).toBe(400);
    expect((await ouvrir({ ...ACCORDS, code: await codeDe("patron") })).status).toBe(201);
  });

  it("le prénom, le pays et les deux accords, comme toute inscription", async () => {
    etat.session = session("patron");
    const code = await codeDe("patron");
    for (const corps of [
      { ...ACCORDS, prenom: "" },
      { ...ACCORDS, prenom: "12" },
      { ...ACCORDS, pays: "ZZ" },
      { ...ACCORDS, accordConditions: false },
      { ...ACCORDS, accordConfidentialite: undefined },
      null,
    ]) {
      const r = await ouvrir(corps === null ? null : { ...corps, code });
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ erreur: TC.erreurChamps });
    }
    expect(porte.appels).toEqual([]);
    // Les refus de champs n'ont pas usé le code : il vaut encore.
    expect((await ouvrir({ ...ACCORDS, code })).status).toBe(201);
  });

  it("déjà son clone : la suite, sans rien refaire", async () => {
    etat.session = session("patron");
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('patron', 't_deja', 'europe', 'x')");
    const r = await ouvrir({});
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ suite: "/clone" });
    expect(porte.appels).toEqual([]);
    expect(await lie("patron")).toEqual({ titulaire: "t_deja" });
  });

  it("la porte fermée ou muette : un refus, rien de lié, le code rendu quand elle n'a pas répondu", async () => {
    etat.session = session("patron");
    const code = await codeDe("patron");
    porte.statut = 403;
    porte.reponse = { erreur: "pays non ouvert" };
    const ferme = await ouvrir({ ...ACCORDS, code });
    expect(ferme.status).toBe(403);
    expect(await ferme.json()).toEqual({ erreur: TC.inscriptionFermee });
    expect(await lie("patron")).toBeUndefined();
    // L'adresse a un titulaire qui ne se rouvre pas (409) : la personne est connectée à ce compte, « déjà un compte » serait faux.
    porte.statut = 409;
    porte.reponse = { erreur: "courriel déjà pris" };
    const pris = await ouvrir({ ...ACCORDS, code: await codeDe("patron") });
    expect(pris.status).toBe(409);
    expect(await pris.json()).toEqual({ erreur: TC.erreurGenerale });
    const code2b = await codeDe("patron");
    porte.statut = 500;
    porte.reponse = {};
    expect((await ouvrir({ ...ACCORDS, code: code2b })).status).toBe(503);
    expect(await lie("patron")).toBeUndefined();
    porte.statut = 201;
    porte.reponse = { titulaire: "t_patron", zone: "europe" };
    expect((await ouvrir({ ...ACCORDS, code: code2b })).status).toBe(201);
    // Aucun des refus n'est allé au journal comme une ouverture.
    const journal = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;
    expect(journal.filter((l) => l.action === "compte.cloneOuvert")).toHaveLength(1);
  });
});

describe("qui ne passe pas", () => {
  it("sans session, d'un autre onglet, d'une autre origine, ou le clone pas branché", async () => {
    const code = await codeDe("patron");
    expect((await ouvrir({ ...ACCORDS, code })).status).toBe(401);
    etat.session = session("patron");
    expect((await ouvrir({ ...ACCORDS, code }, { compte: null })).status).toBe(401);
    expect((await ouvrir({ ...ACCORDS, code }, { compte: "un-autre" })).status).toBe(401);
    expect((await ouvrir({ ...ACCORDS, code }, { origine: null })).status).toBe(403);
    expect((await ouvrir({ ...ACCORDS, code }, { origine: "https://megga.ai.pirate.test" })).status).toBe(403);
    vi.stubEnv("CLONE_URL", "");
    expect((await ouvrir({ ...ACCORDS, code })).status).toBe(503);
    expect(porte.appels).toEqual([]);
    expect(await lie("patron")).toBeUndefined();
  });

  it("l'équipe de MEGGA, un compte sans place dans une entreprise, un accès terminé : 409, avec un code juste", async () => {
    await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
    await membre(etat.db, { utilisateur: "equipe", role: "administration", perimetre: ["fleuriste-geneve"] });
    await compte(etat.db, { id: "inconnu", courriel: "inconnu@megga.test" });
    await membre(etat.db, { utilisateur: "parti", role: "administration", externe: true, perimetre: ["fleuriste-geneve"], finAcces: "2026-01-01" }).catch(() => undefined);
    expect(await etat.db.un("SELECT 1 AS n FROM admin_membre WHERE utilisateur = 'parti'")).toBeTruthy();
    for (const qui of ["chef", "equipe", "inconnu", "parti"]) {
      etat.session = session(qui);
      const r = await ouvrir({ ...ACCORDS, code: await codeDe(qui) });
      expect(r.status, qui).toBe(409);
      expect(await lie(qui), qui).toBeUndefined();
    }
    expect(porte.appels).toEqual([]);
    expect(etat.ecrits).toEqual([]);
  });

  it("la route de « Presque fini » ne s'ouvre pas à lui, et rien n'efface son compte d'ici", async () => {
    etat.session = session("patron");
    const code = await codeDe("patron");
    const corps = JSON.stringify({ ...ACCORDS, code });
    const entetes = { "content-type": "application/json", origin: APP, [ENTETE_COMPTE]: "patron" };
    expect((await finirFournisseur(new Request(`${APP}/api/clone/inscription/fournisseur`, { method: "POST", headers: entetes, body: corps }))).status).toBe(409);
    expect((await changerDeCompte(new Request(`${APP}/api/clone/inscription/fournisseur`, { method: "DELETE", headers: entetes }))).status).toBe(409);
    expect(await etat.db.un("SELECT 1 AS n FROM \"user\" WHERE id = 'patron'")).toBeTruthy();
    expect(await etat.db.un("SELECT 1 AS n FROM admin_membre WHERE utilisateur = 'patron'")).toBeTruthy();
    // La route du compte d'entreprise n'a pas de geste qui efface.
    expect(Object.keys(routeCompte).sort()).toEqual(["POST"]);
  });
});

describe("le code de l'ouverture : demandé par ce compte seul, envoyé à son adresse seule", () => {
  const demander = (o: { compte?: string | null; origine?: string | null; corps?: unknown } = {}) =>
    demanderCode(
      new Request(`${APP}/api/clone/inscription/compte/code`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.7",
          ...(o.origine === null ? {} : { origin: o.origine ?? APP }),
          ...(o.compte === null ? {} : { [ENTETE_COMPTE]: o.compte ?? (etat.session as Session)?.user.id ?? "" }),
        },
        body: JSON.stringify(o.corps ?? {}),
      }),
    );

  it("un client connecté : le code part à l'adresse de son compte, avec les mots d'une preuve, et ouvre son clone", async () => {
    etat.session = session("patron");
    // Une adresse glissée dans le corps ne reçoit rien : seule celle du compte.
    const r = await demander({ corps: { courriel: "ailleurs@megga.test" } });
    expect(r.status).toBe(204);
    expect(etat.courriels).toEqual([{ a: "patron@megga.test", id: "c-preuve" }]);
    // Le code envoyé est bien celui que la route de l'ouverture attend : lu là où il est gardé, sous la clé du compte.
    expect(await etat.db.un("SELECT 1 AS n FROM clone_code WHERE courriel = ?", cleDeCode("ouverture", "patron", "patron@megga.test"))).toBeTruthy();
    expect(await etat.db.un("SELECT 1 AS n FROM clone_code WHERE courriel = 'patron@megga.test'")).toBeUndefined();
  });

  it("personne d'autre : sans session, d'un autre onglet, d'une autre origine, l'équipe de MEGGA, un compte qui a déjà son clone", async () => {
    expect((await demander()).status).toBe(401);
    etat.session = session("patron");
    expect((await demander({ compte: null })).status).toBe(401);
    expect((await demander({ compte: "un-autre" })).status).toBe(401);
    expect((await demander({ origine: null })).status).toBe(403);
    await membre(etat.db, { utilisateur: "equipe", role: "administration", perimetre: ["fleuriste-geneve"] });
    etat.session = session("equipe");
    expect((await demander()).status).toBe(409);
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('patron', 't_deja', 'europe', 'x')");
    etat.session = session("patron");
    expect((await demander()).status).toBe(409);
    expect(etat.courriels).toEqual([]);
    expect(await etat.db.un("SELECT 1 AS n FROM clone_code")).toBeUndefined();
  });

  it("cinq demandes par heure, comme les autres codes", async () => {
    etat.session = session("patron");
    for (let i = 0; i < 5; i++) expect((await demander()).status).toBe(204);
    expect((await demander()).status).toBe(429);
    expect(etat.courriels).toHaveLength(5);
  });

  it("le code d'inscription d'une adresse garde ses mots, session ou non : ce parcours ne l'a pas changé", async () => {
    etat.session = session("patron");
    const r = await demanderCodeInscription(
      new Request(`${APP}/api/clone/code`, { method: "POST", headers: { "content-type": "application/json", origin: APP, "x-forwarded-for": "203.0.113.8" }, body: JSON.stringify({ courriel: "patron@megga.test" }) }),
    );
    expect(r.status).toBe(204);
    expect(etat.courriels).toEqual([{ a: "patron@megga.test", id: "c-inscription" }]);
  });
});

describe("le lien « Votre clone » de l'espace de l'entreprise", () => {
  it("pour un client qui a son clone ou peut l'ouvrir ; /clone le mène alors à « Presque fini »", () => {
    expect(lienDuCompte(false, true, "Administration")).toEqual({ href: "/clone", texte: "Votre clone" });
    expect(lienDuCompte(false, false, "Administration")).toBeUndefined();
  });
});

describe("l'écran : « Presque fini », avec son adresse et son prénom", () => {
  const rendre = (prenom: string) =>
    renderToStaticMarkup(createElement(FormulaireClone, { pays: paysTries(), compte: { utilisateur: "patron", courriel: "patron@megga.test", fournisseur: null, prenom, garantie: false, entreprise: true } }));

  it("le prénom, toujours montré et rempli de son premier mot, le pays et les deux accords ; ni mot de passe ni adresse à saisir", () => {
    const h = rendre("Camille");
    // Le nom du compte d'une entreprise est entier : la personne voit et choisit le prénom qui le remplacera.
    expect(h).toMatch(/<input[^>]*id="prenom"[^>]*value="Camille"/);
    // Elle peut renoncer : « Annuler », à gauche de « Continuer ».
    expect(h).toContain(`>${TC.annuler}<`);
    expect(h).toContain(TC.presqueFini);
    // L'apostrophe est écrite en entité dans la page : le début du lien suffit.
    expect(h).toContain(TC.accordConditions.lien.split("'")[0]);
    expect(h).toContain(TC.accordConfidentialite.lien);
    expect(h).not.toContain('type="password"');
    expect(h).not.toContain('type="email"');
    expect(rendre("")).toContain('id="prenom"');
  });
});
