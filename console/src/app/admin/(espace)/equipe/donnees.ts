import "server-only";
import type { Vu } from "@/components/admin/formulaire";
import { aPuDonner, ouvreEspace, peutDonnerRole, peutEcrireRole, peutToucherMembre, perimetreVu, roleLePlusEtroit, rolesPourExterne, type Acces } from "@/lib/admin/acces";
import type { Droit } from "@/lib/admin/droits";
import { invitationsOuvertes } from "@/lib/admin/invitations";
import { quandRelatif } from "@/lib/admin/journal-vue";
import { listerMembres } from "@/lib/admin/membres";
import { listerRoles, rolesDExternes } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";

// L'équipe telle que le membre la voit, lue côté serveur après la garde (equipe.gerer) : les membres, les invitations ni
// acceptées ni retirées (en attente ou expirées), les rôles, et pour chacun les gestes que la bibliothèque laissera passer (la
// non-escalade, lib/admin/acces.ts). Le navigateur ne reçoit du périmètre d'un autre que ce que le membre en voit
// (perimetreVu). Le tableau et chaque fiche la relisent : une seule source pour les deux.

/** La double authentification d'un membre (toile, Equipe.dc.html) : son application, sa clé d'accès, le code par e-mail, rien. */
export type Double = "application" | "cle" | "codeMail" | "sans";

/**
 * La double authentification de chaque membre, en deux lectures pour toute l'équipe : l'application (un code, twoFactorEnabled)
 * l'emporte, puis une clé d'accès ; sans l'une ni l'autre, un membre interne reçoit un code par e-mail à chaque connexion, un
 * externe n'a rien de plus que son mot de passe.
 */
export async function doublesDe(db: Base, membres: readonly { utilisateur: string; externe: boolean }[]): Promise<Map<string, Double>> {
  const n = new Map<string, Double>();
  if (!membres.length) return n;
  const ids = membres.map((m) => m.utilisateur);
  const marques = ids.map(() => "?").join(", ");
  const [cles, comptes] = await Promise.all([
    db.tous<{ u: string }>(`SELECT DISTINCT "userId" AS u FROM passkey WHERE "userId" IN (${marques})`, ...ids),
    db.tous<{ id: string; v: unknown }>(`SELECT id, "twoFactorEnabled" AS v FROM "user" WHERE id IN (${marques})`, ...ids),
  ]);
  const avecCle = new Set(cles.map((c) => c.u));
  const avecCode = new Set(comptes.filter((c) => !!c.v && c.v !== "0").map((c) => c.id));
  for (const m of membres) {
    n.set(m.utilisateur, avecCode.has(m.utilisateur) ? "application" : avecCle.has(m.utilisateur) ? "cle" : m.externe ? "sans" : "codeMail");
  }
  return n;
}

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** « Aujourd'hui à 11:12 », « Hier à 17:48 », « Le 25.11.2026 à 18:30 » (toile). */
const quandDe = (iso: string, maintenant: Date) => majuscule(quandRelatif(iso, maintenant));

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
  double: Double;
  soi: boolean;
  /** Un externe dont le rôle n'ouvre pas l'espace de son entreprise. */
  sansEspace: boolean;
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
  valableJour: string;
  envoyee: string;
  expiree: boolean;
  /** Retirer ou renvoyer : la même borne (l'invitation qu'on aurait pu faire). */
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
  /** Parmi eux, ceux qui valent pour un externe (ils lui ouvrent son espace) et celui proposé d'abord. */
  pourExterne: { id: string; nom: string }[];
  defautExterne: string | undefined;
  peutCreerRole: boolean;
  /** Les droits que le membre a lui-même : les seuls qu'il peut cocher dans un rôle. */
  permis: Droit[];
  tousPermis: boolean;
  externePermis: boolean;
};

/** Un instant ISO, le jour seul à Zurich : « 02.12.2026 ». */
const jourDe = (iso: string) => TA.instant(iso).slice(0, 10);

export async function lireEquipe(db: Base, a: Acces, maintenant = new Date()): Promise<Equipe> {
  const [roles, membres, invitations] = await Promise.all([listerRoles(db), listerMembres(db), invitationsOuvertes(db)]);
  const doubles = await doublesDe(db, membres);
  const ici = maintenant.toISOString();
  // Un rôle que nomme une invitation encore valable ne se supprime pas (retirerRole) ; une expirée ne le retient plus.
  const nommes = new Set(invitations.filter((i) => i.valableJusqua >= ici).map((i) => i.role));
  const dExternes = a.superadmin ? new Set<string>() : await rolesDExternes(db); // comme roleAEcrire
  const donnables = roles.filter((r) => peutDonnerRole(a, r));
  const pourExterne = rolesPourExterne(donnables);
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
        derniereConnexion: m.derniereConnexion ? quandDe(m.derniereConnexion, maintenant) : TA.pasEncoreNotee,
        double: doubles.get(m.utilisateur) ?? (m.externe ? "sans" : "codeMail"),
        soi,
        sansEspace: m.externe && !ouvreEspace(role?.droits ?? []),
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
        valableJour: jourDe(i.valableJusqua),
        envoyee: quandDe(i.creeeLe, maintenant),
        expiree: i.valableJusqua < ici,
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
    pourExterne: pourExterne.map((r) => ({ id: r.id, nom: r.nom })),
    defautExterne: roleLePlusEtroit(pourExterne),
    peutCreerRole: peutEcrireRole(a, [], null),
    permis: [...a.droits],
    tousPermis: a.perimetre === "tous",
    externePermis: a.superadmin,
  };
}
