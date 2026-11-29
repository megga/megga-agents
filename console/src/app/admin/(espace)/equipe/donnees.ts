import "server-only";
import type { Vu } from "@/components/admin/formulaire";
import { aPuDonner, peutDonnerRole, peutEcrireRole, peutToucherMembre, perimetreVu, roleLePlusEtroit, type Acces } from "@/lib/admin/acces";
import type { Droit } from "@/lib/admin/droits";
import { invitationsEnAttente } from "@/lib/admin/invitations";
import { listerMembres } from "@/lib/admin/membres";
import { listerRoles, rolesDExternes } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";

// L'équipe telle que le membre la voit, lue côté serveur après la garde (equipe.gerer) : les membres, les invitations en
// attente, les rôles, et pour chacun les gestes que la bibliothèque laissera passer (la non-escalade, lib/admin/acces.ts).
// Le navigateur ne reçoit du périmètre d'un autre que ce que le membre en voit (perimetreVu). La liste et chaque dossier la
// relisent : une seule source pour les deux.

export type MembreVu = {
  utilisateur: string;
  nom: string;
  courriel: string;
  image: string | null;
  role: string;
  roleNom: string;
  externe: boolean;
  perimetre: Vu;
  finAcces: string | null;
  finAccesLisible: string;
  derniereConnexion: string;
  soi: boolean;
  /** Rôle, périmètre, fin d'accès, retrait : ce que le membre peut changer chez lui (jamais sur sa propre ligne). */
  modifiable: boolean;
};

export type InvitationVue = {
  id: string;
  courriel: string;
  role: string;
  roleNom: string;
  externe: boolean;
  perimetre: Vu;
  finAccesLisible: string;
  valableJusqua: string;
  valableJour: string;
  envoyee: string;
  retirable: boolean;
};

export type RoleVu = {
  id: string;
  nom: string;
  description: string;
  droits: Droit[];
  systeme: boolean;
  membres: number;
  modifiable: boolean;
  retirable: boolean;
};

export type Equipe = {
  membres: MembreVu[];
  invitations: InvitationVue[];
  roles: RoleVu[];
  /** Les rôles que le membre peut donner (inviter, changer un rôle), le plus étroit proposé d'abord. */
  donnables: { id: string; nom: string }[];
  defaut: string | undefined;
  peutCreerRole: boolean;
  /** Les droits que le membre a lui-même : les seuls qu'il peut cocher dans un rôle. */
  permis: Droit[];
  tousPermis: boolean;
  externePermis: boolean;
};

/** Un instant ISO, le jour seul à Zurich : « 02.12.2026 ». */
const jourDe = (iso: string) => TA.instant(iso).slice(0, 10);

export async function lireEquipe(db: Base, a: Acces): Promise<Equipe> {
  const [roles, membres, invitations] = await Promise.all([listerRoles(db), listerMembres(db), invitationsEnAttente(db)]);
  const nommes = new Set(invitations.map((i) => i.role));
  const dExternes = a.superadmin ? new Set<string>() : await rolesDExternes(db); // comme roleAEcrire
  const donnables = roles.filter((r) => peutDonnerRole(a, r));
  return {
    membres: membres.map((m) => {
      const role = roles.find((r) => r.id === m.role);
      const soi = m.utilisateur === a.utilisateur;
      return {
        utilisateur: m.utilisateur,
        nom: m.nom,
        courriel: m.courriel,
        image: m.image,
        role: m.role,
        roleNom: role?.nom ?? m.role,
        externe: m.externe,
        perimetre: perimetreVu(a, m.perimetre),
        finAcces: m.finAcces,
        finAccesLisible: m.finAcces ? TA.jour(m.finAcces) : TA.sansFin,
        derniereConnexion: m.derniereConnexion ? TA.instant(m.derniereConnexion) : TA.pasEncoreNotee,
        soi,
        modifiable: !soi && peutToucherMembre(a, m) && aPuDonner(a, role, m.perimetre) && (!m.externe || a.superadmin),
      };
    }),
    invitations: invitations.map((i) => {
      const role = roles.find((r) => r.id === i.role);
      return {
        id: i.id,
        courriel: i.courriel,
        role: i.role,
        roleNom: role?.nom ?? i.role,
        externe: i.externe,
        perimetre: perimetreVu(a, i.perimetre),
        finAccesLisible: i.finAcces ? TA.jour(i.finAcces) : TA.sansFin,
        valableJusqua: TA.instant(i.valableJusqua),
        valableJour: jourDe(i.valableJusqua),
        envoyee: TA.instant(i.creeeLe),
        retirable: aPuDonner(a, role, i.perimetre) && (!i.externe || a.superadmin),
      };
    }),
    roles: roles.map((r) => {
      const modifiable = !r.systeme && peutEcrireRole(a, r.droits, r.id) && !dExternes.has(r.id);
      return {
        id: r.id,
        nom: r.nom,
        description: r.description,
        droits: r.droits,
        systeme: r.systeme,
        membres: r.membres,
        modifiable,
        retirable: modifiable && r.membres === 0 && !nommes.has(r.id),
      };
    }),
    donnables: donnables.map((r) => ({ id: r.id, nom: r.nom })),
    defaut: roleLePlusEtroit(donnables),
    peutCreerRole: peutEcrireRole(a, [], null),
    permis: [...a.droits],
    tousPermis: a.perimetre === "tous",
    externePermis: a.superadmin,
  };
}
