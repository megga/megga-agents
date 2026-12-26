import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ChoixEntreprise from "@/app/accueil/page";
import { InviterEntreprise } from "@/app/admin/(espace)/entreprises/[id]/acces/acces";
import { CadreInvitation } from "@/app/admin/invitation/cadre";
import PageInvitation from "@/app/admin/invitation/[jeton]/page";
import { Rejoindre } from "@/app/admin/invitation/[jeton]/rejoindre";
import PageAcces from "@/app/admin/(espace)/entreprises/[id]/acces/page";
import { lireEquipe } from "@/app/admin/(espace)/equipe/donnees";
import { BoutonSortir } from "@/components/console/sortir";
import { arriveeDuClient, espaceDArrivee, gardeEspace } from "@/lib/accueil";
import { ouvreEspace, rolesPourExterne } from "@/lib/admin/acces";
import { DROITS, ROLES_DE_DEPART, SUPERADMIN } from "@/lib/admin/droits";
import { accepterInvitation, creerInvitation, DUREE_INVITATION_JOURS, invitationsEnAttente, renouvelerInvitation } from "@/lib/admin/invitations";
import { accesDe, modifierMembre } from "@/lib/admin/membres";
import { creerRole } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { T } from "@/lib/textes";
import { acces, baseEssai, compte, membre, refusAsync, roleVide, T0 } from "./aides";

// L'invitation d'une entreprise ouvre son espace : le rôle proposé porte les deux droits qu'un externe garde, la bibliothèque
// refuse les autres, et le bouton du dossier d'une entreprise n'est qu'au superadmin. Un client de plusieurs entreprises
// choisit la sienne (/accueil).

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null, fiches: {} as Record<string, unknown> }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {}, after: () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
}));
// L'adresse de la requête : l'espace client, où mène le lien d'une entreprise.
vi.mock("@/lib/hotes", async (original) => ({ ...(await original<typeof import("@/lib/hotes")>()), entetes: async () => new Headers(), surApp: () => true }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ refresh: () => {} }),
}));

/** L'atelier : aucune clé, et la fiche d'un client d'après son identifiant (un nombre : son refus). */
const atelierSimule = async (url: unknown) => {
  if (String(url).endsWith("/cles")) return Response.json({ cles: [] });
  const id = /\/clients\/([^/]+)$/.exec(String(url))?.[1] ?? "";
  const f = etat.fiches[id];
  if (typeof f === "number") return Response.json({ erreur: "refus" }, { status: f });
  return Response.json(f ?? { id, entreprise: id, config: {}, version_en_service: 1, derniere_version: 1, gere_par_megga: true, nom_agent: "Max" });
};

beforeEach(async () => {
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(atelierSimule));
  etat.db = await baseEssai();
  etat.fiches = {};
  etat.qui = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

const chef = () => membre(etat.db, { utilisateur: "chef", role: "superadmin" });
/** Une entreprise par essai qui en change la fiche : les lectures de l'admin se gardent (lib/admin/atelier.ts). */
const pageAcces = (id = "garage-essai") => PageAcces({ params: Promise.resolve({ id }) } as never);

describe("les rôles d'un externe", () => {
  it("un rôle vaut pour un externe s'il a les deux droits qu'il garde ; jamais Superadmin", () => {
    expect(ouvreEspace(["clients.voir", "versions.preparer"])).toBe(true);
    for (const droits of [[], ["clients.voir"], ["versions.preparer"], ["clients.voir", "comptes.voir"]] as const) expect(ouvreEspace(droits)).toBe(false);
    expect(rolesPourExterne([{ id: SUPERADMIN, droits: DROITS }, ...ROLES_DE_DEPART]).map((r) => r.id)).toEqual(["administration", "exploitation"]);
  });

  it("la fenêtre de l'Équipe ne propose à un externe que ceux-là, le plus étroit d'abord ; un interne garde tous les siens", async () => {
    const s = await chef();
    await membre(etat.db, { utilisateur: "ferme", role: "lecture", externe: true, perimetre: ["garage-essai"] });
    await membre(etat.db, { utilisateur: "ouvert", role: "exploitation", externe: true, perimetre: ["garage-essai"] });
    await membre(etat.db, { utilisateur: "interne", role: "lecture" });
    const e = await lireEquipe(etat.db, s);
    expect(e.pourExterne.map((r) => r.id).sort()).toEqual(["administration", "exploitation"]);
    expect(e.defautExterne).toBe("exploitation");
    expect(e.donnables.map((r) => r.id)).toContain("lecture");
    // Un externe déjà là dont le rôle ne lui ouvre rien : sa fiche le dit.
    expect(Object.fromEntries(e.membres.map((m) => [m.utilisateur, m.sansEspace]))).toEqual({ chef: false, ferme: true, ouvert: false, interne: false });
  });
});

describe("inviter une entreprise", () => {
  const corps = (role: string) => ({ courriel: "garage@megga.test", role, externe: true, perimetre: ["garage-essai"], finAcces: null });

  it("chaque rôle qu'on peut choisir ouvre son espace à l'entreprise, avec ses deux droits et rien de plus", async () => {
    const s = await chef();
    const { pourExterne } = await lireEquipe(etat.db, s);
    expect(pourExterne.length).toBeGreaterThan(0);
    for (const { id: role } of pourExterne) {
      const qui = `garage-${role}`;
      const courriel = `${qui}@megga.test`;
      const { jeton } = await creerInvitation(etat.db, s, { ...corps(role), courriel }, T0);
      await compte(etat.db, { id: qui, courriel });
      await accepterInvitation(etat.db, jeton, { id: qui, email: courriel }, T0);
      const a = (await accesDe(etat.db, { id: qui, email: courriel, name: qui }, T0))!;
      expect([...a.droits].sort(), role).toEqual(["clients.voir", "versions.preparer"]);
      expect(a.perimetre).toEqual(["garage-essai"]);
      expect(espaceDArrivee(a), role).toBe("/accueil/garage-essai");
      etat.qui = qui;
      await expect(gardeEspace("garage-essai"), role).resolves.toMatchObject({ utilisateur: qui });
      await expect(gardeEspace("boulangerie-essai"), role).rejects.toThrow("404");
    }
  });

  it("un rôle qui n'ouvre rien : 400, rien d'écrit ; pour un interne, il reste permis", async () => {
    const s = await chef();
    for (const role of ["lecture", "finance", await roleVide(etat.db)]) {
      expect(await refusAsync(() => creerInvitation(etat.db, s, corps(role), T0)), role).toMatchObject({ statut: 400, message: TA.externeRoleFerme });
    }
    expect(await invitationsEnAttente(etat.db, T0)).toEqual([]);
    expect((await creerInvitation(etat.db, s, { ...corps("lecture"), externe: false }, T0)).invitation).toMatchObject({ role: "lecture", externe: false });
  });

  it("un rôle qui n'ouvre plus rien : l'invitation ne se renvoie pas", async () => {
    const s = await chef();
    const role = await creerRole(etat.db, s, { nom: "Entreprise", droits: ["clients.voir", "versions.preparer"] });
    const { invitation } = await creerInvitation(etat.db, s, corps(role.id), T0);
    await renouvelerInvitation(etat.db, s, invitation.id, T0);
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = ?", JSON.stringify(["clients.voir"]), role.id);
    expect(await refusAsync(() => renouvelerInvitation(etat.db, s, invitation.id, T0))).toMatchObject({ statut: 400, message: TA.externeRoleFerme });
  });

  it("sans être superadmin, toujours refusé, quel que soit le rôle", async () => {
    const admin = await membre(etat.db, { utilisateur: "admin", role: "administration" });
    for (const role of ["exploitation", "lecture"]) {
      expect(await refusAsync(() => creerInvitation(etat.db, admin, corps(role), T0))).toMatchObject({ statut: 403, message: TA.clientParSuperadmin });
    }
  });
});

describe("« Inviter l'entreprise », dans l'onglet Accès", () => {
  it("au superadmin seul, avec cette entreprise et le rôle le plus étroit qui lui ouvre son espace", async () => {
    await chef();
    await membre(etat.db, { utilisateur: "admin", role: "administration" });
    etat.fiches["garage-essai"] = { id: "garage-essai", entreprise: "Garage des Essais", config: {} };
    etat.qui = "chef";
    expect(elements(await pageAcces(), InviterEntreprise).map((x) => x.props)).toEqual([{ id: "garage-essai", nom: "Garage des Essais", role: "exploitation", jours: DUREE_INVITATION_JOURS }]);
    etat.qui = "admin";
    expect(elements(await pageAcces(), InviterEntreprise)).toEqual([]);
  });

  it("aucun rôle n'ouvre l'espace : le bouton reste, sans rôle, et la fenêtre n'enverra rien", async () => {
    await chef();
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id <> 'superadmin'", JSON.stringify(["clients.voir"]));
    etat.qui = "chef";
    expect(elements(await pageAcces(), InviterEntreprise)[0].props.role).toBeNull();
  });

  it("l'atelier ne répond pas : pas d'invitation pour une entreprise qu'on n'a pas pu lire", async () => {
    await chef();
    etat.fiches["muet-essai"] = 503;
    etat.qui = "chef";
    expect(elements(await pageAcces("muet-essai"), InviterEntreprise)).toEqual([]);
  });
});

describe("la page de son invitation", () => {
  /** Le jeton d'une invitation à ces entreprises ; sans aucune, celle d'un membre de MEGGA. */
  const inviter = async (...perimetre: string[]) =>
    (await creerInvitation(etat.db, acces({ superadmin: true }), { courriel: "c@client.test", role: "exploitation", externe: perimetre.length > 0, perimetre: perimetre.length ? perimetre : "tous" })).jeton;
  const page = async (jeton: string) => PageInvitation({ params: Promise.resolve({ jeton }) } as never);
  const titre = (n: unknown) => renderToStaticMarkup(elements(n, CadreInvitation)[0]).match(/<h1[^>]*>(.*?)<\/h1>/)?.[1].replaceAll("&#x27;", "'");

  it("nomme l'espace de l'entreprise ; plusieurs, ou l'atelier muet : « votre espace » ; un membre de MEGGA : l'admin", async () => {
    etat.fiches = { "nom-a": { id: "nom-a", entreprise: "Boulangerie des Essais" }, "nom-b": { id: "nom-b", entreprise: "Hôtel des Essais" }, "nom-c": 500, "nom-d": 404 };
    expect(titre(await page(await inviter("nom-a")))).toBe("Rejoindre l'espace « Boulangerie des Essais »");
    expect(titre(await page(await inviter("nom-b")))).toBe("Rejoindre l'espace « Hôtel des Essais »");
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const id of ["nom-c", "nom-d"]) expect(titre(await page(await inviter(id))), id).toBe("Rejoindre votre espace");
    expect(titre(await page(await inviter("nom-a", "nom-b")))).toBe("Rejoindre votre espace");
    expect(titre(await page(await inviter()))).toBe("Rejoindre l'admin");
  });

  it("un atelier qui tarde : deux secondes, puis le titre sans nom", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const jeton = await inviter("nom-lent");
    vi.stubGlobal("fetch", vi.fn((_u: string, i: RequestInit) => new Promise((_ok, non) => i.signal!.addEventListener("abort", () => non(new DOMException("coupé", "AbortError"))))));
    const vrai = globalThis.setTimeout;
    const pose = vi.spyOn(globalThis, "setTimeout").mockImplementation(((f: () => void, ms?: number) => vrai(f, ms === 2_000 ? 0 : ms)) as typeof setTimeout);
    expect(titre(await page(jeton))).toBe("Rejoindre votre espace");
    pose.mockRestore();
  });

  it("sans invitation valable, aucun nom, et l'atelier n'est pas lu", async () => {
    const jeton = await inviter("garage-essai");
    await etat.db.ecrire("UPDATE admin_invitation SET valable_jusqua = ?", "2020-01-01T00:00:00.000Z");
    for (const j of [jeton, "a".repeat(43), "pas-un-jeton"]) expect(titre(await page(j)), j).toBe("Rejoindre votre espace");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("« Se connecter » mène à la connexion des clients, qui revient à l'invitation, jamais à l'entrée de l'équipe", async () => {
    const rejoindre = elements(await page(await inviter("garage-essai")), Rejoindre)[0];
    expect(rejoindre.props).toMatchObject({ etat: "sans_session", equipe: false });
    const h = renderToStaticMarkup(rejoindre);
    expect(h).toContain('href="/connexion?retour=/admin/invitation"');
    expect(h).not.toMatch(/admin\/connexion|l&#x27;admin/);
  });

  it("un compte qui a déjà un accès : le refus ne parle pas de l'admin", async () => {
    const jeton = await inviter("garage-essai");
    await membre(etat.db, { utilisateur: "deja", role: "exploitation", externe: true, perimetre: ["agence-essai"] });
    expect(await refusAsync(() => accepterInvitation(etat.db, jeton, { id: "deja", email: "c@client.test" }))).toMatchObject({ statut: 409, message: TA.dejaMembreClient });
    expect(TA.dejaMembreClient).not.toContain("l'admin");
  });

  it("un rôle qui n'ouvre plus d'espace depuis l'invitation : elle ne s'accepte pas, et rien ne s'écrit", async () => {
    const jeton = await inviter("garage-essai");
    await etat.db.ecrire("UPDATE admin_invitation SET role = 'lecture'");
    await compte(etat.db, { id: "ancien", courriel: "c@client.test" });
    expect(await refusAsync(() => accepterInvitation(etat.db, jeton, { id: "ancien", email: "c@client.test" }))).toMatchObject({ statut: 409, message: TA.invitationSansEspace });
    expect(await accesDe(etat.db, { id: "ancien", email: "c@client.test", name: "ancien" })).toBeUndefined();
    expect(await invitationsEnAttente(etat.db)).toHaveLength(1);
  });
});

describe("un compte qui a déjà un accès", () => {
  const seconde = (courriel: string, externe = true) => ({ courriel, role: "exploitation", externe, perimetre: ["boulangerie-essai"], finAcces: null });

  it("une seconde entreprise : refusée dès l'invitation, avec le chemin de sa fiche ; un membre de MEGGA, avec la sienne", async () => {
    const s = await chef();
    await membre(etat.db, { utilisateur: "client", role: "exploitation", externe: true, perimetre: ["garage-essai"] });
    await membre(etat.db, { utilisateur: "interne", role: "lecture" });
    expect(await refusAsync(() => creerInvitation(etat.db, s, seconde("Client@megga.test")))).toMatchObject({ statut: 409, message: TA.dejaClientInvite });
    expect(TA.dejaClientInvite).toMatch(/périmètre.*Équipe/);
    expect(await refusAsync(() => creerInvitation(etat.db, s, seconde("interne@megga.test")))).toMatchObject({ statut: 409, message: TA.dejaMembre });
    expect(await invitationsEnAttente(etat.db)).toEqual([]);
  });

  it("un accès arrivé à sa fin : l'invitation repart ; un compte sans accès aussi", async () => {
    const s = await chef();
    await membre(etat.db, { utilisateur: "parti", role: "exploitation", externe: true, perimetre: ["garage-essai"] });
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = '2020-01-01' WHERE utilisateur = 'parti'");
    await compte(etat.db, { id: "libre", courriel: "libre@megga.test" });
    for (const courriel of ["parti@megga.test", "libre@megga.test"]) expect((await creerInvitation(etat.db, s, seconde(courriel))).invitation.courriel).toBe(courriel);
  });

  it("devenu client entre-temps : l'invitation ne se renvoie pas", async () => {
    const s = await chef();
    const { invitation } = await creerInvitation(etat.db, s, seconde("client@megga.test"));
    await membre(etat.db, { utilisateur: "client", role: "exploitation", externe: true, perimetre: ["garage-essai"] });
    expect(await refusAsync(() => renouvelerInvitation(etat.db, s, invitation.id))).toMatchObject({ statut: 409, message: TA.dejaClientInvite });
  });

  it("sa fiche : un rôle qui ferme son espace est refusé ; sur un tel rôle, son périmètre et sa fin d'accès se changent encore", async () => {
    const s = await chef();
    await membre(etat.db, { utilisateur: "client", role: "exploitation", externe: true, perimetre: ["garage-essai"] });
    expect(await refusAsync(() => modifierMembre(etat.db, s, "client", { role: "lecture" }))).toMatchObject({ statut: 400, message: TA.externeRoleFerme });
    expect(await modifierMembre(etat.db, s, "client", { role: "exploitation", perimetre: ["garage-essai", "boulangerie-essai"] })).toMatchObject({ role: "exploitation", perimetre: ["garage-essai", "boulangerie-essai"] });
    await membre(etat.db, { utilisateur: "ferme", role: "lecture", externe: true, perimetre: ["garage-essai", "boulangerie-essai"] });
    expect((await modifierMembre(etat.db, s, "ferme", { perimetre: ["garage-essai"] })).perimetre).toEqual(["garage-essai"]);
    await membre(etat.db, { utilisateur: "interne", role: "exploitation" });
    expect((await modifierMembre(etat.db, s, "interne", { role: "lecture" })).role).toBe("lecture");
  });
});

describe("un client de plusieurs entreprises", () => {
  const agence = (perimetre = ["garage-essai", "boulangerie-essai"], role = "exploitation") => membre(etat.db, { utilisateur: "agence", role, externe: true, perimetre });
  const html = async () => renderToStaticMarkup((await ChoixEntreprise()) as ReactNode);

  it("arrive au choix : ses entreprises par leur nom, chacune vers son espace, et aucune autre", async () => {
    const a = await agence();
    expect(arriveeDuClient(a)).toBe("/accueil");
    expect(espaceDArrivee(a)).toBeNull(); // l'espace « du compte » reste celui d'un client d'une seule entreprise
    etat.fiches["garage-essai"] = { entreprise: "Garage des Essais" };
    etat.fiches["boulangerie-essai"] = { entreprise: "Boulangerie des Essais" };
    etat.qui = "agence";
    const h = await html();
    expect(h).toContain(T.choisirEntreprise);
    expect([...h.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/accueil/boulangerie-essai", "/accueil/garage-essai"]);
    expect(h).toContain("Garage des Essais");
    for (const id of ["garage-essai", "boulangerie-essai"]) await expect(gardeEspace(id)).resolves.toMatchObject({ utilisateur: "agence" });
    await expect(gardeEspace("chalet-essai")).rejects.toThrow("404");
  });

  it("une entreprise qui n'existe plus n'est pas proposée ; l'atelier muet : son identifiant", async () => {
    await agence(["garage-essai", "boulangerie-essai", "chalet-essai"]);
    etat.fiches["garage-essai"] = 404;
    etat.fiches["chalet-essai"] = 503;
    etat.qui = "agence";
    const h = await html();
    expect([...h.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/accueil/boulangerie-essai", "/accueil/chalet-essai"]);
    expect(h).toContain(">chalet-essai<");
  });

  it("plus aucune entreprise : la page le dit et permet de se déconnecter ; avec une entreprise, elle n'en montre rien", async () => {
    await agence();
    etat.qui = "agence";
    expect(elements(await ChoixEntreprise(), BoutonSortir)).toEqual([]);
    etat.fiches = { "garage-essai": 404, "boulangerie-essai": 404 };
    expect(elements(await ChoixEntreprise(), BoutonSortir)).toHaveLength(1);
    const h = await html();
    expect(h.replaceAll("&#x27;", "'")).toContain(T.aucuneEntreprise);
    expect(h).toMatch(new RegExp(`<button[^>]*>${T.seDeconnecter}</button>`));
  });

  it("une seule entreprise : directement son espace ; sans la règle de l'espace, l'équipe de MEGGA ou sans atelier : introuvable", async () => {
    await agence(["garage-essai"]);
    etat.qui = "agence";
    await expect(ChoixEntreprise()).rejects.toThrow("redirect:/accueil/garage-essai");
    const ferme = await membre(etat.db, { utilisateur: "ferme", role: "lecture", externe: true, perimetre: ["garage-essai", "chalet-essai"] });
    expect(arriveeDuClient(ferme)).toBeNull();
    const interne = await membre(etat.db, { utilisateur: "interne", role: "administration", perimetre: ["garage-essai", "chalet-essai"] });
    expect(arriveeDuClient(interne)).toBeNull();
    expect(arriveeDuClient(await chef())).toBeNull();
    for (const qui of ["ferme", "interne", "chef"]) {
      etat.qui = qui;
      await expect(ChoixEntreprise(), qui).rejects.toThrow("404");
    }
    vi.stubEnv("ATELIER_URL", "");
    expect(arriveeDuClient(acces({ externe: true, droits: ["clients.voir", "versions.preparer"], perimetre: ["a-un", "a-deux"] }))).toBeNull();
  });
});
