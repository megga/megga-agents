import "server-only";
import { createHmac, randomInt } from "node:crypto";
import type { Base } from "./donnees/base";
import { tropLongAComposer } from "./texte-borne";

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

/** Une adresse e-mail, en caractères, au plus. */
const COURRIEL_MAX = 254;

/** Une adresse e-mail entière et bien formée, en minuscules ; sinon null. */
export function courrielCherche(x: unknown): string | null {
  if (typeof x !== "string") return null;
  // Bornée avant le nettoyage.
  const t = x.trim();
  if (tropLongAComposer(t, COURRIEL_MAX)) return null;
  // Comme Better Auth : la forme NFC (un « é » collé depuis un Mac), puis les minuscules.
  const c = t.normalize("NFC").toLowerCase();
  return c.length <= COURRIEL_MAX && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) ? c : null;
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
  return permis(b, "recherche", RECHERCHES_PAR_HEURE, membre, env, maintenant);
}

/**
 * La grille des clones (décision de Julien du 06.12.2026) montre 9 e-mails par page : au-delà de 120 pages lues dans l'heure
 * (recherches comprises), soit 1 080 adresses, un membre attend l'heure suivante. L'annuaire ne s'aspire pas d'un coup.
 */
export const PAGES_CLONES_PAR_HEURE = 120;

/** Une page de plus de la grille des clones pour ce membre ; false au-delà de 120 dans l'heure (comptées comme les recherches). */
export async function lecturePermise(b: Base, membre: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  return permis(b, "liste", PAGES_CLONES_PAR_HEURE, membre, env, maintenant);
}

async function permis(b: Base, genre: string, max: number, membre: string, env: Env, maintenant: Date): Promise<boolean> {
  const cle = createHmac("sha256", `${genre}:${env.BETTER_AUTH_SECRET ?? ""}`).update(membre).digest("base64url");
  const depuis = new Date(maintenant.getTime() - 3600_000).toISOString();
  return b.transaction(async (tx) => {
    await tx.ecrire("DELETE FROM clone_demande WHERE adresse = ? AND le < ?", cle, depuis);
    const n = await tx.un<{ n: number }>("SELECT COUNT(*) AS n FROM clone_demande WHERE adresse = ?", cle);
    if (Number(n?.n ?? 0) >= max) return false;
    await tx.ecrire("INSERT INTO clone_demande (adresse, le) VALUES (?, ?)", cle, maintenant.toISOString());
    return true;
  });
}

/** Au-delà de 1 000 titulaires trouvés, un morceau d'e-mail est trop large (la porte n'en reçoit pas plus d'une fois). */
export const MORCEAU_MAX = 1000;

/** Un morceau d'e-mail tapé dans la grille, comme Better Auth garde les adresses (NFC, minuscules) ; vide : pas de recherche. */
export function morceauCherche(x: unknown): string {
  // Coupé avant le nettoyage, assez loin pour que ses premiers signes restent les mêmes.
  return typeof x === "string" ? x.trim().slice(0, 8 * COURRIEL_MAX).normalize("NFC").toLowerCase().slice(0, COURRIEL_MAX) : "";
}

/**
 * Les titulaires dont l'adresse contient ce morceau (déjà passé par morceauCherche) : au plus MORCEAU_MAX, ou null au-delà.
 * Better Auth garde les adresses en minuscules : LIKE suffit sous SQLite comme sous Postgres ; % et _ tapés sont pris tels quels.
 */
export async function titulairesParMorceau(b: Base, morceau: string): Promise<string[] | null> {
  const motif = `%${morceau.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const l = await b.tous<{ titulaire: string }>(
    `SELECT c.titulaire FROM clone_compte c JOIN "user" u ON u.id = c.utilisateur WHERE u.email LIKE ? ESCAPE '\\' LIMIT ${MORCEAU_MAX + 1}`,
    motif,
  );
  return l.length > MORCEAU_MAX ? null : l.map((x) => x.titulaire);
}

/** L'adresse de chacun de ces titulaires (une page de la grille, la fiche), lue ici : l'annuaire de la porte n'en a pas. */
export async function courrielsDesTitulaires(b: Base, titulaires: string[]): Promise<Map<string, string>> {
  if (!titulaires.length) return new Map();
  const l = await b.tous<{ titulaire: string; email: string }>(
    `SELECT c.titulaire, u.email FROM clone_compte c JOIN "user" u ON u.id = c.utilisateur WHERE c.titulaire IN (${titulaires.map(() => "?").join(", ")})`,
    ...titulaires,
  );
  return new Map(l.map((x) => [x.titulaire, x.email]));
}

/** L'empreinte d'une adresse cherchée par l'équipe, pour son journal : jamais l'adresse elle-même. */
export const empreinteCourriel = (courriel: string, env: Env = process.env) =>
  createHmac("sha256", `support:${env.BETTER_AUTH_SECRET ?? ""}`).update(courriel).digest("base64url");

/** L'identifiant de support d'un titulaire (sa fiche dans l'écran Clones), tiré s'il manque ; null sans compte lié ici. */
export async function supportDuTitulaire(b: Base, titulaire: string): Promise<string | null> {
  const l = await b.un<{ utilisateur: string }>("SELECT utilisateur FROM clone_compte WHERE titulaire = ?", titulaire);
  return l ? identifiantSupportDe(b, l.utilisateur) : null;
}
