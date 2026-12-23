// Les mesures de l'instance (plan 29, lot S9) : une ligne par jour et par combinaison de dimensions dans mesures_workflows
// (chaque clôture d'un workflow) et mesures_gestes (chaque appel d'un geste par le pont), des identifiants du catalogue et des
// issues ou motifs d'une liste fermée seulement (commun/mesures.ts). La nuit (l'échéance « mesures »), les jours clos partent
// vers l'annuaire, additionnés par zone et sans titulaire (migrations/0007_mesures.sql) ; puis l'alerte à MEGGA, puis les purges
// (purges.ts, trace.ts, reprise.ts, entetes.ts). Une mesure ne casse jamais ce qu'elle mesure : une panne est comptée, jamais relancée.

import { ECHECS_TECHNIQUES, identifiantMesure, type IssueGeste, JOUR_MS, jourDe, motifWorkflow, SEUIL_ALERTE } from "../../commun/mesures";
import { prochainHoraire } from "./echeances";
import { purgerEntetes } from "./entetes";
import type { Magasin } from "./magasin";
import { purgerNuit } from "./purges";
import * as reprise from "./reprise";
import * as trace from "./trace";

/** Le genre de l'échéance de nuit des mesures. */
export const NUIT = "mesures";
/** Le dernier jour poussé vers l'annuaire (minuit UTC, en ms). */
export const POUSSEES = "mesures_poussees";
/** Les lignes d'un même lot vers l'annuaire (un batch de D1 est une transaction). */
const LOT_ANNUAIRE = 100;

export type IssueWorkflow = "finie" | "echec" | "abandonnee";
export type Lanceur = "titulaire" | "agent" | "routine";

const AJOUT_WORKFLOW =
  "INSERT INTO mesures_workflows (jour, workflow, specialiste, lanceur, issue, motif, n, credits, cout, duree_ms) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?) " +
  "ON CONFLICT DO UPDATE SET n = n + excluded.n, credits = credits + excluded.credits, cout = cout + excluded.cout, duree_ms = duree_ms + excluded.duree_ms";
const AJOUT_GESTE =
  "INSERT INTO mesures_gestes (jour, geste, application, version, issue, motif, n, duree_ms) VALUES (?, ?, ?, ?, ?, ?, 1, ?) " +
  "ON CONFLICT DO UPDATE SET n = n + excluded.n, duree_ms = duree_ms + excluded.duree_ms";

const entier = (x: number): number => (Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0);

/**
 * La clôture d'un workflow, mesurée : appelée par workflows.ts (clore). Un identifiant hors de la forme du catalogue n'est pas
 * mesuré (compté « mesures_refusees »). Jamais d'erreur levée vers la clôture.
 */
export function mesurerWorkflow(
  m: Magasin,
  x: { workflow: string; specialiste?: string; lanceur: Lanceur; issue: IssueWorkflow; motif?: string; credits: number; cout: number; duree_ms: number },
  maintenant = Date.now(),
): void {
  try {
    const specialiste = identifiantMesure(x.specialiste ?? "", true) ? (x.specialiste ?? "") : "";
    if (!identifiantMesure(x.workflow)) {
      m.compter("mesures_refusees");
      return;
    }
    m.sql(AJOUT_WORKFLOW, jourDe(maintenant), x.workflow, specialiste, x.lanceur, x.issue, motifWorkflow(x.motif), entier(x.credits), entier(x.cout), entier(x.duree_ms));
    assurerNuit(m);
  } catch {
    m.compter("mesures_pannes");
  }
}

/**
 * Un appel de geste par le pont (workflows.ts, simple ; instance.ts, trancherUn après le « oui ») : la ligne de journal, puis
 * la mesure. Ni contenu, ni identifiant de titulaire : le geste, l'application, la version de la correspondance, l'issue et la
 * durée. Jamais d'erreur levée vers l'appel.
 */
export function mesurerGeste(m: Magasin, x: { geste: string; application: string; version: number; issue: IssueGeste; motif?: string; duree_ms: number }, maintenant = Date.now()): void {
  try {
    const duree_ms = entier(x.duree_ms);
    if (!identifiantMesure(x.geste) || !identifiantMesure(x.application) || !Number.isSafeInteger(x.version) || x.version < 0) {
      m.compter("mesures_refusees");
      return;
    }
    console.log(JSON.stringify({ instance: "geste", geste: x.geste, application: x.application, version: x.version, issue: x.issue, duree_ms }));
    m.sql(AJOUT_GESTE, jourDe(maintenant), x.geste, x.application, x.version, x.issue, motifWorkflow(x.motif), duree_ms);
    assurerNuit(m);
  } catch {
    m.compter("mesures_pannes");
  }
}

/** L'heure de la prochaine nuit des mesures : quatre heures, heure du titulaire (après la consolidation de trois heures). */
const prochaineNuit = (m: Magasin) => prochainHoraire("04:00", m.config().fuseau, Date.now() + 60_000);

/**
 * L'échéance de nuit, posée si elle manque : à la première mesure, et après chaque point du jour (instance.ts), pour que les
 * purges passent aussi chez un titulaire sans workflow. L'écriture de l'échéance est faite tout de suite (Magasin.planifier
 * l'écrit avant toute attente) ; seule l'alarme est posée ensuite.
 */
export function assurerNuit(m: Magasin): void {
  if (m.sql("SELECT 1 FROM echeances WHERE genre = ? LIMIT 1", NUIT).length) return;
  const p = m.planifier(NUIT, prochaineNuit(m)).catch(() => m.compter("mesures_pannes"));
  m.ctx?.waitUntil?.(p);
}

/**
 * Les purges, dans l'ordre, chacune à part : les traces de plus de 30 jours et les reprises closes d'abord (ce qui est échu ne
 * tient plus rien), puis les tables (purges.ts), les fils que rien n'attend, les en-têtes. Elles passent pour tous, même un clone
 * coupé ou qui attend, et un titulaire sans source, que la consolidation ne sert pas (Julien, 22.12.2026) : aucune n'appelle rien
 * à l'extérieur. Une panne de l'une, comptée, n'empêche ni les autres ni la nuit suivante.
 */
async function purges(m: Magasin, maintenant: number): Promise<void> {
  const l: [string, () => unknown][] = [
    ["traces", () => trace.purger(m, maintenant)],
    ["reprises", () => reprise.purger(m, maintenant)],
    ["tables", () => purgerNuit(m, maintenant)],
    ["fils", () => reprise.purgerFils(m)],
    ["entetes", () => purgerEntetes(m, maintenant)],
  ];
  for (const [nom, purge] of l)
    try {
      await purge();
    } catch {
      m.compter("purges_en_panne");
      console.log(JSON.stringify({ instance: "purge-en-panne", purge: nom }));
    }
}

/**
 * La nuit des mesures, une fois par nuit : la poussée vers l'annuaire et l'alerte, puis les purges, puis la nuit suivante. Une
 * panne de l'annuaire ne casse rien : comptée, la poussée reprend la nuit suivante au jour qui suit la marque. `maintenant` :
 * l'heure d'avant la file (instance.ts, alarm) ; la nuit suivante se compte de sa fin.
 */
export async function nuit(m: Magasin, maintenant = Date.now()): Promise<void> {
  try {
    try {
      await pousser(m, maintenant);
    } catch {
      m.compter("mesures_poussees_en_panne");
      console.log(JSON.stringify({ instance: "mesures-en-panne" }));
    }
    await purges(m, maintenant);
  } finally {
    if (!m.sql("SELECT 1 FROM echeances WHERE genre = ? LIMIT 1", NUIT).length) await m.planifier(NUIT, prochaineNuit(m));
  }
}

type LigneW = { jour: number; workflow: string; specialiste: string; lanceur: string; issue: string; motif: string; n: number; credits: number; cout: number; duree_ms: number };
type LigneG = { jour: number; geste: string; application: string; version: number; issue: string; motif: string; n: number; duree_ms: number };

/**
 * Les jours clos après la marque (mesures_poussees), un par un : chaque ligne ajoutée à celle de l'annuaire pour la zone de
 * l'instance, puis la marque posée sur ce jour, puis l'alerte de ce jour. Les jours sans mesure sont passés : la marque va
 * jusqu'à la veille. Une panne entre la poussée d'un jour et sa marque peut compter ce jour deux fois (limite acceptée, plan 29).
 */
export async function pousser(m: Magasin, maintenant = Date.now()): Promise<number> {
  const zone = m.reglage("zone");
  if (!identifiantMesure(zone)) return 0;
  const a = m.env.ANNUAIRE;
  const aujourdhui = jourDe(maintenant);
  const depuis = Number(m.reglage(POUSSEES) ?? -1);
  const jours = m
    .sql<{ jour: number }>(
      "SELECT jour FROM mesures_workflows WHERE jour > ?1 AND jour < ?2 UNION SELECT jour FROM mesures_gestes WHERE jour > ?1 AND jour < ?2 ORDER BY jour",
      depuis, aujourdhui,
    )
    .map((x) => x.jour);
  let lignes = 0;
  for (const jour of jours) {
    const requetes: D1PreparedStatement[] = [];
    for (const w of m.sql<LigneW>("SELECT * FROM mesures_workflows WHERE jour = ?", jour))
      requetes.push(
        a
          .prepare(
            "INSERT INTO mesures_workflows (jour, zone, workflow, specialiste, lanceur, issue, motif, n, credits, cout, duree_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
              "ON CONFLICT DO UPDATE SET n = n + excluded.n, credits = credits + excluded.credits, cout = cout + excluded.cout, duree_ms = duree_ms + excluded.duree_ms",
          )
          .bind(w.jour, zone, w.workflow, w.specialiste, w.lanceur, w.issue, w.motif, w.n, w.credits, w.cout, w.duree_ms),
      );
    const gestes = m.sql<LigneG>("SELECT * FROM mesures_gestes WHERE jour = ?", jour);
    for (const g of gestes)
      requetes.push(
        a
          .prepare(
            "INSERT INTO mesures_gestes (jour, zone, application, geste, version, issue, motif, n, duree_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
              "ON CONFLICT DO UPDATE SET n = n + excluded.n, duree_ms = duree_ms + excluded.duree_ms",
          )
          .bind(g.jour, zone, g.application, g.geste, g.version, g.issue, g.motif, g.n, g.duree_ms),
      );
    for (let i = 0; i < requetes.length; i += LOT_ANNUAIRE) await a.batch(requetes.slice(i, i + LOT_ANNUAIRE));
    m.poser(POUSSEES, jour);
    lignes += requetes.length;
    m.compter("mesures_lignes_poussees", requetes.length);
    // L'alerte ne casse pas la poussée : la marque est déjà posée.
    await alerter(m, jour, zone, [...new Set(gestes.map((g) => g.application))]).catch(() => m.compter("alertes_en_panne"));
  }
  // Tous les jours clos sont poussés : la marque va jusqu'à la veille, jamais en arrière.
  m.poser(POUSSEES, Math.max(Number(m.reglage(POUSSEES) ?? -1), aujourdhui - JOUR_MS));
  return lignes;
}

/**
 * L'alerte à MEGGA, jamais au titulaire : pour chaque application poussée ce jour, le total du jour de la zone lu dans
 * l'annuaire. Les appels sont ceux qui ont joint l'application (ok et les échecs techniques) ; une proposition et un refus n'en
 * sont pas. Au-delà de SEUIL_ALERTE, la ligne de alertes_envoyees est posée ; seule l'instance qui l'obtient écrit la ligne de
 * journal « alerte » et, si ALERTES_A est posée, l'e-mail (en texte simple, depuis l'expéditeur des e-mails du service).
 */
export async function alerter(m: Magasin, jour: number, zone: string, applications: string[]): Promise<number> {
  if (!applications.length) return 0;
  const a = m.env.ANNUAIRE;
  const techniques = ECHECS_TECHNIQUES.map((x) => `'${x}'`).join(", ");
  const { results } = await a
    .prepare(
      `SELECT application, SUM(CASE WHEN issue = 'ok' OR issue IN (${techniques}) THEN n ELSE 0 END) AS appels, SUM(CASE WHEN issue IN (${techniques}) THEN n ELSE 0 END) AS echecs
       FROM mesures_gestes WHERE jour = ? AND zone = ? AND application IN (SELECT value FROM json_each(?)) GROUP BY application ORDER BY application`,
    )
    .bind(jour, zone, JSON.stringify(applications))
    .all<{ application: string; appels: number; echecs: number }>();
  let envoyees = 0;
  for (const r of results) {
    if (r.appels < SEUIL_ALERTE.appels || r.echecs <= r.appels * SEUIL_ALERTE.part) continue;
    const pose = await a
      .prepare("INSERT INTO alertes_envoyees (jour, zone, application, appels, echecs, le) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING jour")
      .bind(jour, zone, r.application, r.appels, r.echecs, Date.now())
      .all();
    if (!pose.results.length) continue;
    envoyees++;
    m.compter("alertes_envoyees");
    console.log(JSON.stringify({ instance: "alerte", jour, zone, application: r.application, appels: r.appels, echecs: r.echecs }));
    await courrielAlerte(m, { jour, zone, application: r.application, appels: r.appels, echecs: r.echecs });
  }
  return envoyees;
}

/** L'e-mail interne de l'alerte, à ALERTES_A seulement : des données, aucun texte au titulaire. Une panne n'est que journalisée. */
async function courrielAlerte(m: Magasin, x: { jour: number; zone: string; application: string; appels: number; echecs: number }): Promise<void> {
  const env = m.env;
  const de = env.COURRIEL_COMPTE_DE;
  if (!env.ALERTES_A || !env.COURRIEL || !de) return;
  const date = new Date(x.jour).toISOString().slice(0, 10);
  try {
    await env.COURRIEL.send({
      to: env.ALERTES_A,
      from: { email: de, name: "MEGGA" },
      subject: `alerte ${x.application} ${x.zone} ${date}`,
      text: [`jour: ${date}`, `zone: ${x.zone}`, `application: ${x.application}`, `appels: ${x.appels}`, `echecs: ${x.echecs}`].join("\n"),
    });
  } catch (e) {
    console.log(JSON.stringify({ instance: "alerte-courriel-en-echec", genre: String((e as { name?: string })?.name ?? "erreur").slice(0, 60) }));
  }
}

/**
 * Après un retour à un instant donné (instance.apresRestauration) : la marque ne recule jamais, et va au moins jusqu'à la
 * veille. Un jour déjà poussé avant le retour ne repart pas : les mesures de l'annuaire ne sont jamais rembobinées.
 */
export function apresRestauration(m: Magasin, maintenant = Date.now()): void {
  m.poser(POUSSEES, Math.max(Number(m.reglage(POUSSEES) ?? -1), jourDe(maintenant) - JOUR_MS));
}

/**
 * Pour l'export du titulaire : ses mesures (des identifiants du catalogue et des nombres), sans le coût, une donnée de MEGGA
 * (l'export des tâches ne rend que les crédits, lectures.ts).
 */
export function exporter(m: Magasin) {
  const jour = (t: number) => new Date(t).toISOString().slice(0, 10);
  return {
    workflows: m
      .sql<Omit<LigneW, "cout">>("SELECT jour, workflow, specialiste, lanceur, issue, motif, n, credits, duree_ms FROM mesures_workflows ORDER BY jour, workflow, specialiste, lanceur, issue, motif")
      .map((x) => ({ ...x, jour: jour(x.jour) })),
    gestes: m.sql<LigneG>("SELECT * FROM mesures_gestes ORDER BY jour, geste, application, version, issue, motif").map((x) => ({ ...x, jour: jour(x.jour) })),
  };
}
