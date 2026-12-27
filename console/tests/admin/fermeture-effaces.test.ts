import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as aVide } from "@/app/api/admin/clones/effaces/route";
import { accordsDe, noterAccords } from "@/lib/accords";
import { ECHECS_MAX, FENETRE_JOURS, fermerComptesEffaces, fermerEffacesAuPassage, LOT_FERMETURE, modeFermeture } from "@/lib/admin/comptes";
import { noterConnexion } from "@/lib/admin/usage";
import { lier } from "@/lib/clone";
import { identifiantSupportDe } from "@/lib/clone-support";
import { ouvertureDe } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, compte, membre } from "./aides";

// La fermeture des comptes effacés (E9, troisième pièce ; lib/admin/comptes.ts) : la console lit à la porte les effacements à
// douze mois finis et ferme chez elle le compte lié à chacun. La porte est simulée : sa route des effacements finis, par pages,
// et toute autre route notée (aucune ne doit être appelée pour effacer).

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const EFFACE = "t_efface0001";
const VIVANT = "t_vivant0001";
const JOUR = 86_400_000;
/** L'instant de la décision de chaque effacement fini (un mois avant maintenant). */
const LE = Date.now() - 30 * JOUR;
/** La porte simulée : les effacements finis qu'elle rend (par pages de `page`), sa panne, chaque appel reçu et son `depuis`. */
const porte = { finis: [] as string[], le: {} as Record<string, number>, page: 500, panne: false, reponse: null as unknown, appels: [] as string[], depuis: [] as number[] };

beforeEach(async () => {
  Object.assign(porte, { finis: [EFFACE], le: {}, page: 500, panne: false, reponse: null });
  porte.appels.length = 0;
  porte.depuis.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-assez-long-pour-les-essais");
  vi.stubEnv("CLONE_ADMIN_JETON", "jeton-admin-de-la-porte-pour-les-essais");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    porte.appels.push(`${init.method ?? "GET"} ${u.pathname}`);
    if (u.pathname !== "/interne/admin/effaces") return new Response(null, { status: 500 });
    if ((init.headers as Record<string, string>).authorization !== "Bearer jeton-admin-de-la-porte-pour-les-essais") return new Response(null, { status: 401 });
    if (porte.panne) return new Response(null, { status: 503 });
    if (porte.reponse) return Response.json(porte.reponse);
    const apres = u.searchParams.get("apres") ?? "";
    const depuis = Number(u.searchParams.get("depuis"));
    porte.depuis.push(depuis);
    const titulaires = [...porte.finis].sort().filter((t) => t > apres && (porte.le[t] ?? LE) >= depuis).slice(0, porte.page);
    return Response.json({
      effaces: titulaires.map((t) => ({ titulaire: t, le: porte.le[t] ?? LE })),
      suite: titulaires.length === porte.page ? titulaires[titulaires.length - 1] : null,
    });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await compte(etat.db, { id: "efface", courriel: "efface@exemple.test" });
  await lier(etat.db, "efface", { titulaire: EFFACE, zone: "europe" });
  await compte(etat.db, { id: "vivant", courriel: "vivant@exemple.test" });
  await lier(etat.db, "vivant", { titulaire: VIVANT, zone: "europe" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const existe = async (id: string) => !!(await etat.db.un('SELECT 1 AS n FROM "user" WHERE id = ?', id));
const lie = async (titulaire: string) => !!(await etat.db.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ?", titulaire));
/** Aucun appel à la porte hors de la lecture des effacements finis : jamais /interne/effacer, ni rien d'autre. */
const seulementLaLecture = () => expect(porte.appels.every((a) => a === "GET /interne/admin/effaces")).toBe(true);

describe("la fermeture des comptes effacés", () => {
  it("fermée par défaut : rien n'est lu ni fermé ; seuls « a-vide » et « ouverte » écrits tels quels l'ouvrent", async () => {
    expect(modeFermeture({})).toBe("fermee");
    expect(modeFermeture({ FERMETURE_EFFACES: "Ouverte" })).toBe("fermee");
    expect(modeFermeture({ FERMETURE_EFFACES: "oui" })).toBe("fermee");
    expect(modeFermeture({ FERMETURE_EFFACES: "a-vide" })).toBe("a-vide");
    expect(modeFermeture({ FERMETURE_EFFACES: "ouverte" })).toBe("ouverte");
    expect(await fermerComptesEffaces(etat.db)).toMatchObject({ mode: "fermee", aFermer: [], fermes: [] });
    expect(porte.appels).toEqual([]);
    expect(await existe("efface")).toBe(true);
  });

  it("à vide : dit ce qu'il fermerait, ne ferme rien", async () => {
    const r = await fermerComptesEffaces(etat.db, "a-vide");
    expect(r).toEqual({ mode: "a-vide", aFermer: [EFFACE], fermes: [], laisses: [], delies: [], echecs: [], lotPlein: false, pagesMax: false, echecsMax: false });
    // Le passage ne demande que les effacements des derniers jours.
    expect(Date.now() - FENETRE_JOURS * JOUR - porte.depuis[0]).toBeLessThan(60_000);
    expect(await existe("efface")).toBe(true);
    expect(await lie(EFFACE)).toBe(true);
    seulementLaLecture();
  });

  it("ouverte : ferme le compte du seul titulaire effacé, sans appeler la porte pour effacer ; rejouable", async () => {
    await etat.db.ecrire('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)',
      "s-efface", "2099-01-01T00:00:00.000Z", "jeton-efface", "2026-11-18T10:00:00.000Z", "2026-11-18T10:00:00.000Z", "efface");
    const r = await fermerComptesEffaces(etat.db, "ouverte");
    expect(r).toMatchObject({ aFermer: [EFFACE], fermes: [EFFACE], echecs: [] });
    expect(await existe("efface")).toBe(false);
    expect(await lie(EFFACE)).toBe(false);
    expect(await etat.db.un('SELECT 1 AS n FROM "user" WHERE email = ?', "efface@exemple.test")).toBeUndefined();
    expect(await etat.db.un('SELECT 1 AS n FROM session WHERE "userId" = ?', "efface")).toBeUndefined();
    // Le titulaire que la porte ne dit pas effacé reste entier.
    expect(await existe("vivant")).toBe(true);
    expect(await lie(VIVANT)).toBe(true);
    seulementLaLecture();
    // Une seconde fois : plus rien à fermer, et ce n'est pas une erreur.
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ aFermer: [], fermes: [], echecs: [], laisses: [] });
  });

  it("un titulaire effacé que la console ne connaît pas : passé sans bruit", async () => {
    porte.finis = ["t_inconnu0001"];
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ aFermer: [], fermes: [], laisses: [], echecs: [] });
    expect(await existe("efface")).toBe(true);
  });

  it("jamais le compte d'un membre de l'équipe (même échu) ni celui d'une entreprise", async () => {
    await membre(etat.db, { utilisateur: "efface", role: "lecture", finAcces: "2026-12-01" });
    await compte(etat.db, { id: "entreprise", courriel: "entreprise@exemple.test" });
    await lier(etat.db, "entreprise", { titulaire: "t_entreprise01", zone: "europe" });
    await etat.db.ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('a1', 'entreprise', 'Léa', 'accueil', 'x')");
    porte.finis = [EFFACE, "t_entreprise01"];
    const r = await fermerComptesEffaces(etat.db, "ouverte");
    expect(r).toMatchObject({ aFermer: [], fermes: [] });
    expect(r.laisses).toEqual([{ titulaire: EFFACE, raison: "equipe" }, { titulaire: "t_entreprise01", raison: "agents" }]);
    expect(await existe("efface")).toBe(true);
    expect(await existe("entreprise")).toBe(true);
    // Le membre seul perd son lien au clone effacé.
    expect(r.delies).toEqual([EFFACE]);
    expect(await lie("t_entreprise01")).toBe(true);
  });

  it("un membre d'une entreprise : son lien au clone effacé part, son compte et sa place restent, il peut rouvrir un clone", async () => {
    await membre(etat.db, { utilisateur: "efface", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    await etat.db.ecrire(`INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES ('c1', 'efface', 'credential', 'efface', 'empreinte', 'x', 'x')`);
    await etat.db.ecrire("INSERT INTO admin_clone_relance (titulaire, demande_par, demande_le) VALUES (?, 'exploitant', 'x'), (?, 'exploitant', 'x')", EFFACE, VIVANT);
    await etat.db.ecrire("INSERT INTO clone_activite_attente (id, utilisateur, corps, cree_le) VALUES ('a1', 'efface', '{}', 'x')");
    await etat.db.ecrire("INSERT INTO clone_appareil (utilisateur, empreinte, vu_le) VALUES ('efface', 'e1', 'x'), ('vivant', 'e2', 'x')");
    await identifiantSupportDe(etat.db, "efface");
    await noterAccords(etat.db, "efface", ["conditions", "confidentialite", "boite"]);
    // Un registre d'effacements qu'il ne faut pas toucher : la personne n'est pas effacée.
    vi.stubEnv("MEGGA_RECOPIE", "1");
    vi.stubEnv("MEGGA_EFFACEMENTS_URL", "http://registre.test");
    const photo = async () => [
      await etat.db.un('SELECT * FROM "user" WHERE id = ?', "efface"),
      await etat.db.tous('SELECT * FROM account WHERE "userId" = ?', "efface"),
      await etat.db.un("SELECT * FROM admin_membre WHERE utilisateur = ?", "efface"),
    ];
    const avant = await photo();
    // À vide : dit laissé, rien n'est écrit.
    expect(await fermerComptesEffaces(etat.db, "a-vide", process.env, 0, true)).toMatchObject({ aFermer: [], laisses: [{ titulaire: EFFACE, raison: "equipe" }], delies: [] });
    expect(await lie(EFFACE)).toBe(true);
    expect(await etat.db.tous("SELECT 1 FROM clone_activite_attente")).toHaveLength(1);

    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ aFermer: [], fermes: [], echecs: [], laisses: [{ titulaire: EFFACE, raison: "equipe" }], delies: [EFFACE] });
    expect(await lie(EFFACE)).toBe(false);
    expect(await photo()).toEqual(avant);
    expect(await etat.db.tous("SELECT titulaire FROM admin_clone_relance")).toEqual([{ titulaire: VIVANT }]);
    expect(await etat.db.tous("SELECT 1 FROM clone_activite_attente")).toEqual([]);
    expect(await etat.db.tous("SELECT utilisateur FROM clone_appareil")).toEqual([{ utilisateur: "vivant" }]);
    expect(await etat.db.tous("SELECT 1 FROM clone_support")).toEqual([]);
    expect((await accordsDe(etat.db, "efface")).map((x) => [x.accord, x.retire_le !== null])).toEqual([["boite", true], ["conditions", false], ["confidentialite", false]]);
    expect(await lie(VIVANT)).toBe(true);
    seulementLaLecture();
    vi.stubEnv("ATELIER_URL", "http://atelier.test");
    vi.stubEnv("ATELIER_JETON", "jeton-megga");
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
    expect(await ouvertureDe(etat.db, { id: "efface", email: "efface@exemple.test", name: "Léa Favre" })).toMatchObject({ utilisateur: "efface" });
    // Rejoué : plus rien à faire. Un nouveau clone, que la porte ne dit pas effacé, ne bouge pas.
    await lier(etat.db, "efface", { titulaire: "t_nouveau0001", zone: "europe" });
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ laisses: [], delies: [], fermes: [], echecs: [] });
    expect(await lie("t_nouveau0001")).toBe(true);
    // Un lien rendu par une restauration repart au passage suivant.
    await etat.db.ecrire("UPDATE clone_compte SET titulaire = ? WHERE utilisateur = ?", EFFACE, "efface");
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ delies: [EFFACE] });
  });

  it("une place échue retient toujours le compte ici : le lien seul part", async () => {
    await membre(etat.db, { utilisateur: "efface", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = '2026-01-01' WHERE utilisateur = 'efface'");
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ fermes: [], echecs: [], delies: [EFFACE] });
    expect(await existe("efface")).toBe(true);
    expect(await lie(EFFACE)).toBe(false);
  });

  it("la porte ne dit rien d'effacé, ou se tait : aucun lien ne part", async () => {
    await membre(etat.db, { utilisateur: "efface", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    porte.finis = [];
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ laisses: [], delies: [] });
    porte.panne = true;
    await expect(fermerComptesEffaces(etat.db, "ouverte")).rejects.toMatchObject({ statut: 502 });
    expect(await lie(EFFACE)).toBe(true);
  });

  it("un lien qui ne se retire pas : un échec, tout reste, le passage suivant reprend", async () => {
    await membre(etat.db, { utilisateur: "efface", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    await etat.db.executer("CREATE TRIGGER refuse BEFORE DELETE ON clone_compte BEGIN SELECT RAISE(ABORT, 'refus'); END");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ echecs: [EFFACE], delies: [] });
    err.mockRestore();
    expect(await lie(EFFACE)).toBe(true);
    await etat.db.executer("DROP TRIGGER refuse");
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ echecs: [], delies: [EFFACE] });
  });

  it("toutes les pages de la porte sont lues ; au plus LOT_FERMETURE comptes par passage", async () => {
    porte.page = 2;
    const ids: string[] = [];
    for (let i = 0; i < LOT_FERMETURE + 3; i++) {
      const t = `t_lot${String(i).padStart(4, "0")}`;
      ids.push(t);
      await compte(etat.db, { id: `lot${i}`, courriel: `lot${i}@exemple.test` });
      await lier(etat.db, `lot${i}`, { titulaire: t, zone: "europe" });
    }
    porte.finis = ids;
    const r = await fermerComptesEffaces(etat.db, "ouverte");
    expect(r).toMatchObject({ lotPlein: true, echecs: [] });
    expect(r.fermes).toEqual(ids.slice(0, LOT_FERMETURE));
    const suite = await fermerComptesEffaces(etat.db, "ouverte");
    expect(suite).toMatchObject({ lotPlein: false, fermes: ids.slice(LOT_FERMETURE) });
    for (let i = 0; i < ids.length; i++) expect(await existe(`lot${i}`)).toBe(false);
    expect(await existe("vivant")).toBe(true);
  });

  it("une porte muette, une route absente (404) ou une réponse mal formée : une panne, rien n'est fermé", async () => {
    porte.panne = true;
    await expect(fermerComptesEffaces(etat.db, "ouverte")).rejects.toMatchObject({ statut: 502 });
    porte.panne = false;
    const bon = { titulaire: EFFACE, le: LE };
    for (const reponse of [
      { titulaires: [EFFACE] },
      { effaces: EFFACE },
      { effaces: [{ titulaire: "pas un id", le: LE }] },
      { effaces: [{ titulaire: EFFACE, le: "hier" }] },
      { effaces: [{ titulaire: EFFACE, le: 1 }] }, // avant `depuis` : la porte n'a pas filtré
      { effaces: [bon], suite: "t_aaaa0000" },
      { effaces: [bon], suite: 3 },
    ]) {
      porte.reponse = reponse;
      await expect(fermerComptesEffaces(etat.db, "ouverte")).rejects.toMatchObject({ statut: 502 });
    }
    porte.reponse = null;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    await expect(fermerComptesEffaces(etat.db, "ouverte")).rejects.toMatchObject({ statut: 502 });
    expect(await existe("efface")).toBe(true);
  });

  it("le registre d'effacements en panne : le passage s'arrête sur l'échec, le compte reste ; le suivant finit", async () => {
    vi.stubEnv("MEGGA_RECOPIE", "1");
    vi.stubEnv("MEGGA_EFFACEMENTS_URL", "http://registre.test");
    const sansRegistre = fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      new URL(url).host === "registre.test" ? new Response(null, { status: 500 }) : sansRegistre(url, init)));
    const r = await fermerComptesEffaces(etat.db, "ouverte");
    expect(r).toMatchObject({ aFermer: [EFFACE], fermes: [], echecs: [EFFACE] });
    expect(await existe("efface")).toBe(true);
    vi.stubEnv("MEGGA_RECOPIE", "0");
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ fermes: [EFFACE], echecs: [] });
    expect(await existe("efface")).toBe(false);
  });

  it("une connexion vue dans les douze mois avant l'effacement retient la fermeture ; une connexion après, non", async () => {
    await noterConnexion(etat.db, "efface", new Date(LE - 100 * JOUR));
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ fermes: [], laisses: [{ titulaire: EFFACE, raison: "connexion" }] });
    expect(await existe("efface")).toBe(true);
    // Le titulaire revient voir après l'effacement : son clone n'existe plus, la fermeture n'est pas retenue.
    await noterConnexion(etat.db, "efface", new Date(LE + JOUR));
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ fermes: [EFFACE], laisses: [] });
    // La dernière connexion d'un titulaire parti, d'ordinaire 365 à 400 jours avant l'effacement, ne retient rien ; à 300
    // jours, si (le clone n'aurait pas dû effacer).
    await noterConnexion(etat.db, "vivant", new Date(LE - 300 * JOUR));
    porte.finis = [VIVANT];
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ fermes: [], laisses: [{ titulaire: VIVANT, raison: "connexion" }] });
    await etat.db.ecrire("DELETE FROM compte_connexion WHERE utilisateur = ?", "vivant");
    await noterConnexion(etat.db, "vivant", new Date(LE - 380 * JOUR));
    porte.finis = [VIVANT];
    expect(await fermerComptesEffaces(etat.db, "ouverte")).toMatchObject({ fermes: [VIVANT] });
  });

  it("la règle du clone, au jour près : une visite qu'il aurait vue ne retient rien, une qu'il a manquée retient", async () => {
    const cas = async (vue: string, le: string) => {
      await etat.db.ecrire("DELETE FROM compte_connexion WHERE utilisateur = ?", "efface");
      await noterConnexion(etat.db, "efface", new Date(vue));
      porte.le[EFFACE] = Date.parse(le);
      const r = await fermerComptesEffaces(etat.db, "a-vide", process.env, 0);
      return r.laisses.length ? "laisse" : "ferme";
    };
    // Visite le 3 mars 2026 à 20 h : le clone n'efface pas avant le 4 mars 2027 à 0 h UTC.
    expect(await cas("2026-03-03T20:00:00.000Z", "2027-03-03T04:07:00.000Z")).toBe("laisse"); // 364,3 jours
    expect(await cas("2026-03-03T20:00:00.000Z", "2027-03-03T23:59:00.000Z")).toBe("laisse");
    expect(await cas("2026-03-03T20:00:00.000Z", "2027-03-04T04:07:00.000Z")).toBe("ferme"); // 365,3 jours
    // Une année bissextile : visite le 28 février 2027, le clone n'efface pas avant le 1er mars 2028 (366 jours).
    expect(await cas("2027-02-28T10:00:00.000Z", "2028-02-29T04:07:00.000Z")).toBe("laisse");
    expect(await cas("2027-02-28T10:00:00.000Z", "2028-03-01T04:07:00.000Z")).toBe("ferme");
    // Visite le 28 février 2028, comptée jusqu'au 29 février : douze mois plus tard, ramené au 28 février 2029 (365 jours).
    expect(await cas("2028-02-28T10:00:00.000Z", "2029-02-27T04:07:00.000Z")).toBe("laisse");
    expect(await cas("2028-02-28T10:00:00.000Z", "2029-02-28T04:07:00.000Z")).toBe("ferme");
    // Une date illisible retient.
    await etat.db.ecrire("UPDATE compte_connexion SET derniere = 'hier' WHERE utilisateur = ?", "efface");
    expect((await fermerComptesEffaces(etat.db, "a-vide", process.env, 0)).laisses).toEqual([{ titulaire: EFFACE, raison: "connexion" }]);
  });

  it("une panne propre à un compte ne retient pas les suivants, ni ne compte dans le lot ; au journal : chaque fermeture, et les échecs au passage complet", async () => {
    await compte(etat.db, { id: "second", courriel: "second@exemple.test" });
    await lier(etat.db, "second", { titulaire: "t_second0001", zone: "europe" });
    porte.finis = [EFFACE, "t_second0001"];
    const auth = await import("@/lib/auth");
    const vrai = auth.effacerCompteEnAttente;
    const espion = vi.spyOn(auth, "effacerCompteEnAttente").mockImplementation(async (b, u, o) =>
      u === "efface" ? Promise.reject(new Error("contrainte")) : vrai(b, u, o));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await fermerComptesEffaces(etat.db, "ouverte");
    expect(r).toMatchObject({ echecs: [EFFACE], fermes: ["t_second0001"] });
    // Un passage de l'heure : l'échec n'est pas noté (une ligne par heure et par compte sinon).
    expect(await etat.db.tous("SELECT 1 FROM admin_journal WHERE resultat = 'erreur'")).toEqual([]);
    expect(await existe("second")).toBe(false);
    espion.mockImplementation(async () => Promise.reject(new Error("contrainte")));
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push(`t_panne${i}0001`);
      await compte(etat.db, { id: `panne${i}`, courriel: `panne${i}@exemple.test` });
      await lier(etat.db, `panne${i}`, { titulaire: ids[i], zone: "europe" });
    }
    porte.finis = [...ids, "t_second0001"];
    expect(await fermerComptesEffaces(etat.db, "ouverte", process.env, 0, true)).toMatchObject({ echecs: ids, fermes: [] });
    // Au journal de l'admin, par le serveur : chaque fermeture et chaque échec, sans adresse.
    const lignes = await etat.db.tous<{ qui: string | null; action: string; cible: string; resultat: string; detail: string }>(
      "SELECT qui, action, cible, resultat, detail FROM admin_journal WHERE action = 'comptes.supprime' ORDER BY id");
    expect(lignes.map((l) => [l.qui, l.cible, l.resultat])).toEqual([
      [null, "clone:t_second0001", "ok"],
      ...ids.map((t) => [null, `clone:${t}`, "erreur"]),
    ]);
    expect(JSON.parse(lignes[0].detail)).toEqual({ par: "effacement-douze-mois" });
    espion.mockRestore();
    err.mockRestore();
  });

  it("un lien retiré va au journal, une seule fois", async () => {
    await membre(etat.db, { utilisateur: "efface", role: "lecture", finAcces: "2026-12-01" });
    await fermerComptesEffaces(etat.db, "ouverte");
    await fermerComptesEffaces(etat.db, "ouverte", process.env, 0, true);
    expect(await etat.db.tous("SELECT cible, resultat FROM admin_journal WHERE action = 'comptes.supprime'")).toEqual([{ cible: `clone:${EFFACE}`, resultat: "laisse equipe" }]);
  });

  it("au passage complet, les comptes laissés vont au journal avec leur raison ; à l'heure, non", async () => {
    await etat.db.ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('a1', 'efface', 'Léa', 'accueil', 'x')");
    await fermerComptesEffaces(etat.db, "ouverte");
    expect(await etat.db.tous("SELECT 1 FROM admin_journal WHERE action = 'comptes.supprime'")).toEqual([]);
    await fermerComptesEffaces(etat.db, "ouverte", process.env, 0, true);
    const l = await etat.db.tous<{ cible: string; resultat: string }>("SELECT cible, resultat FROM admin_journal WHERE action = 'comptes.supprime'");
    expect(l).toEqual([{ cible: `clone:${EFFACE}`, resultat: "laisse agents" }]);
    // À vide, rien au journal, même complet.
    await fermerComptesEffaces(etat.db, "a-vide", process.env, 0, true);
    expect(await etat.db.tous("SELECT 1 FROM admin_journal WHERE action = 'comptes.supprime'")).toHaveLength(1);
  });

  it("au plus ECHECS_MAX échecs par passage", async () => {
    const auth = await import("@/lib/auth");
    const espion = vi.spyOn(auth, "effacerCompteEnAttente").mockImplementation(async () => Promise.reject(new Error("contrainte")));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const ids: string[] = [];
    for (let i = 0; i < ECHECS_MAX + 2; i++) {
      ids.push(`t_echec${String(i).padStart(4, "0")}`);
      await compte(etat.db, { id: `echec${i}`, courriel: `echec${i}@exemple.test` });
      await lier(etat.db, `echec${i}`, { titulaire: ids[i], zone: "europe" });
    }
    porte.finis = ids;
    const r = await fermerComptesEffaces(etat.db, "ouverte");
    expect(r.echecs).toEqual(ids.slice(0, ECHECS_MAX));
    expect(r.echecsMax).toBe(true);
    await fermerComptesEffaces(etat.db, "ouverte", process.env, 0, true);
    expect(await etat.db.un("SELECT 1 AS n FROM admin_journal WHERE resultat = 'echecs-max'")).toBeDefined();
    espion.mockRestore();
    err.mockRestore();
  });

  it("au-delà des pages permises, le rapport le dit", async () => {
    porte.page = 1;
    porte.finis = Array.from({ length: 25 }, (_, i) => `t_page${String(i).padStart(4, "0")}`);
    expect(await fermerComptesEffaces(etat.db, "a-vide")).toMatchObject({ pagesMax: true, aFermer: [] });
  });

  it("au passage : une fois par heure au plus, jamais en échec, et rien quand le drapeau est fermé", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const t0 = 10 * 3_600_000 + Date.now();
    await fermerEffacesAuPassage(etat.db, t0, {});
    expect(porte.appels).toEqual([]);
    await fermerEffacesAuPassage(etat.db, t0, { ...process.env, FERMETURE_EFFACES: "a-vide" });
    expect(porte.appels).toHaveLength(1);
    // Le premier passage du jour lit toute la liste ; ceux de l'heure, les derniers jours seulement.
    expect(porte.depuis).toEqual([0]);
    expect(JSON.parse(log.mock.calls.at(-1)![0] as string)).toMatchObject({ console: "fermeture-effaces", mode: "a-vide", aFermer: [EFFACE], fermes: 0 });
    await fermerEffacesAuPassage(etat.db, t0 + 60_000, { ...process.env, FERMETURE_EFFACES: "ouverte" });
    expect(porte.appels).toHaveLength(1);
    expect(await existe("efface")).toBe(true);
    porte.panne = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(fermerEffacesAuPassage(etat.db, t0 + 2 * 3_600_000, { ...process.env, FERMETURE_EFFACES: "ouverte" })).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    porte.panne = false;
    await fermerEffacesAuPassage(etat.db, t0 + 4 * 3_600_000, { ...process.env, FERMETURE_EFFACES: "ouverte" });
    expect(await existe("efface")).toBe(false);
    expect(porte.depuis.at(-1)).toBe(t0 + 4 * 3_600_000 - FENETRE_JOURS * JOUR);
    await fermerEffacesAuPassage(etat.db, t0 + 25 * 3_600_000, { ...process.env, FERMETURE_EFFACES: "ouverte" });
    expect(porte.depuis.at(-1)).toBe(0);
    log.mockRestore();
    err.mockRestore();
  });

  it("la route de l'administration : toujours à vide, même le drapeau ouvert ; à comptes.gerer seulement", async () => {
    vi.stubEnv("FERMETURE_EFFACES", "ouverte");
    const lire = (qui: string) =>
      aVide(new Request("http://localhost/api/admin/clones/effaces", { headers: { "x-essai-qui": qui } }), { params: Promise.resolve({}) });
    const r = await lire("exploitant");
    expect([r.status, await r.json()]).toEqual([200, { mode: "a-vide", aFermer: [EFFACE], fermes: [], laisses: [], delies: [], echecs: [], lotPlein: false, pagesMax: false, echecsMax: false }]);
    // Tous les effacements finis, pas seulement ceux des derniers jours.
    expect(porte.depuis).toEqual([0]);
    expect(await existe("efface")).toBe(true);
    expect((await lire("lecteur")).status).toBe(403);
    seulementLaLecture();
  });
});
