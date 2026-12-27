import "server-only";
import { espaceDArrivee } from "./admin/garde";
import { accesDe } from "./admin/membres";
import { cloneDe, porte } from "./clone";
import type { Base } from "./donnees/base";

// « Recevoir les questions de l'agent de mon entreprise » (docs/pont-agent-clone.md, partie 5d) : le lien entre un clone et
// l'agent d'une entreprise, allumé et éteint par le titulaire. L'entreprise et l'adresse viennent toujours du compte connecté,
// jamais du navigateur : personne ne se relie à l'entreprise d'un autre. La porte du clone compare encore l'adresse à celle du
// titulaire.

export type Pont = { titulaire: string; client: string; gestionnaire: string };

/**
 * Le pont que ce compte peut allumer : il a son clone, et l'espace d'une seule entreprise s'ouvre à lui (espaceDArrivee, la
 * règle du lien « Votre entreprise »). Sinon null : l'équipe de MEGGA, un membre de plusieurs entreprises, un accès fini.
 */
export async function pontDe(b: Base, u: { id: string; email: string; name: string }): Promise<Pont | null> {
  const lien = await cloneDe(b, u.id);
  if (!lien) return null;
  const a = await accesDe(b, u);
  if (!a || a.perimetre === "tous" || !espaceDArrivee(a)) return null;
  return { titulaire: lien.titulaire, client: a.perimetre[0], gestionnaire: u.email.trim().toLowerCase() };
}

const lu = (c: { actif?: unknown }): boolean => {
  if (typeof c.actif !== "boolean") throw new Error("état du pont illisible");
  return c.actif;
};

/** Le lien est-il allumé ? Une panne, ou une porte d'avant le pont, lève : l'écran se tait, il ne devine pas. */
export const etatDuPont = async (p: Pont, delaiMs = 3_000) => lu((await porte<{ actif?: unknown }>("/interne/pont/etat", { titulaire: p.titulaire, client: p.client }, process.env, delaiMs)).corps);

/** Allumer ou éteindre le lien ; rend ce que la porte garde. */
export const poserPont = async (p: Pont, actif: boolean) => lu((await porte<{ actif?: unknown }>("/interne/pont", { ...p, actif })).corps);
