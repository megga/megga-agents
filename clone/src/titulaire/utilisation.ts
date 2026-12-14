// La page Utilisation (docs/clone-agent/25) : les crédits de la période, jour par jour, et ce qui les a dépensés.
//
// Chaque tâche garde les applications qu'elle a utilisées (taches.services) : des identifiants seulement, jamais un
// contenu. Une application est notée quand la tâche s'en sert vraiment : une lecture faite, une action faite ou proposée.
// Une tâche sans application (une réponse dans la conversation, une note dans la mémoire) compte pour « Conversations ».
// Une tâche qui en a utilisé plusieurs partage ses crédits entre elles, à parts égales. Une tâche d'avant ce suivi
// (services à NULL) compte dans les crédits de son jour, sans application.

import { AGENDA, type Fournisseur, MAIL } from "../../commun/relais";
import { applicationCle } from "../../commun/applications";
import { CATALOGUE, LOGO_DE, logoDe } from "../../commun/tiers";
import { logoCopie } from "../../commun/logos";
import { sansFournisseur } from "../../commun/fournisseur";
import { NOMS } from "./comptes";
import type { Magasin } from "./magasin";

/** Une tâche sans application : la conversation, la mémoire. */
export const CONVERSATION = "conversation";
/** La boîte d'exemple (le connecteur « demo » du prototype), pour les mails comme pour l'agenda. */
export const DEMO = "demo";
/** Le premier agent, le clone : ses tâches n'ont pas d'agent noté (taches.agent à NULL), ou le sien (1). */
export const CLONE = "clone";
/** Un agent créé par le titulaire (lot A du multi-agents), par son numéro. */
const idAgent = (n: number) => `agent-${n}`;
/** Les agents supprimés depuis : leurs crédits restent comptés, ensemble, sans leur prénom (effacé avec eux). */
export const SUPPRIMES = "agents-supprimes";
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

/** Les applications d'une tâche à sa naissance (un brouillon : la boîte de son mail), telles que la base les garde. */
export const servicesDeDepart = (l: string[] = []): string => JSON.stringify([...new Set(l.filter((s) => ID.test(s)))].slice(0, MAX_SERVICES));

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
  /**
   * La période des crédits, celle de la jauge (ses bornes en UTC) : son premier jour, son dernier, le jour du
   * renouvellement ; aujourd'hui, le jour du titulaire dans son fuseau, ramené dans la période.
   */
  periode: { debut: string; fin: string; renouvellement: string; aujourdhui: string };
  jauge: { inclus: number; recharges: number; offerts: number; utilises: number; reste: number };
  /**
   * Les jours où des crédits ont été dépensés (le jour du titulaire, dans son fuseau), avec leur part par application et
   * par agent. Les crédits d'une tâche d'avant le suivi des applications ne sont dans aucune part par application.
   */
  jours: { jour: string; credits: number; services: Record<string, number>; agents: Record<string, number> }[];
  /** Les applications de la période, de la plus dépensière à la moins. */
  services: { id: string; nom: string; credits: number; logo?: string }[];
  /** Les agents de la période, du plus dépensier au moins : le clone, ceux du titulaire, et ensemble ceux supprimés depuis. */
  agents: { id: string; nom: string; credits: number }[];
}

/** Le jour (AAAA-MM-JJ) d'un instant dans un fuseau ; un seul format pour toute une lecture. */
export function lecteurDeJour(fuseau: string): (instant: number) => string {
  // en-CA écrit la date en AAAA-MM-JJ.
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" });
  return (instant) => f.format(instant);
}

export const jourDans = (fuseau: string, instant: number): string => lecteurDeJour(fuseau)(instant);

/**
 * Les bornes de la période des crédits (magasin.periode) : le mois calendaire en UTC (« 2026-11 ») ; ou, quand la période
 * suit la facture d'un abonné (PR #202, « 2026-11-28 »), le mois qui court depuis l'anniversaire de son premier paiement
 * (debut, magasin « periode_debut »), à la même heure, le jour ramené à la fin d'un mois plus court : la règle de
 * debutDePeriode. null pour une clé illisible.
 */
export function bornes(periode: string, debut = 0): { debut: number; fin: number } | null {
  const x = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(periode);
  if (!x) return null;
  const a = Number(x[1]), mo = Number(x[2]) - 1, j = x[3] ? Number(x[3]) : 1;
  if (mo < 0 || mo > 11 || j < 1 || j > 31) return null;
  if (!x[3]) return { debut: Date.UTC(a, mo, 1), fin: Date.UTC(a, mo + 1, 1) };
  const d = new Date(debut > 0 ? debut : Date.UTC(a, mo, j));
  const heure = d.getTime() - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const le = (mois: number) => Date.UTC(a, mois, Math.min(d.getUTCDate(), new Date(Date.UTC(a, mois + 1, 0)).getUTCDate())) + heure;
  return { debut: le(mo), fin: le(mo + 1) };
}

/** Le nom d'une application, pour la page : les comptes directs, la boîte d'exemple, les services tiers, la conversation. */
function nomDe(id: string, tiers: Map<string, string>): string {
  if (id === CONVERSATION) return "Conversations";
  if (id === DEMO) return "Boîte d'exemple";
  if (Object.hasOwn(NOMS, id)) return NOMS[id as keyof typeof NOMS];
  // Un service tiers branché : son nom ; retiré depuis, celui du catalogue ou des applications à clé (« k-<nom> »), ou son
  // identifiant chez le fournisseur de connexions, lisible.
  const n = tiers.get(id) ?? CATALOGUE.find((s) => s.id === id)?.nom ?? (id.startsWith("k-") ? applicationCle(id.slice(2))?.nom : undefined);
  // Jamais le nom du fournisseur de connexions, même gardé avant le sous-lot 26.1.
  if (n) return sansFournisseur(n, 80);
  return sansFournisseur(id.replace(/^[ck]-/, "").replace(/_/g, " ").replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase()));
}

/**
 * Le logo officiel d'un service tiers : celui du catalogue, celui du fournisseur de connexions pour une de ses applications,
 * ou celui d'une application à clé (au même endroit).
 */
export function logoTiers(id: string): string | undefined {
  // Les copies sur notre domaine (commun/logos.ts, sous-lot 26.1) : jamais une adresse du fournisseur.
  if (id.startsWith("c-")) return logoCopie(id.slice(2));
  if (id.startsWith("k-")) return logoCopie(applicationCle(id.slice(2))?.logo);
  return Object.hasOwn(LOGO_DE, id) ? logoDe(id) : undefined;
}

/** Un ordre stable tiré d'un texte (FNV-1a, puis bien mêlé) : le même à chaque lecture, sans préférence pour un nom. */
function ordreDe(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Partager un total entier entre des parts décimales : les arrondis vont aux plus grands restes ; à restes égaux (au
 * milliardième près), dans un ordre tiré de la graine (le jour) et de l'identifiant. Ni la plus grosse part ni l'ordre
 * alphabétique ne gagnent toujours : deux applications à parts égales se partagent les arrondis au fil des jours.
 */
export function partager(total: number, parts: Map<string, number>, graine = ""): Record<string, number> {
  const entiers = [...parts].map(([id, v]) => {
    const n = Math.floor(v + 1e-9);
    return { id, n, reste: v - n, ordre: ordreDe(`${graine}:${id}`) };
  });
  let manque = total - entiers.reduce((a, x) => a + x.n, 0);
  entiers.sort((a, b) => (Math.abs(b.reste - a.reste) > 1e-9 ? b.reste - a.reste : a.ordre - b.ordre || a.id.localeCompare(b.id)));
  for (const x of entiers) {
    if (manque <= 0) break;
    x.n++;
    manque--;
  }
  return Object.fromEntries(entiers.filter((x) => x.n > 0).map((x) => [x.id, x.n]));
}

export async function utilisation(m: Magasin, maintenant = Date.now()): Promise<Utilisation> {
  const j = m.jauge();
  // Les crédits en plus (achetés, à l'usage, lot 3 de l'audit) comptent avec les recharges : la page montre une seule jauge.
  const jauge = { inclus: j.inclus, recharges: j.recharges + j.achetes + j.usage, offerts: j.offerts, utilises: j.utilises, reste: j.reste };
  // La période d'un abonné (lot 3 de l'audit, clé « p:… ») : son début et sa fin, tels que le magasin les a notés.
  const debut = Number(m.reglage("periode_debut") ?? 0), fin = Number(m.reglage("periode_fin") ?? 0);
  const p =
    ((m.reglage("periode") ?? "").startsWith("p:") && debut > 0 && fin > debut ? { debut, fin } : null) ??
    bornes(m.reglage("periode") ?? "", debut) ??
    (bornes(new Date(maintenant).toISOString().slice(0, 7)) as { debut: number; fin: number });
  const jourDe = lecteurDeJour(m.config().fuseau);
  // Les jours de la période sont ceux de la jauge ; une tâche au bord (un autre jour dans le fuseau) compte au jour le plus
  // proche de la période.
  const premier = new Date(p.debut).toISOString().slice(0, 10);
  const dernier = new Date(p.fin - 1).toISOString().slice(0, 10);
  const dans = (j: string) => (j < premier ? premier : j > dernier ? dernier : j);

  // Les agents encore là : une tâche d'un agent supprimé depuis compte avec les autres supprimés.
  const vivants = new Set(m.sql<{ id: number }>("SELECT id FROM agents").map((a) => a.id));
  const agentDe = (n: number | null) => (n === null || n === 1 ? CLONE : vivants.has(n) ? idAgent(n) : SUPPRIMES);
  const parJour = new Map<string, { credits: number; suivis: number; parts: Map<string, number>; agents: Map<string, number> }>();
  for (const t of m.sql<{ credits: number; cree_le: number; services: string | null; agent: number | null }>(
    "SELECT credits, cree_le, services, agent FROM taches WHERE cree_le >= ? AND cree_le < ? AND credits > 0",
    p.debut,
    p.fin,
  )) {
    const jour = dans(jourDe(t.cree_le));
    const j = parJour.get(jour) ?? { credits: 0, suivis: 0, parts: new Map<string, number>(), agents: new Map<string, number>() };
    j.credits += t.credits;
    // Les crédits d'une tâche sont entiers et vont à un seul agent : rien à partager.
    j.agents.set(agentDe(t.agent), (j.agents.get(agentDe(t.agent)) ?? 0) + t.credits);
    if (t.services !== null) {
      const services = lireServices(t.services);
      const qui = services.length ? services : [CONVERSATION];
      j.suivis += t.credits;
      for (const s of qui) j.parts.set(s, (j.parts.get(s) ?? 0) + t.credits / qui.length);
    }
    parJour.set(jour, j);
  }

  const jours = [...parJour]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([jour, j]) => ({ jour, credits: j.credits, services: partager(j.suivis, j.parts, jour), agents: Object.fromEntries(j.agents) }));
  const totaux = new Map<string, number>();
  for (const j of jours) for (const [s, n] of Object.entries(j.services)) totaux.set(s, (totaux.get(s) ?? 0) + n);
  const tiers = new Map(m.sql<{ id: string; nom: string }>("SELECT id, nom FROM serveurs").map((s) => [s.id, s.nom]));
  const services = [...totaux]
    .map(([id, credits]) => {
      const logo = id === CONVERSATION || id === DEMO || Object.hasOwn(NOMS, id) ? undefined : logoTiers(id);
      return { id, nom: nomDe(id, tiers), credits, ...(logo ? { logo } : {}) };
    })
    .sort((a, b) => b.credits - a.credits || a.nom.localeCompare(b.nom));
  const parAgent = new Map<string, number>();
  for (const j of jours) for (const [a, n] of Object.entries(j.agents)) parAgent.set(a, (parAgent.get(a) ?? 0) + n);
  // Le prénom de chaque agent, déchiffré ; le clone garde le nom sous lequel il se présente.
  const noms = new Map<string, string>([[CLONE, m.config().nom_agent], [SUPPRIMES, "Agents supprimés"]]);
  for (const a of m.sql<{ id: number; prenom_c: string | null }>("SELECT id, prenom_c FROM agents WHERE id <> 1"))
    if (parAgent.has(idAgent(a.id))) noms.set(idAgent(a.id), await m.d(a.prenom_c, "agents:prenom"));
  const agents = [...parAgent]
    .map(([id, credits]) => ({ id, nom: noms.get(id) ?? id, credits }))
    .sort((a, b) => b.credits - a.credits || a.nom.localeCompare(b.nom));

  return {
    periode: { debut: premier, fin: dernier, renouvellement: new Date(p.fin).toISOString().slice(0, 10), aujourdhui: dans(jourDe(maintenant)) },
    jauge,
    jours,
    services,
    agents,
  };
}
