import "server-only";
import { espaceDArrivee } from "./admin/garde";
import { accesDe } from "./admin/membres";
import { cloneDe, porte } from "./clone";
import type { Base } from "./donnees/base";

// « Recevoir les questions de l'agent de mon entreprise » (docs/pont-agent-clone.md, partie 5d) : le lien entre un clone et
// l'agent d'une entreprise, allumé et éteint par le titulaire. L'entreprise et l'adresse viennent toujours du compte connecté,
// jamais du navigateur : personne ne se relie à l'entreprise d'un autre. La porte du clone compare encore l'adresse à celle du
// titulaire.

/** L'interrupteur d'un compte qui a son clone : `pont`, ce qu'il peut allumer ; null, il ne peut qu'éteindre. */
export type Interrupteur = { titulaire: string; pont: Pont | null };
export type Pont = { titulaire: string; client: string; gestionnaire: string };

/**
 * L'interrupteur de ce compte, ou null s'il n'a pas de clone. Allumer demande l'espace d'une seule entreprise (espaceDArrivee, la
 * règle du lien « Votre entreprise ») : ni l'équipe de MEGGA, ni un membre de plusieurs entreprises, ni un accès fini. Éteindre
 * ne demande que son clone : celui qui a quitté l'entreprise doit pouvoir arrêter ses questions, qui coûtent ses crédits.
 */
export async function interrupteurDe(b: Base, u: { id: string; email: string; name: string }): Promise<Interrupteur | null> {
  const lien = await cloneDe(b, u.id);
  if (!lien) return null;
  const { titulaire } = lien;
  const a = await accesDe(b, u);
  if (!a || a.perimetre === "tous" || !espaceDArrivee(a)) return { titulaire, pont: null };
  return { titulaire, pont: { titulaire, client: a.perimetre[0], gestionnaire: u.email.trim().toLowerCase() } };
}

const lu = (c: { actif?: unknown }): boolean => {
  if (typeof c.actif !== "boolean") throw new Error("état du pont illisible");
  return c.actif;
};

/** Un lien est-il allumé ? Une panne, ou une porte d'avant le pont, lève : l'écran se tait, il ne devine pas. */
export const etatDuPont = async (titulaire: string, delaiMs = 3_000) => lu((await porte<{ actif?: unknown }>("/interne/pont/etat", { titulaire }, process.env, delaiMs)).corps);

/** Allumer le lien, ou les éteindre tous ; rend ce que la porte garde. */
export const allumerPont = async (p: Pont) => lu((await porte<{ actif?: unknown }>("/interne/pont", { ...p, actif: true })).corps);
export const eteindrePonts = async (titulaire: string) => lu((await porte<{ actif?: unknown }>("/interne/pont", { titulaire, actif: false })).corps);
