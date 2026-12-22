import "server-only";
import { espaceDArrivee } from "./admin/garde";
import { accesDe } from "./admin/membres";
import { session } from "./auth";
import { pret } from "./base";
import { cloneDe } from "./clone";
import type { Base } from "./donnees/base";

// Un compte, deux espaces (docs/clones-et-agents.md, règle 7 ; décision de Julien du 21.11.2026, docs/clone-agent/11) : la
// personne qui a son clone et l'agent de son entreprise passe de l'un à l'autre sans se reconnecter. Ce fichier dit seulement
// où mène le lien : chaque espace garde sa propre règle d'entrée (gardeClone, gardeEspace), relue à l'arrivée. Un lien montré
// à tort ne donnerait donc rien de plus qu'une page introuvable.

/**
 * L'espace de l'entreprise du compte connecté : celui où sa connexion le mènerait s'il n'avait pas de clone (espaceDArrivee :
 * un client, une seule entreprise, l'atelier branché). Sinon null : ni membre de l'équipe de MEGGA, ni compte sans entreprise.
 */
export async function espaceDuCompte(): Promise<string | null> {
  const s = await session();
  if (!s) return null;
  const a = await accesDe(await pret(), s.user);
  return a ? espaceDArrivee(a) : null;
}

/** Le compte a-t-il son clone ? */
export async function aSonClone(utilisateur: string): Promise<boolean> {
  return !!(await cloneDe(await pret(), utilisateur));
}

/** Ce qu'il faut au client d'une entreprise pour ouvrir son clone depuis son compte (api/clone/inscription/compte). */
export type Ouverture = {
  utilisateur: string;
  courriel: string;
  /** Le prénom proposé : le premier mot du nom du compte, s'il est fait de lettres ; sinon "". */
  prenom: string;
  /** L'adresse du compte est déjà prouvée ; sinon, un code reçu par e-mail la prouve d'abord. */
  garantie: boolean;
};

type Compte = { id: string; email: string; name: string; emailVerified: unknown };

/**
 * L'adresse du compte est-elle prouvée ? Celle que Better Auth dit vérifiée, sauf si elle ne tient que du fournisseur dont le
 * compte est né et qu'il ne la garantit pas (lib/fournisseurs.ts, adresseGarantie) : le code la prouve alors, comme à « Presque fini ».
 */
async function adresseProuvee(b: Base, u: Compte): Promise<boolean> {
  if (!u.emailVerified) return false;
  return !(await b.un("SELECT 1 AS n FROM compte_fournisseur WHERE utilisateur = ? AND garantie = 0 AND adresse = ?", u.id, u.email.toLowerCase()));
}

/**
 * Ce compte peut-il ouvrir son clone ? Un client d'une seule entreprise dont l'espace s'ouvre à lui (espaceDArrivee), sans clone
 * encore : jamais l'équipe de MEGGA, ni un membre de plusieurs entreprises, ni un compte sans entreprise. La seule règle, pour
 * l'écran (ouvertureDuClone) et pour la route, qui la relit à chaque appel.
 */
export async function ouvertureDe(b: Base, u: Compte): Promise<Ouverture | null> {
  if (await cloneDe(b, u.id)) return null;
  const a = await accesDe(b, u);
  if (!a || !espaceDArrivee(a)) return null;
  const premier = u.name.trim().split(/\s+/)[0] ?? "";
  return { utilisateur: u.id, courriel: u.email.toLowerCase(), prenom: /^[\p{L}][\p{L}'-]{0,39}$/u.test(premier) ? premier : "", garantie: await adresseProuvee(b, u) };
}

/** ouvertureDe pour la session courante ; null sans session. */
export async function ouvertureDuClone(): Promise<Ouverture | null> {
  const s = await session();
  return s ? ouvertureDe(await pret(), s.user) : null;
}
