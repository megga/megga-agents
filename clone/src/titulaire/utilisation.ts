// La page Utilisation (docs/clone-agent/25) : les crédits de la période, jour par jour, et ce qui les a dépensés.
//
// Chaque tâche garde les applications qu'elle a utilisées (taches.services) : des identifiants seulement, jamais un
// contenu. Une tâche sans application (une réponse dans la conversation, une note dans la mémoire) compte pour
// « Conversations ». Une tâche qui en a utilisé plusieurs partage ses crédits entre elles, à parts égales.

import { AGENDA, type Fournisseur, MAIL } from "../../commun/relais";
import { logoDe } from "../../commun/tiers";
import { NOMS } from "./comptes";
import type { Magasin } from "./magasin";

/** Une tâche sans application : la conversation, la mémoire. */
export const CONVERSATION = "conversation";
/** La boîte d'exemple (le connecteur « demo » du prototype), pour les mails comme pour l'agenda. */
export const DEMO = "demo";
/** Au plus dix applications gardées par tâche. */
const MAX_SERVICES = 10;
const ID = /^[\w-]{1,80}$/;

/** L'application d'un outil natif : la boîte branchée (Gmail, Outlook) ou son agenda ; aucune pour la mémoire. */
export function serviceDuDomaine(m: Magasin, domaine: string): string | null {
  if (domaine !== "mails" && domaine !== "agenda") return null;
  const f = m.sql<{ fournisseur: Fournisseur }>("SELECT fournisseur FROM comptes WHERE fournisseur IN ('google', 'microsoft') ORDER BY cree_le LIMIT 1")[0]?.fournisseur;
  if (!f) return DEMO;
  return domaine === "mails" ? MAIL[f] : AGENDA[f];
}

/** Noter qu'une tâche a utilisé une application : une fois par tâche, dix au plus. */
export function noterService(m: Magasin, tache: string, service: string): void {
  if (!ID.test(service)) return;
  const l = m.sql<{ services: string | null }>("SELECT services FROM taches WHERE id = ?", tache)[0];
  if (!l) return;
  const deja = lireServices(l.services);
  if (deja.includes(service) || deja.length >= MAX_SERVICES) return;
  m.sql("UPDATE taches SET services = ? WHERE id = ?", JSON.stringify([...deja, service]), tache);
}

/** Les applications gardées d'une tâche ; une valeur illisible n'en donne aucune. */
export function lireServices(v: string | null): string[] {
  if (!v) return [];
  try {
    const l = JSON.parse(v) as unknown;
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === "string" && ID.test(x)) : [];
  } catch {
    return [];
  }
}

export interface Utilisation {
  offre: string;
  /** Les jours de la période, dans le fuseau du titulaire : le premier, le dernier, le renouvellement, et aujourd'hui. */
  periode: { debut: string; fin: string; renouvellement: string; aujourdhui: string };
  jauge: { inclus: number; recharges: number; utilises: number; reste: number };
  /** Les jours où des crédits ont été dépensés, avec leur part par application. */
  jours: { jour: string; credits: number; services: Record<string, number> }[];
  /** Les applications de la période, de la plus dépensière à la moins. */
  services: { id: string; nom: string; credits: number; logo?: string }[];
  /** Les agents : aujourd'hui, le clone seul. */
  agents: { id: string; nom: string; credits: number }[];
}

/** Le jour (AAAA-MM-JJ) d'un instant dans un fuseau. */
export function jourDans(fuseau: string, instant: number): string {
  // en-CA écrit la date en AAAA-MM-JJ.
  return new Intl.DateTimeFormat("en-CA", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/**
 * Les bornes de la période des crédits : aujourd'hui le mois calendaire (magasin.periode, « AAAA-MM »). La période qui suit la
 * facture (PR #202) changera ces bornes ici seulement.
 */
export function bornes(periode: string): { debut: number; fin: number } {
  const [a, mo] = periode.split("-").map(Number);
  return { debut: Date.UTC(a, mo - 1, 1), fin: Date.UTC(a, mo, 1) };
}

/** Le nom d'une application, pour la page : les comptes directs, la boîte d'exemple, les services tiers, la conversation. */
function nomDe(id: string, tiers: Map<string, string>): string {
  if (id === CONVERSATION) return "Conversations";
  if (id === DEMO) return "Boîte d'exemple";
  if (id in NOMS) return NOMS[id as keyof typeof NOMS];
  const n = tiers.get(id);
  if (n) return n;
  // Un service tiers retiré depuis : son identifiant, lisible.
  const s = id.replace(/^c-/, "").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Le logo officiel d'un service tiers : celui du catalogue, ou celui de Composio pour une application de Composio. */
function logoTiers(id: string): string | undefined {
  if (id.startsWith("c-")) return `https://logos.composio.dev/api/${id.slice(2)}`;
  return logoDe(id);
}

/**
 * Partager un total entier entre des parts décimales : les arrondis vont aux plus grands restes ; à restes égaux (au
 * milliardième près), à la plus grande part, puis à l'identifiant. Le même partage à chaque lecture.
 */
export function partager(total: number, parts: Map<string, number>): Record<string, number> {
  const entiers = [...parts].map(([id, v]) => ({ id, v, n: Math.floor(v + 1e-9), reste: v - Math.floor(v + 1e-9) }));
  let manque = total - entiers.reduce((a, x) => a + x.n, 0);
  entiers.sort((a, b) => (Math.abs(b.reste - a.reste) > 1e-9 ? b.reste - a.reste : b.v - a.v || a.id.localeCompare(b.id)));
  for (const x of entiers) {
    if (manque <= 0) break;
    x.n++;
    manque--;
  }
  return Object.fromEntries(entiers.filter((x) => x.n > 0).map((x) => [x.id, x.n]));
}

export function utilisation(m: Magasin, maintenant = Date.now()): Utilisation {
  const jauge = m.jauge();
  const { debut, fin } = bornes(m.reglage("periode") ?? new Date(maintenant).toISOString().slice(0, 7));
  const fuseau = m.config().fuseau;
  // Les jours de la période sont ceux du mois ; une tâche au bord (un autre jour dans le fuseau) compte au jour le plus proche.
  const premier = new Date(debut).toISOString().slice(0, 10);
  const dernier = new Date(fin - 1).toISOString().slice(0, 10);
  const dans = (j: string) => (j < premier ? premier : j > dernier ? dernier : j);

  const parJour = new Map<string, { credits: number; parts: Map<string, number> }>();
  for (const t of m.sql<{ credits: number; cree_le: number; services: string | null }>(
    "SELECT credits, cree_le, services FROM taches WHERE cree_le >= ? AND cree_le < ? AND credits > 0",
    debut,
    fin,
  )) {
    const jour = dans(jourDans(fuseau, t.cree_le));
    const services = lireServices(t.services);
    const qui = services.length ? services : [CONVERSATION];
    const j = parJour.get(jour) ?? { credits: 0, parts: new Map<string, number>() };
    j.credits += t.credits;
    for (const s of qui) j.parts.set(s, (j.parts.get(s) ?? 0) + t.credits / qui.length);
    parJour.set(jour, j);
  }

  const jours = [...parJour]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([jour, j]) => ({ jour, credits: j.credits, services: partager(j.credits, j.parts) }));
  const totaux = new Map<string, number>();
  for (const j of jours) for (const [s, n] of Object.entries(j.services)) totaux.set(s, (totaux.get(s) ?? 0) + n);
  const tiers = new Map(m.sql<{ id: string; nom: string }>("SELECT id, nom FROM serveurs").map((s) => [s.id, s.nom]));
  const services = [...totaux]
    .map(([id, credits]) => {
      const logo = id === CONVERSATION || id === DEMO || id in NOMS ? undefined : logoTiers(id);
      return { id, nom: nomDe(id, tiers), credits, ...(logo ? { logo } : {}) };
    })
    .sort((a, b) => b.credits - a.credits || a.nom.localeCompare(b.nom));
  const total = jours.reduce((a, j) => a + j.credits, 0);

  return {
    offre: m.reglage("offre") ?? "free",
    periode: { debut: premier, fin: dernier, renouvellement: new Date(fin).toISOString().slice(0, 10), aujourdhui: dans(jourDans(fuseau, maintenant)) },
    jauge,
    jours,
    services,
    agents: total ? [{ id: "clone", nom: m.config().nom_agent, credits: total }] : [],
  };
}
