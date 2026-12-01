import { beforeEach, describe, expect, it, vi } from "vitest";
import { type AdaptateurComptes, deconnecter, retirerDoubleAuthentification, suspendre } from "@/lib/admin/comptes";
import { creerInvitation, retirerInvitation } from "@/lib/admin/invitations";
import { modifierMembre, retirerMembre } from "@/lib/admin/membres";
import { modifierRole } from "@/lib/admin/roles";
import type { Acces } from "@/lib/admin/acces";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, compte, membre, refusAsync, T0 } from "./aides";

// D3 dans l'administration (phase 6 de la base, lot 4 ; relecture de la PR 315) : chaque geste qui retire un accès appelle
// exigerRecopie une fois, après son écriture (l'état noté au moment de l'appel le montre), et un refus de la recopie fait
// rejeter le geste en 503, son écriture faite mais pas acquittée. exigerRecopie lui-même est essayé à part
// (tests/effacement-compte.test.ts).

const etat = vi.hoisted(() => ({ vu: null as null | (() => Promise<unknown>), vus: [] as unknown[], refuser: false }));
vi.mock("@/lib/admin/recopie", () => ({
  exigerRecopie: async () => {
    etat.vus.push(etat.vu ? await etat.vu() : null);
    if (etat.refuser) {
      const { Refus } = await import("@/lib/agents");
      throw new Refus(503, "recopie non confirmée");
    }
  },
}));

let db: Base;
let chef: Acces;
const appels: string[] = [];
const ad: AdaptateurComptes = {
  updateUser: async () => void appels.push("updateUser"),
  deleteUserSessions: async () => void appels.push("deleteUserSessions"),
};
const champ = async (sql: string, ...p: string[]) => {
  const l = await db.un<Record<string, unknown>>(sql, ...p);
  return l ? Object.values(l)[0] : null;
};

beforeEach(async () => {
  etat.vu = null;
  etat.vus.length = 0;
  etat.refuser = false;
  appels.length = 0;
  vi.stubEnv("CLONE_URL", "");
  db = await baseEssai();
  chef = await membre(db, { utilisateur: "chef", role: "superadmin" });
  await membre(db, { utilisateur: "lecteur", role: "exploitation" });
  await compte(db, { id: "c", courriel: "garage@exemple.test" });
  await db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "c");
});

/** Chaque geste : son appel, et ce qui doit déjà être écrit quand la recopie est demandée. */
const GESTES: { nom: string; faire: () => Promise<unknown>; ecrit: () => Promise<unknown>; attendu: unknown }[] = [
  { nom: "suspendre", faire: () => suspendre(db, chef, "c", { motif: "Abus" }), ecrit: () => champ('SELECT banned FROM "user" WHERE id = ?', "c").then(Boolean), attendu: true },
  { nom: "deconnecter", faire: () => deconnecter(db, chef, "c", ad), ecrit: async () => appels.includes("deleteUserSessions"), attendu: true },
  {
    nom: "retirerDoubleAuthentification",
    faire: () => retirerDoubleAuthentification(db, chef, "c", T0),
    ecrit: () => champ('SELECT "twoFactorEnabled" FROM "user" WHERE id = ?', "c").then(Boolean),
    attendu: false,
  },
  { nom: "modifierMembre", faire: () => modifierMembre(db, chef, "lecteur", { role: "lecture" }, T0), ecrit: () => champ("SELECT role FROM admin_membre WHERE utilisateur = ?", "lecteur"), attendu: "lecture" },
  { nom: "retirerMembre", faire: () => retirerMembre(db, chef, "lecteur", T0), ecrit: () => champ("SELECT COUNT(*) AS n FROM admin_membre WHERE utilisateur = ?", "lecteur").then(Number), attendu: 0 },
  {
    nom: "retirerInvitation",
    faire: async () => {
      const { invitation } = await creerInvitation(db, chef, { courriel: "nouveau@megga.test", role: "lecture", externe: false, perimetre: "tous", finAcces: null }, T0);
      etat.vus.length = 0;
      return retirerInvitation(db, chef, invitation.id, T0);
    },
    ecrit: () => champ("SELECT COUNT(*) AS n FROM admin_invitation WHERE retiree_le IS NOT NULL").then(Number),
    attendu: 1,
  },
  {
    nom: "modifierRole",
    faire: () => modifierRole(db, chef, "lecture", { description: "Lire, rien d'autre.", droits: ["clients.voir"] }, T0),
    ecrit: () => champ("SELECT description FROM admin_role WHERE id = ?", "lecture"),
    attendu: "Lire, rien d'autre.",
  },
];

describe("les gestes de l'administration, confirmés par la recopie", () => {
  for (const g of GESTES) {
    it(`${g.nom} : la recopie demandée une fois, après l'écriture`, async () => {
      etat.vu = g.ecrit;
      await g.faire();
      expect(etat.vus).toEqual([g.attendu]);
    });

    it(`${g.nom} : la recopie refusée, 503 ; l'écriture faite, pas acquittée`, async () => {
      etat.refuser = true;
      expect((await refusAsync(() => g.faire())).statut).toBe(503);
      expect(await g.ecrit()).toEqual(g.attendu);
    });
  }
});
