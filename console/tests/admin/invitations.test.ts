import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  accepterInvitation,
  creerInvitation,
  DUREE_INVITATION_JOURS,
  empreinte,
  etatInvitation,
  invitationsEnAttente,
  inviterSuperadmin,
  invitationsOuvertes,
  lireInvitation,
  renouvelerInvitation,
  retirerInvitation,
} from "@/lib/admin/invitations";
import { accesDe, membreEnCours } from "@/lib/admin/membres";
import { creerRole, lireRole, retirerRole } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, compte, membre, refusAsync, T0 } from "./aides";

let db: Base;
beforeEach(async () => {
  db = await baseEssai();
});

const JOUR = 24 * 3600 * 1000;
const apres = (ms: number) => new Date(T0.getTime() + ms);
const chef = { courriel: "Chef@Megga.test ", role: "administration", externe: false, perimetre: "tous", finAcces: null };

describe("une invitation", () => {
  it("donne un lien montré une fois ; la base n'en garde que l'empreinte", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { invitation, jeton, lien } = await creerInvitation(db, s, chef, T0);
    expect(jeton).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(lien).toBe("/admin/invitation/" + jeton);
    expect(invitation).toMatchObject({ courriel: "chef@megga.test", role: "administration", externe: false, perimetre: "tous", finAcces: null,
      creeePar: "s", creeeLe: T0.toISOString() });
    const lignes = (await db.tous("SELECT * FROM admin_invitation")) as Record<string, unknown>[];
    expect(lignes).toHaveLength(1);
    expect(lignes[0].empreinte).toBe(createHash("sha256").update(jeton).digest("hex"));
    expect(empreinte(jeton)).toBe(lignes[0].empreinte);
    for (const v of Object.values(lignes[0])) expect(String(v)).not.toContain(jeton);
  });

  it("vaut sept jours", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { invitation, jeton } = await creerInvitation(db, s, chef, T0);
    expect(DUREE_INVITATION_JOURS).toBe(7);
    expect(invitation.valableJusqua).toBe(apres(7 * JOUR).toISOString());
    expect(await lireInvitation(db, jeton, apres(7 * JOUR - 1))).toBeDefined();
    expect(await lireInvitation(db, jeton, apres(7 * JOUR + 1))).toBeUndefined();
    expect((await invitationsEnAttente(db, apres(7 * JOUR - 1))).map((i) => i.id)).toEqual([invitation.id]);
    expect(await invitationsEnAttente(db, apres(7 * JOUR + 1))).toEqual([]);
    expect(await lireInvitation(db, "inconnu", T0)).toBeUndefined();
    expect(await refusAsync(() => accepterInvitation(db, jeton, { id: "c", email: "chef@megga.test" }, apres(7 * JOUR + 1))))
      .toMatchObject({ statut: 404, message: TA.invitationInvalide });
  });

  it("s'accepte une seule fois, par le courriel invité, quelle que soit sa casse", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { jeton } = await creerInvitation(db, s, chef, T0);
    await compte(db, { id: "c", courriel: "chef@megga.test" });
    expect(await refusAsync(() => accepterInvitation(db, jeton, { id: "a", email: "autre@megga.test" }, T0)))
      .toMatchObject({ statut: 403, message: TA.autreCourriel });
    const m = await accepterInvitation(db, jeton, { id: "c", email: "CHEF@megga.test" }, T0);
    expect(m).toMatchObject({ utilisateur: "c", role: "administration", externe: false, perimetre: "tous", ajoutePar: "s" });
    expect((await accesDe(db, { id: "c", email: "chef@megga.test", name: "C" }, T0))?.role.id).toBe("administration");
    expect(await refusAsync(() => accepterInvitation(db, jeton, { id: "c", email: "chef@megga.test" }, T0)))
      .toMatchObject({ statut: 404, message: TA.invitationInvalide });
    expect(await invitationsEnAttente(db, T0)).toEqual([]);
  });

  it("se retire, et ne vaut plus rien ensuite ; un membre en cours ne la reprend pas", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { invitation, jeton } = await creerInvitation(db, s, chef, T0);
    await retirerInvitation(db, s, invitation.id, T0);
    expect(await refusAsync(() => accepterInvitation(db, jeton, { id: "c", email: "chef@megga.test" }, T0)))
      .toMatchObject({ statut: 404, message: TA.invitationInvalide });
    expect(await refusAsync(() => retirerInvitation(db, s, invitation.id, T0))).toMatchObject({ statut: 404, message: TA.invitationInvalide });
    const autre = await creerInvitation(db, s, { ...chef, courriel: "s@megga.test" }, T0);
    expect(await refusAsync(() => accepterInvitation(db, autre.jeton, { id: "s", email: "s@megga.test" }, T0)))
      .toMatchObject({ statut: 409, message: TA.dejaMembre });
    expect(await lireInvitation(db, autre.jeton, T0)).toBeDefined();
  });

  it("garde les règles d'un membre : pas d'escalade, un externe a un périmètre", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const gestion = await creerRole(db, s, { nom: "Gestion", droits: ["clients.voir", "versions.preparer", "equipe.gerer"] });
    const petit = await creerRole(db, s, { nom: "Petit", droits: ["clients.voir"] });
    const m = await membre(db, { utilisateur: "m", role: gestion.id, perimetre: ["a1"] });
    const corps = { courriel: "n@megga.test", externe: false, perimetre: ["a1"], finAcces: null };
    expect(await refusAsync(() => creerInvitation(db, m, { ...corps, role: "superadmin" }, T0))).toMatchObject({ statut: 403, message: TA.escalade });
    expect(await refusAsync(() => creerInvitation(db, m, { ...corps, role: "lecture" }, T0))).toMatchObject({ statut: 403, message: TA.escalade });
    expect(await refusAsync(() => creerInvitation(db, m, { ...corps, role: petit.id, perimetre: ["b2"] }, T0))).toMatchObject({ statut: 403, message: TA.escalade });
    expect((await refusAsync(() => creerInvitation(db, s, { ...corps, role: petit.id, externe: true, perimetre: "tous" }, T0))).statut).toBe(400);
    expect(await refusAsync(() => creerInvitation(db, s, { ...corps, role: "superadmin", externe: true, perimetre: ["a1"] }, T0)))
      .toMatchObject({ statut: 400, message: TA.externeSuperadmin });
    expect(await refusAsync(() => creerInvitation(db, s, { ...corps, role: "absent" }, T0))).toMatchObject({ statut: 400, message: TA.roleInconnu });
    expect(await refusAsync(() => creerInvitation(db, s, { ...corps, role: petit.id, finAcces: "demain" }, T0)))
      .toMatchObject({ statut: 400, message: TA.finAccesInvalide });
    // Un externe lit les conversations de son entreprise : seul un superadmin l'invite (22.11.2026) ; un autre gère les internes.
    expect(await refusAsync(() => creerInvitation(db, m, { ...corps, role: petit.id, externe: true, finAcces: "2026-12-31" }, T0)))
      .toMatchObject({ statut: 403, message: TA.clientParSuperadmin });
    expect((await creerInvitation(db, m, { ...corps, role: petit.id }, T0)).invitation).toMatchObject({ externe: false, creeePar: "m" });
    // Un externe est invité avec un rôle qui lui ouvre son espace (invitation-entreprise.test.ts).
    const entreprise = await creerRole(db, s, { nom: "Entreprise", droits: ["clients.voir", "versions.preparer"] });
    const { invitation } = await creerInvitation(db, s, { ...corps, role: entreprise.id, externe: true, finAcces: "2026-12-31" }, T0);
    expect(invitation).toMatchObject({ role: entreprise.id, externe: true, perimetre: ["a1"], finAcces: "2026-12-31", creeePar: "s" });
    const large = await creerInvitation(db, s, { ...corps, role: "administration", perimetre: "tous" }, T0);
    expect(await refusAsync(() => retirerInvitation(db, m, large.invitation.id, T0))).toMatchObject({ statut: 403, message: TA.escalade });
    // L'invitation d'un externe en attente : un superadmin seul la retire, comme son accès une fois acceptée.
    expect(await refusAsync(() => retirerInvitation(db, m, invitation.id, T0))).toMatchObject({ statut: 403, message: TA.clientParSuperadmin });
    await retirerInvitation(db, s, invitation.id, T0);
  });

  it("un ancien externe ne redevient membre interne que par un superadmin", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const gestion = await creerRole(db, s, { nom: "Gestion", droits: ["clients.voir", "equipe.gerer"] });
    const petit = await creerRole(db, s, { nom: "Petit", droits: ["clients.voir"] });
    const m = await membre(db, { utilisateur: "m", role: gestion.id, perimetre: ["a1"] });
    await membre(db, { utilisateur: "x", role: petit.id, externe: true, perimetre: ["a1"], finAcces: "2026-11-19" });
    const corps = { courriel: "x@megga.test", role: petit.id, externe: false, perimetre: ["a1"], finAcces: null };
    const apres = new Date("2026-12-01T10:00:00Z"); // son accès d'externe est fini
    expect(await refusAsync(() => creerInvitation(db, m, corps, apres))).toMatchObject({ statut: 403, message: TA.clientParSuperadmin });
    expect((await creerInvitation(db, s, corps, apres)).invitation).toMatchObject({ externe: false });
  });

  it("tient son rôle : il ne se retire pas tant qu'elle est en attente", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const petit = await creerRole(db, s, { nom: "Petit", droits: ["clients.voir"] });
    const { invitation } = await creerInvitation(db, s, { ...chef, role: petit.id }, T0);
    expect(await refusAsync(() => retirerRole(db, s, petit.id, T0))).toMatchObject({ statut: 409, message: TA.rolePorte });
    await retirerInvitation(db, s, invitation.id, T0);
    await retirerRole(db, s, petit.id, T0);
    expect(await lireRole(db, petit.id)).toBeUndefined();
    const autre = await creerRole(db, s, { nom: "Autre", droits: ["clients.voir"] });
    await creerInvitation(db, s, { ...chef, role: autre.id }, T0);
    expect((await refusAsync(() => retirerRole(db, s, autre.id, apres(7 * JOUR - 1)))).statut).toBe(409);
    await retirerRole(db, s, autre.id, apres(7 * JOUR + 1));
    expect(await lireRole(db, autre.id)).toBeUndefined();
  });

  it("au rôle superadmin, vaut pour tous les clients et sans fin", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { invitation, jeton } = await creerInvitation(db, s, { ...chef, role: "superadmin", perimetre: ["a1"], finAcces: "2026-12-31" }, T0);
    expect(invitation).toMatchObject({ perimetre: "tous", finAcces: null });
    await compte(db, { id: "c", courriel: "chef@megga.test" });
    expect(await accepterInvitation(db, jeton, { id: "c", email: "chef@megga.test" }, T0)).toMatchObject({ role: "superadmin", perimetre: "tous" });
  });
});

describe("la commande des premiers superadmins", () => {
  it("imprime un lien complet d'invitation superadmin", async () => {
    const lien = await inviterSuperadmin(db, "chef@megga.test", "http://localhost:3000", T0);
    expect(lien).toMatch(/^http:\/\/localhost:3000\/admin\/invitation\/[A-Za-z0-9_-]{43}$/);
    const i = (await lireInvitation(db, lien.split("/").at(-1)!, T0))!;
    expect(i).toMatchObject({ courriel: "chef@megga.test", role: "superadmin", externe: false, perimetre: "tous", finAcces: null, creeePar: null });
    expect(await refusAsync(() => inviterSuperadmin(db, "chef.megga.test", "http://localhost:3000", T0))).toMatchObject({ statut: 400, message: TA.courrielInvalide });
    await compte(db, { id: "c", courriel: "chef@megga.test" });
    await accepterInvitation(db, lien.split("/").at(-1)!, { id: "c", email: "chef@megga.test" }, T0);
    expect(await membreEnCours(db, "c", T0)).toMatchObject({ role: "superadmin", ajoutePar: null });
  });
});

describe("la page du lien", () => {
  it("sait quoi montrer", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { jeton } = await creerInvitation(db, s, chef, T0);
    const i = await lireInvitation(db, jeton, T0);
    expect(etatInvitation(undefined, null)).toBe("invalide");
    expect(etatInvitation(undefined, "chef@megga.test")).toBe("invalide");
    expect(etatInvitation(i, "chef@megga.test")).toBe("rejoindre");
    expect(etatInvitation(i, " Chef@Megga.TEST")).toBe("rejoindre");
    expect(etatInvitation(i, "x@y.z")).toBe("autre_courriel");
    expect(etatInvitation(i, null)).toBe("sans_session");
  });
});

describe("renvoyer une invitation (Équipe, « Renvoyer »)", () => {
  it("donne un jeton neuf et sept jours depuis maintenant ; l'ancien lien ne vaut plus rien, même expirée", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { invitation, jeton } = await creerInvitation(db, s, chef, T0);
    const plusTard = apres(10 * JOUR); // expirée depuis trois jours
    expect(await lireInvitation(db, jeton, plusTard)).toBeUndefined();
    const r = await renouvelerInvitation(db, s, invitation.id, plusTard);
    expect(r.jeton).not.toBe(jeton);
    expect(r.lien).toBe("/admin/invitation/" + r.jeton);
    expect(r.invitation).toMatchObject({ id: invitation.id, creeeLe: plusTard.toISOString(),
      valableJusqua: apres(10 * JOUR + DUREE_INVITATION_JOURS * JOUR).toISOString() });
    expect(await lireInvitation(db, jeton, plusTard)).toBeUndefined();
    expect((await lireInvitation(db, r.jeton, plusTard))?.id).toBe(invitation.id);
    // Une seule ligne : la même invitation, rajeunie.
    expect(await db.tous("SELECT id FROM admin_invitation")).toHaveLength(1);
  });

  it("garde les bornes du retrait : ni acceptée ni retirée, l'invitation qu'on aurait pu faire, un externe par un superadmin", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const gestion = await creerRole(db, s, { nom: "Gestion", droits: ["clients.voir", "versions.preparer", "equipe.gerer"] });
    const m = await membre(db, { utilisateur: "m", role: gestion.id });
    const haute = await creerInvitation(db, s, chef, T0); // administration : plus que ce que m a
    expect(await refusAsync(() => renouvelerInvitation(db, m, haute.invitation.id, T0))).toMatchObject({ statut: 403, message: TA.escalade });
    const externe = await creerInvitation(db, s, { courriel: "x@client.test", role: gestion.id, externe: true, perimetre: ["a1"], finAcces: null }, T0);
    expect(await refusAsync(() => renouvelerInvitation(db, m, externe.invitation.id, T0))).toMatchObject({ statut: 403 });
    expect((await renouvelerInvitation(db, s, externe.invitation.id, T0)).lien).toMatch(/\/admin\/invitation\/[A-Za-z0-9_-]{43}$/); // l'origine de l'app devant, quand elle est réglée
    await retirerInvitation(db, s, haute.invitation.id, T0);
    expect(await refusAsync(() => renouvelerInvitation(db, s, haute.invitation.id, T0))).toMatchObject({ statut: 404, message: TA.invitationInvalide });
    expect(await refusAsync(() => renouvelerInvitation(db, s, "in_inconnue", T0))).toMatchObject({ statut: 404 });
  });

  it("ne rend pas membre interne un ancien externe, sauf par un superadmin ; l'auteur du renvoi devient celui de l'invitation", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const gestion = await creerRole(db, s, { nom: "Gestion", droits: ["clients.voir", "equipe.gerer"] });
    const petit = await creerRole(db, s, { nom: "Petit", droits: ["clients.voir"] });
    const m = await membre(db, { utilisateur: "m", role: gestion.id, perimetre: ["a1"] });
    const corps = { courriel: "x@megga.test", role: petit.id, externe: false, perimetre: ["a1"], finAcces: null };
    const { invitation } = await creerInvitation(db, m, corps, T0);
    await membre(db, { utilisateur: "x", role: petit.id, externe: true, perimetre: ["a1"], finAcces: "2026-11-19" });
    expect(await refusAsync(() => renouvelerInvitation(db, m, invitation.id, T0))).toMatchObject({ statut: 403, message: TA.clientParSuperadmin });
    expect((await renouvelerInvitation(db, s, invitation.id, T0)).invitation).toMatchObject({ creeePar: "s" });
  });

  it("une invitation expirée reste dans l'équipe : on la renvoie ou on la retire", async () => {
    const s = await membre(db, { utilisateur: "s", role: "superadmin" });
    const { invitation } = await creerInvitation(db, s, chef, T0);
    expect((await invitationsOuvertes(db)).map((i) => i.id)).toEqual([invitation.id]);
    expect(await invitationsEnAttente(db, apres(10 * JOUR))).toEqual([]);
    await retirerInvitation(db, s, invitation.id, apres(10 * JOUR));
    expect(await invitationsOuvertes(db)).toEqual([]);
  });
});
