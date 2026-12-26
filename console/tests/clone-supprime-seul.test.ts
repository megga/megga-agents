import { betterAuth } from "better-auth";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as accepter } from "@/app/api/admin/invitation/route";
import { POST as effacer } from "@/app/api/clone/effacer/route";
import { FenetresDonnees } from "@/app/clone/(logiciel)/donnees";
import { ReglagesConfidentialite } from "@/app/clone/(logiciel)/reglages/confidentialite";
import { accordsDe, noterAccords } from "@/lib/accords";
import { creerInvitation } from "@/lib/admin/invitations";
import { optionsAuth } from "@/lib/auth";
import { inscriptionsDefaites, lier, noterInscriptionDefaite } from "@/lib/clone";
import { COOKIE_OFFRE } from "@/lib/clone-paiement";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { identifiantSupportDe } from "@/lib/clone-support";
import { ouvertureDe } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { purgerAttentes } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";
import { sujetDe } from "./courriels-aides";

// Supprimer son clone quand le compte a aussi une place dans une entreprise (décision de Julien du 22.12.2026) : le clone part,
// à la porte puis ici, le compte et sa place restent. Un vrai Better Auth, une porte simulée. La suppression d'un compte sans
// place est dans clone-donnees.test.ts.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const ORIGINE = "http://localhost";
type Auth = ReturnType<typeof betterAuth>;
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, courriels: [] as { a: string; sujet: string; html: string }[] }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost" }) }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/components/clone/fenetre", async (original) => ({
  ...(await original<typeof import("@/components/clone/fenetre")>()),
  Fenetre: ({ titre }: { titre: string }) => createElement("h2", null, titre),
}));
vi.mock("@/lib/courriel", async (original) => ({
  ...(await original<typeof import("@/lib/courriel")>()),
  envoyer: async (m: { a: string; sujet: string; html: string }) => void etat.courriels.push(m),
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  auth: () => etat.auth,
  sessionDe: (r: Request) => (etat.auth as Auth).api.getSession({ headers: r.headers }),
}));

const TITULAIRE = "t_lea00000001";
/** La porte simulée : sa réponse à l'effacement, ce qui se passe pendant, chaque adresse appelée (la porte et le reste). */
const porte = { statut: 200, theme: "clair", pendant: null as (() => Promise<unknown>) | null, appels: [] as string[] };
const effacements = () => porte.appels.filter((a) => a === "http://porte.test/interne/effacer").length;
let id = "";
let cookie = "";

beforeEach(async () => {
  Object.assign(porte, { statut: 200, theme: "clair", pendant: null });
  porte.appels.length = 0;
  etat.courriels.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    porte.appels.push(url);
    if (new URL(url).pathname === "/interne/theme") return Response.json({ theme: porte.theme });
    if (new URL(url).pathname !== "/interne/effacer") return Response.json({});
    await porte.pendant?.();
    return porte.statut === 200 ? Response.json({ efface: true }) : Response.json({ erreur: porte.statut === 404 ? "titulaire introuvable" : "panne" }, { status: porte.statut });
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
  const r = await (etat.auth as Auth).api.signUpEmail({ body: { name: "Léa Favre", email: "lea@fleuriste.ch", password: "un-bon-mot-de-passe" }, asResponse: true });
  cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  id = ((await r.json()) as { user: { id: string } }).user.id;
  await lier(etat.db, id, { titulaire: TITULAIRE, zone: "europe" }, "Zoé");
  await etat.db.ecrire('UPDATE session SET "courrielLe" = ?', new Date().toISOString());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const place = (o: Partial<Parameters<typeof membre>[1]> = {}) => membre(etat.db, { utilisateur: id, role: "administration", externe: true, perimetre: ["fleuriste-geneve"], ...o });
const commencerAdresse = () => etat.db.ecrire("INSERT INTO clone_adresse (utilisateur, session, commence_le) VALUES (?, 's', ?)", id, new Date().toISOString());
const retirerPlace = () => etat.db.ecrire("DELETE FROM admin_membre WHERE utilisateur = ?", id);
const supprimer = (corps: object = { cloneSeul: true }, entetes: Record<string, string> = {}) =>
  effacer(new Request(`${ORIGINE}/api/clone/effacer`, { method: "POST", headers: { origin: ORIGINE, cookie, ...entetes }, body: JSON.stringify({ raison: "cher", precisions: "Pas ce mois-ci", ...corps }) }));
const compteExiste = async () => !!(await etat.db.un('SELECT 1 AS n FROM "user" WHERE id = ?', id));
const lien = () => etat.db.un("SELECT titulaire FROM clone_compte WHERE utilisateur = ?", id);
const departs = () => etat.db.tous("SELECT raison, precisions FROM clone_depart");
const sujets = () => etat.courriels.map((c) => [c.a, c.sujet]);
/** L'e-mail de la suppression, parti une seule fois, sans retarder la réponse. */
const unSeulCourriel = async (id: "n-suppression" | "n-suppression-clone") => {
  await vi.waitFor(() => expect(etat.courriels.length).toBeGreaterThan(0));
  await new Promise((f) => setTimeout(f, 20));
  expect(sujets()).toEqual([["lea@fleuriste.ch", sujetDe(id)]]);
};
/** Les tables qui nomment encore ce compte. */
const tablesQuiNomment = async (utilisateur: string) => {
  const tables = await etat.db.tous<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
  const nomment: string[] = [];
  for (const { name } of tables) if ((await etat.db.tous(`SELECT * FROM "${name}"`)).some((l) => Object.values(l as object).includes(utilisateur))) nomment.push(name);
  return nomment;
};
const DEPART = { raison: "cher", precisions: "Pas ce mois-ci" };

describe("supprimer son clone, avec une place dans une entreprise", () => {
  it("le clone part à la porte et ici ; le compte, ses moyens de connexion, sa photo, ses agents, sa place et sa session restent", async () => {
    await place();
    await etat.db.ecrire('INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', "cle1", "Safari", "publique", id, "cred", 0, "multiDevice", true, "x");
    await etat.db.ecrire('UPDATE session SET "forteLe" = ?', new Date().toISOString());
    await etat.db.ecrire(`INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES ('g1', 'sub', 'google', ?, 'x', 'x')`, id);
    await etat.db.ecrire("INSERT INTO compte_fournisseur (utilisateur, fournisseur, adresse, garantie, lie_le) VALUES (?, 'google', 'lea@fleuriste.ch', 1, 'x')", id);
    await etat.db.ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('a1', ?, 'Léo', 'accueil', 'x')", id);
    await etat.db.ecrire("INSERT INTO admin_clone_relance (titulaire, demande_par, demande_le) VALUES (?, 'u', 'x'), ('t_autre', 'u', 'x')", TITULAIRE);
    await etat.db.ecrire("INSERT INTO clone_activite_attente (id, utilisateur, corps, cree_le) VALUES ('e1', ?, '{}', 'x')", id);
    await etat.db.ecrire("INSERT INTO clone_appareil (utilisateur, empreinte, vu_le) VALUES (?, 'e', 'x')", id);
    await identifiantSupportDe(etat.db, id);
    await noterAccords(etat.db, id, ["conditions", "confidentialite", "boite"]);
    const restent = async () => [
      await etat.db.un('SELECT * FROM "user" WHERE id = ?', id),
      ...(await Promise.all(["account", "passkey", "session"].map((t) => etat.db.tous(`SELECT * FROM ${t} WHERE "userId" = ?`, id)))),
      ...(await Promise.all(["compte_fournisseur", "compte_connexion", "agent", "admin_membre"].map((t) => etat.db.tous(`SELECT * FROM ${t} WHERE utilisateur = ?`, id)))),
    ];
    const avant = await restent();

    const r = await supprimer({ cloneSeul: true }, { [ENTETE_COMPTE]: id });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ suite: "/" });
    expect(effacements()).toBe(1);
    // La session n'est pas fermée : seule l'offre venue du site part des cookies.
    expect(r.headers.getSetCookie()).toEqual([expect.stringMatching(new RegExp(`^${COOKIE_OFFRE}=;`))]);
    expect(await restent()).toEqual(avant);
    expect(await lien()).toBeUndefined();
    expect(await etat.db.tous("SELECT titulaire FROM admin_clone_relance")).toEqual([{ titulaire: "t_autre" }]);
    for (const t of ["clone_activite_attente", "clone_appareil", "clone_support"]) expect(await etat.db.tous(`SELECT 1 FROM ${t}`), t).toEqual([]);
    expect((await accordsDe(etat.db, id)).map((a) => [a.accord, a.retire_le !== null])).toEqual([["boite", true], ["conditions", false], ["confidentialite", false]]);
    expect(await departs()).toEqual([DEPART]);
    await unSeulCourriel("n-suppression-clone");
    // Elle peut rouvrir un clone.
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
    expect(await ouvertureDe(etat.db, { id, email: "lea@fleuriste.ch", name: "Léa Favre" })).toMatchObject({ utilisateur: id });
  });

  it("dans l'équipe de MEGGA, un accès qui finit aujourd'hui ou plus tard, une fin illisible : le compte reste aussi", async () => {
    await place();
    const jour = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    for (const suite of ["externe = 0, perimetre = '\"tous\"', fin_acces = NULL", `externe = 1, fin_acces = '${jour(1)}'`, "externe = 1, fin_acces = 'bientôt'"]) {
      await etat.db.ecrire("DELETE FROM clone_compte");
      await lier(etat.db, id, { titulaire: TITULAIRE, zone: "europe" }, "Zoé");
      await etat.db.ecrire(`UPDATE admin_membre SET ${suite}`);
      expect((await supprimer()).status, suite).toBe(200);
      expect(await compteExiste(), suite).toBe(true);
    }
  });

  it("une place échue ne retient plus le compte : tout part, elle comprise, avec l'e-mail du compte", async () => {
    await place();
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = '2026-01-01'");
    // L'écran d'avant la fin de l'accès parlait du clone seul : rien ne part.
    expect((await supprimer({ cloneSeul: true })).status).toBe(409);
    expect(porte.appels).toEqual([]);
    expect(await tablesQuiNomment(id)).toContain("admin_membre");
    expect((await supprimer({})).status).toBe(204);
    expect(await compteExiste()).toBe(false);
    expect(await tablesQuiNomment(id)).toEqual([]);
    await unSeulCourriel("n-suppression");
  });

  it("l'e-mail du clone supprimé, dans le thème lu avant l'effacement", async () => {
    await place();
    porte.theme = "sombre";
    expect((await supprimer()).status).toBe(200);
    await unSeulCourriel("n-suppression-clone");
    const chemins = porte.appels.map((a) => new URL(a).pathname);
    expect(chemins.indexOf("/interne/theme")).toBeLessThan(chemins.indexOf("/interne/effacer"));
    const sombre = etat.courriels[0].html;
    etat.courriels.length = 0;
    porte.theme = "clair";
    await lier(etat.db, id, { titulaire: TITULAIRE, zone: "europe" }, "Zoé");
    expect((await supprimer()).status).toBe(200);
    await unSeulCourriel("n-suppression-clone");
    expect(etat.courriels[0].html).not.toBe(sombre);
  });

  it("la même preuve d'identité, le même compte à l'écran, une raison ; sinon rien ne part", async () => {
    await place();
    expect((await supprimer({ raison: "rien" })).status).toBe(400);
    expect((await supprimer({}, { [ENTETE_COMPTE]: "un-autre" })).status).toBe(401);
    await etat.db.ecrire('UPDATE session SET "courrielLe" = ?', new Date(Date.now() - 11 * 60_000).toISOString());
    const r = await supprimer();
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erreur: TC.preuvePlancher, preuve: true });
    expect(porte.appels).toEqual([]);
    expect(await lien()).toEqual({ titulaire: TITULAIRE });
  });

  it("la porte muette : rien n'est supprimé", async () => {
    await place();
    porte.statut = 503;
    expect((await supprimer()).status).toBe(503);
    expect(await lien()).toEqual({ titulaire: TITULAIRE });
    expect(await departs()).toEqual([]);
  });

  it("une panne entre la porte et la base : le lien reste, la même demande finit", async () => {
    await place();
    await etat.db.executer("ALTER TABLE clone_appareil RENAME TO clone_appareil_absente");
    await expect(supprimer()).rejects.toThrow();
    expect(await lien()).toEqual({ titulaire: TITULAIRE });
    expect(await departs()).toEqual([]);
    await etat.db.executer("ALTER TABLE clone_appareil_absente RENAME TO clone_appareil");
    porte.statut = 404;
    expect((await supprimer()).status).toBe(200);
    expect(await lien()).toBeUndefined();
    expect(await compteExiste()).toBe(true);
    expect(await departs()).toEqual([DEPART]);
  });

  it("deux demandes en même temps, même d'un écran d'avant la place : un seul départ, le compte reste", async () => {
    await place();
    // La porte tarde : les deux demandes ont lu le lien avant que la première ne finisse.
    porte.pendant = async () => {
      porte.statut = effacements() > 1 ? 404 : 200;
      await new Promise((f) => setTimeout(f, 50));
    };
    const [a, c] = await Promise.all([supprimer({}), supprimer({ cloneSeul: true })]);
    expect([a.status, c.status]).toEqual([200, 200]);
    expect(await compteExiste()).toBe(true);
    expect(effacements()).toBe(2);
    expect(await departs()).toEqual([DEPART]);
    await unSeulCourriel("n-suppression-clone");
  });

  it("sous l'option B : jamais au registre d'effacements ; une recopie en panne ne retient rien", async () => {
    await place();
    vi.stubEnv("MEGGA_RECOPIE", "1");
    vi.stubEnv("CONSOLE_BASE", "/data/base.db");
    vi.stubEnv("MEGGA_EFFACEMENTS_URL", "http://registre.test");
    vi.stubEnv("MEGGA_LITESTREAM_SOCKET", "/absente.sock");
    expect((await supprimer()).status).toBe(200);
    expect(porte.appels.some((a) => new URL(a).host === "registre.test")).toBe(false);
    expect(await lien()).toBeUndefined();
    expect(await compteExiste()).toBe(true);
    // Une restauration rend le lien au clone effacé : la même demande le retire.
    await lier(etat.db, id, { titulaire: TITULAIRE, zone: "europe" }, "Zoé");
    porte.statut = 404;
    expect((await supprimer()).status).toBe(200);
    expect(await lien()).toBeUndefined();
  });

  it("un compte qui n'entre que par Google garde ce moyen, et n'est pas pris pour un compte pas fini", async () => {
    await place();
    await etat.db.ecrire(`UPDATE account SET "providerId" = 'google', password = NULL WHERE "userId" = ?`, id);
    expect((await supprimer()).status).toBe(200);
    expect(await etat.db.tous('SELECT "providerId" AS p FROM account WHERE "userId" = ?', id)).toEqual([{ p: "google" }]);
    expect(await purgerAttentes(etat.db, async () => {}, new Date(Date.now() + 48 * 3600_000))).toBe(0);
    // La place perdue ensuite : le compte a déjà eu un clone, la purge des inscriptions pas finies ne le prend pas.
    await noterAccords(etat.db, id, ["conditions", "confidentialite"]);
    await retirerPlace();
    expect(await purgerAttentes(etat.db, async () => {}, new Date(Date.now() + 48 * 3600_000))).toBe(0);
  });

  it("une ancienne inscription défaite, un changement d'adresse commencé : partis avec le clone ; une place retient la purge", async () => {
    await place();
    await noterInscriptionDefaite(etat.db, id);
    await commencerAdresse();
    expect((await supprimer()).status).toBe(200);
    for (const t of ["clone_adresse", "clone_inscription_defaite"]) expect(await etat.db.tous(`SELECT 1 FROM ${t}`), t).toEqual([]);
    await noterInscriptionDefaite(etat.db, id);
    expect(await inscriptionsDefaites(etat.db, id)).toEqual([]);
    expect(await purgerAttentes(etat.db, async () => {})).toBe(0);
    await retirerPlace();
    expect(await inscriptionsDefaites(etat.db, id)).toEqual([id]);
  });
});

describe("la place change pendant la demande", () => {
  it("l'écran a demandé le clone seul, la place n'est plus là : 409, rien ne part ; puis le compte, sur sa propre demande", async () => {
    expect((await supprimer({ cloneSeul: true })).status).toBe(409);
    expect(porte.appels).toEqual([]);
    expect(await lien()).toEqual({ titulaire: TITULAIRE });
    expect((await supprimer({})).status).toBe(204);
    expect(await compteExiste()).toBe(false);
  });

  it("retirée pendant l'effacement à la porte : le compte n'est pas supprimé sans l'avoir demandé", async () => {
    await place();
    porte.pendant = retirerPlace;
    expect((await supprimer({ cloneSeul: true })).status).toBe(409);
    expect(await compteExiste()).toBe(true);
    expect(etat.courriels).toEqual([]);
    porte.statut = 404;
    expect((await supprimer({})).status).toBe(204);
    expect(await compteExiste()).toBe(false);
  });

  it("échue pendant l'effacement à la porte : le compte n'est pas supprimé sans l'avoir demandé", async () => {
    await place();
    porte.pendant = () => etat.db.ecrire("UPDATE admin_membre SET fin_acces = '2026-01-01'");
    expect((await supprimer({ cloneSeul: true })).status).toBe(409);
    expect(await compteExiste()).toBe(true);
  });

  it("donnée pendant l'effacement à la porte : le compte et sa place restent", async () => {
    porte.pendant = () => place();
    expect((await supprimer({})).status).toBe(200);
    expect(await compteExiste()).toBe(true);
    expect(await lien()).toBeUndefined();
  });

  it("une invitation acceptée pendant la suppression du compte attend sa fin : le compte n'est plus, l'invitation reste ouverte", async () => {
    const chef = await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
    const { jeton } = await creerInvitation(etat.db, chef, { courriel: "lea@fleuriste.ch", role: "administration", externe: true, perimetre: ["fleuriste-geneve"], finAcces: null });
    let reponse: Promise<Response> | undefined;
    porte.pendant = async () => {
      reponse = accepter(new Request(`${ORIGINE}/api/admin/invitation`, { method: "POST", headers: { origin: ORIGINE, cookie, "content-type": "application/json" }, body: JSON.stringify({ jeton }) }), { params: Promise.resolve({}) });
      await new Promise((f) => setTimeout(f, 30));
    };
    expect((await supprimer({})).status).toBe(204);
    expect((await reponse!).status).toBe(401);
    expect(await compteExiste()).toBe(false);
    expect(await etat.db.tous("SELECT 1 FROM admin_membre WHERE utilisateur = ?", id)).toEqual([]);
    expect(await etat.db.un("SELECT acceptee_le FROM admin_invitation")).toEqual({ acceptee_le: null });
  });
});

describe("la question de l'écran", () => {
  const ligne = (cloneSeul?: boolean) => renderToStaticMarkup(createElement(ReglagesConfidentialite, { facteurs: { cle: false, code: true }, cloneSeul }));
  const ecran = (cloneSeul?: boolean) => renderToStaticMarkup(createElement(FenetresDonnees, { geste: "effacer", fermer: () => {}, facteurs: { cle: false, code: true }, cloneSeul }));
  it("nomme le clone pour un compte qui a une place, le compte sinon", () => {
    expect(ecran(true)).toContain(TC.supprimerCloneConfirmer);
    expect(ecran(true)).not.toContain(TC.supprimerConfirmer);
    expect(ecran()).toContain(TC.supprimerConfirmer);
    expect(ecran()).not.toContain(TC.supprimerCloneConfirmer);
    expect(ecran(true)).toContain("Pourquoi supprimez-vous votre clone\u00a0?");
    expect(ecran(true)).not.toContain(TC.pourquoiPartir);
    expect(ecran()).toContain(TC.pourquoiPartir);
  });

  it("la ligne des Réglages aussi", () => {
    expect(ligne(true)).toContain(">Supprimer le clone<");
    expect(ligne(true)).not.toContain(TC.supprimerLeCompte);
    expect(ligne()).toContain(">Supprimer le compte<");
    expect(ligne()).not.toContain(TC.supprimerLeClone);
  });
});
