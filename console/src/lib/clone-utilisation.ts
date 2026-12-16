// La page Utilisation (docs/clone-agent/25) : les crédits de la période, jour par jour, par application et par agent, tels
// que la porte les donne (GET /utilisation). Tout est relu champ par champ : rien d'autre n'arrive au navigateur.
// L'écran suit la toile du logiciel (Réglages, Utilisation) : les logos et les visages font la légende, la liste a sa hauteur.

import { logoAdmis } from "./clone-outils";
import { TC } from "./textes-clone";

export type Element = { id: string; nom: string; credits: number; logo?: string };
/** Un jour : ses crédits, et leur part par application et par agent. */
export type Jour = { jour: string; credits: number; services: Record<string, number>; agents: Record<string, number> };
export type Utilisation = {
  periode: { debut: string; fin: string; renouvellement: string; aujourdhui: string };
  jauge: { inclus: number; recharges: number; utilises: number; reste: number };
  jours: Jour[];
  services: Element[];
  agents: Element[];
};

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[\w-]{1,80}$/;
/** Une période de deux mois au plus : jamais plus de colonnes. */
const MAX_JOURS = 62;
const UN_JOUR = 86_400_000;
const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const objet = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
/** Un jour qui existe (« 2026-02-30 » n'en est pas un). */
function jour(v: unknown): string | null {
  if (typeof v !== "string" || !JOUR.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v ? null : v;
}
/** Une valeur propre à l'objet, jamais héritée (« constructor », « toString »). */
const propre = <T>(o: Record<string, T>, cle: string): T | undefined => (Object.hasOwn(o, cle) ? o[cle] : undefined);
/** Les parts d'un jour (par application, par agent) : des identifiants et des nombres sûrs, cinquante au plus. */
const parts = (v: unknown): Record<string, number> =>
  Object.fromEntries(
    Object.entries(objet(v))
      .slice(0, 50)
      .filter(([id, n]) => ID.test(id) && nombre(n) > 0)
      .map(([id, n]) => [id, nombre(n)]),
  );

/** Les logos des comptes directs : leurs copies sur notre domaine, comme ceux des services tiers (public/logos/, sous-lot 26.1). */
export const LOGOS: Record<string, string> = {
  gmail: "/logos/gmail.svg",
  google_agenda: "/logos/googlecalendar.svg",
  outlook: "/logos/outlook.svg",
  outlook_agenda: "/logos/outlook.svg",
};

function element(v: unknown): Element | null {
  const x = objet(v);
  if (typeof x.id !== "string" || !ID.test(x.id)) return null;
  const nom = (propre(TC.services, x.id) ?? (typeof x.nom === "string" ? x.nom.trim() : "")).slice(0, 60) || x.id;
  const logo = logoAdmis(propre(LOGOS, x.id) ?? x.logo);
  return { id: x.id, nom, credits: nombre(x.credits), ...(logo ? { logo } : {}) };
}

/** L'utilisation, champ par champ ; null si la porte n'a pas rendu une période lisible (de un à 62 jours). */
export function utilisationDe(v: unknown): Utilisation | null {
  const u = objet(v);
  const p = objet(u.periode);
  const debut = jour(p.debut), fin = jour(p.fin), renouvellement = jour(p.renouvellement), aujourdhui = jour(p.aujourdhui);
  if (!debut || !fin || !renouvellement || !aujourdhui) return null;
  const duree = (Date.parse(fin) - Date.parse(debut)) / UN_JOUR + 1;
  if (duree < 1 || duree > MAX_JOURS) return null;
  const j = objet(u.jauge);
  const vus = new Set<string>();
  const jours = (Array.isArray(u.jours) ? u.jours : [])
    .slice(0, MAX_JOURS)
    .map((x) => objet(x))
    .flatMap((x) => {
      const d = jour(x.jour);
      if (!d || d < debut || d > fin || vus.has(d)) return [];
      vus.add(d);
      return [{ jour: d, credits: nombre(x.credits), services: parts(x.services), agents: parts(x.agents) }];
    })
    .sort((a, b) => a.jour.localeCompare(b.jour));
  const liste = (l: unknown) =>
    (Array.isArray(l) ? l : [])
      .slice(0, 200)
      .map(element)
      .filter((x): x is Element => !!x && x.credits > 0)
      .sort((a, b) => b.credits - a.credits);
  return {
    periode: { debut, fin, renouvellement, aujourdhui: aujourdhui < debut ? debut : aujourdhui > fin ? fin : aujourdhui },
    jauge: { inclus: nombre(j.inclus), recharges: nombre(j.recharges), utilises: nombre(j.utilises), reste: nombre(j.reste) },
    jours,
    services: liste(u.services),
    agents: liste(u.agents),
  };
}

/** Les jours de la période, du premier au dernier (AAAA-MM-JJ), 62 au plus. */
export function joursDe(debut: string, fin: string): string[] {
  const l: string[] = [];
  for (let t = Date.parse(`${debut}T00:00:00Z`), f = Date.parse(`${fin}T00:00:00Z`); t <= f && l.length < MAX_JOURS; t += UN_JOUR) l.push(new Date(t).toISOString().slice(0, 10));
  return l;
}

/** Un nombre, ses milliers séparés par une espace fine insécable : le même au serveur et dans chaque navigateur. */
export const nb = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

const COURT = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", timeZone: "UTC" });
const SEMAINE = new Intl.DateTimeFormat("fr-CH", { weekday: "short", timeZone: "UTC" });

/** « 16 nov. », « 1er déc. » : un jour court, à la française, d'un seul tenant. */
export function dateCourte(j: string): string {
  const d = new Date(`${j}T00:00:00Z`);
  const t = COURT.format(d).replace(/\s/g, " ");
  return d.getUTCDate() === 1 ? t.replace(/^1(?=\D)/, "1er") : t;
}

/** « Lun. 23 nov. » : le jour de la semaine, puis la date. */
export function dateLongue(j: string): string {
  const s = SEMAINE.format(new Date(`${j}T00:00:00Z`)).replace(/\.$/, "");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}. ${dateCourte(j)}`;
}

/** L'agent d'une ligne de la vue « Agents » : le clone (1), un agent du titulaire (« agent-7 »), ou personne (les agents supprimés). */
export function numeroAgent(id: string): number | null {
  if (id === "clone") return 1;
  const m = /^agent-([1-9]\d{0,8})$/.exec(id);
  return m ? Number(m[1]) : null;
}

/** Un crédit rend environ 3 minutes de travail (docs/clone-agent/10-tarifs.md). */
export const minutesRendues = (credits: number) => credits * 3;

/** Les couleurs d'une application connue (sa marque), puis une palette pour les autres et pour les agents. */
const MARQUES: Record<string, string> = {
  gmail: "#EA4335",
  google_agenda: "#4285F4",
  outlook: "#0F6CBD",
  outlook_agenda: "#28A8EA",
  conversation: "#14B8A6",
};
const PALETTE = ["#8B5CF6", "#F97316", "#22C55E", "#EC4899", "#F59E0B", "#06B6D4", "#EF4444", "#3B82F6"];
export const GRIS_AUTRES = "#9AA3B2";
/** « Autres » : un identifiant qu'aucune application ne peut porter. */
export const AUTRES = "*autres";
/** Au-delà de sept, les six premiers gardent leur couleur ; les autres vont ensemble dans « Autres ». */
export const MAX_COULEURS = 6;

export type Serie = { id: string; nom: string; couleur: string; credits: number; parJour: number[] };
export type Ligne = Element & { couleur: string; parJour: number[]; dansAutres: boolean };

/**
 * Ce que montrent la jauge, les jours et la liste, pour une vue : les lignes (tout le monde, chacun sa couleur, gris s'il est
 * rangé dans « Autres »), les séries (les six premiers, puis « Autres »), et, chaque jour, les crédits qui ne sont à
 * personne dans la vue (les tâches d'avant le suivi des applications).
 */
export function vueDe(
  u: Utilisation,
  vue: "applications" | "agents",
  /** Les couleurs déjà choisies (celle de la fiche de chaque agent), par identifiant : elles passent avant la palette. */
  couleurs: Record<string, string> = {},
): { jours: string[]; lignes: Ligne[]; series: Serie[]; sansPart: number[] } {
  const jours = joursDe(u.periode.debut, u.periode.fin);
  const index = new Map(jours.map((j, i) => [j, i]));
  const elements = vue === "agents" ? u.agents : u.services;
  const rangees = elements.length > MAX_COULEURS + 1;
  let n = 0;
  const lignes: Ligne[] = elements.map((e, i) => {
    const parJour = jours.map(() => 0);
    for (const j of u.jours) {
      const k = index.get(j.jour);
      if (k !== undefined) parJour[k] = propre(vue === "agents" ? j.agents : j.services, e.id) ?? 0;
    }
    const dansAutres = rangees && i >= MAX_COULEURS;
    const couleur = dansAutres ? GRIS_AUTRES : ((vue === "applications" ? propre(MARQUES, e.id) : propre(couleurs, e.id)) ?? PALETTE[n++ % PALETTE.length]);
    return { ...e, couleur, parJour, dansAutres };
  });
  const autres = lignes.filter((l) => l.dansAutres);
  const series: Serie[] = [
    ...lignes.filter((l) => !l.dansAutres).map((l) => ({ id: l.id, nom: l.nom, couleur: l.couleur, credits: l.credits, parJour: l.parJour })),
    ...(autres.length
      ? [{ id: AUTRES, nom: TC.utilisation.autres, couleur: GRIS_AUTRES, credits: autres.reduce((a, l) => a + l.credits, 0), parJour: jours.map((_, i) => autres.reduce((a, l) => a + l.parJour[i], 0)) }]
      : []),
  ];
  const sansPart = jours.map(() => 0);
  for (const j of u.jours) {
    const k = index.get(j.jour);
    if (k !== undefined) sansPart[k] = Math.max(0, j.credits - lignes.reduce((a, l) => a + l.parJour[k], 0));
  }
  return { jours, lignes, series, sansPart };
}
