import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as accepter } from "@/app/api/admin/invitation/route";
import { DELETE as retirerInvitation } from "@/app/api/admin/equipe/invitations/[id]/route";
import { POST as inviter } from "@/app/api/admin/equipe/invitations/route";
import { DELETE as retirerMembre, PATCH as modifierMembre } from "@/app/api/admin/equipe/membres/[id]/route";
import { DELETE as retirerRole, PATCH as modifierRole } from "@/app/api/admin/equipe/roles/[id]/route";
import { POST as creerRole } from "@/app/api/admin/equipe/roles/route";
import { adresseAProuver, invitationsEnAttente } from "@/lib/admin/invitations";
import { lireJournal } from "@/lib/admin/journal";
import { membreEnCours } from "@/lib/admin/membres";
import { lireRole, creerRole as creerRoleEnBase } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre } from "./aides";

// Les routes de l'équipe et de l'invitation, appelées comme Next.js les appelle : la session vient de l'en-tête x-essai-qui,
// la base est celle de l'essai. La garde elle-même a ses essais (garde.test.ts) ; ici, ce que chaque route fait et note.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: r.headers.get("x-essai-courriel") ?? `${qui}@megga.test`, name: qui } } : null;
  },
}));

type Route<P> = (r: Request, ctx: { params: Promise<P> }) => Promise<Response>;

function appel<P>(f: Route<P>, methode: string, p: { qui: string; courriel?: string; corps?: unknown; params?: P }) {
  const headers: Record<string, string> = { origin: "http://localhost", "x-essai-qui": p.qui };
  if (p.courriel) headers["x-essai-courriel"] = p.courriel;
  const body = methode === "DELETE" ? undefined : JSON.stringify(p.corps ?? {});
  return f(new Request("http://localhost/api/admin/x", { method: methode, headers, body }), { params: Promise.resolve((p.params ?? {}) as P) });
}

const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;

beforeEach(async () => {
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "s", role: "superadmin" });
});

/** m gère l'équipe avec deux droits ; petit n'en a qu'un, que m peut donner. */
async function gestionnaire() {
  const s = acces({ utilisateur: "s", superadmin: true });
  const gestion = await creerRoleEnBase(etat.db, s, { nom: "Gestion", droits: ["clients.voir", "equipe.gerer"] });
  const petit = await creerRoleEnBase(etat.db, s, { nom: "Petit", droits: ["clients.voir"] });
  await membre(etat.db, { utilisateur: "m", role: gestion.id });
  return { gestion, petit };
}

const chef = { courriel: "Chef@Megga.test ", role: "lecture", externe: false, perimetre: "tous", finAcces: null };

/** Une session ouverte d'un compte de l'essai, telle que la base la garde ; `forte` : ouverte par une clé d'accès. */
async function ouvrirSession(utilisateur: string, n = 1, forte = false) {
  const maintenant = new Date().toISOString();
  await etat.db.ecrire('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "forteLe") VALUES (?, ?, ?, ?, ?, ?, ?)',
    `s-${utilisateur}-${n}`, new Date(Date.now() + 3600_000).toISOString(), `jeton-${utilisateur}-${n}`, maintenant, maintenant, utilisateur, forte ? maintenant : null);
}
/** Ce que chaque session du compte attend, dans l'ordre de leur numéro. */
const codesAttendus = async (utilisateur: string) =>
  (await etat.db.tous<{ codeAttendu: unknown }>('SELECT "codeAttendu" FROM session WHERE "userId" = ? ORDER BY id', utilisateur)).map((l) => !!l.codeAttendu);

describe("les invitations, par la route", () => {
  it("un superadmin invite : 201, le lien rendu une fois, et le journal ne garde pas le jeton", async () => {
    const r = await appel(inviter, "POST", { qui: "s", corps: chef });
    expect(r.status).toBe(201);
    const { invitation, lien } = await r.json();
    expect(lien).toMatch(/^\/admin\/invitation\/[A-Za-z0-9_-]{43}$/);
    expect(invitation).toMatchObject({ courriel: "chef@megga.test", role: "lecture", creeePar: "s" });
    const jeton = lien.split("/").at(-1);
    const [ligne] = (await journal());
    expect(ligne).toMatchObject({ qui: "s", action: "invitations.creer", resultat: "ok", detail: { courriel: "Chef@Megga.test ", role: "lecture" } });
    expect(JSON.stringify((await etat.db.tous("SELECT * FROM admin_journal")))).not.toContain(jeton);
  });

  it("m ne donne pas le rôle superadmin : 403, noté refusé", async () => {
    await gestionnaire();
    const r = await appel(inviter, "POST", { qui: "m", corps: { ...chef, role: "superadmin" } });
    expect([r.status, await r.json()]).toEqual([403, { erreur: TA.escalade }]);
    expect((await journal()).map((l) => `${l.qui} ${l.action} ${l.resultat}`)).toEqual(["m invitations.creer refuse 403"]);
    expect(await invitationsEnAttente(etat.db)).toEqual([]);
  });

  it("se retire : 204, notée sur sa cible", async () => {
    const { lien } = await (await appel(inviter, "POST", { qui: "s", corps: chef })).json();
    const [i] = await invitationsEnAttente(etat.db);
    const r = await appel(retirerInvitation, "DELETE", { qui: "s", params: { id: i.id } });
    expect([r.status, await r.text()]).toEqual([204, ""]);
    expect(await invitationsEnAttente(etat.db)).toEqual([]);
    expect((await journal())[0]).toMatchObject({ action: "invitations.retirer", cible: `invitation:${i.id}`, resultat: "ok" });
    const encore = await appel(accepter, "POST", { qui: "c", courriel: "chef@megga.test", corps: { jeton: lien.split("/").at(-1) } });
    expect(encore.status).toBe(404);
  });

  it("s'accepte avec la session du courriel invité : 200, le membre créé, le jeton masqué au journal", async () => {
    const { lien } = await (await appel(inviter, "POST", { qui: "s", corps: chef })).json();
    const jeton = lien.split("/").at(-1);
    await compte(etat.db, { id: "c", courriel: "chef@megga.test" });
    // Deux sessions du compte invité, dont une ouverte par une clé d'accès qu'il a posée lui-même.
    await ouvrirSession("c", 1);
    await ouvrirSession("c", 2, true);
    await compte(etat.db, { id: "x", courriel: "autre@megga.test" });
    await ouvrirSession("x");
    const autre = await appel(accepter, "POST", { qui: "x", courriel: "autre@megga.test", corps: { jeton } });
    expect([autre.status, await autre.json()]).toEqual([403, { erreur: TA.autreCourriel }]);
    const r = await appel(accepter, "POST", { qui: "c", courriel: "CHEF@megga.test", corps: { jeton } });
    expect(r.status).toBe(200);
    expect((await r.json()).membre).toMatchObject({ utilisateur: "c", courriel: "chef@megga.test", role: "lecture", ajoutePar: "s" });
    expect(await membreEnCours(etat.db, "c")).toBeDefined();
    // Le lien se transmet à la main et l'adresse n'est pas vérifiée : toutes les sessions du nouveau membre attendent le code
    // reçu par e-mail, la seconde comme celle ouverte par un facteur fort. Celle d'un autre compte n'est pas touchée, ni par
    // son refus ni par cette acceptation.
    expect(await codesAttendus("c")).toEqual([true, true]);
    expect(await codesAttendus("x")).toEqual([false]);
    // Et le membre est marqué pour ses sessions à venir, jusqu'au bon code (code-mail.test.ts) ; l'autre compte ne l'est pas.
    expect(await adresseAProuver(etat.db, "c")).toBe(true);
    expect(await adresseAProuver(etat.db, "x")).toBe(false);
    const ligne = (await journal()).find((l) => l.action === "invitations.accepter" && l.resultat === "ok");
    expect(ligne).toMatchObject({ qui: "c", detail: { jeton: "[masqué]" } });
    expect(JSON.stringify((await etat.db.tous("SELECT * FROM admin_journal")))).not.toContain(jeton);
    expect((await appel(accepter, "POST", { qui: "c", courriel: "chef@megga.test", corps: { jeton } })).status).toBe(404);
    expect((await appel(accepter, "POST", { qui: "c", courriel: "chef@megga.test", corps: {} })).status).toBe(404);
  });
});

describe("le poids du corps, avant toute garde", () => {
  it("au-delà de 1 Mio : 413, pour un membre comme pour un compte quelconque, et rien au journal", async () => {
    const lourd = { ...chef, bourrage: "x".repeat(1024 * 1024) };
    const membreLourd = await appel(inviter, "POST", { qui: "s", corps: lourd });
    expect([membreLourd.status, await membreLourd.json()]).toEqual([413, { erreur: TA.corpsTropGrand }]);
    expect((await appel(accepter, "POST", { qui: "x", courriel: "x@megga.test", corps: { jeton: "x".repeat(1024 * 1024) } })).status).toBe(413);
    expect(await invitationsEnAttente(etat.db)).toEqual([]);
    expect(await journal()).toEqual([]);
  });
});

describe("rejoindre : qui doit prouver son adresse", () => {
  it("un client d'entreprise n'attend pas de code ; une invitation refusée ne marque aucune session", async () => {
    const client = { courriel: "client@agence.test", role: "administration", externe: true, perimetre: ["garage-essai"], finAcces: null };
    const { lien } = await (await appel(inviter, "POST", { qui: "s", corps: client })).json();
    await compte(etat.db, { id: "e", courriel: "client@agence.test" });
    await ouvrirSession("e");
    // Un jeton inconnu : 404, rien n'est marqué.
    expect((await appel(accepter, "POST", { qui: "e", courriel: "client@agence.test", corps: { jeton: "x".repeat(43) } })).status).toBe(404);
    expect(await codesAttendus("e")).toEqual([false]);
    expect((await appel(accepter, "POST", { qui: "e", courriel: "client@agence.test", corps: { jeton: lien.split("/").at(-1) } })).status).toBe(200);
    expect(await codesAttendus("e")).toEqual([false]);
    expect(await adresseAProuver(etat.db, "e")).toBe(false);
  });
});

describe("rejoindre, une route ouverte à tout compte", () => {
  it("ne note au journal que le jeton, masqué, jamais le reste du corps", async () => {
    const { lien } = await (await appel(inviter, "POST", { qui: "s", corps: chef })).json();
    const jeton = lien.split("/").at(-1);
    const r = await appel(accepter, "POST", { qui: "x", courriel: "x@megga.test", corps: { jeton, autre: "x".repeat(3000) } });
    expect(r.status).toBe(403);
    const ligne = (await journal()).find((l) => l.action === "invitations.accepter")!;
    expect([ligne.qui, ligne.resultat, ligne.detail]).toEqual(["x", "refuse 403", { jeton: "[masqué]" }]);
    expect(JSON.stringify((await etat.db.tous("SELECT detail FROM admin_journal")))).not.toMatch(/xxxx|autre/);
  });
});

describe("les membres, par la route", () => {
  it("se modifient et se retirent : { membre }, puis 204", async () => {
    await membre(etat.db, { utilisateur: "n", role: "lecture" });
    const r = await appel(modifierMembre, "PATCH", { qui: "s", params: { id: "n" }, corps: { perimetre: ["garage-essai"], finAcces: "2026-12-31" } });
    expect(r.status).toBe(200);
    expect((await r.json()).membre).toMatchObject({ utilisateur: "n", perimetre: ["garage-essai"], finAcces: "2026-12-31" });
    const retrait = await appel(retirerMembre, "DELETE", { qui: "s", params: { id: "n" } });
    expect(retrait.status).toBe(204);
    expect(await membreEnCours(etat.db, "n")).toBeUndefined();
    expect((await journal()).map((l) => `${l.action} ${l.cible} ${l.resultat}`)).toEqual(["membres.retirer membre:n ok", "membres.modifier membre:n ok"]);
  });

  it("m ne modifie pas sa propre ligne : 403", async () => {
    await gestionnaire();
    const r = await appel(modifierMembre, "PATCH", { qui: "m", params: { id: "m" }, corps: { finAcces: "2026-12-31" } });
    expect([r.status, await r.json()]).toEqual([403, { erreur: TA.escalade }]);
    expect((await journal())[0]).toMatchObject({ qui: "m", action: "membres.modifier", cible: "membre:m", resultat: "refuse 403" });
  });

  it("le superadmin ne se retire pas lui-même : 403 (comme l'écran)", async () => {
    const r = await appel(retirerMembre, "DELETE", { qui: "s", params: { id: "s" } });
    expect([r.status, await r.json()]).toEqual([403, { erreur: TA.escalade }]);
    expect(await membreEnCours(etat.db, "s")).toBeDefined();
  });
});

describe("les rôles, par la route", () => {
  it("un droit inconnu : 400", async () => {
    const r = await appel(creerRole, "POST", { qui: "s", corps: { nom: "Support", droits: ["clients.voir", "inconnu"] } });
    expect([r.status, await r.json()]).toEqual([400, { erreur: TA.droitInconnu }]);
    expect((await journal())[0]).toMatchObject({ action: "roles.creer", resultat: "refuse 400" });
  });

  it("se créent (201), se modifient, se retirent (204)", async () => {
    const r = await appel(creerRole, "POST", { qui: "s", corps: { nom: "Support", description: "Aide.", droits: ["clients.voir"] } });
    expect(r.status).toBe(201);
    const { role } = await r.json();
    expect(role).toMatchObject({ nom: "Support", description: "Aide.", droits: ["clients.voir"], membres: 0 });
    const m = await appel(modifierRole, "PATCH", { qui: "s", params: { id: role.id }, corps: { droits: ["clients.voir", "journal.voir"] } });
    expect([m.status, (await m.json()).role.droits]).toEqual([200, ["clients.voir", "journal.voir"]]);
    const d = await appel(retirerRole, "DELETE", { qui: "s", params: { id: role.id } });
    expect(d.status).toBe(204);
    expect(await lireRole(etat.db, role.id)).toBeUndefined();
    expect((await journal()).map((l) => `${l.action} ${l.cible ?? "-"} ${l.resultat}`))
      .toEqual([`roles.retirer role:${role.id} ok`, `roles.modifier role:${role.id} ok`, "roles.creer - ok"]);
  });

  it("le rôle superadmin ne se modifie pas ; un rôle porté ne se retire pas", async () => {
    const fixe = await appel(modifierRole, "PATCH", { qui: "s", params: { id: "superadmin" }, corps: { nom: "Chef" } });
    expect([fixe.status, await fixe.json()]).toEqual([403, { erreur: TA.roleFixe }]);
    await membre(etat.db, { utilisateur: "l", role: "lecture" });
    const porte = await appel(retirerRole, "DELETE", { qui: "s", params: { id: "lecture" } });
    expect([porte.status, await porte.json()]).toEqual([409, { erreur: TA.rolePorte }]);
  });
});
