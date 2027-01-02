import "server-only";
import { arriveeDuClient, espaceDArrivee } from "./admin/garde";
import { accesDe } from "./admin/membres";
import { session } from "./auth";
import { pret } from "./base";
import { cloneBranche, cloneDe } from "./clone";
import type { Base } from "./donnees/base";
import type { CloneDuCompte } from "./espace";

// Un compte, deux espaces (docs/clones-et-agents.md, règle 7 ; décision de Julien du 21.11.2026, docs/clone-agent/11) : la
// personne qui a son clone et l'agent de son entreprise passe de l'un à l'autre sans se reconnecter. Ce fichier dit seulement
// où mène le lien : chaque espace garde sa propre règle d'entrée (gardeClone, gardeEspace), relue à l'arrivée. Un lien montré
// à tort ne donnerait donc rien de plus qu'une page introuvable.

/**
 * L'espace de l'entreprise du compte connecté : celui où sa connexion le mènerait s'il n'avait pas de clone (arriveeDuClient :
 * un client, l'atelier branché ; de plusieurs entreprises, la page où il choisit). Sinon null : ni membre de l'équipe de MEGGA, ni compte sans entreprise.
 */
export async function espaceDuCompte(): Promise<string | null> {
  const s = await session();
  if (!s) return null;
  const a = await accesDe(await pret(), s.user);
  return a ? arriveeDuClient(a) : null;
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
};

type Compte = { id: string; email: string; name: string };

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
  return { utilisateur: u.id, courriel: u.email.toLowerCase(), prenom: /^[\p{L}][\p{L}'-]{0,39}$/u.test(premier) ? premier : "" };
}

/** ouvertureDe pour la session courante ; null sans session. */
export async function ouvertureDuClone(): Promise<Ouverture | null> {
  const s = await session();
  return s ? ouvertureDe(await pret(), s.user) : null;
}

/**
 * Ce que Mon compte dit du clone, dans l'espace d'une entreprise : rien à l'équipe de MEGGA, ni sans la porte du clone. Une
 * lecture en panne ne ferme pas la page : le lien manque, c'est tout.
 */
export async function cloneDuCompte(externe: boolean, utilisateur: string): Promise<CloneDuCompte> {
  if (!externe || !cloneBranche()) return null;
  try {
    if (await aSonClone(utilisateur)) return "ouvert";
    return (await ouvertureDuClone()) ? "a-ouvrir" : null;
  } catch {
    return null;
  }
}
