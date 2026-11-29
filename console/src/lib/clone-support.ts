import "server-only";
import { createHmac, randomInt } from "node:crypto";
import type { Base } from "./donnees/base";

// L'identifiant de support d'un titulaire (lot 4 de l'audit, B7 ; toile « Logiciel du clone », Réglages › Aide, et console,
// onglet Accès) : MG, puis huit signes en deux groupes (MG-7Q4K-2PXD), tirés au hasard parmi des chiffres et des lettres qu'on
// ne confond ni à l'oral ni à l'écrit (ni 0, O, 1, I, L, ni U). Le titulaire le lit dans Aide et le donne au support ; l'équipe
// le cherche tel quel dans l'écran Clones, jamais par morceaux. Il n'ouvre rien : il sert seulement à retrouver le titulaire
// sans dire son adresse. Tiré à la première lecture, gardé ici, effacé avec le compte (lib/clone.ts, effacerCompte).

type Env = Record<string, string | undefined>;

const SIGNES = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const FORME = new RegExp(`^[${SIGNES}]{8}$`);

export async function creerTableSupport(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_support (
    utilisateur TEXT PRIMARY KEY,
    identifiant TEXT NOT NULL UNIQUE,
    cree_le TEXT NOT NULL
  )`);
}

const ecrit = (signes: string) => `MG-${signes.slice(0, 4)}-${signes.slice(4)}`;

function tirer(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += SIGNES[randomInt(SIGNES.length)];
  return ecrit(s);
}

/**
 * L'identifiant de support d'un compte, tiré à la première demande. Deux demandes en même temps rendent le même ; un
 * identifiant déjà pris par un autre compte (une chance sur des centaines de milliards) ne s'écrit pas, un autre est tiré.
 */
export async function identifiantSupportDe(b: Base, utilisateur: string, maintenant = new Date()): Promise<string> {
  const lire = async () => (await b.un<{ identifiant: string }>("SELECT identifiant FROM clone_support WHERE utilisateur = ?", utilisateur))?.identifiant;
  for (let essai = 0; essai < 5; essai++) {
    const deja = await lire();
    if (deja) return deja;
    await b.ecrire("INSERT INTO clone_support (utilisateur, identifiant, cree_le) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", utilisateur, tirer(), maintenant.toISOString());
  }
  const fin = await lire();
  if (!fin) throw new Error("identifiant de support non tiré");
  return fin;
}

/** Un identifiant de support tapé ou dicté (mg-7q4k-2pxd, MG 7Q4K 2PXD, 7Q4K2PXD), sous sa forme écrite ; sinon null. */
export function identifiantSupport(x: unknown): string | null {
  if (typeof x !== "string" || x.length > 40) return null;
  let s = x.toUpperCase().replace(/[\s-]/g, "");
  if (s.length === 10 && s.startsWith("MG")) s = s.slice(2);
  return FORME.test(s) ? ecrit(s) : null;
}

/** Le titulaire d'un identifiant de support, comparé entier ; sinon null. */
export async function titulaireParSupport(b: Base, identifiant: string): Promise<string | null> {
  const l = await b.un<{ titulaire: string }>(
    "SELECT c.titulaire FROM clone_support s JOIN clone_compte c ON c.utilisateur = s.utilisateur WHERE s.identifiant = ?",
    identifiant,
  );
  return l?.titulaire ?? null;
}

/** Une adresse e-mail entière et bien formée, en minuscules ; sinon null. */
export function courrielCherche(x: unknown): string | null {
  if (typeof x !== "string") return null;
  // Comme Better Auth : la forme NFC (un « é » collé depuis un Mac), puis les minuscules.
  const c = x.trim().normalize("NFC").toLowerCase();
  return c.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) ? c : null;
}

/**
 * Le titulaire d'une adresse e-mail (déjà en minuscules, courrielCherche), comparée entière, jamais par morceaux ; sinon null.
 * Better Auth garde les adresses en minuscules : l'égalité suffit, et l'index de la table user sert.
 */
export async function titulaireParCourriel(b: Base, courriel: string): Promise<string | null> {
  const l = await b.un<{ titulaire: string }>('SELECT c.titulaire FROM clone_compte c JOIN "user" u ON u.id = c.utilisateur WHERE u.email = ?', courriel);
  return l?.titulaire ?? null;
}

/** Au-delà, un membre de l'équipe attend l'heure suivante pour chercher encore : une liste d'adresses ne se teste pas en série. */
const RECHERCHES_PAR_HEURE = 30;

/**
 * Une recherche de plus pour ce membre de l'équipe (l'écran Clones) ; false au-delà de 30 dans l'heure. Comptée dans la table
 * des demandes de code (lib/clone-code.ts, qui en efface les lignes de plus d'une heure), sous une empreinte.
 */
export async function recherchePermise(b: Base, membre: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  const cle = createHmac("sha256", `recherche:${env.BETTER_AUTH_SECRET ?? ""}`).update(membre).digest("base64url");
  const depuis = new Date(maintenant.getTime() - 3600_000).toISOString();
  return b.transaction(async (tx) => {
    await tx.ecrire("DELETE FROM clone_demande WHERE adresse = ? AND le < ?", cle, depuis);
    const n = await tx.un<{ n: number }>("SELECT COUNT(*) AS n FROM clone_demande WHERE adresse = ?", cle);
    if (Number(n?.n ?? 0) >= RECHERCHES_PAR_HEURE) return false;
    await tx.ecrire("INSERT INTO clone_demande (adresse, le) VALUES (?, ?)", cle, maintenant.toISOString());
    return true;
  });
}

/** L'empreinte d'une adresse cherchée par l'équipe, pour son journal : jamais l'adresse elle-même. */
export const empreinteCourriel = (courriel: string, env: Env = process.env) =>
  createHmac("sha256", `support:${env.BETTER_AUTH_SECRET ?? ""}`).update(courriel).digest("base64url");

/** L'identifiant de support d'un titulaire (sa fiche dans l'écran Clones), tiré s'il manque ; null sans compte lié ici. */
export async function supportDuTitulaire(b: Base, titulaire: string): Promise<string | null> {
  const l = await b.un<{ utilisateur: string }>("SELECT utilisateur FROM clone_compte WHERE titulaire = ?", titulaire);
  return l ? identifiantSupportDe(b, l.utilisateur) : null;
}
