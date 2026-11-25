// La trésorerie vue de la porte (docs/clone-agent/22) : chaque heure, la recette du jour des payants contre la dépense du jour
// en modèles. Des nombres seulement, jamais un titulaire.
//
//  - La recette du jour : les titulaires de l'annuaire par offre et par zone, fois la plus petite recette nette d'un mois de
//    leur offre (commun/offres.ts, recetteMois), divisée par 30. Un titulaire en impayé est au gratuit dans l'annuaire : il
//    ne compte pas.
//  - La dépense du jour : les caisses de la passerelle, moins la part des gratuits (qui n'a pas de recette, et a son propre
//    plafond dans la passerelle).
//  - L'alerte : la dépense des payants dépasse la recette du jour. La vigilance : après six heures, la dépense projetée sur
//    tout le jour la dépasserait. Une ligne de journal pour chacune (« alerte-tresorerie »), que Julien branche sur une
//    notification ; la console lit le même bilan par /interne/admin/tresorerie.
//  - Le plafond de la passerelle suit la recette : la porte la lui pose à chaque passage (passerelle/src/tresorerie.ts).

import { type Offre, OFFRES } from "../../commun/offres";
import type { Env } from "../env";
import { debutDuJour } from "./admin";

/** Les jours d'un mois, pour passer d'une recette du mois à une recette du jour : 30, le cas le plus prudent après 31. */
const JOURS_PAR_MOIS = 30;
/** La vigilance ne commence qu'après ce nombre d'heures du jour : avant, une projection ne veut rien dire. */
const HEURES_AVANT_PROJECTION = 6;

const dollars = (micro: number) => Math.round(micro / 10_000) / 100;

export interface Bilan {
  le: string;
  payants: number;
  /** En dollars. */
  recette_mois: number;
  recette_jour: number;
  depense_jour: number;
  depense_gratuits: number;
  projection_jour: number;
  /** La dépense des payants sur la recette du jour, en pour cent (null sans recette). */
  part: number | null;
  plafonds: Record<string, number>;
  alerte: boolean;
  vigilance: boolean;
  /** La passerelle n'a pas répondu : la dépense est inconnue. */
  passerelle_injoignable?: true;
}

/** La recette du jour des payants, en millionièmes de dollar, et leur nombre. */
export async function recetteDuJour(env: Env): Promise<{ micro: number; payants: number; mois: number }> {
  const lignes = await env.ANNUAIRE.prepare("SELECT offre, zone, COUNT(*) AS n FROM titulaires WHERE etat = 'actif' GROUP BY offre, zone").all<{ offre: string; zone: string; n: number }>();
  let mois = 0;
  let payants = 0;
  for (const l of lignes.results) {
    const o = OFFRES[l.offre as Offre];
    const r = o?.recetteMois[l.zone as keyof typeof o.recetteMois] ?? 0;
    if (r > 0) payants += l.n;
    mois += l.n * r;
  }
  const moisMicro = Math.round(mois * 1_000_000);
  return { micro: Math.floor(moisMicro / JOURS_PAR_MOIS), payants, mois: moisMicro };
}

export async function bilan(env: Env, maintenant = Date.now()): Promise<Bilan> {
  const r = await recetteDuJour(env);
  let caisses: Awaited<ReturnType<Env["PASSERELLE"]["caisses"]>> | null = null;
  try {
    caisses = await env.PASSERELLE.caisses();
  } catch {
    console.log(JSON.stringify({ porte: "tresorerie-passerelle-injoignable" }));
  }
  const toutes = caisses ? Object.values(caisses) : [];
  const depense = toutes.reduce((s, c) => s + c.depense, 0);
  const gratuits = toutes.reduce((s, c) => s + c.gratuits, 0);
  const payante = Math.max(0, depense - gratuits);
  const heures = (maintenant - debutDuJour(maintenant)) / 3600_000;
  const projection = heures >= 1 ? Math.round((payante * 24) / heures) : payante;
  return {
    le: new Date(maintenant).toISOString(),
    payants: r.payants,
    recette_mois: dollars(r.mois),
    recette_jour: dollars(r.micro),
    depense_jour: dollars(payante),
    depense_gratuits: dollars(gratuits),
    projection_jour: dollars(projection),
    part: r.micro ? Math.round((100 * payante) / r.micro) : null,
    plafonds: caisses ? Object.fromEntries(Object.entries(caisses).map(([f, c]) => [f, dollars(c.plafond)])) : {},
    alerte: payante > r.micro,
    vigilance: heures >= HEURES_AVANT_PROJECTION && projection > r.micro,
    ...(caisses ? {} : { passerelle_injoignable: true as const }),
  };
}

/**
 * Le passage de chaque heure (le déclencheur de wrangler.jsonc) : poser la recette du jour dans la passerelle, puis écrire le
 * bilan au journal, et l'alerte s'il y a lieu. Rien ici ne fait échouer le passage suivant.
 */
export async function veiller(env: Env, maintenant = Date.now()): Promise<Bilan> {
  const r = await recetteDuJour(env);
  try {
    await env.PASSERELLE.poserRecette(r.micro);
  } catch {
    console.log(JSON.stringify({ porte: "tresorerie-recette-non-posee" }));
  }
  const b = await bilan(env, maintenant);
  console.log(JSON.stringify({ porte: "tresorerie", ...b }));
  if (b.alerte || b.vigilance) console.log(JSON.stringify({ porte: "alerte-tresorerie", genre: b.alerte ? "depasse" : "projection", recette_jour: b.recette_jour, depense_jour: b.depense_jour, projection_jour: b.projection_jour }));
  return b;
}
