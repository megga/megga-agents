import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Refus } from "@/lib/agents";
import type { Base } from "@/lib/donnees/base";
import { aPuDonner, lirePerimetre, ouvreEspace, type Acces, type Perimetre } from "./acces";
import { SUPERADMIN } from "./droits";
import {
  ajouterMembre,
  lireFinAcces,
  membreEnCours,
  perimetreEcrit,
  perimetreLu,
  regleMembre,
  roleExistant,
  type Membre,
} from "./membres";
import { lireRole } from "./roles";
import { TA } from "./textes";
import { origines } from "@/lib/hotes";
import { exigerRecopie } from "./recopie";

// Les invitations : un lien /admin/invitation/<jeton>, montré une fois ; la base n'en garde que l'empreinte (SHA-256).
// Valable 7 jours, une seule fois, retirable. Inconnue, expirée, acceptée ou retirée : la même réponse, 404.
// Créer, accepter et retirer lisent puis écrivent dans une même transaction : une invitation ne sert qu'une fois, et le rôle
// qu'elle donne est relu au moment de l'écrire. L'accès de l'auteur, lui, est celui que garde a lu pour la requête.

export const DUREE_INVITATION_JOURS = 7;

export type Invitation = {
  id: string;
  courriel: string;
  role: string;
  externe: boolean;
  perimetre: Perimetre;
  finAcces: string | null;
  valableJusqua: string;
  creeePar: string | null;
  creeeLe: string;
};

type Ligne = {
  id: string;
  courriel: string;
  role: string;
  externe: number;
  perimetre: string | null;
  fin_acces: string | null;
  valable_jusqua: string;
  creee_par: string | null;
  creee_le: string;
};

const JETON = /^[A-Za-z0-9_-]{43}$/;
const COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EN_ATTENTE = "acceptee_le IS NULL AND retiree_le IS NULL AND valable_jusqua >= ?";
/** Ni acceptée ni retirée, expirée ou non : ce que l'écran Équipe montre (en attente ou expirée), qu'on renvoie ou retire. */
const OUVERTE = "acceptee_le IS NULL AND retiree_le IS NULL";

export function empreinte(jeton: string): string {
  return createHash("sha256").update(jeton).digest("hex");
}

/** Les courriels se comparent en minuscules, sans espaces autour. */
const normaliser = (courriel: string) => courriel.trim().toLowerCase();

function versInvitation(l: Ligne): Invitation {
  return {
    id: l.id,
    courriel: l.courriel,
    role: l.role,
    externe: !!l.externe,
    perimetre: perimetreLu(l.perimetre),
    finAcces: l.fin_acces,
    valableJusqua: l.valable_jusqua,
    creeePar: l.creee_par,
    creeeLe: l.creee_le,
  };
}

function lireCourriel(v: unknown): string {
  const courriel = typeof v === "string" ? normaliser(v) : "";
  if (!COURRIEL.test(courriel)) throw new Refus(400, TA.courrielInvalide);
  return courriel;
}

/**
 * Un compte qui a déjà un accès n'en accepte pas un second : l'invitation d'une entreprise ne part pas, et le refus dit où lui
 * ouvrir une entreprise de plus. Un accès arrivé à sa fin ne compte pas.
 */
async function refuserDejaMembre(tx: Base, courriel: string, maintenant: Date): Promise<void> {
  const u = await tx.un<{ id: string }>('SELECT id FROM "user" WHERE lower(email) = ?', courriel);
  const m = u && (await membreEnCours(tx, u.id, maintenant));
  if (m) throw new Refus(409, m.externe ? TA.dejaClientInvite : TA.dejaMembre);
}

/** a === null : la commande lancée sur le serveur ; sinon, un membre qui ne donne ni plus de droits ni plus de clients qu'il n'en a. */
export function creerInvitation(b: Base, a: Acces | null, corps: unknown, maintenant = new Date()): Promise<{ invitation: Invitation; jeton: string; lien: string }> {
  const c = (corps && typeof corps === "object" ? corps : {}) as Record<string, unknown>;
  return b.transaction(async (tx) => {
    const courriel = lireCourriel(c.courriel);
    const role = await roleExistant(tx, c.role);
    const externe = c.externe === true;
    // Un externe lit les conversations de son entreprise (l'espace du client) : seul un superadmin l'invite (Julien, 22.11.2026).
    if (externe && a && !a.superadmin) throw new Refus(403, TA.clientParSuperadmin);
    // Un ancien externe (arrivé en fin d'accès) ne redevient pas membre interne par l'invitation d'un autre qu'un superadmin.
    if (a && !a.superadmin && (await tx.un(
      `SELECT 1 AS n FROM admin_membre m JOIN "user" u ON u.id = m.utilisateur WHERE m.externe = 1 AND lower(u.email) = ?`, courriel,
    ))) throw new Refus(403, TA.clientParSuperadmin);
    const regle = regleMembre(role.id, externe, lirePerimetre(c.perimetre ?? "tous", externe), lireFinAcces(c.finAcces ?? null));
    // Le rôle donné, relu dans la transaction, contre l'accès de l'auteur lu par garde pour cette requête.
    if (a && !aPuDonner(a, role, regle.perimetre)) throw new Refus(403, TA.escalade);
    // L'invitation d'une entreprise ouvre son espace, ou ne part pas.
    if (externe && !ouvreEspace(role.droits)) throw new Refus(400, TA.externeRoleFerme);
    if (externe) await refuserDejaMembre(tx, courriel, maintenant);
    const jeton = randomBytes(32).toString("base64url");
    const id = "in_" + randomUUID().replace(/-/g, "").slice(0, 20);
    const valable = new Date(maintenant.getTime() + DUREE_INVITATION_JOURS * 24 * 3600 * 1000);
    await tx.ecrire(
      `INSERT INTO admin_invitation (id, empreinte, courriel, role, externe, perimetre, fin_acces, valable_jusqua, creee_par, creee_le)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, empreinte(jeton), courriel, role.id, externe ? 1 : 0, perimetreEcrit(regle.perimetre), regle.finAcces, valable.toISOString(),
      a?.utilisateur ?? null, maintenant.toISOString(),
    );
    const invitation = versInvitation((await tx.un<Ligne>("SELECT * FROM admin_invitation WHERE id = ?", id))!);
    // Le lien d'un client (externe) mène à l'espace client (APP_URL) : il y rejoint et y reste connecté, sans passer par
    // l'admin ni se reconnecter. Celui d'un membre de MEGGA reste relatif, sur l'admin.
    const app = externe ? origines().app : null;
    return { invitation, jeton, lien: `${app ?? ""}/admin/invitation/${jeton}` };
  });
}

export async function invitationsEnAttente(b: Base, maintenant = new Date()): Promise<Invitation[]> {
  const lignes = await b.tous<Ligne>(`SELECT * FROM admin_invitation WHERE ${EN_ATTENTE} ORDER BY creee_le DESC, id DESC`, maintenant.toISOString());
  return lignes.map(versInvitation);
}

/** Les invitations ni acceptées ni retirées, expirées comprises, de la plus récente à la plus ancienne (l'écran Équipe). */
export async function invitationsOuvertes(b: Base): Promise<Invitation[]> {
  const lignes = await b.tous<Ligne>(`SELECT * FROM admin_invitation WHERE ${OUVERTE} ORDER BY creee_le DESC, id DESC`);
  return lignes.map(versInvitation);
}

/**
 * Renvoyer une invitation ni acceptée ni retirée, expirée ou non : un jeton neuf (l'ancien lien ne vaut plus rien) et 7 jours
 * de validité depuis maintenant ; envoyée devient maintenant. Le lien n'est rendu qu'ici, une fois, comme à la création ; aucun
 * e-mail ne part. Mêmes bornes que pour la retirer : l'invitation qu'on aurait pu faire, jamais celle d'un externe sans être
 * superadmin ; le rôle qu'elle donne est relu dans la transaction.
 */
export function renouvelerInvitation(b: Base, a: Acces, id: string, maintenant = new Date()): Promise<{ invitation: Invitation; jeton: string; lien: string }> {
  return b.transaction(async (tx) => {
    const l = await tx.un<Ligne>(`SELECT * FROM admin_invitation WHERE id = ? AND ${OUVERTE}`, id);
    if (!l) throw new Refus(404, TA.invitationInvalide);
    const i = versInvitation(l);
    const role = await lireRole(tx, i.role);
    if (!role) throw new Refus(404, TA.invitationInvalide);
    if (!aPuDonner(a, role, i.perimetre)) throw new Refus(403, TA.escalade);
    if (i.externe && !a.superadmin) throw new Refus(403, TA.clientParSuperadmin);
    if (i.externe && !ouvreEspace(role.droits)) throw new Refus(400, TA.externeRoleFerme);
    if (i.externe) await refuserDejaMembre(tx, i.courriel, maintenant);
    // Le même contrôle qu'à la création : un ancien externe ne redevient pas membre interne par le renvoi d'un autre qu'un superadmin.
    if (!a.superadmin && (await tx.un(
      `SELECT 1 AS n FROM admin_membre m JOIN "user" u ON u.id = m.utilisateur WHERE m.externe = 1 AND lower(u.email) = ?`, i.courriel,
    ))) throw new Refus(403, TA.clientParSuperadmin);
    const jeton = randomBytes(32).toString("base64url");
    const valable = new Date(maintenant.getTime() + DUREE_INVITATION_JOURS * 24 * 3600 * 1000);
    // creee_par passe à l'auteur du renvoi : le jeton qui servira est le sien (ajoutePar à l'acceptation).
    await tx.ecrire(
      `UPDATE admin_invitation SET empreinte = ?, valable_jusqua = ?, creee_le = ?, creee_par = ? WHERE id = ? AND ${OUVERTE}`,
      empreinte(jeton), valable.toISOString(), maintenant.toISOString(), a.utilisateur, id,
    );
    const invitation = versInvitation((await tx.un<Ligne>("SELECT * FROM admin_invitation WHERE id = ?", id))!);
    const app = i.externe ? origines().app : null;
    return { invitation, jeton, lien: `${app ?? ""}/admin/invitation/${jeton}` };
  });
}

export async function lireInvitation(b: Base, jeton: string, maintenant = new Date()): Promise<Invitation | undefined> {
  if (!JETON.test(jeton)) return undefined;
  const l = await b.un<Ligne>(`SELECT * FROM admin_invitation WHERE empreinte = ? AND ${EN_ATTENTE}`, empreinte(jeton), maintenant.toISOString());
  return l && versInvitation(l);
}

/** Vrai si ce jeton est celui d'une invitation en attente pour ce courriel (l'inscription en mode invitation, auth.ts). */
export async function invitationPour(b: Base, jeton: string, courriel: string, maintenant = new Date()): Promise<boolean> {
  const i = await lireInvitation(b, jeton, maintenant);
  return i !== undefined && normaliser(courriel) === i.courriel;
}

export { adresseAProuver, adresseProuvee } from "./membres";

export function accepterInvitation(b: Base, jeton: string, compte: { id: string; email: string }, maintenant = new Date()): Promise<Membre> {
  return b.transaction(async (tx) => {
    const i = await lireInvitation(tx, jeton, maintenant);
    if (!i) throw new Refus(404, TA.invitationInvalide);
    if (normaliser(compte.email) !== i.courriel) throw new Refus(403, TA.autreCourriel);
    // Le compte supprimé entre la lecture de la session et ici : pas de place pour personne.
    if (!(await tx.un('SELECT 1 AS n FROM "user" WHERE id = ?', compte.id))) throw new Refus(401, TA.connectezVous);
    if (await membreEnCours(tx, compte.id, maintenant)) throw new Refus(409, i.externe ? TA.dejaMembreClient : TA.dejaMembre);
    // Le rôle a pu changer depuis l'invitation : celle d'une entreprise ouvre son espace, ou ne s'accepte pas.
    if (i.externe && !ouvreEspace((await roleExistant(tx, i.role)).droits)) throw new Refus(409, TA.invitationSansEspace);
    const membre = await ajouterMembre(tx, { utilisateur: compte.id, role: i.role, externe: i.externe, perimetre: i.perimetre,
      finAcces: i.finAcces, ajoutePar: i.creeePar }, maintenant);
    await tx.ecrire("UPDATE admin_invitation SET acceptee_le = ?, acceptee_par = ? WHERE id = ?", maintenant.toISOString(), compte.id, i.id);
    // Le lien se transmet à la main et l'adresse du compte n'est pas vérifiée à l'inscription : qui rejoint l'équipe de MEGGA
    // (interne) prouve son adresse avant d'agir. Dans la même transaction que l'accès, le membre est marqué (adresse à
    // prouver) et toutes ses sessions ouvertes attendent le code reçu par e-mail (lib/auth.ts, codeMailAttendu). La marque
    // dure jusqu'au bon code (adresseProuvee) : toute session ouverte d'ici là l'attend aussi, même par une clé d'accès ou
    // une application, que le compte pose lui-même et qui ne disent rien de l'adresse (lib/auth.ts, attendCodeMail).
    // Un client d'entreprise (externe) n'attend pas ce code, comme à sa connexion.
    if (!i.externe) {
      await tx.ecrire("INSERT INTO admin_adresse_a_prouver (utilisateur, depuis) VALUES (?, ?) ON CONFLICT (utilisateur) DO NOTHING", compte.id, maintenant.toISOString());
      await tx.ecrire('UPDATE session SET "codeAttendu" = ? WHERE "userId" = ?', true, compte.id);
    }
    return membre;
  });
}

/**
 * Sans être superadmin, on ne retire que l'invitation qu'on aurait pu faire, jamais celle d'un externe. Une invitation expirée
 * se retire aussi (l'écran Équipe la montre) ; une acceptée ou déjà retirée, non.
 */
export async function retirerInvitation(b: Base, a: Acces, id: string, maintenant = new Date()): Promise<void> {
  await b.transaction(async (tx) => {
    const l = await tx.un<Ligne>(`SELECT * FROM admin_invitation WHERE id = ? AND ${OUVERTE}`, id);
    if (!l) throw new Refus(404, TA.invitationInvalide);
    const i = versInvitation(l);
    if (!aPuDonner(a, await lireRole(tx, i.role), i.perimetre)) throw new Refus(403, TA.escalade);
    if (i.externe && !a.superadmin) throw new Refus(403, TA.clientParSuperadmin);
    await tx.ecrire("UPDATE admin_invitation SET retiree_le = ? WHERE id = ?", maintenant.toISOString(), id);
  });
  // D3 (phase 6 de la base, lot 4) : une invitation retirée n'est acquittée que recopiée.
  await exigerRecopie();
}

/** Pour la commande des premiers superadmins : le lien complet, sur l'origine de la console. */
export async function inviterSuperadmin(b: Base, courriel: string, origine: string, maintenant = new Date()): Promise<string> {
  const { lien } = await creerInvitation(b, null, { courriel, role: SUPERADMIN, externe: false, perimetre: "tous", finAcces: null }, maintenant);
  return origine.replace(/\/+$/, "") + lien;
}

/** Ce que montre la page du lien. */
export function etatInvitation(i: Invitation | undefined, courrielSession: string | null): "invalide" | "rejoindre" | "autre_courriel" | "sans_session" {
  if (!i) return "invalide";
  if (courrielSession === null) return "sans_session";
  return normaliser(courrielSession) === i.courriel ? "rejoindre" : "autre_courriel";
}
