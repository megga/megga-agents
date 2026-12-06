import { beforeEach, describe, expect, it } from "vitest";
import { doublesDe, lireEquipe } from "@/app/admin/(espace)/equipe/donnees";
import { creerInvitation } from "@/lib/admin/invitations";
import { creerRole } from "@/lib/admin/roles";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// L'Équipe en Dossiers (lot D4) : ce que la liste et les dossiers proposent suit la non-escalade de la bibliothèque.
// Jamais un geste sur sa propre ligne ; un périmètre d'un autre vu seulement par ce qu'on partage.

let db: Base;
let gestion: string;
beforeEach(async () => {
  db = await baseEssai();
  const s = acces({ superadmin: true });
  gestion = (await creerRole(db, s, { nom: "Gestion", droits: ["equipe.gerer", "clients.voir"] })).id;
  await creerRole(db, s, { nom: "Vide" });
  await membre(db, { utilisateur: "chef", role: "superadmin" });
  await membre(db, { utilisateur: "thomas", role: "exploitation" });
  await membre(db, { utilisateur: "ext", role: "administration", externe: true, perimetre: ["a1", "b2"] });
  await membre(db, { utilisateur: "g", role: gestion });
  await membre(db, { utilisateur: "g2", role: gestion });
  await creerInvitation(db, s, { courriel: "lea@megga.test", role: "lecture", externe: false, perimetre: "tous", finAcces: null });
});

const parId = <T extends { utilisateur: string }>(l: T[]) => Object.fromEntries(l.map((m) => [m.utilisateur, m]));

describe("l'Équipe telle que le membre la voit", () => {
  it("un superadmin peut tout changer, sauf sa propre ligne", async () => {
    const chef = await membre(db, { utilisateur: "chef", role: "superadmin" });
    const e = await lireEquipe(db, chef);
    const m = parId(e.membres);
    expect([m.chef.soi, m.chef.modifiable]).toEqual([true, false]);
    expect([m.thomas.modifiable, m.ext.modifiable, m.g.modifiable]).toEqual([true, true, true]);
    expect(e.invitations.map((i) => [i.courriel, i.retirable])).toEqual([["lea@megga.test", true]]);
    expect(e.donnables.map((r) => r.id)).toContain("superadmin");
    expect([e.peutCreerRole, e.externePermis, e.tousPermis]).toEqual([true, true, true]);
    const roles = Object.fromEntries(e.roles.map((r) => [r.nom, r]));
    expect([roles.Superadmin.modifiable, roles.Gestion.modifiable, roles.Gestion.retirable, roles.Vide.retirable]).toEqual([false, true, false, true]);
    expect(roles.Lecture.retirable).toBe(false); // nommé par l'invitation en attente
  });

  it("sans être superadmin : ni un superadmin, ni un externe, ni un membre aux droits plus larges ; seulement ce qu'il aurait pu donner", async () => {
    const g = await membre(db, { utilisateur: "g", role: gestion });
    const e = await lireEquipe(db, g);
    const m = parId(e.membres);
    expect([m.chef.modifiable, m.ext.modifiable, m.thomas.modifiable, m.g.modifiable, m.g2.modifiable]).toEqual([false, false, false, false, true]);
    expect(e.donnables.map((r) => r.nom).sort()).toEqual(["Gestion", "Vide"]); // les rôles dont il a tous les droits
    expect(e.invitations[0].retirable).toBe(false); // Lecture voit les comptes : g ne l'aurait pas donnée
    expect(e.externePermis).toBe(false);
    expect([...e.permis].sort()).toEqual(["clients.voir", "equipe.gerer"]);
  });

  it("limité à une liste : le périmètre d'un autre n'est vu que par les clients partagés", async () => {
    const lim = await membre(db, { utilisateur: "lim", role: "administration", perimetre: ["a1"] });
    const e = await lireEquipe(db, lim);
    expect(parId(e.membres).ext.perimetre).toEqual({ clients: ["a1"], autres: 1 });
    expect(e.tousPermis).toBe(false);
    expect(e.peutCreerRole).toBe(false);
  });
});

describe("la double authentification de chaque membre (tableau, fiche, filtre)", () => {
  it("l'application d'abord, puis une clé d'accès ; sinon le code par e-mail d'un interne, rien pour un externe", async () => {
    await db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "chef");
    for (const u of ["chef", "thomas"]) {
      await db.ecrire(
        'INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        "cle-" + u, "Safari", "cle-publique", u, "credential-" + u, 0, "multiDevice", true, new Date().toISOString(),
      );
    }
    const n = await doublesDe(db, [
      { utilisateur: "chef", externe: false },
      { utilisateur: "thomas", externe: false },
      { utilisateur: "g", externe: false },
      { utilisateur: "ext", externe: true },
    ]);
    expect(Object.fromEntries(n)).toEqual({ chef: "application", thomas: "cle", g: "codeMail", ext: "sans" });
    expect((await doublesDe(db, [])).size).toBe(0);
    const e = await lireEquipe(db, acces({ superadmin: true, utilisateur: "chef" }));
    expect(Object.fromEntries(e.membres.map((m) => [m.utilisateur, m.double]))).toMatchObject({ chef: "application", thomas: "cle", ext: "sans" });
  });

  it("une invitation expirée reste, marquée, et ne retient plus son rôle", async () => {
    const plusTard = new Date(Date.now() + 10 * 24 * 3600 * 1000);
    const e = await lireEquipe(db, acces({ superadmin: true, utilisateur: "chef" }), plusTard);
    expect(e.invitations.map((i) => [i.courriel, i.expiree])).toEqual([["lea@megga.test", true]]);
    expect(e.roles.find((r) => r.id === "lecture")?.retirable).toBe(true); // valable, elle le retiendrait (plus haut)
  });
});
